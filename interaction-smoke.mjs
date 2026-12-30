import assert from "node:assert/strict";
import { createSmokeEnvironment, descendants } from "./smoke-harness.mjs";

const env = createSmokeEnvironment();
const { byId, players, flush, poll, dispatchDocument, currentText } = env;
const savedPanoramaCycle = { inner: 3, outer: 12, rate: 0.4 };
env.localStorage.values.set(
  "binary-youtube-reader:preferences:v1",
  JSON.stringify({
    panoramaCycle: savedPanoramaCycle,
    contextSeconds: 7.25, // lexicon-allow: legacy preference migration fixture
    nudgeSeconds: 0.125 // lexicon-allow: legacy preference migration fixture
  })
);

await import("./app.js");
window.onYouTubeIframeAPIReady();
await flush();

byId.get("youtube-url").value = "https://youtu.be/dQw4w9WgXcQ";
byId.get("load-video").click();
await flush(5);
assert.equal(currentText(), "Current 0:00");
assert.equal(byId.get("duration-time").textContent, "1:40");

// New shipped defaults never replace an existing valid Panorama preference. A
// non-preset spread remains a real selectable option and the summary derives
// the same symmetric rate pair the runtime actually uses.
assert.equal(byId.get("panorama-inner-offset").value, "3");
assert.equal(byId.get("panorama-outer-offset").value, "12");
assert.equal(byId.get("panorama-cycle-rate").value, "0.4");
assert.equal(byId.get("context-duration").value, "7.25",
  "The legacy Context seconds key migrates without resetting its value.");
assert.equal(byId.get("nudge-distance").value, "0.125",
  "The legacy Nudge seconds key migrates without resetting its value.");
assert.equal(byId.get("panorama-setting-value").textContent, "3–12 s · 0.6× / 1.4×");
assert.deepEqual(
  JSON.parse(env.localStorage.values.get("binary-youtube-reader:preferences:v1")).panoramaCycle,
  savedPanoramaCycle,
  "Booting with new defaults must not rewrite a valid saved Panorama relation."
);
await poll();
await flush();
assert.deepEqual(
  descendants(byId.get("panorama-cycle-rate")).map(option => option.value),
  ["0.25", "0.4", "0.5", "0.75"],
  "A valid saved non-preset spread remains selectable beside the presets."
);

// Return to the ordinary interaction fixture while retaining the saved-value
// proof above. Subsequent controls continue to exercise wide manual settings.
byId.get("panorama-inner-offset").value = "0.25";
byId.get("panorama-inner-offset").dispatch("change");
byId.get("panorama-outer-offset").value = "2.5";
byId.get("panorama-outer-offset").dispatch("change");
await flush();
const migratedPreferences = JSON.parse(
  env.localStorage.values.get("binary-youtube-reader:preferences:v1")
);
assert.equal(migratedPreferences.contextDuration, 7.25);
assert.equal(migratedPreferences.automaticContext, true);
assert.equal(byId.get("automatic-context").checked, true);
assert.equal(migratedPreferences.nudgeDistance, 0.125);
assert.equal("contextSeconds" in migratedPreferences, false, // lexicon-allow: legacy preference migration assertion
  "Preference writes contain only the canonical Context Duration key.");
assert.equal("nudgeSeconds" in migratedPreferences, false, // lexicon-allow: legacy preference migration assertion
  "Preference writes contain only the canonical Nudge Distance key.");

// Tune rejects an empty/invalid Offset without silently converting it to the
// minimum or leaving the field showing a value the model did not accept.
byId.get("panorama-outer-offset").value = "";
byId.get("panorama-outer-offset").dispatch("change");
await flush();
assert.equal(byId.get("panorama-outer-offset").value, "2.5");
assert.match(byId.get("status").textContent, /positive number/);
byId.get("refine-forward").dispatch("pointerenter");
assert.equal(byId.get("status").hidden, false, "An operator preview never covers an error.");
assert.equal(byId.get("operator-preview-text").hidden, true);
byId.get("refine-forward").dispatch("pointerleave");

// One cycling-rate pair, not two independent side rates.
await poll();
await flush();
const cycleOptions = descendants(byId.get("panorama-cycle-rate"))
  .map(option => option.textContent);
assert.deepEqual(cycleOptions, ["0.75× / 1.25×", "0.6× / 1.4×", "0.5× / 1.5×", "0.25× / 1.75×"],
  "The Panorama exposes one symmetric cycling-rate pair per step.");
assert.equal(byId.get("panorama-cycle-rate").value, "0.4");
byId.get("panorama-cycle-rate").value = "0.5";
byId.get("panorama-cycle-rate").dispatch("change");
await flush();
await poll();
assert.equal(byId.get("panorama-cycle-rate").value, "0.5");

// Invalid manual bounds leave both sides of the remembered relation intact.
for (const [bound, value] of [
  ["inner", "40"], ["inner", "2.5"], ["outer", "0.25"], ["outer", "301"], ["inner", "0.1"]
]) {
  const field = byId.get(`panorama-${bound}-offset`);
  field.value = value;
  field.dispatch("change");
  await flush();
  assert.equal(byId.get("panorama-inner-offset").value, "0.25");
  assert.equal(byId.get("panorama-outer-offset").value, "2.5");
  assert.match(byId.get("status").textContent, /Inner offset must be less/);
  const saved = JSON.parse(env.localStorage.values.get("binary-youtube-reader:preferences:v1"));
  assert.deepEqual(saved.panoramaCycle, { inner: 0.25, outer: 2.5, rate: 0.5 });
}
byId.get("panorama-outer-offset").value = "10";
byId.get("panorama-outer-offset").dispatch("change");
await flush();
byId.get("panorama-inner-offset").value = "2.5";
byId.get("panorama-inner-offset").dispatch("change");
await flush();

// Keep this smoke focused on direct interaction; automatic Context has its own
// dedicated smoke test.
byId.get("automatic-context").checked = false;
byId.get("automatic-context").dispatch("change");

// Step size is a first-class semantic setting. Adaptive presets are immediate,
// Range-relative, and reversible back to the independent manual value.
byId.get("step-mode-adaptive").click();
await flush();
assert.equal(byId.get("step-size-summary").textContent, "1/16 Range · 6.25s");
byId.get("step-fraction-8").click();
await flush();
assert.equal(byId.get("step-size-summary").textContent, "1/8 Range · 12.5s");
byId.get("step-mode-fixed").click();
await flush();
assert.equal(byId.get("step-size-summary").textContent, "10 units · manual");

// Idle Viewer ownership follows the last semantic operator. Step is the
// default; Refine and Reopen expose the exact next weighted midpoint choices.
await poll();
await flush(3);
const previewTail = env.tail();
const previewLead = env.lead();
assert.equal(byId.get("panorama-transport-state").textContent, "Step Frame");
assert.equal(previewTail.currentTime, 0);
assert.equal(previewLead.currentTime, 10);
byId.get("refine-forward").click();
await flush();
await poll();
assert.equal(currentText(), "Current 0:50");
assert.equal(byId.get("panorama-transport-state").textContent, "Refine Frame");
assert.equal(previewTail.currentTime, 25);
assert.equal(previewLead.currentTime, 75);

// The same midpoint can keep the far end or begin at Current. Holding
// Shift changes the prediction in place, with no seek or announcement.
const prediction = byId.get("operator-preview-text");
const mediaCounts = () => [env.center(), previewTail, previewLead].map(p => p.commands.length);
{
  const before = mediaCounts();
  const status = byId.get("status").textContent;
  const depth = byId.get("return-action").dataset.depth;
  const forward = byId.get("refine-forward");
  const band = byId.get("action-preview-fill");
  const extent = () => [band.style.left, band.style.width];
  forward.dispatch("pointerenter");
  assert.equal(prediction.hidden, false);
  assert.equal(byId.get("status").hidden, true);
  assert.match(prediction.textContent, /Refine Forward .*1:15.*keep.*0:00/);
  assert.deepEqual(extent(), ["0%", "75%"]);
  dispatchDocument("keydown", { key: "Shift", code: "ShiftLeft", shiftKey: true });
  assert.match(prediction.textContent, /Local Refine Forward .*1:15.*new Active Span.*0:50/);
  assert.deepEqual(extent(), ["50%", "25%"]);
  dispatchDocument("keyup", { key: "Shift", code: "ShiftLeft" });
  assert.deepEqual(extent(), ["0%", "75%"]);
  forward.dispatch("pointerleave");
  assert.equal(prediction.hidden, true);
  byId.get("switch-end").focus();
  assert.match(prediction.textContent, /Switch End .*0:00.*1m 40s Range scale/);
  assert.equal(byId.get("preview-current-marker").style.left, "0%");
  byId.get("switch-end").blur();
  assert.equal(byId.get("status").hidden, false);
  assert.equal(byId.get("status").textContent, status);
  assert.equal(byId.get("return-action").dataset.depth, depth);
  assert.deepEqual(mediaCounts(), before);
}
byId.get("refine-forward").click();
await flush();
await poll();
assert.equal(currentText(), "Current 1:15");
assert.equal(byId.get("panorama-transport-state").textContent, "Refine Frame");
assert.equal(previewTail.currentTime, 37.5);
assert.equal(previewLead.currentTime, 87.5);
byId.get("return-action").click();
byId.get("return-action").click();
await flush();
await poll();
assert.equal(currentText(), "Current 0:00");

byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 100
});
await flush();
assert.equal(currentText(), "Current 0:10");
{
  const marker = byId.get("forward-target-marker");
  const before = marker.style.left;
  byId.get("reopen").focus();
  assert.match(prediction.textContent, /Reopen .*Backward 0:05.*Forward 0:55/);
  assert.equal(marker.dataset.preview, "true");
  assert.equal(marker.style.left, "55%");
  assert.equal(byId.get("action-preview-fill").hidden, true);
  assert.equal(byId.get("preview-current-marker").hidden, true);
  await poll();
  assert.equal(marker.style.left, "55%", "A transport redraw preserves the keyboard prediction.");
  byId.get("reopen").blur();
  assert.equal(marker.dataset.preview, "false");
  assert.equal(marker.style.left, before);
  assert.notEqual(before, "55%");
}
byId.get("reopen").click();
await flush();
await poll();
assert.equal(byId.get("panorama-transport-state").textContent, "Reopen Frame");
assert.equal(previewTail.currentTime, 5);
assert.equal(previewLead.currentTime, 55);
byId.get("return-action").click();
byId.get("return-action").click();
await flush();
await poll();
assert.equal(currentText(), "Current 0:00");
assert.equal(byId.get("panorama-transport-state").textContent, "Step Frame");
assert.equal(previewTail.currentTime, 0);
assert.equal(previewLead.currentTime, 10);

byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 500 });
await flush();
assert.equal(currentText(), "Current 0:50", "Timeline traversal must commit Current.");
assert.equal(byId.get("current-marker").style.left, "50%");

// Guide owns Pin creation, naming, and storage.
byId.get("pin-label").value = "Middle";
byId.get("pin-label").dispatch("input");
assert.equal(byId.get("pin-shortcut").hidden, true,
  "T would leave the title draft untouched.");
byId.get("pin-retain-form").dispatch("submit");
await flush();
assert.equal(byId.get("pins-list-count").textContent, "1");
assert.equal(byId.get("pin-label").value, "");
assert.equal(byId.get("pin-shortcut").hidden, false);
assert.ok(descendants(byId.get("pins-list")).some(node => node.textContent === "Middle"));

byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 250 });
byId.get("pin-label").value = "Quarter";
byId.get("pin-retain-form").dispatch("submit");
await flush();
assert.equal(byId.get("pins-list-count").textContent, "2");
assert.equal(currentText(), "Current 0:25");

// Release the direct-Go extent, then use the Shift layer to traverse Pins.
byId.get("release").click();
dispatchDocument("keydown", { key: "D", code: "KeyD", shiftKey: true });
await flush();
assert.equal(currentText(), "Current 0:50", "Next Pin must traverse through the same movement model.");
assert.match(
  byId.get("section-window").textContent,
  /0:25–0:50/,
  "Pin traversal must establish the same retained anchor as Step."
);
assert.equal(byId.get("backward-meta").textContent, "to 0:25\nfrom 0:50",
  "When Refine reaches the far end it must show the complete movement.");

// A pressed control must mean what the same operator means from the keyboard.
// A real press arrives as pointerdown/pointerup and suppresses the synthesized
// click, so the press path — not the click path — is what a mouse or finger
// actually reaches. Shift+press must traverse Pins, never fall back to a Step.
byId.get("step-backward").dispatch("pointerdown", { shiftKey: true, pointerId: 41, button: 0 });
await flush();
byId.get("step-backward").dispatch("pointerup", { shiftKey: true, pointerId: 41, button: 0 });
byId.get("step-backward").dispatch("click", { shiftKey: true, detail: 1 });
await flush();
assert.equal(currentText(), "Current 0:25",
  "Shift+press must traverse to the previous Pin, not Step by the Reach.");
byId.get("step-forward").dispatch("pointerdown", { shiftKey: true, pointerId: 42, button: 0 });
await flush();
byId.get("step-forward").dispatch("pointerup", { shiftKey: true, pointerId: 42, button: 0 });
byId.get("step-forward").dispatch("click", { shiftKey: true, detail: 1 });
await flush();
assert.equal(currentText(), "Current 0:50",
  "One press is one traversal: the suppressed click must not traverse again.");

// The Shift layer is a one-shot modifier, and a pressed control consumes it
// exactly as a clicked one does — otherwise the next plain press would still
// be traversing Pins.
byId.get("shift-layer-toggle").click();
await flush();
byId.get("step-backward").dispatch("pointerdown", { pointerId: 43, button: 0 });
await flush();
byId.get("step-backward").dispatch("pointerup", { pointerId: 43, button: 0 });
byId.get("step-backward").dispatch("click", { detail: 1 });
await flush();
assert.equal(currentText(), "Current 0:25",
  "The Shift layer must apply to a pressed control.");
byId.get("step-forward").dispatch("pointerdown", { pointerId: 44, button: 0 });
await flush();
byId.get("step-forward").dispatch("pointerup", { pointerId: 44, button: 0 });
byId.get("step-forward").dispatch("click", { detail: 1 });
await flush();
assert.equal(currentText(), "Current 0:35",
  "A consumed Shift layer must leave the next press an ordinary Step.");
dispatchDocument("keydown", { key: "D", code: "KeyD", shiftKey: true });
await flush();
assert.equal(currentText(), "Current 0:50");

byId.get("shift-layer-toggle").click();
await flush();
assert.equal(byId.get("refine-backward-label").textContent, "Local Refine Backward");
assert.match(byId.get("backward-meta").textContent, /^to \d+:\d\d(?:\.\d+)?\nfrom 0:50$/,
  "Local Refine names both the midpoint and Current as the new span.");
byId.get("shift-layer-toggle").click();
await flush();
byId.get("switch-end").click();
await flush();
assert.equal(currentText(), "Current 0:25");
byId.get("switch-end").click();
await flush();
assert.equal(currentText(), "Current 0:50");

// Rapid opposite Steps are one gesture. Returning to the departure keeps the
// positive visited envelope as a sparse Step Reversal residue.
byId.get("step-forward").click();
await env.delay(150);
await flush();
assert.equal(currentText(), "Current 1:00");
assert.match(byId.get("section-window").textContent, /0:25–1:00/);
byId.get("step-backward").click();
assert.match(byId.get("section-window").textContent, /0:50–1:00/,
  "Even before release settles, the matrix offers the passage the reader just visited.");
assert.equal(byId.get("switch-end").disabled, false);
assert.equal(byId.get("save-section").disabled, false);
assert.equal(byId.get("return-meta").textContent, "Step Reversal");
await env.delay(300);
await flush();
assert.equal(currentText(), "Current 0:50");
assert.match(byId.get("section-window").textContent, /0:50–1:00/);
assert.match(byId.get("return-meta").textContent, /Step Reversal/);

// Switch End preserves the ordered Active Span while transposing its active
// endpoint and retained search frame. S owns the same operator; Undo remains a
// separate plain-Z history action outside the matrix.
byId.get("switch-end").click();
await flush();
assert.equal(currentText(), "Current 1:00");
assert.match(byId.get("section-window").textContent, /0:50–1:00/);
assert.match(byId.get("switch-end-meta").textContent, /0:50/);
dispatchDocument("keydown", { key: "s", code: "KeyS" });
await flush();
assert.equal(currentText(), "Current 0:50");
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
assert.equal(currentText(), "Current 1:00");
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
assert.equal(currentText(), "Current 0:50");
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
assert.equal(currentText(), "Current 0:50");
assert.match(byId.get("section-window").textContent, /0:25–0:50/);

// The current Active Span can own Range without being saved. Leaving restores
// the preceding Range without adding anything to Guide. The same Frame in
// Center stays decoded through both rescalings.
const centerSeeks = () => env.center().commands.filter(([name]) => name === "place").length;
const beforeFocus = centerSeeks();
byId.get("focus-active-span").click();
await flush();
assert.equal(byId.get("range-label").textContent, "0:25–0:50");
assert.equal(byId.get("focused-section-title").textContent, "Active Span");
assert.equal(byId.get("focused-section-title").title, "Active Span");
assert.equal(byId.get("sections-list-count").textContent, "0");
assert.equal(byId.get("range-start-handle").hidden, true,
  "Focus removes the competing spatial Range Start control.");
assert.equal(byId.get("range-end-handle").hidden, true,
  "Focus removes the competing spatial Range End control.");
assert.equal(byId.get("range-start-here").disabled, true);
assert.equal(byId.get("range-end-here").disabled, true);
assert.equal(byId.get("full-video-range").disabled, true,
  "Focus also removes the Full Video boundary replacement route.");
// Event guards and rendered disabled state share the same ownership law. Even a
// synthetic caller that bypasses disabled UI cannot replace Focus-owned bounds.
byId.get("full-video-range").disabled = false;
byId.get("full-video-range").click();
await flush();
assert.equal(byId.get("range-label").textContent, "0:25–0:50");
assert.equal(byId.get("focused-section-title").textContent, "Active Span");
byId.get("unfocus").click();
await flush();
assert.equal(centerSeeks(), beforeFocus, "Focus and Unfocus keep a paused Center at the same Address.");
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
assert.equal(byId.get("range-label").textContent, "0:25–0:50");
dispatchDocument("keydown", { key: "c", code: "KeyC" });
await flush();
assert.equal(centerSeeks(), beforeFocus, "Undo and Redo use the same Range transition.");
assert.equal(byId.get("focused-section-title").textContent, "—");
assert.equal(byId.get("focused-section-title").title, "");
assert.equal(byId.get("focused-section-range").textContent, "—",
  "Unfocus clears both readouts even before another Focus replaces them.");
assert.equal(byId.get("range-label").textContent, "0:00–1:40");
assert.equal(byId.get("range-start-handle").hidden, false);
assert.equal(byId.get("range-end-handle").hidden, false);
assert.equal(byId.get("sections-list-count").textContent, "0");
assert.match(byId.get("section-window").textContent, /0:25–0:50/);

// An earlier keyframe is a different case, even within native scrub tolerance.
env.center().currentTime -= 0.02;
byId.get("focus-active-span").click();
await flush();
assert.equal(centerSeeks(), beforeFocus + 1);
assert.equal(env.center().currentTime, 50);
byId.get("unfocus").click();
await flush();
assert.equal(centerSeeks(), beforeFocus + 1);

// Guide owns explicit Section persistence and names the exact Active Span.
byId.get("section-source").value = "active-span";
byId.get("section-label").value = "Quarter to middle";
byId.get("section-label").dispatch("input");
assert.equal(byId.get("section-shortcut").hidden, true,
  "Shift+T would retain the untitled Active Span.");
byId.get("section-retain-form").dispatch("submit");
await flush();
assert.equal(byId.get("section-shortcut").hidden, false);
assert.equal(byId.get("sections-list-count").textContent, "1");
const sectionNodes = descendants(byId.get("sections-list"));
assert.ok(sectionNodes.some(node => node.textContent.startsWith("Quarter to middle")));
assert.ok(sectionNodes.some(node => node.dataset.sectionWeighting), "Saved Sections must expose timeline weight.");
assert.ok(sectionNodes.some(node => node.dataset.focusSection), "Saved Sections must expose Focus.");
assert.ok(sectionNodes.some(node => node.dataset.renameSection), "Rename must sit beside the Section title.");
assert.ok(sectionNodes.some(node => node.dataset.deleteSection), "Delete must sit beside the Section title.");
assert.ok(
  sectionNodes.every(node => !node.dataset.overwriteSection),
  "Direct endpoint/profile editing replaces the redundant Overwrite action."
);
assert.equal(
  sectionNodes.some(node => node.classList.contains("guide-item-more")),
  false,
  "Guide actions must not be buried behind a redundant More disclosure."
);

// Editing a selected Section must preserve its operational selection so another
// weight, endpoint, Focus, Rename, or Delete action remains immediately available.
const weightControl = sectionNodes.find(node => node.dataset.sectionWeighting);
weightControl.value = "0.75";
byId.get("sections-list").dispatch("change", { target: weightControl });
await flush();
const controlsAfterWeight = descendants(byId.get("sections-list"));
assert.ok(controlsAfterWeight.some(node => node.dataset.sectionWeighting));
assert.ok(controlsAfterWeight.some(node => node.dataset.addressInput === "section-start"),
  "A selected Section keeps its exact Address controls across consecutive edits.");
assert.match(
  controlsAfterWeight.find(node => node.dataset.sectionWeighting).value,
  /0\.75/
);
const secondWeightControl = controlsAfterWeight.find(node => node.dataset.sectionWeighting);
secondWeightControl.value = "1";
byId.get("sections-list").dispatch("change", { target: secondWeightControl });
await flush();
assert.equal(
  descendants(byId.get("sections-list"))
    .find(node => node.dataset.sectionWeighting)
    .value,
  "1",
  "A selected Section must accept consecutive edits without reselection."
);

// Linking is the spatial inverse of Unlink. Unlink gives one Section its own
// coincident endpoint; dragging that Pin into the target's snap radius merges
// ownership again as the same single Undoable gesture.
byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 750
});
await flush();
byId.get("section-label").value = "Link test";
byId.get("section-retain-form").dispatch("submit");
await flush();
assert.equal(byId.get("sections-list-count").textContent, "2");
const guideItemNamed = name => descendants(byId.get("sections-list"))
  .find(node =>
    node.classList.contains("guide-item")
    && descendants(node).some(child =>
      child.classList.contains("guide-item-title")
      && child.textContent === name
    )
  );
const originalSectionMain = descendants(guideItemNamed("Quarter to middle"))
  .find(node => node.dataset.sectionGo);
byId.get("sections-list").dispatch("click", { target: originalSectionMain });
await flush();
// A Section's endpoint is a Pin, so the Section states which Pin and goes
// there; the operation that acts on that Pin lives where the Pin does.
assert.equal(
  descendants(byId.get("sections-list")).some(node => node.dataset.unlinkSectionEndpoint),
  false,
  "Unlink is a Pin operation and must not be reachable from a Section row."
);
const revealEnd = descendants(byId.get("sections-list"))
  .find(node => node.dataset.revealPin && node.textContent === "End");
assert.ok(revealEnd, "A Section names the Pin each endpoint is.");
byId.get("sections-list").dispatch("click", { target: revealEnd });
await flush();
assert.equal(byId.get("guide-tab-pins")["aria-selected"], "true",
  "Clicking an endpoint shows the Pin where Pins are operated on.");
const unlinkEnd = descendants(byId.get("pins-list"))
  .find(node =>
    node.dataset.unlinkSectionEndpoint
    && node.dataset.sectionEndpoint === "end"
  );
assert.ok(unlinkEnd, "The shared Pin offers to release each Section it holds.");
byId.get("pins-list").dispatch("click", { target: unlinkEnd });
await flush();
assert.equal(
  byId.get("pins-list-count").textContent,
  "3",
  "Opening Unlink must not change graph ownership before confirmation."
);
assert.equal(byId.get("guide-dialog-title").textContent, "Unlink End Pin");
byId.get("guide-dialog-form").dispatch("submit");
await flush();
assert.equal(byId.get("pins-list-count").textContent, "4");
const detached = descendants(byId.get("pins-list")).find(node => node.dataset.revealSection);
assert.equal(detached?.dataset.revealSection, originalSectionMain.dataset.sectionGo,
  "Unlink leaves the independent Pin and its own Section in view.");
assert.equal(document.activeElement?.dataset.pinGo, detached.closest(".pin-item").dataset.pinPreviewId);
assert.notEqual(document.activeElement.dataset.pinGo, revealEnd.dataset.revealPin);
assert.equal(descendants(byId.get("pins-list")).some(node => node.dataset.unlinkSectionEndpoint), false);
// Spatial direct manipulation belongs to the Temporal Topography. Guide exposes
// the same endpoint as an exact address, never as a second drag geometry.
const quarterSectionId = descendants(guideItemNamed("Quarter to middle"))
  .find(node => node.dataset.sectionGo).dataset.sectionGo;
assert.ok(
  descendants(byId.get("sections-list")).every(node => !node.dataset.pinDrag),
  "Guide must no longer own an independent drag geometry."
);
// The Section wire is its own control: pressing near an end acquires that
// endpoint Pin, pressing the middle translates the Section. No node chrome.
const sectionWire = id => {
  const wire = descendants(byId.get("section-lane"))
    .find(node => node.dataset.sectionGo === id);
  if (wire) wire.rect = { left: 250, width: 250 };
  return wire;
};
assert.equal(
  descendants(byId.get("section-lane")).some(node => node.dataset.sectionNode),
  false,
  "No separate Section node chrome may be drawn over the map."
);
const independentEnd = sectionWire(quarterSectionId);
assert.ok(independentEnd, "The Section wire must be the acquisition surface.");
byId.get("section-lane").dispatch("pointerdown", {
  target: independentEnd,
  clientX: 500,
  pointerId: 62,
  button: 0,
  buttons: 1
});
dispatchDocument("pointermove", {
  target: independentEnd,
  clientX: 507,
  pointerId: 62,
  button: 0,
  buttons: 1
});
await flush();
assert.ok(
  descendants(byId.get("pin-lane"))
    .some(node => node.classList.contains("snap-target")),
  "Entering the snap radius must visibly identify a possible ownership target."
);
assert.ok(
  !descendants(byId.get("pin-lane"))
    .some(node => node.classList.contains("snap-armed")),
  "Merely crossing the snap radius must not arm a structural link."
);
const beforeLink = byId.get("status").textContent;
await env.delay(500);
assert.match(byId.get("status").textContent, /^Release to link/);
dispatchDocument("pointermove", {
  target: independentEnd,
  clientX: 530,
  pointerId: 62,
  button: 0,
  buttons: 1
});
await flush();
assert.ok(
  !descendants(byId.get("pin-lane"))
    .some(node => node.classList.contains("snap-target")),
  "Leaving the radius must clear the candidate without linking."
);
assert.equal(byId.get("status").textContent, beforeLink,
  "Leaving a Link target withdraws the release instruction.");
dispatchDocument("pointermove", {
  target: independentEnd,
  clientX: 507,
  pointerId: 62,
  button: 0,
  buttons: 1
});
await env.delay(500);
await flush();
assert.ok(
  descendants(byId.get("pin-lane"))
    .some(node => node.classList.contains("snap-armed")),
  "Holding over one candidate must arm the deliberate release-to-link gesture."
);
dispatchDocument("pointerup", {
  target: independentEnd,
  clientX: 507,
  pointerId: 62,
  button: 0,
  buttons: 0
});
await flush();
assert.equal(byId.get("pins-list-count").textContent, "3");
assert.match(byId.get("status").textContent, /Linked with/);
// The inverse action is immediately available again, on the Pin the link just
// created: the same route back, reached the same way.
byId.get("sections-list").dispatch("click", {
  target: descendants(guideItemNamed("Quarter to middle")).find(node => node.dataset.sectionGo)
});
await flush();
byId.get("sections-list").dispatch("click", {
  target: descendants(byId.get("sections-list"))
    .find(node => node.dataset.revealPin && node.textContent === "End")
});
await flush();
assert.ok(
  descendants(byId.get("pins-list"))
    .some(node =>
      node.dataset.unlinkSectionEndpoint
      && node.dataset.sectionEndpoint === "end"
    ),
  "A snapped endpoint must immediately expose Unlink as the inverse action."
);
const linkTestDelete = descendants(guideItemNamed("Link test"))
  .find(node => node.dataset.deleteSection);
byId.get("sections-list").dispatch("click", { target: linkTestDelete });
byId.get("guide-dialog-form").dispatch("submit");
await flush();
assert.equal(byId.get("sections-list-count").textContent, "1");
byId.get("sections-list").dispatch("click", {
  target: descendants(guideItemNamed("Quarter to middle"))
    .find(node => node.dataset.sectionGo)
});
await flush();
byId.get("guide-tab-sections").blur();

const center = env.center();

// Tail and Lead are ready before the paused Center surface accepts ordinary
// playback. Once activated, every paused side is parked on the exact frame it
// represents rather than being re-cued to YouTube's source thumbnail.
await poll();
await flush(4);
assert.ok(players.has("player-tail") && players.has("player-lead"));
const tail = env.tail();
const lead = env.lead();
assert.equal(byId.get("panorama-transport-state").textContent, "Section Frame");
assert.equal(tail.currentTime, 25, "Tail must preview the selected Section start.");
assert.equal(lead.currentTime, 50, "Lead must preview the selected Section end.");
assert.equal(byId.get("center-transport-surface").disabled, false);
assert.equal(tail.playerVars.controls, 0);
assert.equal(lead.playerVars.controls, 0);
assert.equal(tail.createdWhilePanoramaOff, false, "Tail must be created only after its pane is measurable.");
assert.equal(lead.createdWhilePanoramaOff, false, "Lead must be created only after its pane is measurable.");
assert.match(String(tail.iframe.allow || ""), /autoplay/, "Tail iframe must explicitly receive autoplay permission.");
assert.match(String(lead.iframe.allow || ""), /autoplay/, "Lead iframe must explicitly receive autoplay permission.");
assert.ok(tail.commands.some(command => command[0] === "prepareVideo"), "Tail must prepare the video only for pre-activation placement.");
assert.ok(lead.commands.some(command => command[0] === "prepareVideo"), "Lead must prepare the video only for pre-activation placement.");

// A retained Section is one object in Guide, Timeline, and Panorama. Selecting its
// Guide row establishes its exact Extent and returns Current to the midpoint.
// Dragging either endpoint in Guide moves by relative Timeline distance and
// previews the Section as Tail=start, Center=midpoint, Lead=end.
let selectedSectionMain = descendants(byId.get("sections-list"))
  .find(node => node.dataset.sectionGo);
byId.get("sections-list").dispatch("click", { target: selectedSectionMain });
await flush();
assert.equal(currentText(), "Current 0:37.5");
assert.equal(
  descendants(byId.get("pin-lane"))
    .filter(node => node.dataset.pinGo && node.classList.contains("extent-selected"))
    .length,
  2,
  "Active Span bounds aligned with Pins must select both endpoint Pins."
);
let selectedSectionNodes = descendants(byId.get("sections-list"));
assert.ok(
  selectedSectionNodes.some(node => node.dataset.addressInput === "section-start"),
  "A selected Guide Section must expose exact Start and End Address fields."
);
const startEndpoint = sectionWire(quarterSectionId);
assert.ok(startEndpoint, "Pressing near the wire's Start acquires that endpoint Pin.");
byId.get("section-lane").dispatch("pointerdown", {
  target: startEndpoint,
  clientX: 250,
  pointerId: 41,
  button: 0,
  buttons: 1
});
dispatchDocument("pointermove", {
  target: startEndpoint,
  clientX: 150,
  pointerId: 41,
  button: 0,
  buttons: 1
});
await flush();
assert.equal(byId.get("panorama-transport-state").textContent, "Section Frame");
assert.equal(byId.get("panorama-span-label").textContent, "0:15.00–0:50.00");
assert.match(
  byId.get("section-window").textContent,
  /0:15–0:50/,
  "Dragging an aligned endpoint Pin must reshape the Active Span."
);
assert.equal(tail.currentTime, 15);
assert.equal(center.currentTime, 32.5);
assert.equal(lead.currentTime, 50);
assert.ok(
  descendants(byId.get("sections-list")).some(node => /0:15–0:50/.test(node.textContent)),
  "Guide must reproject the extent that the Timeline gesture produced."
);
dispatchDocument("pointerup", { target: startEndpoint, pointerId: 41 });
await flush();
assert.equal(
  byId.get("panorama-transport-state").textContent,
  "Step Frame",
  "After an endpoint edit displaces the retained midpoint from Current, the Viewer must return to Current-centered Step."
);
assert.ok(
  descendants(byId.get("sections-list")).some(node => node.dataset.sectionWeighting),
  "Endpoint drag must preserve the parent Section's operational controls."
);
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
assert.ok(
  descendants(byId.get("sections-list")).some(node => /0:25–0:50/.test(node.textContent)),
  "Undo must restore a committed Guide endpoint drag as one transaction."
);
// Guide exposes one compact Address line per object rather than a second
// positional track and a stack of per-endpoint editors.
const sectionAddressInputs = descendants(byId.get("sections-list"))
  .filter(node => node.dataset.addressInput);
assert.deepEqual(
  sectionAddressInputs.map(node => node.dataset.addressInput),
  ["section-start", "section-end"],
  "A Section row exposes exactly its Start and End Addresses."
);
assert.equal(
  descendants(byId.get("sections-list")).some(node => node.className === "section-endpoints"),
  false,
  "The duplicate endpoint track is gone; the profile already shows position."
);
const startAddressInput = sectionAddressInputs[0];
startAddressInput.value = "0:20";
byId.get("sections-list").dispatch("change", { target: startAddressInput });
await flush();
assert.ok(
  descendants(byId.get("sections-list")).some(node => /0:20–0:50/.test(node.textContent)),
  "An exact Address edit commits the same extent the Timeline drag would."
);
assert.ok(
  descendants(byId.get("sections-list")).some(node => node.dataset.sectionWeighting),
  "Exact editing must retain the Section as the operational object."
);
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
// Return Current to the Start Pin so the following Timeline Pin Go spans the
// Section's full extent, exactly as clicking a Guide endpoint used to.
const startPinMarker = descendants(byId.get("pin-lane"))
  .find(node => node.dataset.pinGo && /0:25/.test(node["aria-label"] || ""));
byId.get("pin-lane").dispatch("click", { target: startPinMarker });
await flush();
assert.equal(currentText(), "Current 0:25");

// A stationary Timeline Pin gesture is exact Go; it does not become a manual
// selection mode. Its centered drag acquisition remains dormant below threshold.
const timelineEndpoint = descendants(byId.get("pin-lane"))
  .find(node => node.dataset.pinGo && /0:50/.test(node["aria-label"]));
assert.ok(timelineEndpoint, "The visible Timeline endpoint Pin must be directly actionable.");
byId.get("pin-lane").dispatch("pointerdown", {
  target: timelineEndpoint,
  clientX: 320,
  pointerId: 43,
  button: 0,
  buttons: 1
});
dispatchDocument("pointerup", {
  target: timelineEndpoint,
  clientX: 320,
  pointerId: 43,
  button: 0,
  buttons: 0
});
byId.get("pin-lane").dispatch("click", { target: timelineEndpoint });
await flush();
assert.equal(currentText(), "Current 0:50");
assert.equal(
  descendants(byId.get("pin-lane"))
    .filter(node => node.dataset.pinGo && node.classList.contains("extent-selected"))
    .length,
  2,
  "Pin Go must preserve endpoint selection derived from the Active Span."
);

// The profile is the whole-Section handle. Its preview translates all three
// viewer addresses together; cancelling restores both the Guide and Panorama.
selectedSectionMain = descendants(byId.get("sections-list"))
  .find(node => node.dataset.sectionGo);
byId.get("sections-list").dispatch("click", { target: selectedSectionMain });
await flush();
selectedSectionNodes = descendants(byId.get("sections-list"));
assert.ok(
  selectedSectionNodes.every(node => !node.dataset.sectionDrag),
  "Guide's full-map profile is a read-only positional representation."
);
const sectionProfile = sectionWire(quarterSectionId);
assert.ok(sectionProfile, "Pressing the wire's middle translates the complete Section.");
byId.get("section-lane").dispatch("pointerdown", {
  target: sectionProfile,
  clientX: 375,
  pointerId: 42,
  button: 0,
  buttons: 1
});
dispatchDocument("pointermove", {
  target: sectionProfile,
  clientX: 475,
  pointerId: 42,
  button: 0,
  buttons: 1
});
await flush();
assert.equal(byId.get("panorama-transport-state").textContent, "Section Frame");
assert.equal(byId.get("panorama-span-label").textContent, "0:35.00–1:00.00");
assert.match(
  byId.get("section-window").textContent,
  /0:35–1:00/,
  "Translating both aligned endpoint Pins must translate the Active Span."
);
assert.equal(tail.currentTime, 35);
assert.equal(center.currentTime, 47.5);
assert.equal(lead.currentTime, 60);
dispatchDocument("pointercancel", { target: sectionProfile, pointerId: 42 });
await flush();
assert.equal(byId.get("panorama-transport-state").textContent, "Section Frame");
assert.equal(tail.currentTime, 25);
assert.equal(lead.currentTime, 50);
assert.ok(
  descendants(byId.get("sections-list")).some(node => /0:25–0:50/.test(node.textContent)),
  "Cancelling a whole-Section Guide drag must restore its original Extent."
);

// Collapse is projection-local: hiding Tail pauses only Tail, exposes its
// restore rail, and leaves Lead's established frame untouched.
const leadBeforeCollapse = lead.currentTime;
const leadPlacesBeforeCollapse = lead.commands.filter(command => command[0] === "place").length;
byId.get("tail-collapse").click();
await flush();
await poll();
assert.equal(byId.get("tail-pane").classList.contains("is-collapsed"), true);
assert.equal(byId.get("tail-restore").hidden, false);
assert.equal(byId.get("panorama-both-toggle").disabled, true);
assert.equal(byId.get("panorama-both-toggle-label").textContent, "Frame span");
assert.equal(byId.get("lead-offset-state").textContent, "12.5s later");
assert.equal(lead.currentTime, leadBeforeCollapse);
assert.equal(lead.commands.filter(command => command[0] === "place").length, leadPlacesBeforeCollapse);
byId.get("tail-restore").click();
await flush();
await poll();
assert.equal(byId.get("tail-pane").classList.contains("is-collapsed"), false);
assert.equal(byId.get("tail-restore").hidden, true);

// One parent-page click refolds both sides to Center and requests Tail, Center,
// and Lead synchronously. It is a fresh Stretch regardless of the prior held
// geometry; the semantic Active Span remains untouched while the Panorama forms.
const clock = Date.now;
let wallTime = clock();
try {
  Date.now = () => wallTime;
  center.currentTime = 50;
  const intervalBeforeStretch = byId.get("section-window").textContent;
  const playCounts = {
    center: center.commands.filter(command => command[0] === "play").length,
    tail: tail.commands.filter(command => command[0] === "play").length,
    lead: lead.commands.filter(command => command[0] === "play").length
  };
  byId.get("center-transport-surface").click();
  assert.equal(center.commands.filter(command => command[0] === "play").length, playCounts.center + 1);
  assert.equal(tail.commands.filter(command => command[0] === "play").length, playCounts.tail + 1);
  assert.equal(lead.commands.filter(command => command[0] === "play").length, playCounts.lead + 1);
  assert.deepEqual(tail.commands.slice(-2).map(command => command[0]), ["place", "play"], "Activated Tail must start its cycle behind Center.");
  assert.deepEqual(lead.commands.slice(-2).map(command => command[0]), ["place", "play"], "Activated Lead must start its cycle ahead of Center.");
  await flush();
  assert.equal(byId.get("center-transport-surface").hidden, true, "Play yields the picture once playback is confirmed.");
  assert.equal(byId.get("center-transport-surface")["aria-label"], "Pause");

  // Center, Tail and Lead have independent clocks. Advance the observed
  // pictures at their requested rates alongside the same eight wall seconds.
  center.currentTime = 50;
  await poll();
  assert.equal(tail.rate, 0.5);
  assert.equal(lead.rate, 1.5);
  for (let elapsed = 1; elapsed <= 8; elapsed += 1) {
    wallTime += 1000;
    for (const side of [tail, center, lead]) side.currentTime += side.rate;
    await poll();
    const offset = (2.5 + elapsed * 0.5).toFixed(2) + "s";
    assert.equal(byId.get("tail-offset-state").textContent, offset);
    assert.equal(byId.get("lead-offset-state").textContent, offset);
  }
  assert.equal(byId.get("tail-bounds").textContent, "in 2.5s–10s");
  assert.equal(byId.get("lead-bounds").textContent, "in 2.5s–10s");
  assert.equal(byId.get("panorama-transport-state").textContent, "Cycling out");
  assert.equal(byId.get("section-window").textContent, intervalBeforeStretch,
    "Cycling must never rewrite the semantic Active Span.");

  // Freeze alone stops the cycle. It preserves the attained relation, sets every
  // frozen side to Center rate, and writes no configuration and no Session state.
  byId.get("panorama-both-toggle").click();
  await flush();
  assert.equal(center.state, 1, "Holding the Panorama must not interrupt Center playback.");
  assert.equal(tail.rate, 1, "Every frozen side matches Center at 1x.");
  assert.equal(lead.rate, 1);
  assert.equal(byId.get("panorama-both-toggle-label").textContent, "Stretch Panorama");
  assert.equal(byId.get("panorama-transport-state").textContent, "Frozen");
  assert.equal(byId.get("panorama-outer-offset").value, "10", "Freeze must not overwrite the configured Outer Offset.");
  assert.equal(byId.get("panorama-inner-offset").value, "2.5", "Freeze must not overwrite the configured Inner Offset.");
  assert.equal(byId.get("step-distance").value, "10", "Freeze must not overwrite semantic Step size.");
  assert.equal(byId.get("section-window").textContent, intervalBeforeStretch,
    "Freeze must update neither semantic Step Distance nor Active Span.");

  assert.equal(center.currentTime, 58);
  assert.equal(tail.currentTime, 51.5);
  assert.equal(lead.currentTime, 64.5);
} finally {
  Date.now = clock;
}

// Native pause settles playback, preserves its attained relation internally,
// then returns the panes to the exact semantic Step preview.
center.pauseVideo();
await flush();
await poll();
assert.equal(byId.get("center-transport-surface").hidden, false, "Paused Center must restore the shared activation surface.");
assert.equal(currentText(), "Current 0:58");
assert.match(byId.get("section-window").textContent, /0:25–0:58/);
assert.equal(byId.get("panorama-transport-state").textContent, "Step Frame");
assert.equal(tail.currentTime, 48, "Paused Tail must preview the exact Step Backward destination.");
assert.equal(lead.currentTime, 68, "Paused Lead must preview the exact Step Forward destination.");
assert.equal(tail.state, 2);
assert.equal(lead.state, 2);

// Playback settlement must not strand Switch End on the short physical
// playback segment. It still transposes the preserved Active Span endpoints exactly.
byId.get("switch-end").click();
await flush();
assert.equal(currentText(), "Current 0:25");
assert.match(byId.get("section-window").textContent, /0:25–0:58/);
byId.get("switch-end").click();
await flush();
assert.equal(currentText(), "Current 0:58");
assert.match(byId.get("section-window").textContent, /0:25–0:58/);

// Side panes display and invoke the same semantic Step destinations. The stored
// playback Freeze relation remains separate and returns only when playback starts.
byId.get("tail-player-surface").click();
await env.delay(150);
await flush();
await poll();
assert.equal(currentText(), "Current 0:48");
assert.equal(center.currentTime, 48);
assert.equal(tail.currentTime, 38);
assert.equal(lead.currentTime, 58);
assert.match(byId.get("section-window").textContent, /0:25–0:48/);

byId.get("lead-player-surface").click();
await env.delay(150);
await flush();
await poll();
assert.equal(currentText(), "Current 0:58");
assert.equal(center.currentTime, 58);
assert.equal(tail.currentTime, 48);
assert.equal(lead.currentTime, 68);
assert.match(byId.get("section-window").textContent, /0:48–0:58/);
assert.match(byId.get("switch-end-meta").textContent, /to 0:48/,
  "After Tail then Lead, Switch End already predicts the visited envelope.");
await env.delay(160);
assert.match(byId.get("section-window").textContent, /0:48–0:58/,
  "Settlement must not replace the span the reader saw.");
assert.equal(byId.get("return-meta").textContent, "Step Reversal");

// Space uses the same shared activation and always begins a fresh refold/stretch.
const tailPlayBeforeSpace = tail.commands.filter(command => command[0] === "play").length;
const leadPlayBeforeSpace = lead.commands.filter(command => command[0] === "play").length;
byId.get("lead-player-surface").focus();
const focusedSpace = dispatchDocument("keydown", { key: " ", code: "Space" });
assert.equal(focusedSpace.defaultPrevented, true, "Space must remain playback while a button has focus.");
assert.equal(tail.commands.filter(command => command[0] === "play").length, tailPlayBeforeSpace + 1);
assert.equal(lead.commands.filter(command => command[0] === "play").length, leadPlayBeforeSpace + 1);
// A fresh play gesture begins the cycle at the inner offset on each side.
assert.deepEqual(tail.commands.slice(-2), [["place", 55.5], ["play"]]);
assert.deepEqual(lead.commands.slice(-2), [["place", 60.5], ["play"]]);
await flush();
assert.equal(center.state, 1);
center.iframe.focus();
center.emitState(1);
await flush();
assert.equal(env.document.activeElement, null, "Center play must return keyboard ownership from its iframe.");
center.currentTime = 64;
tail.currentTime = 63;
lead.currentTime = 66;
await poll();
center.iframe.focus();
dispatchDocument("keydown", { key: " ", code: "Space" });
await flush();
await poll();
assert.equal(env.document.activeElement, null, "Center pause must return keyboard ownership from its iframe.");
assert.equal(center.state, 2);
assert.equal(tail.state, 2);
assert.equal(lead.state, 2);

// A clustered Pin remains an exact, operational object. Choosing it keeps the
// vertical chooser open and marks the exact row; pressing and dragging that row
// moves the Pin instead of falling through to a random nearby marker.
byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 640
});
byId.get("pin-label").value = "Cluster A";
byId.get("pin-retain-form").dispatch("submit");
await flush();
byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 650
});
byId.get("pin-label").value = "Cluster B";
byId.get("pin-retain-form").dispatch("submit");
await flush();
assert.equal(byId.get("timeline").style["--pin-hit-size"], "52px");
const clusterButton = descendants(byId.get("pin-lane"))
  .find(node => node.dataset.clusterIndex !== undefined);
assert.ok(clusterButton, "Nearby Pins must collapse into one unambiguous hit region.");
byId.get("pin-lane").dispatch("click", { target: clusterButton });
let clusterItems = descendants(byId.get("pin-cluster-menu"))
  .filter(node => node.dataset.pinGo);
assert.equal(clusterItems.length, 2);
const chosenPinId = clusterItems[0].dataset.pinGo;
byId.get("pin-cluster-menu").dispatch("click", {
  target: clusterItems[0]
});
await flush();
assert.equal(byId.get("pin-cluster-menu").hidden, false);
clusterItems = descendants(byId.get("pin-cluster-menu"))
  .filter(node => node.dataset.pinGo);
const selectedClusterItem = clusterItems
  .find(node => node.dataset.pinGo === chosenPinId);
assert.ok(selectedClusterItem.classList.contains("retained-selected"));
const selectedClusterDrag = descendants(byId.get("pin-cluster-menu"))
  .find(node => node.dataset.pinDrag === chosenPinId);
assert.ok(selectedClusterDrag, "Each clustered Pin must have a distinct drag handle.");
byId.get("pin-cluster-menu").dispatch("pointerdown", {
  target: selectedClusterDrag,
  clientX: 640,
  pointerId: 52,
  button: 0,
  buttons: 1
});
dispatchDocument("pointermove", {
  target: selectedClusterDrag,
  clientX: 690,
  pointerId: 52,
  button: 0,
  buttons: 1
});
await flush();
assert.equal(byId.get("panorama-transport-state").textContent, "Pin Frame");
dispatchDocument("pointerup", {
  target: selectedClusterDrag,
  clientX: 690,
  pointerId: 52,
  button: 0,
  buttons: 0
});
await flush();
assert.equal(byId.get("pin-cluster-menu").hidden, true);
const movedPinMain = descendants(byId.get("pins-list"))
  .find(node => node.dataset.pinGo === chosenPinId);
assert.ok(
  movedPinMain && descendants(movedPinMain)
    .some(node => /1:09/.test(node.textContent)),
  "Dragging a chooser handle must move that exact Pin."
);

// Creation hotkeys commit their advertised action immediately. They do not
// merely focus an optional title field, and stale form state cannot alter them.
byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 780
});
await flush();
const pinsBeforeHotkey = Number(byId.get("pins-list-count").textContent);
byId.get("pin-label").value = "Stale Pin Title";
dispatchDocument("keydown", { key: "t", code: "KeyT" });
await flush();
assert.equal(Number(byId.get("pins-list-count").textContent), pinsBeforeHotkey + 1);
assert.match(byId.get("status").textContent, /Pinned Current/);
assert.equal(byId.get("pin-label").value, "Stale Pin Title");
assert.notEqual(
  env.document.activeElement,
  byId.get("pin-label"),
  "P must not move focus into the Pin title field."
);
dispatchDocument("keydown", { key: "t", code: "KeyT" });
await flush();
assert.equal(Number(byId.get("pins-list-count").textContent), pinsBeforeHotkey + 1);
assert.match(byId.get("status").textContent, /already pinned/);

// Guide is the exact editor: it exposes the Pin's Address and the shared Nudge
// increments, while spatial movement stays on the Timeline.
const selectedGuidePin = descendants(byId.get("pins-list")).find(node =>
  node.classList.contains("pin-item")
    && node.classList.contains("retained-selected")
);
assert.ok(
  descendants(selectedGuidePin).every(node => !node.dataset.pinDrag),
  "Guide must not own a second drag implementation for Pins."
);
const guidePinAddress = descendants(selectedGuidePin)
  .find(node => node.dataset.addressInput === "pin");
assert.ok(guidePinAddress, "A selected Guide Pin must expose an exact Address field.");
assert.equal(guidePinAddress.value, "1:18");
const guidePinNudge = descendants(selectedGuidePin)
  .find(node => node.dataset.nudgeTarget === "pin" && node.dataset.nudgeDirection === "1");
assert.ok(guidePinNudge, "Every Guide Address must expose the shared Nudge increments.");

// Timeline direct manipulation and Guide exact editing call the same operation.
const timelinePinMarker = descendants(byId.get("pin-lane"))
  .find(node => node.dataset.pinGo && /1:18/.test(node["aria-label"] || ""));
assert.ok(timelinePinMarker, "The Timeline owns spatial Pin manipulation.");
byId.get("pin-lane").dispatch("pointerdown", {
  target: timelinePinMarker,
  clientX: 780,
  pointerId: 61,
  button: 0,
  buttons: 1
});
dispatchDocument("pointermove", {
  target: timelinePinMarker,
  clientX: 680,
  pointerId: 61,
  button: 0,
  buttons: 1
});
await flush();
assert.equal(byId.get("panorama-transport-state").textContent, "Pin Frame");
assert.equal(center.currentTime, 68);
dispatchDocument("pointerup", {
  target: timelinePinMarker,
  clientX: 680,
  pointerId: 61,
  button: 0,
  buttons: 0
});
await flush();
assert.notEqual(byId.get("panorama-transport-state").textContent, "Pin Frame");

// The Guide Address field commits the same Session transaction.
const movedPinAddress = descendants(byId.get("pins-list"))
  .find(node => node.dataset.addressInput === "pin" && node.dataset.addressId);
assert.equal(movedPinAddress.value, "1:08");
movedPinAddress.value = "1:12";
byId.get("pins-list").dispatch("change", { target: movedPinAddress });
await flush();
assert.match(byId.get("status").textContent, /Set Address to 1:12/);
assert.equal(
  descendants(byId.get("pins-list"))
    .find(node => node.dataset.addressInput === "pin").value,
  "1:12",
  "Guide numeric editing must produce the same model as Timeline manipulation."
);
dispatchDocument("keydown", { key: "z", code: "KeyZ" });
await flush();
assert.equal(
  descendants(byId.get("pins-list"))
    .find(node => node.dataset.addressInput === "pin").value,
  "1:08",
  "One exact Address edit is one Undo transaction."
);

byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 820
});
await flush();
const sectionsBeforeHotkey = Number(byId.get("sections-list-count").textContent);
byId.get("section-source").value = "panorama-span";
byId.get("section-label").value = "Stale Section Title";
dispatchDocument("keydown", {
  key: "T",
  code: "KeyT",
  shiftKey: true
});
dispatchDocument("keyup", { key: "Shift", code: "ShiftLeft" });
await flush();
assert.equal(
  Number(byId.get("sections-list-count").textContent),
  sectionsBeforeHotkey + 1
);
assert.match(byId.get("status").textContent, /Saved untitled Section/);
assert.equal(byId.get("section-label").value, "Stale Section Title");
assert.notEqual(
  env.document.activeElement,
  byId.get("section-label"),
  "Shift+T must not move focus into the Section title field."
);
dispatchDocument("keydown", {
  key: "T",
  code: "KeyT",
  shiftKey: true
});
dispatchDocument("keyup", { key: "Shift", code: "ShiftLeft" });
await flush();
assert.equal(
  Number(byId.get("sections-list-count").textContent),
  sectionsBeforeHotkey + 1
);
assert.match(byId.get("status").textContent, /already exists.*selected/);
assert.equal(byId.get("section-source").value, "panorama-span",
  "Shift+T takes the Active Span without changing the form's explicit source.");
byId.get("section-source").value = "active-span";
byId.get("section-source").dispatch("change");

assert.equal(byId.has("continue"), false);
assert.equal(byId.has("context-action"), false);
assert.equal(byId.has("skim"), false);
assert.equal(byId.has("loop"), false);
assert.equal(byId.get("release").classList.contains("lifecycle-action"), true);
assert.equal(byId.get("retain").classList.contains("lifecycle-action"), true);
assert.equal(byId.get("focus-toggle").classList.contains("lifecycle-action"), true);

byId.get("focus-toggle").focus();
dispatchDocument("pointerup", { target: byId.get("focus-toggle"), pointerId: 8 });
assert.equal(env.document.activeElement, null, "Pointer activation must not leave a control visually selected.");

// One expansion rule for every Guide row: a row is open exactly when it is the
// selected object. Previously a Pin row opened itself whenever it happened to
// bound the Active Span while an equivalently placed Section row only
// highlighted, so drawing an Active Span silently opened rows nobody chose.
{
  const guideRows = list => descendants(byId.get(list))
    .filter(node => node.classList?.contains?.("guide-item"));
  const openRows = list => guideRows(list).filter(row =>
    descendants(row).some(node => node.classList?.contains?.("guide-addresses"))
  );
  const selectedRows = list => guideRows(list).filter(row =>
    row.classList.contains("retained-selected")
  );
  for (const list of ["pins-list", "sections-list"]) {
    assert.equal(
      openRows(list).length,
      selectedRows(list).length,
      `Every open ${list} row must be a selected row, and every selected row open.`
    );
    assert.ok(
      openRows(list).length <= 1,
      `At most one ${list} row may be open at a time.`
    );
  }
  const extentOnly = guideRows("pins-list").filter(row =>
    row.classList.contains("extent-selected")
    && !row.classList.contains("retained-selected")
  );
  for (const row of extentOnly) {
    assert.ok(
      !descendants(row).some(node => node.classList?.contains?.("guide-addresses")),
      "Bounding the Active Span highlights a Pin row; it must not open it."
    );
  }
}

// Information presentation: every readout must answer something no other
// readout already answers.
{
  // The ruler spans the drawn extent, so a Range reaching that edge would have
  // its boundary guide print the same Address the edge tick already prints.
  const rulerLabels = descendants(byId.get("timeline-ruler"))
    .map(node => node.textContent)
    .filter(Boolean);
  const guides = descendants(byId.get("timeline-ruler"))
    .filter(node => node.classList?.contains?.("timeline-range-guide"));
  assert.equal(byId.get("range-label").textContent, "0:00–1:40");
  assert.equal(guides.length, 0,
    "A Range filling the drawn map must not relabel the ruler's own edges.");
  assert.ok(rulerLabels.some(text => text.startsWith("0:00")),
    "The ruler still answers where the drawn map begins.");

  // Current reads its own Address on the map rather than from a header.
  const markerTime = descendants(byId.get("current-marker"))
    .find(node => node.classList?.contains?.("current-marker-time"));
  assert.ok(markerTime, "Current must carry its own source Address.");
  assert.equal(markerTime.textContent, currentText().replace("Current ", ""));

  // Cursor reports observation that has left Current; while it has not, a
  // Cursor readout would be a second copy of Current.
  assert.equal(byId.get("cursor-time").textContent, "—",
    "An undisplaced Cursor must report nothing rather than repeat Current.");

  // The Active Span is printed once, by section-window. Operator metas say
  // what their operator does and name the extent rather than reprinting it.
  const workingExtent = byId.get("section-window").textContent;
  assert.match(workingExtent, /\d:\d\d–\d:\d\d/);
  const extent = workingExtent.match(/(\d+:\d\d–\d+:\d\d)/)[1];
  for (const id of ["release-meta", "retain-meta", "focus-toggle-meta"]) {
    assert.ok(
      !byId.get(id).textContent.includes(extent),
      `${id} must not reprint the extent section-window already shows.`
    );
  }
  assert.equal(byId.get("release-meta").textContent, "Active Span");
}

// A Guide entry is a name, an Address, and only facts that are not derivable
// from the other two. A Pin exists so you need not remember a time, so the time
// is a field rather than something baked into a fabricated title that then
// truncates.
{
  const rowsOf = list => descendants(byId.get(list))
    .filter(node => node.classList?.contains?.("guide-item"));
  const partOf = (row, className) => descendants(row)
    .find(node => node.classList?.contains?.(className))?.textContent ?? "";
  for (const list of ["pins-list", "sections-list"]) {
    for (const row of rowsOf(list)) {
      const title = partOf(row, "guide-item-title");
      const meta = partOf(row, "guide-item-time");
      assert.doesNotMatch(title, /\d+:\d\d/,
        `A ${list} title must name the entry, not carry its Address: "${title}"`);
      assert.match(meta, /\d+:\d\d/,
        `A ${list} row must still show its Address: "${meta}"`);
      // The title already says what kind of entry this is.
      assert.ok(!meta.includes("Section endpoint"),
        `A row must not repeat its own title in its meta: "${meta}"`);
    }
  }
  // A Pin has one Address and no extent; a track for one point is the map
  // redrawn at useless scale, and moving a Pin happens on the map.
  assert.equal(
    descendants(byId.get("pins-list"))
      .filter(node => node.classList?.contains?.("pin-position-track")).length,
    0,
    "A Pin row must not redraw the map to place one point."
  );
}

console.log("Interaction smoke passed: direct T/Shift+T Retain, retained Section editing, spatial Pin unlink/link, Timeline Section node dragging, Guide exact Address editing, operational clustered Pins, Shift Pin traversal, Local Refine preview, provisional Active Span Focus, Switch End involution, Undo/Redo ownership, composable Step Active Spans, shared activation, bounded Panorama cycling, immutable configured offsets, whole-Panorama side Step, universal Space playback, and coherent Focus release.");
