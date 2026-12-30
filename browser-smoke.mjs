// What only a browser can answer.
//
// The DOM-free harness returns fixed geometry and knows nothing of stylesheets,
// so it cannot see whether a control is where it is drawn, whether one element
// covers another, whether focus survives a rebuild, or which handler a key
// actually reaches. Those are not gaps in coverage; they are outside what that
// harness can represent at all. This suite runs the rendered page, with
// only the media adapter substituted.
//
// It stays small on purpose. Anything provable without a browser belongs in the
// suites that do not need one.
import assert from "node:assert/strict";
import { openApp, loadVideo, boxOf, mediaClockTo, mediaIsPlaying } from "./browser-harness.mjs";

const { page, close, failures } = await openApp();

const text = selector => page.textContent(selector);
const settle = (ms = 200) => page.waitForTimeout(ms);
const focusById = id => page.evaluate(target => {
  document.getElementById(target)?.focus();
}, id);
const activeId = () => page.evaluate(() => document.activeElement?.id || "");

try {
  assert.ok(await page.isVisible(".reader-start"));
  assert.ok(await page.isHidden("#timeline-panel"));
  assert.ok(await page.$eval(".reader-start img", img => img.complete && img.naturalWidth > 0));
  // The wide default offers Guide at the side. Narrowing the reader
  // must not turn that offer into a modal which steals an unfinished URL.
  await page.fill("#youtube-url", "bad");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector("#guide-panel").role === "dialog");
  assert.ok(await page.isHidden("#guide-scrim"));
  assert.equal(await activeId(), "youtube-url");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForFunction(() => document.querySelector("#guide-toggle").getAttribute("aria-expanded") === "true");
  assert.equal(await activeId(), "youtube-url");
  await page.keyboard.press("Enter");
  assert.equal(await activeId(), "youtube-url", "Keep the caret where the invalid link can be corrected.");
  await loadVideo(page);

  // ============================================================================
  // 1. The page loads and runs without error
  // ============================================================================
  assert.match(await text("#status"), /Loaded/,
    "The application initialises against a real document.");
  assert.equal(await text("#duration-time"), "1:40");

  assert.ok(await page.isHidden(".reader-start"));

  // Duration can arrive before the side players are cued. Disabled Play
  // is correctly skipped by Tab, so test the loaded order once it is ready.
  await page.waitForSelector("#center-transport-surface:enabled");

  // Give the blank media adapter one native control. Tab reaches the
  // audible player, skips the muted projections and returns to the reader.
  await page.evaluate(() => {
    const doc = window.__players.player.getIframe().contentDocument;
    doc.body.append(doc.createElement("button"));
  });
  await focusById("panorama-toggle");
  await page.keyboard.press("Tab");
  // Firefox first focuses the browsing context itself. Only that extra
  // stop inside Center is allowed before its native control.
  if (page.context().browser().browserType().name() === "firefox" && await page.evaluate(() => {
    const frame = window.__players.player.getIframe();
    return document.activeElement === frame
      && frame.contentDocument.activeElement === frame.contentDocument.body;
  })) await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() =>
    document.activeElement === window.__players.player.getIframe()
    && document.activeElement.contentDocument.activeElement.tagName === "BUTTON"
  ));
  await page.keyboard.press("Tab");
  assert.equal(await activeId(), "center-transport-surface");
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".panorama-pane-side iframe")]
    .map(frame => [frame.tabIndex, frame.getAttribute("aria-hidden")])),
  [[-1, "true"], [-1, "true"]]);
  await page.click("#panorama-toggle");
  await settle();
  const statusBox = await boxOf(page, "#status");
  assert.ok(statusBox.y + statusBox.height <= (await boxOf(page, "#timeline-panel")).y,
    "In Center only, the player and Timeline have independent space.");
  await page.click("#panorama-toggle");
  await settle();

  // The operator grammar is physical, not merely a DOM naming convention.
  // Measure the rendered square and every row/column before any journey uses
  // the matrix indirectly through keyboard routes.
  assert.equal(await page.getAttribute("#operator-toggle", "aria-expanded"), "true",
    "A fresh source opens Operators beside the pictures.");
  assert.equal(await page.getAttribute("#guide-toggle", "aria-expanded"), "false");
  await settle(180);
  const matrix = await page.evaluate(() => {
    const ids = [
      ["refine-backward", "reopen", "refine-forward"],
      ["step-backward", "switch-end", "step-forward"],
      ["release", "retain", "focus-toggle"]
    ];
    const deck = document.querySelector(".navigation-deck").getBoundingClientRect();
    const cells = ids.map(row => row.map(id => {
      const rect = document.getElementById(id).getBoundingClientRect();
      return {
        id,
        left: rect.left,
        top: rect.top,
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        width: rect.width,
        height: rect.height
      };
    }));
    return {
      deck: { width: deck.width, height: deck.height },
      childCount: document.querySelector(".navigation-deck").children.length,
      cells
    };
  });
  assert.ok(Math.abs(matrix.deck.width - matrix.deck.height) <= 1,
    `The rendered operator matrix is square (${matrix.deck.width}×${matrix.deck.height}).`);
  assert.equal(matrix.childCount, 9, "The matrix has no auto-placed tenth cell.");
  const flatCells = matrix.cells.flat();
  const groupByPixel = key => flatCells.reduce((groups, cell) => {
    const coordinate = Math.round(cell[key]);
    groups.set(coordinate, [...(groups.get(coordinate) || []), cell]);
    return groups;
  }, new Map());
  const rows = groupByPixel("top");
  const columns = groupByPixel("left");
  assert.equal(rows.size, 3, "The matrix has exactly three rendered row tops.");
  assert.equal(columns.size, 3, "The matrix has exactly three rendered column lefts.");
  assert.ok([...rows.values()].every(row => row.length === 3));
  assert.ok([...columns.values()].every(column => column.length === 3));
  assert.ok(Math.max(...flatCells.map(cell => cell.width))
    - Math.min(...flatCells.map(cell => cell.width)) <= 1,
  "Every matrix cell has the same rendered width.");
  assert.ok(Math.max(...flatCells.map(cell => cell.height))
    - Math.min(...flatCells.map(cell => cell.height)) <= 1,
  "Every matrix cell has the same rendered height.");
  for (let row = 0; row < 3; row += 1) {
    assert.ok(matrix.cells[row][0].x < matrix.cells[row][1].x
      && matrix.cells[row][1].x < matrix.cells[row][2].x,
    `Matrix row ${row + 1} follows QWE / ASD / RTF physical order.`);
  }
  for (let column = 0; column < 3; column += 1) {
    assert.ok(matrix.cells[0][column].y < matrix.cells[1][column].y
      && matrix.cells[1][column].y < matrix.cells[2][column].y,
    `Matrix column ${column + 1} follows QAR / WST / EDF physical order.`);
  }
  assert.equal(matrix.cells[2][1].id, "retain",
    "Retain physically occupies row 3, column 2.");
  assert.equal(await text("#retain-label"), "Retain Pin");
  assert.equal(await text("#retain-meta"), "0:00\nCurrent");
  assert.match(await page.getAttribute("#retain", "aria-label"), /Current 0:00 → Pin$/);
  assert.equal(await page.$eval("#retain", element => element.disabled), false,
    "Plain Retain is available without an Active Span.");
  await page.hover("#retain");
  await settle(80);
  const pinRetainPreview = await page.evaluate(() => ({
    pointHidden: document.getElementById("preview-current-marker").hidden,
    pointLeft: document.getElementById("preview-current-marker").style.left,
    currentLeft: document.getElementById("current-marker").style.left,
    intervalHidden: document.getElementById("action-preview-fill").hidden
  }));
  assert.deepEqual(pinRetainPreview, {
    pointHidden: false,
    pointLeft: pinRetainPreview.currentLeft,
    currentLeft: pinRetainPreview.currentLeft,
    intervalHidden: true
  }, "Plain Retain previews Current as a point, never the Active Span.");
  await page.mouse.move(0, 0);

  await page.click("#shift-layer-toggle");
  await settle(120);
  assert.equal(await text("#refine-backward-label"), "Local Refine Backward");
  assert.equal(await text("#refine-forward-label"), "Local Refine Forward");
  assert.equal(await text("#step-backward-label"), "Previous Pin");
  assert.equal(await text("#step-forward-label"), "Next Pin");
  assert.equal(await text("#retain-label"), "Retain Section");
  assert.equal(await text("#retain-meta"), "No Active Span");
  const keycaps = () => page.$$eval(".navigation-deck kbd", keys => keys.map(key => key.textContent));
  assert.deepEqual(await keycaps(), ["⇧Q", "W", "⇧E", "⇧A", "S", "⇧D", "R", "⇧T", "F"]);
  assert.match(await text("#matrix-hint"), /Hold Shift for keys/);
  assert.equal(await page.$eval("#retain", element => element.disabled), true,
    "Shifted Retain refuses a missing Active Span.");
  const shiftedMatrix = await page.evaluate(() => {
    const deck = document.querySelector(".navigation-deck").getBoundingClientRect();
    const cells = [...document.querySelector(".navigation-deck").children].map(element => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
    return { width: deck.width, height: deck.height, cells };
  });
  assert.ok(Math.abs(shiftedMatrix.width - matrix.deck.width) <= 1
    && Math.abs(shiftedMatrix.height - matrix.deck.height) <= 1,
  "Shifted operator labels preserve the square matrix dimensions.");
  assert.ok(shiftedMatrix.cells.every((cell, index) =>
    Math.abs(cell.width - flatCells[index].width) <= 1
      && Math.abs(cell.height - flatCells[index].height) <= 1
  ), "Shifted labels do not resize a matrix cell.");
  await page.click("#shift-layer-toggle");
  assert.deepEqual(await keycaps(), ["Q", "W", "E", "A", "S", "D", "R", "T", "F"]);
  await settle(80);
  await page.click("#guide-toggle");
  await settle(180);

  const centerAccess = () => page.evaluate(() => {
    const player = document.querySelector(".center-player-wrap iframe");
    const rect = player.getBoundingClientRect();
    const button = document.getElementById("center-transport-surface");
    const control = button.getBoundingClientRect();
    const at = (x, y) => document.elementFromPoint(rect.left + rect.width * x, rect.top + rect.height * y);
    return {
      play: button.contains(at(.5, .5)),
      native: at(.5, .5) === player,
      bar: [.08, .5, .92].every(x => at(x, .92) === player),
      centered: Math.abs(control.left + control.width / 2 - rect.left - rect.width / 2) < 1
        && Math.abs(control.top + control.height / 2 - rect.top - rect.height / 2) < 1
    };
  });
  const idleAccess = await centerAccess();
  assert.deepEqual(idleAccess, { play: true, native: false, bar: true, centered: true });
  await page.click("#center-transport-surface");
  await settle();
  assert.ok(await mediaIsPlaying(page));
  assert.deepEqual(await centerAccess(), { play: false, native: true, bar: true, centered: false });
  await page.keyboard.press("Space");
  await settle();
  assert.equal(await mediaIsPlaying(page), false);
  assert.deepEqual(await centerAccess(), idleAccess);

  // ============================================================================
  // 2. A press lands on the Address drawn under it
  // ============================================================================
  // Hit-testing converts a pointer position through the element's own rect.
  // The harness returns `{ left: 0, width: clientWidth }`, which makes that
  // conversion trivially correct by construction; only a real layout can show
  // that the map addresses what is under the finger.
  const timeline = await boxOf(page, "#timeline");
  const pressAt = async fraction => {
    await page.mouse.click(
      timeline.x + timeline.width * fraction,
      timeline.y + timeline.height * 0.3
    );
    await settle(120);
    return page.evaluate(() => document.getElementById("pin-current-position").textContent);
  };
  const quarter = await pressAt(0.25);
  const threeQuarters = await pressAt(0.75);
  const seconds = label => {
    const [, minutes, rest] = label.match(/(\d+):(\d+(?:\.\d+)?)/);
    return Number(minutes) * 60 + Number(rest);
  };
  assert.ok(Math.abs(seconds(quarter) - 25) < 3,
    `A press at one quarter of the drawn map lands near 0:25 (got ${quarter}).`);
  assert.ok(Math.abs(seconds(threeQuarters) - 75) < 3,
    `and at three quarters near 1:15 (got ${threeQuarters}).`);

  await page.click("#operator-toggle");
  await settle(120);
  assert.equal(await text("#retain-label"), "Retain Pin",
    "An Active Span never changes the plain Retain grammar.");
  await page.click("#shift-layer-toggle");
  await settle(80);
  assert.equal(await text("#retain-label"), "Retain Section");
  assert.match(await text("#retain-meta"), /^0:\d\d.*–\n1:\d\d/);
  assert.match(await page.getAttribute("#retain", "aria-label"), /→ Section$/);
  assert.equal(await page.$eval("#retain", element => element.disabled), false,
    "Shifted Retain becomes available for a positive Active Span.");
  await page.hover("#retain");
  await settle(80);
  assert.equal(await page.$eval("#action-preview-fill", element => element.hidden), false,
    "Shifted Retain previews the Active Span extent.");
  await page.mouse.move(0, 0);
  await page.click("#shift-layer-toggle");
  await page.click("#guide-toggle");
  await settle(120);

  // ============================================================================
  // 3. A focused control owns Space
  // ============================================================================
  // Space is the reader's observation command, captured before a stale focus
  // could consume it -- which also took the key from the control the user had
  // deliberately focused. Pressing Space on a focused button started playback
  // while the button did nothing.
  await focusById("guide-toggle");
  assert.equal(await activeId(), "guide-toggle");
  const transportBefore = await text("#panorama-transport-state");
  const expandedBefore = await page.getAttribute("#guide-toggle", "aria-expanded");
  await page.keyboard.press("Space");
  await settle();
  assert.notEqual(
    await page.getAttribute("#guide-toggle", "aria-expanded"),
    expandedBefore,
    "Space activates the control that holds focus."
  );
  assert.equal(await text("#panorama-transport-state"), transportBefore,
    "and does not also start observation behind it.");

  // With focus on the reader background, Space is the reader's again.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Space");
  await settle(300);
  assert.notEqual(await text("#panorama-transport-state"), transportBefore,
    "With nothing focused, Space observes.");
  await page.keyboard.press("Space");
  await settle(300);

  // ============================================================================
  // 4. Nothing visible is covered by something else
  // ============================================================================
  // A control drawn in one place and pressed in another is invisible to every
  // suite without a layout engine. Controls inside a collapsed disclosure are
  // excluded: being unreachable is what collapsed means.
  const obstructed = await page.evaluate(() => {
    const found = [];
    const candidates = document.querySelectorAll(
      "button:not([disabled]), input:not([disabled]), select:not([disabled])"
    );
    for (const element of candidates) {
      if (element.closest("details:not([open])")) continue;
      if (element.closest("[inert]") || element.closest("[hidden]")) continue;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.opacity === "0") continue;
      if (element.offsetParent === null) continue;
      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );
      if (!hit) { found.push([element.id || element.className, "nothing"]); continue; }
      if (element === hit || element.contains(hit) || hit.contains(element)) continue;
      found.push([element.id || element.className, hit.id || hit.className || hit.tagName]);
    }
    return found;
  });
  assert.deepEqual(obstructed, [],
    "Every reachable control receives a press at its own centre.");

  // ============================================================================
  // 5. The instrument does not scroll sideways, at any width
  // ============================================================================
  for (const width of [1440, 1100, 1000, 820, 600, 380]) {
    await page.setViewportSize({ width, height: 900 });
    await settle(160);
    const overflow = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth
    }));
    assert.ok(overflow.scroll <= overflow.client + 1,
      `At ${width}px the page must not scroll horizontally (${overflow.scroll} > ${overflow.client}).`);

    const headerOverlaps = await page.evaluate(() => {
      const controls = ["youtube-url", "load-video", "guide-toggle", "operator-toggle"]
        .map(id => document.getElementById(id))
        .filter(element => element && getComputedStyle(element).display !== "none")
        .map(element => ({ id: element.id, rect: element.getBoundingClientRect() }));
      const overlaps = [];
      for (let first = 0; first < controls.length; first += 1) {
        for (let second = first + 1; second < controls.length; second += 1) {
          const a = controls[first];
          const b = controls[second];
          const horizontal = Math.min(a.rect.right, b.rect.right)
            - Math.max(a.rect.left, b.rect.left);
          const vertical = Math.min(a.rect.bottom, b.rect.bottom)
            - Math.max(a.rect.top, b.rect.top);
          if (horizontal > 0.5 && vertical > 0.5) overlaps.push([a.id, b.id]);
        }
      }
      return overlaps;
    });
    assert.deepEqual(headerOverlaps, [],
      `At ${width}px every source and workspace action must keep its own hit region.`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await settle(160);

  // ============================================================================
  // 6. A breakpoint does not decide whether a panel is open
  // ============================================================================
  // Presentation follows width. Intent does not: rotating a device or resizing
  // a window must not open or close the Guide on the reader's behalf.
  // The state that matters is the deliberate one. A Guide left open returns
  // open because wide happens to default open, which proves nothing; a Guide
  // deliberately closed must still be closed after a round trip.
  const guideOpen = () => page.getAttribute("#guide-toggle", "aria-expanded");
  const setGuide = async open => {
    if ((await guideOpen()) !== String(open)) {
      await page.click("#guide-toggle");
      await settle(150);
    }
  };
  const roundTrip = async () => {
    await page.setViewportSize({ width: 600, height: 900 });
    await settle(200);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await settle(200);
  };

  await setGuide(false);
  assert.equal(await guideOpen(), "false");
  await roundTrip();
  assert.equal(await guideOpen(), "false",
    "A Guide deliberately closed stays closed across a breakpoint round trip.");

  // Operators remain usable when the rail rejoins the page. Its open
  // state never implies an open Guide. In compact form O reveals the deck.
  await page.click("#operator-toggle");
  await page.setViewportSize({ width: 600, height: 900 });
  await settle();
  assert.equal(await guideOpen(), "false");
  assert.ok(await page.isHidden("#guide-scrim"));
  await page.keyboard.press("o");
  const deck = await boxOf(page, ".navigation-deck");
  assert.ok(deck.y > 0 && deck.y + deck.height <= 900);
  await page.keyboard.press("i");
  assert.equal(await guideOpen(), "true");
  assert.equal(await page.getAttribute("#guide-panel", "role"), "dialog");
  assert.equal(await activeId(), "guide-close");
  const beforeModal = await text("#pin-current-position");
  await page.keyboard.press("Tab");
  await page.keyboard.press("End");
  assert.equal(await activeId(), "guide-tab-chapters");
  await page.keyboard.press("ArrowRight");
  assert.equal(await activeId(), "guide-tab-sections");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "SUMMARY");
  await focusById("extend-span-toggle");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await page.evaluate(() =>
    document.activeElement.closest("#guide-panel") !== null
    && document.activeElement.id !== "extend-span-toggle"
  ), "Backwards Tab reaches the last visible Guide control.");
  await page.keyboard.press("Tab");
  assert.equal(await activeId(), "extend-span-toggle");
  await page.keyboard.press("d");
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, -100);
  await page.keyboard.up("Shift");
  await settle();
  assert.equal(await text("#pin-current-position"), beforeModal,
    "The modal Guide leaves no off-map wheel route to Current.");
  await page.keyboard.press("i");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await setGuide(true);
  await roundTrip();
  assert.equal(await guideOpen(), "true",
    "and one deliberately open stays open.");

  // ============================================================================
  // 7. Dense structure does not move the rest of the page
  // ============================================================================
  // Overlap creates lanes. An unbounded band grew the Timeline by a lane each
  // time, so building structure displaced everything below it.
  const timelineHeight = () => page.$eval("#timeline", element =>
    element.getBoundingClientRect().height);
  const sparse = await timelineHeight();
  for (let index = 0; index < 10; index += 1) {
    const box = await boxOf(page, "#timeline");
    await page.mouse.click(box.x + box.width * (0.10 + index * 0.01), box.y + box.height * 0.3);
    await page.mouse.click(box.x + box.width * (0.80 - index * 0.01), box.y + box.height * 0.3);
    await page.evaluate(() => document.getElementById("section-retain-form")
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    // Release lives in the operator matrix, which is genuinely not displayed
    // while the rail shows Guide. It is invoked directly rather than by opening
    // a panel this block is not about.
    await page.evaluate(() => document.getElementById("release").click());
    await settle(60);
  }
  assert.ok(Number(await text("#sections-list-count")) >= 10);
  const dense = await timelineHeight();
  assert.ok(dense - sparse < 200,
    `Ten overlapping Sections must not push the workspace down a screen (grew ${Math.round(dense - sparse)}px).`);

  // ============================================================================
  // 8. Guide editing keeps the control the reader is holding
  // ============================================================================
  // Guide rendering replaces whole lists. An increment control that repeats
  // while held is detached by the first rebuild, which ends the hold and drops
  // keyboard position -- a defect that requires a real focus model to observe.
  await setGuide(true);
  await page.click("#guide-tab-sections");
  await settle(120);
  const guideRows = page.locator("#sections-list [data-section-go]");
  const firstRow = await guideRows.first().elementHandle();
  const firstWire = await page.locator("#section-lane [data-section-go]").first().elementHandle();
  for (const row of [guideRows.last(), guideRows.first()]) {
    await row.focus();
    await page.keyboard.press("Enter");
    await settle(80);
    assert.ok(await row.evaluate(button => {
      const item = button.closest(".guide-item").getBoundingClientRect();
      const list = button.closest(".guide-tab-panel").getBoundingClientRect();
      return document.activeElement === button && item.top >= list.top && item.bottom <= list.bottom;
    }), "Activating a Guide row keeps the editor in view and keyboard focus off its Timeline wire.");
  }
  for (const node of [firstRow, firstWire]) {
    assert.equal(await node.evaluate(held => held.isConnected), true,
      "Changing the acquired Section leaves the map and Guide controls in place.");
  }
  await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => Boolean(document.activeElement.closest("#sections-list"))));
  const wire = page.locator("#section-lane [data-section-go]").first();
  await wire.focus();
  await page.keyboard.press("Enter");
  assert.ok(await wire.evaluate(button => document.activeElement === button),
    "A Timeline activation likewise keeps focus on the wire.");
  await guideRows.first().click();
  await settle(200);
  const nudgeButton = await page.$("#sections-list [data-nudge-target]");
  if (nudgeButton) {
    await nudgeButton.focus();
    const heldId = await page.evaluate(() => {
      const element = document.activeElement;
      return element?.dataset?.nudgeTarget
        ? `${element.dataset.nudgeTarget}:${element.dataset.nudgeDirection || ""}`
        : null;
    });
    assert.ok(heldId, "An increment control can hold focus.");
    await page.keyboard.press("Enter");
    await settle(250);
    const stillHeld = await page.evaluate(() => {
      const element = document.activeElement;
      return element?.dataset?.nudgeTarget
        ? `${element.dataset.nudgeTarget}:${element.dataset.nudgeDirection || ""}`
        : null;
    });
    assert.equal(stillHeld, heldId,
      "and it still holds focus after the edit rebuilds the Guide.");
  }

  // ============================================================================
  // 9. A side panel does not keep the map's keyboard
  // ============================================================================
  // Whether a key belongs to the map was decided by the focused element's tag,
  // and INPUT, SELECT and TEXTAREA all counted. So a checkbox — which cannot
  // receive a character — swallowed every operator, and a <select> kept them
  // for as long as it held focus, which is until the reader clicks elsewhere:
  // it survives the rebuild its own edit causes. Setting a Section's Weight
  // silently disarmed the whole map, with nothing on screen to say why.
  //
  // The question is what the control does with the key, and only text can be
  // typed into. This needs a real focus model and real controls, so it can only
  // be asked here.
  const bypassState = () => page.getAttribute("#weight-relaxation-toggle", "aria-pressed");
  const weightSelect = page.locator("#sections-list [data-section-weighting]");
  assert.equal(await weightSelect.count(), 1, "Only the acquired Section mounts a Weighting control.");
  {
    const beforeCommit = await bypassState();
    await weightSelect.selectOption("2");
    await settle(500);
    await page.keyboard.press("x");
    await settle(250);
    assert.notEqual(await bypassState(), beforeCommit,
      "A committed Weight selection leaves the map's hotkeys alive.");
    await page.keyboard.press("x");
    await settle(250);

    // Space still opens the list rather than starting playback behind it: a
    // <select> gives up the letters it was hoarding, not the key it acts on.
    await weightSelect.focus();
    const transportBeforeList = await text("#panorama-transport-state");
    await page.keyboard.press("Space");
    await settle(300);
    assert.equal(await text("#panorama-transport-state"), transportBeforeList,
      "Space on a focused selector belongs to the selector, not to playback.");
    await page.keyboard.press("Escape");
    await settle(250);
  }

  const visibility = await page.$("#sections-list input[type=checkbox]");
  if (visibility) {
    await visibility.focus();
    const beforeBox = await bypassState();
    await page.keyboard.press("x");
    await settle(250);
    assert.notEqual(await bypassState(), beforeBox,
      "A focused checkbox does not take a letter it cannot receive.");
    await page.keyboard.press("x");
    await settle(250);

    // It keeps Space, though: that is the one key it does answer to.
    const drawnBefore = await page.getAttribute("#sections-list input[type=checkbox]", "checked");
    const transportHeld = await text("#panorama-transport-state");
    await page.keyboard.press("Space");
    await settle(300);
    assert.equal(await text("#panorama-transport-state"), transportHeld,
      "and Space still belongs to the control, not to playback behind it.");
    if (drawnBefore !== null) await page.keyboard.press("Space");
    await settle(250);
  }

  const addressInput = page.locator("#sections-list [data-address-input]").first();
  assert.ok(await addressInput.isVisible(), "The open Section owns exact Address controls.");
  {
    await addressInput.focus();
    const beforeTyping = await bypassState();
    await page.keyboard.press("x");
    await settle(250);
    assert.equal(await bypassState(), beforeTyping,
      "A field the reader is typing into does keep the key.");
    // Escape hands the keyboard back without reaching for the pointer. This
    // used to throw out of the rebuild: replacing the focused node fired
    // `focusout` synchronously, and answering that with another render left the
    // outer pass holding children the inner pass had already discarded.
    await page.keyboard.press("Escape");
    await settle(250);
    await page.keyboard.press("x");
    await settle(250);
    assert.notEqual(await bypassState(), beforeTyping,
      "and Escape gives it back.");
    await page.keyboard.press("x");
    await settle(250);
  }

  // ============================================================================
  // 10. A gesture lasts as long as the pointer is down, not as long as a timer
  // ============================================================================
  // Dragging Current places the player to preview the candidate frame. Only a
  // grace period measured from the last placement said that placement was the
  // application's own, so a drag that paused for longer than the grace stopped
  // being recognised as one: the poll read the player's position as a native
  // scrub and committed a Native Go underneath the held gesture. Session Current
  // moved mid-drag, a traversal was retained, and the drag carried on measuring
  // from an anchor that no longer meant anything.
  //
  // This needs real timers, a real pointer that stays down, and the real poll,
  // so it can only be asked here.
  await setGuide(false);
  // The closing rail is changing the size of the track. Use its settled
  // bounds and let the browser confirm that Current receives the press.
  const dragTrack = page.locator("#timeline .track");
  await dragTrack.scrollIntoViewIfNeeded();
  const bounds = await dragTrack.boundingBox();
  await page.mouse.click(bounds.x + bounds.width * 0.35, bounds.y + bounds.height / 2);
  const current = page.locator("#current-marker");
  await current.hover();
  const accepted = () => current.getAttribute("data-accepted-address");
  const historyDepth = async () => Number(await page.getAttribute("#return-action", "data-depth"));
  const origin = await accepted();
  const depth = await historyDepth();
  const beforeDrag = await text("#return-meta");
  const marker = await boxOf(page, "#current-marker");
  const markerY = marker.y + marker.height / 2;
  await page.mouse.down();
  for (let leg = 1; leg <= 8; leg += 1) {
    await page.mouse.move(marker.x + marker.width / 2 + leg * 12, markerY);
    await settle(20);
  }
  // The pause: still holding, pointer still, well past every settle in the app.
  await settle(1000);
  assert.ok(await current.evaluate(el => el.classList.contains("is-dragging")));
  assert.ok(Number(await current.getAttribute("aria-valuenow")) > Number(origin));
  assert.equal(await accepted(), origin);
  assert.equal(await historyDepth(), depth,
    "A held drag that pauses commits nothing, however long the reader thinks.");
  for (let leg = 1; leg <= 8; leg += 1) {
    await page.mouse.move(marker.x + marker.width / 2 + 96 + leg * 12, markerY);
    await settle(20);
  }
  await page.mouse.up();
  await settle(420);
  assert.equal(await historyDepth(), depth + 1);
  assert.equal(await text("#return-meta"), "Step Forward");
  assert.ok(Number(await accepted()) > Number(origin));
  // One held gesture is one decision, whatever it paused for.
  await page.keyboard.press("z");
  await settle(300);
  assert.equal(await text("#return-meta"), beforeDrag);
  assert.equal(await historyDepth(), depth);
  assert.equal(await accepted(), origin, "One Undo returns the entire drag.");

  // Releasing the mouse well after Escape still belongs to the old drag.
  // During the preview no second input may write a Pin or move the origin.
  await current.hover();
  const here = await boxOf(page, "#current-marker");
  const currentBeforeCancel = await text("#pin-current-position");
  const pinsBeforeCancel = await text("#pins-list-count");
  await page.mouse.down();
  await page.mouse.move(here.x + 120, here.y + here.height / 2, { steps: 4 });
  await page.keyboard.press("t");
  await page.keyboard.press("d");
  await page.keyboard.press("Escape");
  await settle(300);
  await page.mouse.up();
  await settle();
  assert.equal(await text("#pins-list-count"), pinsBeforeCancel);
  assert.equal(await text("#pin-current-position"), currentBeforeCancel);
  assert.equal(await text("#return-meta"), beforeDrag);
  assert.equal(await page.isHidden("#current-departure-marker"), true);
  await page.keyboard.press("Space");
  assert.ok(await mediaIsPlaying(page), "A cancelled drag hands Space back to the reader.");
  await page.keyboard.press("Space");

  // ============================================================================
  // 11. Nothing logged an error along the way
  // ============================================================================
  assert.deepEqual(failures, [],
    "The whole session runs without a page error or console error.");

  // Layout faults that only exist at a real viewport, each measured before it was
// fixed: a third Guide tab stranded on its own row; the controls rail hiding
// 1062px of expanded State & Settings with no way to scroll to them; and the rail's
// min-height, distributed across the two rows it spans, pushing the Timeline
// 310px away from the viewer on a short window.
for (const [width, height] of [[1920, 1080], [1536, 864], [1280, 800], [1600, 720]]) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(250);

  const tabRows = await page.evaluate(() => new Set(
    [...document.querySelector(".guide-tabs").children]
      .map(tab => Math.round(tab.getBoundingClientRect().top))
  ).size);
  assert.equal(tabRows, 1, `Every Guide tab shares one row at ${width}x${height}.`);

  const gap = await page.evaluate(() => {
    const status = document.getElementById("status").getBoundingClientRect();
    const timeline = document.getElementById("timeline-panel").getBoundingClientRect();
    return Math.round(timeline.top - status.bottom);
  });
  assert.ok(gap >= 0 && gap <= 40,
    `The Timeline sits directly under the viewer at ${width}x${height}, not ${gap}px away.`);

  await page.click("#operator-toggle");
  await page.waitForTimeout(200);
  const layout = await page.evaluate(() => {
    const rail = document.getElementById("command-workspace");
    const deck = document.querySelector(".navigation-deck");
    const settings = document.querySelectorAll("#parameter-panel details");
    settings.forEach(entry => { entry.open = false; });
    const closed = deck.getBoundingClientRect();
    const fits = rail.scrollHeight <= rail.clientHeight;
    settings.forEach(entry => { entry.open = true; });
    const expanded = deck.getBoundingClientRect();
    const scrolls = ["auto", "scroll"].includes(getComputedStyle(rail).overflowY);
    return {
      fits,
      stable: closed.x === expanded.x && closed.width === expanded.width && closed.y === expanded.y,
      reachable: rail.scrollHeight <= rail.clientHeight || scrolls || document.documentElement.scrollHeight > innerHeight
    };
  });
  if (height >= 800) assert.ok(layout.fits, `Closed settings fit beside the reader at ${width}x${height}.`);
  assert.ok(layout.stable, "Expanding settings leaves the matrix under the hand.");
  assert.ok(layout.reachable,
    `Expanded State & Settings must be reachable at ${width}x${height}, by the rail scrolling or the page.`);
  await page.click("#guide-toggle");
  await page.waitForTimeout(200);
}

  // Use a clean source so a real dirty-field blur and each resulting Undo
  // have exactly one explanation. Help must open even with the rail closed.
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadVideo(page, "address0001");
  await page.keyboard.press("Shift+/");
  assert.ok(await page.isVisible("#shortcut-help[open] .shortcut-grid"));
  assert.equal(await activeId(), "shortcut-help-summary");
  await page.keyboard.press("Shift+/");
  assert.equal(await page.$eval("#command-workspace", rail => rail.scrollTop), 0,
    "Dismissing the key reference reveals the matrix again.");
  await page.keyboard.press("e");
  await page.keyboard.press("Shift+t");
  if (!await page.isVisible("#guide-panel")) await page.click("#guide-toggle");
  await page.click("#guide-tab-sections");
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Space");
  await settle();
  await mediaClockTo(page, 57);
  await page.waitForFunction(() => document.querySelector("#cursor-time").textContent === "0:57.00");
  const start = page.locator('[data-address-input="section-start"]');
  await start.fill("8");
  assert.equal(await mediaIsPlaying(page), false);
  await settle(520);
  assert.equal(await start.inputValue(), "8", "A dirty draft survives the observation poll.");
  assert.equal(await text("#pin-current-position"), "Current 0:57");
  assert.equal(await text("#return-meta"), "Playback", "Previewing an Address is never Native Go.");
  await page.keyboard.press("Escape");
  assert.equal(await start.inputValue(), "0:00", "Escape must not commit through a native change on blur.");
  assert.equal(await text("#return-meta"), "Playback");
  const centerTime = () => page.evaluate(() => Object.values(window.__players)[0].currentTime);
  for (const invalid of ["1.2:00", "0:60", "50", "80", "105"]) {
    await start.fill("8");
    assert.equal(await centerTime(), 29, "A valid draft previews its Section midpoint.");
    await start.fill(invalid);
    assert.equal(await centerTime(), 57, "An invalid draft withdraws the preceding preview.");
    await page.keyboard.press("Enter");
    assert.equal(await start.inputValue(), "0:00");
    assert.equal(await text("#return-meta"), "Playback");
  }
  await start.fill("21.875");
  await page.keyboard.press("Enter");
  assert.equal(await start.inputValue(), "0:21.875");
  assert.equal(await start.getAttribute("title"), "21.875 seconds");
  await page.keyboard.press("Escape");
  await page.keyboard.press("z");
  assert.equal(await start.inputValue(), "0:00");
  await start.fill("0.02");
  await page.keyboard.press("Enter");
  assert.equal(await start.inputValue(), "0:00.02",
    "Typing an exact Address permits a correction smaller than one navigation gesture.");
  await page.keyboard.press("Escape");
  await page.keyboard.press("z");
  assert.equal(await start.inputValue(), "0:00");
  assert.equal(await text("#return-meta"), "Playback");
  await start.fill("9");
  await page.keyboard.press("Enter");
  assert.equal(await start.inputValue(), "0:09");
  await page.keyboard.press("Escape");
  await page.keyboard.press("z");
  assert.equal(await start.inputValue(), "0:00");
  assert.equal(await text("#pin-current-position"), "Current 0:57");
  assert.equal(await text("#return-meta"), "Playback");

  // Enter on a form title completes that single creation. An immediate
  // operator must act on the result, never type into the empty field.
  await page.click("#guide-sections-panel summary");
  await page.fill("#section-label", "Second passage");
  await page.keyboard.press("Enter");
  assert.equal(await text("#sections-list-count"), "2");
  assert.notEqual(await activeId(), "section-label");
  await page.keyboard.press("z");
  assert.equal(await text("#sections-list-count"), "1");
  await page.click("#guide-tab-pins");
  await page.click("#guide-pins-panel summary");
  await page.fill("#pin-label", "Here");
  await page.keyboard.press("Enter");
  assert.equal(await text("#pins-list-count"), "3");
  assert.notEqual(await activeId(), "pin-label");
  await page.keyboard.press("z");
  assert.equal(await text("#pins-list-count"), "2");

  await page.keyboard.press("o");
  await page.keyboard.press("d");
  await settle(320);
  await page.keyboard.press("Space");
  assert.ok(await mediaIsPlaying(page), "O, Step, Space observes the new arrival.");
  assert.equal(await page.getAttribute("#shift-layer-toggle", "aria-pressed"), "false");
  await page.click("#guide-toggle");
  await page.keyboard.press("Space");
  assert.ok(!await mediaIsPlaying(page), "Opening Guide with the pointer keeps Space available.");
  await page.keyboard.press("Tab");
  assert.equal(await activeId(), "extend-span-toggle");
  await page.keyboard.press("Space");
  assert.equal(await page.getAttribute("#extend-span-toggle", "aria-pressed"), "true",
    "The control chosen with Tab owns Space.");
  assert.deepEqual(failures, []);

  console.log("Browser smoke passed: the physical QWE / ASD / RTF matrix is square with Retain at row 3 column 2 and remains stable under Shift; one centered Play yields the full picture while playing; the app runs without error; a press lands on the Address drawn under it; focus and Space ownership remain exact; no reachable control is covered; responsive layouts do not overflow or change panel intent; dense structure stays bounded; Guide edits retain focus; a side panel keeps only the keys its controls can receive and hands the rest to the map; a held drag that pauses commits nothing until it is released; and compact controls remain reachable.");
} finally {
  await close();
}

// A first visit on a phone keeps all three phases together. An explicit
// choice survives the next load, even at the same narrow width.
const phone = await openApp({ width: 390, height: 844, hasTouch: true, reducedMotion: "reduce" });
try {
  const { page } = phone;
  await page.fill("#youtube-url", "mobile00001");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#duration-time").textContent === "1:40");
  assert.equal(await page.getAttribute("#panorama-toggle", "aria-pressed"), "true");
  const tail = await boxOf(page, "#tail-player-surface");
  const lead = await boxOf(page, "#lead-player-surface");
  assert.equal(tail.y, lead.y);
  assert.ok(tail.y + tail.height <= 844 && tail.x + tail.width < lead.x);
  const track = await boxOf(page, "#timeline .track");
  assert.ok(track.y + track.height <= 844, "First view includes all pictures and the Timeline track.");
  await page.keyboard.press("o");
  for (const selector of ["#panorama-toggle", ".center-player-wrap", "#tail-player-surface", "#lead-player-surface", ".navigation-deck"]) {
    const box = await boxOf(page, selector);
    assert.ok(box.y >= 0 && box.y + box.height <= 844, `Operators lost ${selector}.`);
  }
  await page.evaluate(() => {
    document.querySelector(".reader-tools").scrollTop = 0;
    window.scrollTo(0, 0);
  });
  await page.tap("#panorama-toggle");
  assert.equal(await page.getAttribute("#panorama-toggle", "aria-pressed"), "false");
  const timeline = await boxOf(page, "#timeline-panel");
  assert.ok(timeline.y + timeline.height <= 844);
  await page.keyboard.press("e");
  const afterRefine = await boxOf(page, "#timeline-panel");
  assert.equal(afterRefine.y, timeline.y, "A longer status keeps the map in place.");
  await page.keyboard.press("t");
  assert.equal(await page.textContent("#pins-list-count"), "1", "Enter hands the keyboard to the map.");
  // Native touch scrolling may start on a Step control. No Step may occur
  // before the browser has distinguished a stationary press from a swipe.
  const deckScroll = () => page.$eval(".reader-tools", node => node.scrollTop);
  const player = await boxOf(page, ".center-player-wrap");
  await page.keyboard.press("o");
  const deck = await boxOf(page, ".navigation-deck");
  assert.ok(player.y + player.height < deck.y && deck.y + deck.height <= 844);
  // Playwright exposes a native continuous swipe through Chromium's CDP.
  if (page.context().browser().browserType().name() === "chromium") {
    const input = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => input.send("Input.dispatchTouchEvent", { type, touchPoints });
    const initialScroll = await deckScroll();
    const button = await boxOf(page, "#step-forward");
    const x = button.x + button.width / 2;
    const y = button.y + button.height / 2;
    await touch("touchStart", { x, y });
    for (let i = 1; i <= 8; i++) await touch("touchMove", { x, y: y - i * 15 });
    await touch("touchEnd");
    await page.waitForFunction(top => document.querySelector(".reader-tools").scrollTop > top, initialScroll);
    assert.equal(await page.textContent("#pin-current-position"), "Current 0:50");
    assert.equal(await page.textContent("#return-meta"), "Pin Current");
    assert.deepEqual(await boxOf(page, ".center-player-wrap"), player);
  }

  await page.keyboard.press("o");
  await page.tap("#step-forward");
  assert.equal(await page.textContent("#pin-current-position"), "Current 1:00");
  await page.keyboard.press("z");
  assert.equal(await page.textContent("#pin-current-position"), "Current 0:50");
  const savedScroll = await deckScroll();
  await page.tap("#guide-toggle");
  const increment = page.locator('[data-nudge-target="pin"][data-nudge-direction="1"]');
  const address = page.locator('[data-address-input="pin"]');
  await increment.focus();
  const heldIncrement = await increment.elementHandle();
  await page.keyboard.down("Space");
  const first = await address.inputValue();
  assert.notEqual(first, "0:50");
  await page.waitForFunction(value =>
    document.querySelector('[data-address-input="pin"]').value !== value, first);
  await page.keyboard.up("Space");
  const released = await address.inputValue();
  assert.equal(await page.textContent("#return-meta"), "Nudge Pin");
  await page.waitForTimeout(480);
  assert.equal(await address.inputValue(), released, "Keyup stops the repeat.");
  assert.ok(await heldIncrement.evaluate(button => document.activeElement === button),
    "A Nudge keeps the same focused button through repetition and settlement.");
  await page.tap("#guide-close");
  assert.equal(await deckScroll(), savedScroll);
  await page.keyboard.press("z");
  assert.equal(await address.inputValue(), "0:50", "One Undo must include the first increment.");
  await page.tap("#panorama-toggle");
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("ready"));
  await loadVideo(page, "mobile00001");
  assert.equal(await page.getAttribute("#panorama-toggle", "aria-pressed"), "true");
  assert.ok(await page.isVisible("#tail-pane") && await page.isVisible("#lead-pane"));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // A short window uses document flow. Context follows the reader even
  // when scrolling the controls takes the whole player off screen.
  await page.setViewportSize({ width: 390, height: 580 });
  await page.evaluate(() => {
    const input = document.getElementById("automatic-context");
    input.checked = true;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    window.scrollTo(0, document.body.scrollHeight);
  });
  const centerOffscreen = await boxOf(page, "#center-player-wrap");
  assert.ok(centerOffscreen.y + centerOffscreen.height <= 0);
  await page.keyboard.press("e");
  const media = () => page.evaluate(() => {
    const { currentTime, commands } = window.__players.player;
    return { currentTime, plays: commands.filter(([op]) => op === "play").length };
  });
  assert.deepEqual(await media(), { currentTime: 47.5, plays: 1 });
  await page.keyboard.press("e");
  assert.deepEqual(await media(), { currentTime: 72.5, plays: 2 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.tap("#guide-toggle");
  await page.tap("#guide-tab-pins");
  await page.tap("#pins-list [data-pin-go]");
  assert.ok(await page.isHidden("#guide-panel"));
  assert.deepEqual(await media(), { currentTime: 47.5, plays: 3 });
  // A two-digit hour and a fractional Address must fit where the reader
  // chooses between the pictures. Measure the glyphs as well as the boxes.
  await page.evaluate(() => {
    window.__players.player.duration = 73277.905;
    const input = document.getElementById("automatic-context");
    input.checked = false;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.fill("#youtube-url", "https://youtu.be/longclock01?t=68114.99");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.getElementById("duration-time").textContent.includes("20:21"));
  await page.keyboard.press("e");
  for (const [width, height] of [[320, 660], [390, 844], [600, 850]]) {
    await page.setViewportSize({ width, height });
    await page.keyboard.press("o");
    const clipped = await page.evaluate(() => {
      const query = ".panorama-pane-meta, .panorama-side-state small, .navigation-deck .action-meta";
      const text = document.createRange();
      return [...document.querySelectorAll(query)].filter(node => {
        if (!node.clientWidth) return false;
        text.selectNodeContents(node);
        return [...text.getClientRects()].some(rect => rect.width > node.clientWidth + 1);
      }).map(node => node.id);
    });
    assert.deepEqual(clipped, [], `Readouts at ${width}px`);
    const center = await boxOf(page, ".center-player-wrap");
    const last = await boxOf(page, "#focus-toggle");
    assert.ok(center.y >= -1 && last.y + last.height <= height);
  }
  await page.tap("#guide-toggle");
  await page.tap("#guide-tab-pins");
  await page.tap("#guide-pins-panel summary");
  await page.fill("#pin-label", "Here");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "guide-tab-pins");
  await page.keyboard.press("Escape");
  assert.ok(await page.isHidden("#guide-panel"));
  // O can scroll the sheet and the document. A frozen comparison must
  // stay actionable, including on phones shorter than the whole deck.
  await page.setViewportSize({ width: 320, height: 650 });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector(".reader-tools").scrollTop = 0;
    document.activeElement?.blur();
  });
  await page.tap("#center-transport-surface");
  await page.waitForFunction(() => !document.getElementById("panorama-window-fill").hidden);
  // A whole second is just another sample. Keep every moving clock at
  // the same precision, including "from" on the second line of Local Refine.
  await page.evaluate(() => {
    const delta = 70697 - window.__players.player.currentTime;
    for (const pane of Object.values(window.__players)) pane.currentTime += delta;
  });
  await page.waitForFunction(() => document.getElementById("cursor-time").textContent === "19:38:17.00");
  await page.tap("#panorama-both-toggle");
  await page.waitForFunction(() => !document.getElementById("retain-panorama-window").disabled);
  for (const [width, height] of [[320, 650], [375, 667], [390, 844], [667, 375], [720, 390], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const picture = await boxOf(page, "#center-player-wrap");
    await page.keyboard.press("o");
    for (const selector of ["#panorama-both-toggle", "#retain-panorama-window", "#refine-forward", "#step-forward"]) {
      const box = await boxOf(page, selector);
      assert.ok(box.y >= 0 && box.y + box.height <= height, `Lost ${selector} at ${width} × ${height}`);
    }
    assert.equal((await boxOf(page, "#center-player-wrap")).height, picture.height);
    assert.equal(await page.textContent("#retain-label"), "Retain Pin");
    assert.equal(await page.getAttribute("#retain-panorama-window", "aria-label"), "Retain Section · Panorama Window");
    const deck = await boxOf(page, ".navigation-deck");
    await page.keyboard.down("Shift");
    assert.deepEqual(await boxOf(page, ".navigation-deck"), deck);
    assert.match(await page.textContent("#backward-meta"), /from 19:38:17\.00$/);
    const clipped = await page.locator(".navigation-deck .action-meta").evaluateAll(nodes =>
      nodes.filter(node => node.scrollWidth > node.clientWidth).map(node => node.id));
    assert.deepEqual(clipped, [], `Running clocks at ${width}px`);
    await page.keyboard.up("Shift");
  }
  await page.tap("#panorama-toggle");
  assert.equal(await page.getAttribute("#panorama-toggle", "aria-pressed"), "false");
  await page.keyboard.press("o");
  const row = await boxOf(page, "#step-forward");
  assert.ok(row.y >= 0 && row.y + row.height <= 390, "Operators remain reachable with Panorama off in landscape");
  await page.tap("#panorama-toggle");
  assert.equal(await page.getAttribute("#panorama-toggle", "aria-pressed"), "true");
  assert.deepEqual(phone.failures, []);
} finally {
  await phone.close();
}
