// What only a browser can answer about the Timeline's drawn layers.
//
// The DOM-free suites prove the projection arithmetic and the browser-smoke
// suite proves hit-testing and focus, but none of them look at whether the
// Timeline's fills are actually painted. A stylesheet edit can leave every
// arithmetic test green while an absolutely-positioned fill silently loses its
// `position` (collapsing into the track's flow) or its background (going
// invisible) -- exactly the failure a lexicon sweep once introduced by
// corrupting `.active-span-fill` and `.weight-gradient` selectors.
//
// This suite renders the page and asserts the three layers a reader depends on
// -- the Current Neighborhood, the Active Span, and the Weight Gradient -- are
// each positioned, sized, and painted. It is deliberately narrow: it does not
// re-prove geometry, only that what the geometry computes reaches the screen.
import assert from "node:assert/strict";
import { formatTime, formatClock } from "./format.js";
import { openApp, loadVideo } from "./browser-harness.mjs";
import { createGuide, createSectionFromTimes, ensurePin, resolveSection } from "./guide.js";

const { page, close, failures } = await openApp();

const layerReport = () => page.evaluate(() => {
  const read = sel => {
    const el = document.querySelector(sel);
    if (!el) return { present: false };
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const track = document.querySelector(".track").getBoundingClientRect();
    return {
      present: true,
      hidden: el.hidden,
      position: cs.position,
      visibility: cs.visibility,
      opacity: Number(cs.opacity),
      width: rect.width,
      painted: cs.backgroundImage !== "none" || cs.backgroundColor !== "rgba(0, 0, 0, 0)",
      withinTrackY: rect.top >= track.top - 1 && rect.bottom <= track.bottom + 1
    };
  };
  return {
    track: read(".track"),
    neighborhood: read("#neighborhood-fill"),
    activeSpan: read("#active-span-fill"),
    weightGradient: read(".weight-gradient")
  };
});

try {
  // One opening quarter at 4×. A regular grid in source seconds has a
  // piecewise linear position in Timeline Space. On Relax the grid moves
  // through ordered intermediate positions, with no delayed hit testing.
  const warped = createGuide("warpgrid001");
  createSectionFromTimes(warped, 0, 25, { weighting: 4 });
  ensurePin(warped, 40);
  const regroupedPin = ensurePin(warped, 47).pin.id;
  const briefWires = Array.from({ length: 7 }, (_, i) =>
    createSectionFromTimes(warped, 66 + i * 0.75, 66.42 + i * 0.75).section.id);
  await page.evaluate(guide => {
    localStorage.setItem("binary-youtube-reader:v9:warpgrid001", JSON.stringify(guide));
  }, warped);
  await page.fill("#youtube-url", "warpgrid001");
  await page.click("#load-video");
  await page.waitForFunction(() => document.getElementById("duration-time").textContent.includes("1.75×"));
  const reflow = await page.evaluate(() => {
    const timeline = document.getElementById("timeline");
    const grid = timeline.querySelector(".source-time-grid");
    const lines = [...grid.children];
    const positions = () => lines.map(line => parseFloat(line.style.getPropertyValue("--position")) / 100);
    const toggle = document.getElementById("weight-relaxation-toggle");
    const weighted = positions();
    const rect = timeline.getBoundingClientRect();
    toggle.click();
    const relaxed = positions();
    const moving = grid.getAnimations({ subtree: true });
    for (const animation of moving) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
    }
    const during = lines.map(line => parseFloat(getComputedStyle(line).left) / rect.width);
    toggle.click();
    const restored = positions();
    const click = new MouseEvent("click", {
      clientX: rect.x + rect.width / 2, clientY: rect.y + 70, bubbles: true
    });
    timeline.dispatchEvent(click);
    return { fraction: (click.clientX - rect.left) / rect.width, weighted, relaxed, during, restored, count: moving.length,
      current: document.getElementById("pin-current-position").textContent };
  });
  assert.ok(reflow.count > 0);
  for (const [i, fraction] of reflow.relaxed.entries()) {
    const source = (i + 1) / (reflow.relaxed.length + 1);
    const expected = (source + 3 * Math.min(0.25, source)) / 1.75;
    // Chromium serializes the percentage to six significant digits.
    assert.ok(Math.abs(fraction - source) < 1e-6);
    assert.ok(Math.abs(reflow.weighted[i] - expected) < 1e-6);
    assert.ok(reflow.during[i] > fraction && reflow.during[i] < expected);
    if (i) assert.ok(reflow.during[i] > reflow.during[i - 1]);
  }
  assert.deepEqual(reflow.restored, reflow.weighted);
  assert.equal(reflow.current, `Current ${formatTime(reflow.fraction * 175 / 4)}`, "The very next click takes the restored map.");
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Let the media query retire the interrupted transitions before asking
  // whether the next Relax starts any. WebKit does this at paint.
  await page.waitForFunction(() =>
    !document.querySelector(".source-time-grid").getAnimations({ subtree: true }).length);
  // A stationary hand reads the inverse before acting. This point maps
  // to 25 + (175f - 100) with Weight and 100f without. A click may report
  // less precision than the preceding pointer event.
  const track = await page.locator("#timeline").evaluate(node => node.getBoundingClientRect().toJSON());
  const atX = Math.floor(track.x + track.width * 0.84) + 0.875;
  const atY = Math.round((await page.locator(".track").boundingBox()).y + 15);
  const tick = page.locator(".ruler-address");
  const readX = () => tick.evaluate(node => node.getBoundingClientRect().left);
  const mediaAndHistory = () => page.evaluate(() => [
    ...Object.values(__players).map(p => p.commands.length),
    document.querySelector("#return-action").dataset.depth,
    document.querySelector("#current-marker").dataset.acceptedAddress
  ]);
  const beforeReading = await mediaAndHistory();
  await page.evaluate(() => {
    window.addEventListener("pointermove", e => { window.lastX = e.clientX; }, { once: true });
  });
  await page.mouse.move(atX, atY);
  const pixel = await page.evaluate(() => window.lastX);
  const fraction = (pixel - track.x) / track.width;
  const weightedTime = 175 * fraction - 75;
  assert.ok(await tick.locator("time").isVisible());
  assert.ok(Math.abs(await readX() - pixel) < 0.1);
  assert.equal(await tick.textContent(), formatClock(weightedTime));
  assert.deepEqual(await mediaAndHistory(), beforeReading);
  await page.keyboard.press("x");
  assert.equal(await tick.textContent(), formatClock(fraction * 100));
  assert.ok(Math.abs(await readX() - pixel) < 0.1);
  await page.keyboard.press("x");
  assert.equal(await tick.textContent(), formatClock(weightedTime));
  await page.mouse.down();
  await page.mouse.up();
  // The browser retargets the pointer to the newly arrived Current. Some
  // engines dispatch that pointerover on the paint after click.
  await tick.locator("time").waitFor({ state: "hidden", timeout: 1500 });
  const current = Number(await page.getAttribute("#current-marker", "aria-valuenow"));
  assert.ok(Math.abs(current - weightedTime) < 1e-6);
  await page.keyboard.press("x");
  assert.ok(await page.locator(".source-time-grid").evaluate(grid => {
    const width = grid.getBoundingClientRect().width;
    return !grid.getAnimations({ subtree: true }).length
      && [...grid.children].every(line =>
        Math.abs(parseFloat(getComputedStyle(line).left) - parseFloat(line.style.getPropertyValue("--position")) * width / 100) < 0.1);
  }), "Reduced motion paints the new grid at its destination.");
  // X repacks the two Pins. A focused control reinserted in the
  // same lane can lose focus even though it is still connected.
  const firstPin = page.locator(".timeline-pin").first();
  await firstPin.focus();
  await page.keyboard.press("x");
  assert.ok(await firstPin.evaluate(node => node === document.activeElement));
  await page.keyboard.press("x");
  const pinFocus = () => page.evaluate(() =>
    [document.activeElement.closest("#pin-lane, #pin-cluster-menu")?.id,
      document.activeElement.dataset.pinGo]);
  await page.locator(`#pin-lane [data-pin-go="${regroupedPin}"]`).focus();
  await page.keyboard.press("x");
  assert.deepEqual(await pinFocus(), ["pin-cluster-menu", regroupedPin]);
  await page.keyboard.press("Space");
  assert.equal(await page.locator("#pin-current-position").textContent(), "Current 0:47");
  assert.deepEqual(await pinFocus(), ["pin-cluster-menu", regroupedPin]);
  await page.keyboard.press("x");
  assert.deepEqual(await pinFocus(), ["pin-lane", regroupedPin]);
  assert.ok(await page.locator("#pin-cluster-menu").isHidden());

  // The seventh brief Section fits on a neutral map. Restoring Weight
  // puts it two lanes below the visible band. Keep its control in sight.
  const movingWire = page.locator(`#section-lane [data-section-go="${briefWires.at(-1)}"]`);
  await movingWire.focus();
  for (const overflowing of [true, false]) {
    await page.keyboard.press("x");
    assert.ok(await movingWire.evaluate((node, expected) => {
      const lane = node.parentElement;
      const item = node.getBoundingClientRect();
      const band = lane.getBoundingClientRect();
      return (lane.scrollTop > 0) === expected && node === document.activeElement
        && item.top >= band.top && item.bottom <= band.bottom;
    }, overflowing));
  }

  // The change belongs to the horizontal axis. Reflowing a readout must
  // not move the map vertically or hide the keys on a small laptop.
  const placement = () => page.evaluate(() =>
    [".track", "#cursor-time", ".timeline-legend"].map(selector => {
      const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
      return [x, y, width, height];
    })
  );
  await page.keyboard.press("o");
  for (const width of [901, 1024, 1240, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    const deck = await page.locator(".navigation-deck").boundingBox();
    const lead = await page.locator("#lead-player-surface").boundingBox();
    assert.ok(deck.y >= 0 && deck.y + deck.height <= 768 && deck.x > lead.x + lead.width,
      `The square is visible beside the three phases at ${width}px.`);
    const rest = await placement();
    await page.keyboard.press("x");
    assert.deepEqual(await placement(), rest, `Relax and Restore hold the track at ${width}px.`);
  }
  await page.keyboard.press("i");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "no-preference" });

  const id = "wiretest001";
  const guide = createGuide(id);
  const storageKey = `binary-youtube-reader:v9:${id}`;
  const retain = (start, end, label) => createSectionFromTimes(guide, start, end, { label }).section;
  const edge = retain(0, 0.2, "Brief");
  const clipped = retain(1, 24, "Crossing");
  const focused = retain(20, 80, "Window");
  const layers = Array.from({ length: 8 }, (_, i) => retain(4 + i, 92 - i, `Layer ${i}`));
  const neighbor = retain(91, 99, "Following");
  assert.equal(neighbor.startPinId, layers[1].endPinId);
  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [storageKey, guide]);
  await loadVideo(page, id);
  await page.waitForTimeout(150);

  // Refine backward then forward: this narrows the Current Neighborhood and
  // leaves an Active Span drawn between the two moves.
  await page.keyboard.press("q");
  await page.waitForTimeout(120);
  await page.keyboard.press("e");
  await page.waitForTimeout(180);

  const r = layerReport();
  const report = await r;

  // The track is the positioning context every fill is placed against. If it is
  // not absolute, every percentage-positioned fill inside it is meaningless.
  assert.equal(report.track.position, "absolute",
    "The track establishes an absolute positioning context for its fills.");

  // The Current Neighborhood fill (the band a reader reads position against --
  // the 'ghost line' when it collapses) must be an absolutely-positioned,
  // painted layer sitting inside the track, not displaced into its flow.
  assert.ok(report.neighborhood.present, "The Current Neighborhood fill exists.");
  assert.equal(report.neighborhood.position, "absolute",
    "The Current Neighborhood fill is absolutely positioned, not in track flow.");
  assert.ok(report.neighborhood.painted,
    "The Current Neighborhood fill has a background, so it is visible.");
  assert.ok(report.neighborhood.withinTrackY,
    "The Current Neighborhood fill sits vertically inside the track.");

  // The Active Span is the reader's ordered movement extent. A Refine leaves one
  // drawn; it must be shown, absolutely positioned, painted, and non-collapsed.
  assert.ok(report.activeSpan.present, "The Active Span fill exists.");
  assert.equal(report.activeSpan.hidden, false,
    "A Refine leaves the Active Span shown, not hidden.");
  assert.equal(report.activeSpan.position, "absolute",
    "The Active Span fill is absolutely positioned, not collapsed into track flow.");
  assert.ok(report.activeSpan.painted,
    "The Active Span fill has a background gradient, so it renders.");
  assert.ok(report.activeSpan.width > 0,
    `The Active Span fill has non-zero width, not ${report.activeSpan.width}.`);
  assert.ok(report.activeSpan.withinTrackY,
    "The Active Span fill sits vertically inside the track.");

  // The Weight Gradient is the Weight Gradient band under the topography. The sweep
  // that collapsed it left it position:static with zero width; guard both.
  assert.ok(report.weightGradient.present, "The Weight Gradient layer exists.");
  assert.equal(report.weightGradient.position, "absolute",
    "The Weight Gradient is absolutely positioned across the track.");
  assert.ok(report.weightGradient.width > 0,
    `The Weight Gradient spans a non-zero width, not ${report.weightGradient.width}.`);
  assert.ok(report.weightGradient.painted,
    "The Weight Gradient has a background gradient, so it renders.");

  // A count of DOM nodes cannot catch applying the band's offset twice,
  // leaving a screenful of empty lanes before the first actual wire.
  const lane = page.locator("#section-lane");
  const wire = section => lane.locator(`[data-section-go="${section.id}"]`);
  const reachable = button => button.evaluate(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === node;
  });
  const timeline = await page.locator("#timeline").boundingBox();
  assert.ok(await reachable(wire(edge)), "The first wire is reachable before scrolling.");
  const row = section => page.locator(`[data-section-preview-id="${section.id}"]`);
  const preview = page.locator("#section-preview-fill");
  const before = await page.getAttribute("#return-action", "data-depth");
  // Programmatic focus after a click need not match :focus-visible.
  // Reach each control by keyboard before temporarily leaving for a hover.
  const keyboardFocus = async button => {
    await button.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await button.evaluate(node => node.matches(":focus-visible")));
  };
  await keyboardFocus(wire(edge));
  assert.ok(await row(edge).evaluate(node => node.classList.contains("linked-preview")));
  assert.ok(await preview.isVisible(), "Locating a Section works in both directions.");
  await row(clipped).hover();
  assert.ok(await wire(clipped).evaluate(node => node.classList.contains("linked-preview")));
  assert.equal(await page.locator(".timeline-section-body.linked-preview").count(), 1);
  await page.locator(".timeline-heading h2").hover();
  assert.ok(await row(edge).evaluate(node => node.classList.contains("linked-preview")),
    "Leaving a hover restores the wire identified by keyboard focus.");
  await page.keyboard.press("o");
  await keyboardFocus(page.locator("#refine-forward"));
  assert.ok(await page.isVisible("#preview-current-marker"));
  await wire(edge).hover();
  assert.ok(await preview.isVisible());
  assert.ok(await page.isHidden("#preview-current-marker"));
  await page.locator(".timeline-heading h2").hover();
  assert.ok(await page.isVisible("#preview-current-marker"));
  assert.ok(await preview.isHidden());
  await page.keyboard.press("i");
  assert.equal(await page.getAttribute("#return-action", "data-depth"), before);
  const target = await wire(edge).boundingBox();
  const drawn = await wire(edge).locator(".timeline-section-span").boundingBox();
  assert.ok(target.width >= 27.9 && Math.abs(target.x - timeline.x) < 0.1);
  assert.ok(Math.abs(drawn.width - timeline.width * 0.002) < 0.1,
    "A larger hit area does not exaggerate the duration of a short Section.");
  await lane.evaluate(node => { node.scrollTop = node.scrollHeight; });
  assert.ok(await reachable(wire(focused)), "The last wire is reachable after scrolling.");
  const headerHeight = async () => (await page.locator(".guide-header").boundingBox()).height;
  const originalHeight = await headerHeight();
  await wire(focused).click();
  assert.equal(await page.textContent("#guide-timeline-selection"), "Section “Window”");
  assert.equal(await headerHeight(), originalHeight, "Naming the Timeline Selection keeps the Guide still.");
  const reading = await page.locator(".track").boundingBox();
  const hoverX = Math.round(reading.x + reading.width * 0.3);
  const ground = (hoverX - reading.x) / reading.width;
  await page.mouse.move(hoverX, reading.y + 15);
  assert.equal(await tick.textContent(), formatClock(ground * 100));
  // The focused map samples 20–80. Each line starts where that instant
  // was on the full map, even as the stationary pointer reads the new one.
  const zoom = await page.locator(".source-time-grid").evaluate(grid => {
    document.getElementById("focus-toggle").click();
    const width = grid.getBoundingClientRect().width;
    const moving = grid.getAnimations({ subtree: true });
    const positions = fraction => {
      for (const animation of moving) {
        animation.pause();
        animation.currentTime = fraction * animation.effect.getTiming().duration;
      }
      return [...grid.children].map(line => parseFloat(getComputedStyle(line).left) / width);
    };
    return [positions(0), positions(0.5)];
  });
  for (const [i, origin] of zoom[0].entries()) {
    const fraction = (i + 1) / (zoom[0].length + 1);
    assert.ok(Math.abs(origin - (0.2 + fraction * 0.6)) < 0.0001);
    if (i) assert.ok(zoom[1][i] > zoom[1][i - 1]);
  }
  await page.waitForSelector("#section-lane .continues-before");
  assert.equal(await tick.textContent(), formatClock(20 + ground * 60));
  await wire(clipped).hover();
  assert.ok(await tick.locator("time").isHidden(), "A wire takes over from bare ground.");
  assert.equal(await wire(clipped).locator(".timeline-section-midpoint").count(), 0,
    "Focus never invents a midpoint inside the view.");
  assert.equal(await wire(clipped).evaluate(node =>
    getComputedStyle(node.firstElementChild, "::before").content), "none");
  await row(edge).hover();
  assert.ok(await preview.isHidden(), "An outside Section cannot leave a mark at the Focus edge.");
  await row(clipped).hover();
  const portion = await preview.boundingBox();
  assert.ok(Math.abs(portion.x - timeline.x) < 0.1);
  assert.ok(Math.abs(portion.width - timeline.width * 4 / 60) < 0.1);
  await page.click("#guide-tab-pins");
  await page.locator(`[data-pin-preview-id="${edge.startPinId}"]`).hover();
  assert.ok(await page.isHidden("#pin-preview-marker"), "An outside Pin is not the Focus Start.");
  await page.click("#guide-tab-sections");
  await page.keyboard.press("f");

  // In the real DOM a wire belongs to the Timeline. Drag a point inside the
  // middle, well away from Start. The pickup offset must not become motion.
  // The editor queues its write behind any other tab using this source.
  const savedPin = (key, id, expected) => page.waitForFunction(([key, id, t]) => {
    const pin = JSON.parse(localStorage.getItem(key))?.pins.find(p => p.id === id);
    return Math.abs(pin?.t - t) < 1e-6;
  }, [key, id, expected], { timeout: 5000 });
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
  const rowTime = section => page.locator(
    `#sections-list [data-section-go="${section.id}"] .guide-item-time`
  );
  const grid = await page.locator(".source-time-grid").elementHandle();
  const nextRow = await rowTime(neighbor).elementHandle();
  const picked = wire(layers[1]);
  await picked.scrollIntoViewIfNeeded();
  const rect = await picked.boundingBox();
  // Firefox quantizes pointer coordinates to CSS pixels. Use an exact
  // whole-pixel displacement and derive the time it must represent.
  const x = Math.round(rect.x + rect.width * 0.41);
  const dx = Math.round(timeline.width * 0.05);
  const seconds = dx * 100 / timeline.width;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 4 });
  assert.equal((await picked.boundingBox()).y, rect.y,
    "A wire keeps its lane through crossings while the hand holds it.");
  assert.ok(await preview.isVisible() && await tick.locator("time").isVisible());
  const across = await preview.boundingBox();
  assert.ok(Math.abs(across.x - (timeline.x + (5 + seconds) * timeline.width / 100)) < 0.1);
  assert.ok(Math.abs(across.width - 0.86 * timeline.width) < 0.1);
  assert.ok(Math.abs(await readX() - (x + dx)) < 0.1,
    "The ruler stays at the pickup point, even away from the source midpoint.");
  assert.equal(await grid.evaluate(node => node.isConnected), true);
  assert.equal(await nextRow.evaluate(node => node.isConnected), true);
  const atStart = formatTime(5 + seconds);
  const atShared = formatTime(91 + seconds);
  assert.ok((await rowTime(layers[1]).textContent()).startsWith(`${atStart}–${atShared} ·`));
  assert.ok((await rowTime(neighbor).textContent()).startsWith(`${atShared}–1:39 ·`));
  assert.equal(resolveSection(await saved(), neighbor.id).start, 91,
    "The shared Pin is still a candidate until release.");
  await page.mouse.up();
  assert.ok(await tick.locator("time").isHidden());
  await savedPin(storageKey, layers[1].startPinId, 5 + seconds);
  const moved = resolveSection(await saved(), layers[1].id);
  assert.equal(resolveSection(await saved(), neighbor.id).start, moved.end);
  assert.ok(Math.abs(moved.start - 5 - seconds) < 1e-6 && Math.abs(moved.end - 91 - seconds) < 1e-6,
    `Dragging ${dx}px must translate both ends by ${seconds}s.`);
  await page.keyboard.press("z");
  await savedPin(storageKey, layers[1].startPinId, 5);
  const restored = resolveSection(await saved(), layers[1].id);
  assert.deepEqual([restored.start, restored.end], [5, 91]);
  assert.equal(resolveSection(await saved(), neighbor.id).start, 91);

  // An overlap can pull the source midpoint deep into an end quarter.
  // Picking up its dot translates the whole wire. The adjacent endpoint
  // remains available for an independent edit of the shared Pin.
  const gripGuide = createGuide("gripwarp001");
  const whole = createSectionFromTimes(gripGuide, 10, 90).section;
  const overlap = createSectionFromTimes(gripGuide, 10, 50, { weighting: 0.25 }).section;
  const gripKey = "binary-youtube-reader:v9:gripwarp001";
  await page.evaluate(([key, g]) => localStorage.setItem(key, JSON.stringify(g)), [gripKey, gripGuide]);
  await page.fill("#youtube-url", "gripwarp001");
  await page.click("#load-video");
  const dot = await wire(whole).locator(".timeline-section-midpoint").boundingBox();
  const outer = await wire(whole).boundingBox();
  const pick = dot.x + dot.width / 2;
  assert.ok(Math.abs((pick - outer.x) / outer.width - 0.2) < 0.001);
  const gripDx = Math.round(timeline.width * 4 / 70);
  const distance = gripDx * 70 / timeline.width;
  const dragFrom = async (position, cursor) => {
    // Start just inside the indicated segment of the projection.
    position = Math.ceil(position);
    const y = dot.y + dot.height / 2;
    await page.mouse.move(position, y);
    assert.equal(await wire(whole).evaluate(node => getComputedStyle(node).cursor), cursor);
    await page.mouse.down();
    await page.mouse.move(position + gripDx, y, { steps: 4 });
    // On the opening map 10–50 takes ten spatial units. Both candidate
    // midpoints fall to its right, where every unit is one source second.
    const translating = cursor === "grab";
    const start = 10 + distance * (translating ? 1 : 4);
    const end = 90 + (translating ? distance : 0);
    const center = 50 + ((end - 50) - (50 - start) * 0.25) / 2;
    const expected = [start, center, end];
    const extent = await preview.boundingBox();
    assert.ok(Math.abs(extent.x - (timeline.x + (10 + (start - 10) / 4) * timeline.width / 70)) < 0.1);
    assert.ok(Math.abs(extent.x + extent.width - (timeline.x + (end - 30) * timeline.width / 70)) < 0.1);
    if (!translating) assert.equal(await tick.textContent(), formatClock(start));
    assert.deepEqual(await page.locator("#panorama").evaluate(() =>
      ["tail", "center", "lead"].map(role => document.getElementById(role + "-meta").textContent)
    ), expected.map(formatClock));
    await page.waitForFunction(times => ["player-tail", "player", "player-lead"].every((id, i) =>
      Math.abs(window.__players[id].currentTime - times[i]) < 1e-6), expected, { timeout: 3000 });
    await page.mouse.up();
    assert.ok(await wire(whole).evaluate(el => document.activeElement !== el),
      "After moving a wire, Space must not select the Section again.");
    await savedPin(gripKey, whole.startPinId, start);
    const result = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), gripKey);
    assert.equal(resolveSection(result, overlap.id).start, resolveSection(result, whole.id).start);
    await page.keyboard.press("z");
    await savedPin(gripKey, whole.startPinId, 10);
    return resolveSection(result, whole.id);
  };
  const translated = await dragFrom(pick, "grab");
  assert.ok(Math.abs(translated.start - 10 - distance) < 1e-6);
  assert.ok(Math.abs(translated.end - 90 - distance) < 1e-6);
  const adjusted = await dragFrom(outer.x + 1, "ew-resize");
  assert.ok(Math.abs(adjusted.start - 10 - distance / 0.25) < 1e-6 && adjusted.end === 90);

  // The first wheel turn uncovers bare map. The pointer stays still, so
  // the next turn must continue on the shared Pin, with a single Undo.
  const turn = await wire(whole).evaluate(button => {
    const field = document.querySelector("#nudge-distance");
    field.value = "0.5";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    const rect = button.getBoundingClientRect();
    const clientX = rect.left + 1;
    const clientY = rect.top + rect.height / 2;
    return [0, 1].map(() => {
      const target = document.elementFromPoint(clientX, clientY);
      const onWire = button.contains(target);
      const claimed = !target.dispatchEvent(new WheelEvent("wheel", {
        bubbles: true, cancelable: true, shiftKey: true, clientX, clientY, deltaX: 120
      }));
      return { onWire, claimed };
    });
  });
  assert.deepEqual(turn, [{ onWire: true, claimed: true }, { onWire: false, claimed: true }]);
  await savedPin(gripKey, whole.startPinId, 15);
  const nudged = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), gripKey);
  assert.equal(resolveSection(nudged, overlap.id).start, 15);
  assert.equal(resolveSection(nudged, whole.id).end, 90);
  await page.keyboard.press("z");
  await savedPin(gripKey, whole.startPinId, 10);
  const afterUndo = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), gripKey);
  assert.equal(resolveSection(afterUndo, whole.id).start, 10);

  // The same Pins are 44 pixels apart with the rail and 60 without.
  // The window never resizes, but their two hit regions must still repack.
  const pair = createGuide("railtest001");
  ensurePin(pair, 40);
  ensurePin(pair, 44.5);
  await page.evaluate(guide => {
    localStorage.setItem("binary-youtube-reader:v9:railtest001", JSON.stringify(guide));
  }, pair);
  await loadVideo(page, "railtest001");
  const clusters = count => page.waitForFunction(expected =>
    document.querySelectorAll(".timeline-pin").length === expected, count, { timeout: 2500 });
  await clusters(1);
  assert.ok(await page.locator(".timeline-pin.cluster").evaluate(node =>
    node.dispatchEvent(new WheelEvent("wheel", {
      cancelable: true, bubbles: true, shiftKey: true, deltaX: 120
    }))), "A cluster offers no one Pin and must not Nudge Current.");
  for (const reducedMotion of ["no-preference", "reduce"]) {
    await page.emulateMedia({ reducedMotion });
    await page.click("#guide-toggle");
    await clusters(2);
    await page.click("#guide-toggle");
    await clusters(1);
  }
  // Under the hand a Pin stays at its true Address even when the
  // resting control would become a cluster. Escape restores both.
  await page.click("#guide-toggle");
  await clusters(2);
  const heldPin = page.locator("#pin-lane [data-pin-go]").first();
  const head = await heldPin.boundingBox();
  const pinX = head.x + head.width / 2;
  const pinY = head.y + head.height / 2;
  await page.mouse.move(pinX, pinY);
  await page.mouse.down();
  await page.mouse.move(pinX + 34, pinY);
  assert.equal(await page.locator(".timeline-pin.cluster").count(), 0);
  assert.ok(Math.abs((await heldPin.boundingBox()).x - head.x - 34) < 0.1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal((await heldPin.boundingBox()).x, head.x);
  await page.click("#guide-toggle");
  await clusters(1);
  // Passing another Pin changes Guide order. The next key must still
  // operate on the Pin that moved, even though it now has a different row.
  await page.click("#guide-tab-pins");
  const ordered = () => page.locator("#pins-list [data-pin-go]").evaluateAll(
    buttons => buttons.map(button => button.dataset.pinGo));
  const initialOrder = await ordered();
  await page.locator("#pins-list [data-pin-go]").first().click();
  await page.locator("#nudge-distance").evaluate(input => {
    input.value = "5";
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const forward = page.locator('[data-nudge-target="pin"][data-nudge-direction="1"]');
  await forward.focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await ordered(), initialOrder.slice().reverse());
  assert.equal(await forward.evaluate(button => button === document.activeElement), true);
  await page.keyboard.press("z");
  assert.deepEqual(await ordered(), initialOrder);

  // Exercise the burst in one browser task. Driver round trips to inspect
  // sorting and focus can themselves outlast a whole Nudge gesture.
  await forward.focus();
  await forward.evaluate(button => {
    button.click();
    document.activeElement.click();
  });
  assert.equal(await page.inputValue('[data-address-input="pin"]'), "0:50");
  await page.keyboard.press("z");
  assert.deepEqual(await ordered(), initialOrder);
  await page.click("#operator-toggle");

  // Carry moves the first Pin into the cluster it reached. Its old
  // index now names a distant cluster. Two Pins share the arrival time.
  const carry = createGuide("carrypin001");
  const [origin, , destination] = [20, 40, 41].map(t => ensurePin(carry, t).pin.id);
  for (let i = 0; i < 10; i++) ensurePin(carry, 70 + i / 10);
  await page.evaluate(guide => {
    localStorage.setItem("binary-youtube-reader:v9:carrypin001", JSON.stringify(guide));
  }, carry);
  await loadVideo(page, "carrypin001");
  await page.locator(`#pin-lane [data-pin-go="${origin}"]`).click();
  await page.locator(".timeline-pin.cluster").first().click();
  await page.locator(`#pin-cluster-menu [data-pin-go="${destination}"]`).click({ modifiers: ["Alt"] });
  assert.equal(await page.locator(".timeline-pin").count(), 2);
  assert.deepEqual(await pinFocus(), ["pin-cluster-menu", destination]);
  await page.keyboard.press("Escape");
  assert.ok(await page.locator(".timeline-pin").first().evaluate(node => node === document.activeElement));
  await page.keyboard.press("z");
  assert.equal(await page.locator(".timeline-pin").count(), 3);

  await page.locator(".timeline-pin.cluster").last().click();
  await page.keyboard.press("End");
  const lastMember = await pinFocus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await pinFocus(), lastMember);
  assert.ok(await page.locator("#pin-cluster-menu").evaluate(menu => {
    const row = document.activeElement.getBoundingClientRect();
    const rect = menu.getBoundingClientRect();
    return row.top >= rect.top && row.bottom <= rect.bottom;
  }), "The chosen member is visible in a scrolling menu.");
  await page.keyboard.press("Escape");

  // On a long source an ordinary Step leaves both Range boundaries and
  // Current within a single pixel. All three controls need their own grip.
  await page.evaluate(() => {
    for (const player of Object.values(window.__players)) player.duration = 43358.85;
  });
  await page.fill("#youtube-url", "longtest001");
  await page.click("#load-video");
  await page.waitForFunction(() => document.querySelector("#duration-time").textContent === "12:02:38.85");
  const control = id => page.locator("#" + id);
  const invoke = id => control(id).evaluate(button => button.click());
  const start = control("range-start-handle");
  const end = control("range-end-handle");
  assert.ok(await reachable(start), "Range Start is grabbable under the opening Current.");
  await page.keyboard.press("e");
  await invoke("range-start-here");
  await page.keyboard.press("d");
  await invoke("range-end-here");
  assert.equal(await page.locator(".timeline-range-guide").count(), 2);
  assert.equal(await page.locator(".timeline-range-label").count(), 1);
  for (const target of [start, end, control("current-marker")]) {
    assert.ok(await reachable(target));
    // All three may coincide. Each still needs its own clear 24px square.
    assert.ok(await target.evaluate(node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      const left = node.id === "range-start-handle" ? x + 0.5
        : node.id === "range-end-handle" ? x + width - 24.5 : x + width / 2 - 12;
      const top = node.id === "current-marker" ? y - 2 : y + (height - 24) / 2;
      return [0.5, 23.5].every(dx => [0.5, 23.5].every(dy =>
        document.elementFromPoint(left + dx, top + dy) === node));
    }), `Clear grip for ${await target.getAttribute("id")}`);
  }
  const scale = await page.locator(".timeline-ruler-tick").first().elementHandle();
  const grip = await start.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  assert.equal((await start.boundingBox()).x, grip.x, "Pressing a handle cannot move it.");
  await page.mouse.move(grip.x - 60, grip.y + grip.height / 2);
  await page.mouse.up();
  assert.ok(await scale.evaluate(tick => tick.isConnected),
    "Adjusting Range leaves the fixed scale mounted.");
  assert.equal(await page.textContent("#return-meta"), "Adjust Range");
  await page.keyboard.press("z");
  assert.equal(await page.locator(".timeline-range-label").count(), 1);
  await invoke("full-video-range");
  await invoke("go-range-end");
  assert.ok(await reachable(end));

  // A fast first move can land inside Center before any move on the map.
  // Losing the release there would keep Current attached to the next hover.
  const marker = control("current-marker");
  const atEnd = await marker.getAttribute("aria-valuenow");
  const point = await marker.boundingBox();
  const iframe = await page.locator("#player iframe").boundingBox();
  await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
  await page.mouse.down();
  await page.mouse.move(iframe.x + iframe.width * 0.2, iframe.y + iframe.height * 0.7);
  await page.mouse.up();
  await page.mouse.move(point.x - 60, point.y);
  const landing = Number(await marker.getAttribute("aria-valuenow"));
  assert.ok(landing > 0 && landing < Number(atEnd) * 0.75);
  await page.keyboard.press("z");
  assert.equal(await marker.getAttribute("aria-valuenow"), atEnd);

  for (const width of [1140, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => {
      const panel = document.querySelector("#timeline-panel").getBoundingClientRect();
      const label = document.querySelector(".current-marker-time").getBoundingClientRect();
      return label.right <= panel.right && document.documentElement.scrollWidth === innerWidth;
    }, null, { timeout: 2000 });
  }

  // A long clock can share a line with a very large allocation.
  // Relaxing it must not move a target underneath a resting pointer.
  const expandedGuide = createGuide("layers00001");
  for (let i = 0; i < 18; i++) {
    createSectionFromTimes(expandedGuide, 0, 43358.85, { weighting: 4, label: String(i) });
  }
  await page.evaluate(guide => {
    localStorage.setItem("binary-youtube-reader:v9:layers00001", JSON.stringify(guide));
  }, expandedGuide);
  await page.fill("#youtube-url", "layers00001");
  await page.click("#load-video");
  await page.waitForFunction(() => document.querySelector("#duration-time").textContent.includes("6.87e+10×"));
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const before = await placement();
    await page.keyboard.press("x");
    assert.equal(await page.textContent("#duration-time"), "12:02:38.85");
    assert.deepEqual(await placement(), before);
    await page.keyboard.press("x");
    assert.deepEqual(await placement(), before);
  }

  assert.deepEqual(failures, [],
    `The page rendered the Timeline without console or page errors: ${failures.join(" | ")}`);

  console.log("Timeline render smoke passed for dense and clipped wires, exact drag displacement, one Undo and all painted map layers.");
} finally {
  await close();
}
