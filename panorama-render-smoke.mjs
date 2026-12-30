// Browser proof for the Panorama states whose semantics and coupled selectors
// are intentionally renamed in 9.1. Arithmetic suites protect the state
// machine; this suite protects the final visual correspondence.
import assert from "node:assert/strict";
import { openApp, loadVideo } from "./browser-harness.mjs";
import { createGuide, createSectionFromTimes } from "./guide.js";

const { page, close, failures } = await openApp();

const phaseReport = async phase => {
  await page.$eval("#panorama", (source, value) => {
    if (!window.__panoramaPhaseProbe) {
      const root = source.cloneNode(true);
      root.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
      root.removeAttribute("id");
      root.style.position = "fixed";
      root.style.left = "-200vw";
      root.style.width = `${source.getBoundingClientRect().width}px`;
      document.body.appendChild(root);
      window.__panoramaPhaseProbe = root;
    }
    window.__panoramaPhaseProbe.dataset.phase = value;
  }, phase);
  await page.waitForTimeout(600);
  return page.evaluate(() => {
  const root = window.__panoramaPhaseProbe;
  const aura = getComputedStyle(root, "::before");
  const sides = [...root.querySelectorAll(".panorama-pane-side")].map(element => {
    const style = getComputedStyle(element);
    return {
      opacity: Number(style.opacity),
      transform: style.transform,
      visible: style.display !== "none" && style.visibility !== "hidden"
    };
  });
  return {
    phase: root.dataset.phase,
    auraOpacity: Number(aura.opacity),
    sides
  };
  });
};

const paneBoxes = () => page.locator("#panorama .panorama-pane-side").evaluateAll(elements =>
  elements.map(pane => {
    const { x, y, width, height } = pane.getBoundingClientRect();
    return [x, y, width, height];
  })
);

const spread = () => page.locator("#panorama .panorama-pane-side").evaluateAll(elements =>
  elements.map(pane => Number(pane.style.getPropertyValue("--panorama-spread")))
);

// Sample every paint up to the next settled media position. Frame count and
// scheduler cadence can vary. The geometry must agree on every single paint.
async function advanceTo(seconds) {
  const frames = await page.evaluate(async time => {
    const timeline = document.getElementById("timeline");
    const cursor = document.getElementById("cursor-marker");
    const span = document.getElementById("active-span-fill");
    const field = document.getElementById("panorama-window-fill");
    const players = Object.values(window.__players);
    const delta = time - players[0].currentTime;
    for (const player of players) player.currentTime += delta;
    const samples = [];
    const until = performance.now() + 3000;
    while (performance.now() < until) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const moving = cursor.getBoundingClientRect();
      const windowRect = field.getBoundingClientRect();
      const x = moving.x + moving.width / 2;
      const prediction = document.getElementById("preview-current-marker");
      const point = prediction.getBoundingClientRect();
      const sample = {
        leadError: prediction.hidden ? null : point.left + point.width / 2 - windowRect.right,
        spanError: Math.abs(x - span.getBoundingClientRect().right),
        windowOffset: field.hidden ? null : windowRect.x - x,
        cursorError: Math.abs(x - timeline.getBoundingClientRect().left - timeline.clientWidth * time / 100),
        duration: getComputedStyle(cursor).transitionDuration,
        animating: cursor.getAnimations().length > 0,
        settled: Math.abs(parseFloat(cursor.style.left) - time) < 1e-6
      };
      samples.push(sample);
      if (sample.settled && !sample.animating) break;
    }
    return samples;
  }, seconds);
  assert.equal(frames.at(-1).settled, true);
  assert.ok(frames.every(frame => frame.spanError < 0.05),
    "Cursor and the live end of Active Span coincide throughout the motion.");
  return frames;
}

try {
  await loadVideo(page);
  await page.waitForTimeout(180);

  const initial = await page.evaluate(() => {
    const root = document.getElementById("panorama");
    const fill = document.querySelector(".panorama-window-fill");
    const fillStyle = getComputedStyle(fill);
    const fillRect = fill.getBoundingClientRect();
    return {
      phase: root.dataset.phase,
      windowPresent: Boolean(fill),
      windowPosition: fillStyle.position,
      windowPainted: fillStyle.backgroundImage !== "none"
        || fillStyle.backgroundColor !== "rgba(0, 0, 0, 0)",
      windowWidth: fillRect.width
    };
  });

  assert.equal(initial.windowPresent, true, "The Panorama Window layer exists.");
  assert.equal(initial.windowPosition, "absolute",
    "The Panorama Window is projected as an absolute Timeline layer.");
  assert.equal(initial.windowPainted, true,
    "The Panorama Window has a visible paint channel.");
  const unfolding = await phaseReport("unfolding");
  const partial = await phaseReport("partially-frozen");
  const frozen = await phaseReport("frozen");
  assert.ok(unfolding.auraOpacity > frozen.auraOpacity,
    "Stretching has a stronger visual aura than the stable Panorama.");
  assert.ok(partial.auraOpacity > frozen.auraOpacity,
    "A partially frozen Panorama remains visibly in transition.");
  assert.ok(frozen.sides.every(side => side.visible && side.opacity > 0),
    "Both stable side panes remain visible.");

  await page.evaluate(() => window.__panoramaPhaseProbe.remove());
  // The visible Step Frame is also a pair of keyboard controls. A press
  // belongs to the focused surface, even as the Frame changes underneath.
  const lead = page.locator("#lead-player-surface");
  const current = () => page.textContent("#current-marker");
  const prediction = page.locator("#preview-current-marker");
  const predictedPosition = () => prediction.evaluate(node => node.hidden ? null : parseFloat(node.style.left));
  await lead.focus();
  assert.equal(await predictedPosition(), 10, "Keyboard focus locates the pictured Step on the map.");
  await page.keyboard.down("Shift");
  assert.equal(await predictedPosition(), 10, "Shift cannot replace the pictured Step with a Pin.");
  await page.keyboard.up("Shift");
  await page.keyboard.press("Space");
  assert.equal(await current(), "0:10");
  assert.equal(await predictedPosition(), 20, "Release locates the next Step under keyboard focus.");
  await page.keyboard.press("z");
  assert.equal(await current(), "0:00");
  // Keep both taps inside a single browser task. A slow test runner can
  // otherwise put a genuine settlement interval between the keystrokes.
  const taps = await lead.evaluate(control => {
    const marker = document.getElementById("preview-current-marker");
    const positions = [];
    for (const key of [" ", "Enter"]) {
      for (const type of ["keydown", "keyup"]) {
        control.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }));
        positions.push(marker.hidden ? null : parseFloat(marker.style.left));
      }
    }
    return positions;
  });
  assert.deepEqual(taps, [null, 20, null, 30], "A held Step owns the map. Each release predicts the next.");
  assert.equal(await current(), "0:20");
  await page.keyboard.press("z");
  assert.equal(await current(), "0:00");

  // A click and a keystroke give the next Space to different owners.
  await lead.click();
  assert.equal(await current(), "0:10");
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
  await page.keyboard.press("Space");
  await page.waitForFunction(() => window.__players.player.state === 1);
  assert.equal(await current(), "0:10", "A pointer Step followed by Space observes the new Current.");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => window.__players.player.state === 2);
  await page.keyboard.press("z");
  assert.equal(await current(), "0:00");

  assert.equal(await page.getAttribute("#operator-toggle", "aria-expanded"), "true");
  await page.focus("#refine-forward");
  assert.equal(await predictedPosition(), 50);
  await page.keyboard.press("Space");
  assert.equal(await predictedPosition(), 75, "Refine still names the next decision after keyboard activation.");
  await page.keyboard.press("i");
  assert.equal(await lead.getAttribute("aria-disabled"), "true");
  await lead.hover();
  assert.equal(await predictedPosition(), null, "An informative Refine Frame offers no Step.");
  await page.mouse.move(2, 2);
  // Physical D then A overlap on a layout with different printed letters.
  // One reversal can change the operator without moving Current at all.
  await page.evaluate(() => {
    for (const type of ["keydown", "keyup"]) {
      for (const [code, key] of [["KeyD", "s"], ["KeyA", "q"]]) {
        document.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true }));
      }
    }
  });
  await page.waitForTimeout(320);
  assert.equal(await current(), "0:50");
  assert.equal(await page.textContent("#return-meta"), "Step Reversal");
  assert.equal(await lead.getAttribute("aria-disabled"), "false");
  await page.keyboard.press("z");
  assert.equal(await current(), "0:50");
  assert.equal(await lead.getAttribute("aria-disabled"), "true",
    "Undo immediately restores the Refine Frame at the same Current.");
  const resting = await paneBoxes();
  await page.click("#center-transport-surface");
  await page.waitForFunction(() =>
    [...document.querySelectorAll("#panorama .panorama-pane-side")].every(pane =>
      Number(pane.style.getPropertyValue("--panorama-spread")) > 0.02
    )
  );
  assert.deepEqual(await paneBoxes(), resting,
    "The stretch changes time and the seams, never the hit targets.");
  assert.equal(
    await page.$eval("#panorama", element => element.classList.contains("is-cycling")),
    true,
    "Panorama playback stretches the Cycle without replacing the Panorama."
  );
  const moving = await advanceTo(50.25);
  assert.ok(moving.every(frame => !frame.animating && frame.duration === "0s"));
  assert.ok(moving.at(-1).cursorError < 0.5, "The Cursor has no extra travel after the observation.");
  await page.click("#panorama-both-toggle");
  await page.waitForTimeout(80);
  assert.equal(
    await page.$eval("#panorama", element => element.classList.contains("is-cycling")),
    false,
    "Freeze removes cycling while preserving the projected Panorama."
  );
  assert.ok(
    await page.$eval(".panorama-window-fill", element => element.getBoundingClientRect().width) > 0,
    "A frozen two-sided Panorama projects a positive Window."
  );

  assert.deepEqual(await paneBoxes(), resting);
  const frozenSpread = await spread();
  await lead.hover();
  const held = await advanceTo(50.5);
  assert.ok(held.every(frame => frame.leadError !== null && Math.abs(frame.leadError) < 0.05),
    "A moving Step preview stays on the pictured edge of the Window.");
  assert.ok(held.every(frame => frame.windowOffset !== null
    && Math.abs(frame.windowOffset - held[0].windowOffset) < 0.05),
  "The frozen Panorama Window translates with the same clock as Cursor.");
  assert.deepEqual(await spread(), frozenSpread);

  // Move the reported clocks a little on each paint. Every new reading
  // must reach Cursor, Active Span, the two brackets and the side preview
  // together, including when the player is quieter than the display.
  const flight = await page.evaluate(async () => {
    const get = id => document.getElementById(id);
    const box = id => get(id).getBoundingClientRect();
    const map = box("timeline");
    const players = Object.values(window.__players);
    const delta = .02;
    const samples = [];
    for (let i = 0; i < 10; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const center = window.__players.player.currentTime;
      const cursor = box("cursor-marker");
      const x = cursor.x + cursor.width / 2;
      const preview = box("preview-current-marker");
      const end = box("panorama-window-fill").right;
      samples.push([
        Math.abs(x - map.left - map.width * center / 100),
        Math.abs(box("active-span-fill").right - x),
        Math.abs(preview.left + preview.width / 2 - end),
        Math.abs(end - map.left - map.width * window.__players["player-lead"].currentTime / 100)
      ]);
      if (i < 7) for (const p of players) p.currentTime += delta;
    }
    return samples;
  });
  assert.ok(flight.flat().every(error => error < .05), JSON.stringify(flight));
  // Keep the same live pass, but change which picture the reader asks
  // about. No paint should suggest an intermediate Step is available.
  const changes = await page.evaluate(() => {
    const marker = document.getElementById("preview-current-marker");
    const field = document.getElementById("panorama-window-fill");
    const fill = document.getElementById("action-preview-fill");
    const samples = ["tail", "lead"].map(side => {
      document.getElementById(side + "-player-surface").focus();
      const rect = marker.getBoundingClientRect();
      const edge = field.getBoundingClientRect()[side === "tail" ? "left" : "right"];
      return {
        error: Math.abs(rect.left + rect.width / 2 - edge),
        sweeping: marker.getAnimations().length + fill.getAnimations().length
      };
    });
    document.activeElement?.blur();
    return samples;
  });
  assert.ok(changes.every(row => row.error < 0.05 && !row.sweeping));
  // A temporary loss of the explicit source must inhibit Retain, even
  // with an available Active Span and an already open form.
  await page.locator("#guide-sections-panel summary").first().click();
  assert.ok(await page.isVisible("#section-shortcut"));
  await page.selectOption("#section-source", "panorama-span");
  assert.ok(!await page.isVisible("#section-shortcut"),
    "Shift+T would keep the Active Span, not the selected Window.");
  const leadState = state => page.evaluate(value => {
    const lead = window.__players["player-lead"];
    lead.state = value;
    lead.emitState(value);
  }, state);
  await lead.hover();
  assert.ok(await predictedPosition() > 50.5);
  await leadState(3);
  await page.waitForFunction(() => document.getElementById("save-section").disabled);
  assert.ok(await page.isDisabled("#retain-panorama-window"));
  assert.equal(await page.textContent("#panorama-span-label"), "Window unavailable");
  assert.equal(await predictedPosition(), null, "A buffering picture has no Step destination.");
  assert.equal(await page.inputValue("#section-source"), "panorama-span");
  assert.equal(await page.locator("#panorama-window-fill").isVisible(), false);
  await leadState(1);
  await page.waitForFunction(() => !document.getElementById("save-section").disabled);
  assert.ok(await page.isEnabled("#retain-panorama-window"));
  assert.match(await page.textContent("#panorama-span-label"), /–/);
  assert.equal(await page.inputValue("#section-source"), "panorama-span");
  assert.equal(await page.locator("#panorama-window-fill").isVisible(), true);
  await page.locator("#guide-sections-panel summary").first().click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await advanceTo(50.75);
  assert.ok(still.every(frame => !frame.animating && frame.duration === "0s"));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const jump = await advanceTo(73);
  assert.ok(jump.every(frame => !frame.animating),
    "A jump must never sweep through unvisited positions.");
  assert.ok(jump.at(-1).cursorError < 0.5);

  // Equal offsets in Source Time can have very different lengths on the
  // Timeline. Preserve both pictures through Relax, Restore and Stretch.
  const guide = createGuide("warpview001");
  createSectionFromTimes(guide, 0, 25, { label: "Opening", weighting: 4 });
  await page.evaluate(g => {
    localStorage.setItem("binary-youtube-reader:v9:warpview001", JSON.stringify(g));
  }, guide);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.fill("#youtube-url", "https://youtu.be/warpview001?t=24");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.getElementById("duration-time").textContent.includes("1.75×"));
  await page.click("#center-transport-surface");
  await page.waitForFunction(() =>
    document.getElementById("panorama-transport-state").textContent.startsWith("Cycling"));
  await page.evaluate(() => {
    const players = window.__players;
    players.player.currentTime = 25;
    players["player-tail"].currentTime = 22.5;
    players["player-lead"].currentTime = 27.5;
    document.getElementById("panorama-both-toggle").click();
    document.activeElement?.blur();
  });
  async function checkWindow(ratio, frozen) {
    const result = await page.evaluate(() => {
      const field = document.getElementById("panorama-window-fill");
      const span = field.getBoundingClientRect();
      const cursor = document.getElementById("cursor-marker").getBoundingClientRect();
      const x = cursor.left + cursor.width / 2;
      return {
        labels: ["tail", "center", "lead"].map(role => document.getElementById(role + "-meta").textContent),
        extent: document.getElementById("panorama-span-label").textContent,
        held: field.dataset.frozen === "true",
        retain: !document.querySelector('#section-source [value="panorama-span"]').disabled,
        left: x - span.left, right: span.right - x
      };
    });
    assert.deepEqual(result.labels, ["0:22.50", "0:25.00", "0:27.50"]);
    assert.equal(result.extent, "0:22.50–0:27.50");
    assert.equal(result.held, frozen);
    assert.equal(result.retain, frozen);
    assert.ok(result.right > 0 && Math.abs(result.left - result.right * ratio) < 0.1,
      "The Panorama Window projects both offsets through the same map as Cursor.");
  }
  const tail = page.locator("#tail-player-surface");
  const previewEdge = async side => {
    const point = await prediction.boundingBox();
    const window = await page.locator("#panorama-window-fill").boundingBox();
    const edge = side === tail ? window.x : window.x + window.width;
    assert.ok(point && Math.abs(point.x + point.width / 2 - edge) < 0.1,
      "The Step preview meets the corresponding bracket, including under asymmetric Weight.");
  };
  await checkWindow(4, true);
  await tail.hover();
  await previewEdge(tail);
  await lead.hover();
  await previewEdge(lead);
  await page.keyboard.press("x");
  await checkWindow(1, true);
  await previewEdge(lead);
  await page.keyboard.press("x");
  await checkWindow(4, true);
  const capture = page.getByRole("button", { name: "Retain Section · Panorama Window" });
  const controls = () => page.locator(".center-panorama-controls > button").evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()));
  const before = await controls();
  const players = () => page.evaluate(() => Object.values(window.__players)
    .map(player => [player.state, player.rate, player.commands.length]));
  const running = await players();
  await capture.focus();
  await page.keyboard.press("Space");
  await checkWindow(4, true);
  assert.deepEqual(await players(), running, "Retain from the readout leaves every player untouched.");
  const retained = await (await page.waitForFunction(() => {
    const guide = JSON.parse(localStorage.getItem("binary-youtube-reader:v9:warpview001"));
    return guide?.sections.length === 2 && guide;
  })).jsonValue();
  const saved = retained.sections.find(section => section.provenance === "panorama-span");
  const address = id => retained.pins.find(pin => pin.id === id).t;
  assert.deepEqual([address(saved.startPinId), address(saved.endPinId)], [22.5, 27.5]);
  await capture.click();
  assert.match(await page.textContent("#status"), /already exists.*selected/);
  assert.deepEqual(await controls(), before);
  await page.click("#panorama-both-toggle");
  await checkWindow(4, false);
  assert.deepEqual(await controls(), before);
  await page.click("#tail-collapse");
  await page.waitForFunction(() => document.getElementById("panorama-window-fill").hidden);

  assert.deepEqual(failures, [],
    `The Panorama rendered without console or page errors: ${failures.join(" | ")}`);

  console.log("Panorama render smoke passed: stable, partial, and stretching phases remain visually distinct; Freeze/Stretch toggles cycling; and the frozen Panorama Window remains positioned and painted.");
} finally {
  await close();
}
