// Composition in the Guide.
//
// A plain click replaces the Active Span with the clicked object. Shift
// extends it to include the clicked object. One rule covers Pins and Sections
// because an extent — not a set of objects — is what every operator already
// consumes, so a composition is immediately Focusable and retainable as one
// parent Section. Nesting is what falls out of that, rather
// than a feature of its own.
import assert from "node:assert/strict";
import { createGuide, createGroup, createSectionFromTimes, ensurePin, getPin, resolveSection, unlinkSectionEndpoint } from "./guide.js";
import { createSmokeEnvironment, descendants } from "./smoke-harness.mjs";

const env = createSmokeEnvironment();
const { byId, flush, poll } = env;

await import("./app.js");
window.onYouTubeIframeAPIReady();
await flush();

byId.get("youtube-url").value = "https://youtu.be/dQw4w9WgXcQ";
byId.get("load-video").click();
await flush(5);
await poll();
byId.get("automatic-context").checked = false;
byId.get("automatic-context").dispatch("change");
await flush();

// Two disjoint retained Sections over a 100 s source: 0:10–0:20 and 1:00–1:20.
for (const [from, to] of [[100, 200], [600, 800]]) {
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: from });
  await flush();
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: to });
  await flush();
  byId.get("section-retain-form").dispatch("submit");
  await flush();
}
byId.get("release").click();
await flush();

const sectionRows = () => descendants(byId.get("sections-list"))
  .filter(node => node.dataset.sectionGo);
const pinRows = () => descendants(byId.get("pins-list"))
  .filter(node => node.dataset.pinGo);
const workingWindow = () => byId.get("section-window").textContent;
// A row's own textContent does not aggregate its children here, so match on the
// line that actually carries the Address.
const rowText = row => descendants(row)
  .map(node => node.textContent)
  .filter(Boolean)
  .join(" ");
const rowShowing = (rows, text) => {
  const row = rows.find(node => rowText(node).includes(text));
  assert.ok(
    row,
    `Expected a Guide row showing ${text}; rows were ${rows.map(rowText).join(" | ")}.`
  );
  return row;
};
const clickSection = async (text, options = {}) => {
  byId.get("sections-list").dispatch("click", {
    target: rowShowing(sectionRows(), text),
    ...options
  });
  await flush();
};

assert.equal(sectionRows().length, 2, "Two retained Sections are needed to compose.");

// --- A plain click replaces ---------------------------------------------------
await clickSection("0:10–0:20");
assert.match(workingWindow(), /0:10–0:20/,
  "A plain click makes the clicked Section the Active Span.");
await clickSection("1:00–1:20");
assert.match(workingWindow(), /1:00–1:20/,
  "A second plain click replaces rather than composing, so the ordinary meaning of a click is always reachable.");

// --- Shift extends ------------------------------------------------------------
await clickSection("0:10–0:20");
await clickSection("1:00–1:20", { shiftKey: true });
assert.match(workingWindow(), /0:10–1:20/,
  "Shift+click extends the Active Span to span both Sections.");

// Extension is monotonic: composing again can only grow the extent.
await clickSection("0:10–0:20", { shiftKey: true });
assert.match(workingWindow(), /0:10–1:20/,
  "Composing an already contained Section leaves the span unchanged.");

// And a plain click still starts over.
await clickSection("0:10–0:20");
assert.match(workingWindow(), /0:10–0:20/,
  "A plain click starts over rather than extending.");

// --- The same rule reaches a Pin ----------------------------------------------
byId.get("pins-list").dispatch("click", {
  target: rowShowing(pinRows(), "1:20"),
  shiftKey: true
});
await flush();
assert.match(workingWindow(), /0:10–1:20/,
  "Shift+click on a Pin extends the same Active Span by the same rule.");

// --- A Shift layer belongs to the surface that armed it -----------------------
// Both surfaces surface a one-shot Shift, and each one means "the next click
// *here*". Arming Shift in the operator matrix to take a local Refine, and then
// clicking a row in the Guide, used to compose that row: one global boolean
// spoke for two places. Pressing Shift to extend a Section and then pressing
// Space was the same fault reaching transport.
await clickSection("0:10–0:20");
byId.get("shift-layer-toggle").click();
await flush();
assert.equal(byId.get("shift-layer-state").textContent, "On");
await clickSection("1:00–1:20");
assert.match(workingWindow(), /1:00–1:20/,
  "The matrix layer does not compose a Guide click; the plain click replaces.");
assert.equal(byId.get("shift-layer-state").textContent, "On",
  "and the matrix layer is still armed, because nothing in the matrix spent it.");
byId.get("shift-layer-toggle").click();
await flush();
assert.equal(byId.get("shift-layer-state").textContent, "Off");

// Physical Shift supplies its own one gesture and consumes neither surface's
// latched layer.
await clickSection("0:10–0:20");
byId.get("shift-layer-toggle").click();
await flush();
await clickSection("1:00–1:20", { shiftKey: true });
assert.match(workingWindow(), /0:10–1:20/);
assert.equal(byId.get("shift-layer-state").textContent, "On",
  "Physical Shift must not consume the matrix latch.");
byId.get("shift-layer-toggle").click();
await flush();

await clickSection("0:10–0:20");
byId.get("extend-span-toggle").click();
await flush();
await clickSection("1:00–1:20", { shiftKey: true });
assert.equal(byId.get("extend-span-toggle")["aria-pressed"], "true",
  "Physical Shift must not consume the Guide latch.");
byId.get("extend-span-toggle").click();
await flush();

// --- Composition is reachable from the Guide itself ---------------------------
// The operator matrix's Shift layer is inert while the compact Guide is open, so
// on a phone the Guide had no route to composition at all. It owns its own.
await clickSection("0:10–0:20");
byId.get("extend-span-toggle").click();
await flush();
assert.equal(byId.get("extend-span-toggle")["aria-pressed"], "true");
assert.equal(byId.get("shift-layer-state").textContent, "Off",
  "and arming the Guide's layer says nothing about the operator matrix.");
await clickSection("1:00–1:20");
assert.match(workingWindow(), /0:10–1:20/,
  "Composing from the Guide extends exactly as Shift does.");
assert.equal(byId.get("extend-span-toggle")["aria-pressed"], "false",
  "and the Guide releases its one-shot layer.");
await clickSection("0:10–0:20");
assert.match(workingWindow(), /0:10–0:20/,
  "so the next plain click starts over.");
// Re-compose the span the next section acts on.
await clickSection("1:00–1:20", { shiftKey: true });
assert.match(workingWindow(), /0:10–1:20/);

// --- The payoff: a span is an ordinary extent ---------------------------------
// So Retain retains it as one parent Section containing the two it was composed
// from. Nesting by construction, with no nesting feature.
const before = sectionRows().length;
byId.get("retain").dispatch("click", { detail: 1, shiftKey: true });
await flush();
assert.equal(sectionRows().length, before + 1,
  "Retaining a composed span retains it as a new Section.");
const spans = sectionRows().map(rowText);
assert.ok(spans.some(text => text.includes("0:10–1:20")),
  "The new Section spans both Sections it was composed from.");
assert.ok(spans.some(text => text.includes("0:10–0:20")),
  "The Sections it was composed from survive inside it.");
assert.ok(spans.some(text => text.includes("1:00–1:20")),
  "Both children survive inside the parent.");

// The saved parent is still acquired for X, but a fresh child extent
// shown in the Guide has become the passage F must work on.
const acquiredName = () => byId.get("guide-timeline-selection").textContent;
assert.equal(byId.get("focus-toggle-meta").textContent, "Selected Section");
assert.equal(acquiredName(), "Section 0:10–1:20");
await clickSection("0:10–0:20");
assert.equal(byId.get("weight-relaxation-toggle").dataset.scope, "section");
assert.equal(acquiredName(), byId.get("weight-relaxation-toggle-meta").textContent,
  "The Guide keeps showing the Timeline Selection when a child becomes the Active Span.");
assert.equal(byId.get("focus-toggle-meta").textContent, "Active Span");
{
  const band = byId.get("action-preview-fill");
  const preview = id => {
    byId.get(id).dispatch("pointerenter");
    assert.equal(band.hidden, false);
    return [byId.get("operator-preview-text").textContent, band.style.left, band.style.width];
  };
  assert.deepEqual(preview("focus-toggle"), ["Focus · Active Span 0:10–0:20", "10%", "10%"]);
  assert.deepEqual(preview("weight-relaxation-toggle"),
    ["Relax Weights · Section 0:10–1:20", "10%", "70%"]);
  byId.get("weight-relaxation-toggle").dispatch("pointerleave");
  assert.equal(band.hidden, true);
}
byId.get("focus-toggle").click();
assert.equal(byId.get("range-label").textContent, "0:10–0:20");
assert.equal(byId.get("focused-section-title").textContent, "Active Span");
byId.get("return-action").click();
byId.get("return-action").click();
await flush();
assert.equal(byId.get("focus-toggle-meta").textContent, "Selected Section");

// One Undo removes the parent and leaves its children, because composing and
// retaining are ordinary transactions rather than a special nesting mode.
byId.get("return-action").click();
await flush();
assert.equal(sectionRows().length, before,
  "Undo removes the retained parent without disturbing its children.");

assert.equal(byId.get("weight-relaxation-toggle").dataset.scope, "all",
  "Undo cannot leave a deleted Section in command scope.");
assert.doesNotMatch(acquiredName(), /0:10–1:20/);
assert.equal(byId.get("focus-toggle-meta").textContent, "Active Span");

// From an empty span, extending to a retained Section during playback must
// include what was just watched. A plain Guide Go would lose that passage.
byId.get("go-range-start").click();
byId.get("release").click();
await flush();
byId.get("center-transport-surface").click();
await flush();
await poll();
env.center().currentTime = 32;
await poll();
await clickSection("1:00–1:20", { shiftKey: true });
assert.match(workingWindow(), /0:00–1:20/);
byId.get("return-action").click();
assert.match(workingWindow(), /0:00–0:32/);

// Reveal walks the retained identities, even during playback. Identical
// labels and independent Pins at the same time do not create a relation.
{
  const map = createGuide("ownersmap01");
  const left = createSectionFromTimes(map, 10, 20, { label: "Test" }).section;
  createGroup(map, "Detail");
  const right = createSectionFromTimes(map, 20, 40, { label: "Test", weighting: 2 }).section;
  const other = createSectionFromTimes(map, 20, 60, { label: "Independent" }).section;
  const split = unlinkSectionEndpoint(map, other.id, "start").pin;
  const unrelated = ensurePin(map, 20, { label: "Separate observation" }).pin;
  const storage = `binary-youtube-reader:v9:${map.videoId}`;
  env.localStorage.setItem(storage, JSON.stringify(map));
  byId.get("youtube-url").value = map.videoId;
  byId.get("load-video").click();
  await flush(5);
  await poll();
  const fields = (kind, key) => descendants(byId.get(kind + "s-list")).filter(node => node.dataset[key]);
  const reveal = (list, target) => byId.get(list + "s-list").dispatch("click", { target, detail: 0 });
  const end = role => fields("section", "revealPin").find(node => node.textContent === role);
  const owners = () => fields("pin", "revealSection");
  const unlinks = () => fields("pin", "unlinkSectionEndpoint");
  await clickSection("0:20–0:40");
  byId.get("center-transport-surface").click();
  await flush();
  await poll();
  byId.get("extend-span-toggle").click();
  const bearing = () => [
    ...["range-label", "guide-timeline-selection", "focus-toggle-meta", "weight-relaxation-toggle-meta",
      "return-meta", "section-window", "center-meta"].map(id => byId.get(id).textContent),
    byId.get("return-action").dataset.depth, env.currentText(), env.localStorage.getItem(storage),
    byId.get("extend-span-toggle")["aria-pressed"],
    ...[env.tail(), env.center(), env.lead()].map(player => [player.state, player.commands.length])
  ];
  const before = bearing();
  assert.equal(env.center().state, 1);
  reveal("section", end("Start"));
  assert.equal(document.activeElement?.dataset.pinGo, right.startPinId);
  assert.equal(owners().length, 2);
  assert.equal(unlinks().length, 2);
  const first = owners().find(node => node.dataset.revealSection === left.id);
  const second = owners().find(node => node.dataset.revealSection === right.id);
  assert.match(first["aria-label"], /End of Test.*Group 1.*hidden.*0:10–0:20/);
  assert.match(second["aria-label"], /Start of Test.*Detail.*0:20–0:40/);
  assert.match(unlinks().find(node => node.dataset.unlinkSectionEndpoint === left.id)["aria-label"],
    /Unlink.*End of Test.*Group 1.*0:10–0:20/);
  reveal("pin", first);
  assert.equal(document.activeElement?.dataset.sectionGo, left.id);
  assert.equal(end("End").dataset.revealPin, right.startPinId);
  assert.deepEqual(bearing(), before);
  reveal("section", end("Start"));
  assert.equal(owners().length, 1);
  assert.equal(unlinks().length, 0);
  reveal("pin", owners()[0]);
  assert.deepEqual(bearing(), before);
  byId.get("extend-span-toggle").click();
  byId.get("center-transport-surface").click();
  await flush();
  await clickSection("0:20–1:00");
  reveal("section", end("Start"));
  assert.equal(document.activeElement?.dataset.pinGo, split.id);
  assert.deepEqual(owners().map(node => node.dataset.revealSection), [other.id]);
  reveal("pin", fields("pin", "linkPin")[0]);
  const targets = byId.get("guide-target");
  assert.equal(targets.value, "", "Two coincident targets cannot be guessed.");
  assert.ok(byId.get("guide-dialog-confirm").disabled);
  const option = id => targets.options.find(o => o.value === id).textContent;
  assert.match(option(unrelated.id), /Separate observation/);
  assert.match(option(right.startPinId), /End of Test.*hidden.*Start of Test.*Detail/);
  byId.get("guide-dialog-cancel").click();
}

// Carry composes a navigation and an edit as a single transaction. Its
// displacement is measured on the map that opened the gesture.
{
  const saved = createGuide("carrytest01");
  const pin = ensurePin(saved, 20, { label: "Here" }).pin;
  const section = createSectionFromTimes(saved, 40, 60, { weighting: 2 }).section;
  let storage = `binary-youtube-reader:v9:${saved.videoId}`;
  const read = () => JSON.parse(env.localStorage.getItem(storage));
  env.localStorage.setItem(storage, JSON.stringify(saved));
  byId.get("youtube-url").value = saved.videoId;
  byId.get("load-video").click();
  await flush(5);
  await poll();
  const tap = (key, altKey = false) => {
    const event = { key, code: "Key" + key.toUpperCase(), altKey };
    env.dispatchDocument("keydown", event);
    env.dispatchDocument("keyup", event);
  };
  const acquire = (lane, attr, id) => {
    const target = descendants(byId.get(lane)).find(n => n.dataset[attr] === id);
    byId.get(lane).dispatch("click", { target });
  };
  const forward = byId.get("step-forward");
  const prediction = byId.get("operator-preview-text");
  const previewCarry = (pattern, control = forward) => {
    const before = [env.currentText(), workingWindow(), acquiredName(), read()];
    control.dispatch("pointerenter");
    env.dispatchDocument("keydown", { key: "Alt", altKey: true });
    assert.equal(prediction.hidden, false);
    assert.match(prediction.textContent, pattern);
    assert.match(control["aria-description"], pattern);
    env.dispatchDocument("keyup", { key: "Alt" });
    assert.doesNotMatch(prediction.textContent, /Carry/);
    assert.ok(!control["aria-description"]);
    control.dispatch("pointerleave");
    assert.deepEqual([env.currentText(), workingWindow(), acquiredName(), read()], before);
  };
  acquire("pin-lane", "pinGo", pin.id);
  assert.equal(acquiredName(), "Pin “Here”");
  assert.match(byId.get("guide-context").title, /Relax Weights · Complete map/);
  previewCarry(/Carry Pin “Here” to 0:30/);
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 250, altKey: true });
  assert.equal(getPin(read(), pin.id).t, 30);
  assert.match(workingWindow(), /0:20–0:30/, "Moving the departure Pin cannot erase the passage.");
  tap("z");
  assert.equal(getPin(read(), pin.id).t, 20);
  assert.equal(env.currentText(), "Current 0:20");
  tap("d", true);
  tap("d");
  assert.equal(env.currentText(), "Current 0:40");
  assert.equal(getPin(read(), pin.id).t, 30, "The unmodified tap no longer carries the Pin.");
  tap("z");
  assert.equal(env.currentText(), "Current 0:30");
  assert.equal(getPin(read(), pin.id).t, 30);
  tap("z");
  assert.equal(env.currentText(), "Current 0:20");
  assert.equal(getPin(read(), pin.id).t, 20);
  acquire("section-lane", "sectionGo", section.id);
  previewCarry(/Carry Section 0:40–1:00 to 0:45–1:05/);
  tap("d", true);
  previewCarry(/Carry Section 0:45–1:05 to 0:50–1:10/);
  tap("d", true);
  await env.delay(320);
  const moved = resolveSection(read(), section.id);
  assert.equal(env.currentText(), "Current 1:00");
  assert.deepEqual([moved.start, moved.end], [50, 70]);
  assert.equal(acquiredName(), "Section 0:50–1:10");
  tap("z");
  assert.equal(acquiredName(), "Section 0:40–1:00");
  assert.equal(env.currentText(), "Current 0:50");
  assert.equal(resolveSection(read(), section.id).start, 40);
  tap("f");
  previewCarry(/Section 0:40–1:00 stays.*Focus/);
  tap("d", true);
  await env.delay(300);
  assert.equal(env.currentText(), "Current 0:55");
  assert.match(byId.get("status").textContent, /Section 0:40–1:00 stays.*Focus/);
  assert.equal(resolveSection(read(), section.id).start, 40);
  tap("z");
  assert.equal(env.currentText(), "Current 0:50");
  // Walk to both synthetic edges. A full translation fits exactly. One
  // Undo returns both the selection's geometry and the point of view.
  const edges = createGuide("bothedges01");
  const middle = createSectionFromTimes(edges, 40, 60).section;
  storage = `binary-youtube-reader:v9:${edges.videoId}`;
  env.localStorage.setItem(storage, JSON.stringify(edges));
  byId.get("youtube-url").value = edges.videoId;
  byId.get("load-video").click();
  await flush(5);
  await poll();
  for (const [key, control, edge, expectedStart, expectedEnd] of [
    ["a", "step-backward", "Range Start", 0, 20],
    ["d", "step-forward", "Range End", 80, 100]
  ]) {
    acquire("section-lane", "sectionGo", middle.id);
    const endpoint = key === "a" ? "startPinId" : "endPinId";
    acquire("pins-list", "pinGo", middle[endpoint]);
    env.dispatchDocument("keydown", { key: "Shift", shiftKey: true });
    assert.match(byId.get(control).title, new RegExp(edge + ".*Nudge.*Section"));
    previewCarry(key === "a" ? /Carry Section 0:40–1:00 to 0:00–0:20/ : /Carry Section 0:40–1:00 to 1:20–1:40/, byId.get(control));
    env.dispatchDocument("keydown", { key, code: "Key" + key.toUpperCase(), altKey: true, shiftKey: true });
    env.dispatchDocument("keyup", { key, code: "Key" + key.toUpperCase() });
    env.dispatchDocument("keyup", { key: "Shift" });
    const shifted = resolveSection(read(), middle.id);
    assert.deepEqual([shifted.start, shifted.end], [expectedStart, expectedEnd]);
    assert.match(byId.get("status").textContent, /Carried Section 0:40–1:00/);
    tap("z");
    assert.equal(resolveSection(read(), middle.id).start, 40);
    assert.equal(env.currentText(), "Current " + (key === "a" ? "0:40" : "1:00"));
  }
}

// A synthetic stop has no Pin to acquire. The surviving edit target must
// remain legible with the Guide closed, even when Current has moved away.
byId.get("youtube-url").value = "stoptest001";
byId.get("load-video").click();
await flush(5);
await poll();
byId.get("refine-forward").click();
byId.get("shift-layer-toggle").click();
byId.get("retain").click();
byId.get("shift-layer-toggle").click();
assert.match(byId.get("step-forward").title, /Range End.*Nudge.*Section 0:00–0:50/);
byId.get("step-forward").click();
assert.equal(env.currentText(), "Current 1:40");
assert.match(byId.get("status").textContent, /Range End.*Nudge.*Section 0:00–0:50/);
assert.match(byId.get("matrix-hint").textContent, /Nudge.*Section 0:00–0:50/);
env.dispatchDocument("keydown", { key: ".", code: "Period" });
env.dispatchDocument("keyup", { key: ".", code: "Period" });
assert.equal(env.currentText(), "Current 1:40");
assert.match(acquiredName(), /^Section 0:00\.04–0:50\.04/);
env.dispatchDocument("keydown", { key: "Escape" });
byId.get("return-action").click();
assert.equal(acquiredName(), "Section 0:00–0:50");
// A subsequent real stop takes acquisition back from the Section.
byId.get("shift-layer-toggle").click();
byId.get("step-backward").click();
assert.equal(env.currentText(), "Current 0:50");
assert.equal(acquiredName(), "Pin 0:50");

console.log("Guide composition smoke passed: a plain click replaces, Shift extends across Pins and Sections alike, extension is monotonic, the one-shot Shift layer composes and is consumed, and Retain retains a composed span as a parent Section containing its children.");
