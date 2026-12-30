import assert from "node:assert/strict";
import { createSmokeEnvironment, fakeScheduler } from "./smoke-harness.mjs";

const env = createSmokeEnvironment({ scheduler: fakeScheduler() });
const { byId, flush, poll, currentText, dispatchDocument } = env;

await import("./app.js");
window.onYouTubeIframeAPIReady();
await flush();

byId.get("youtube-url").value = "https://youtu.be/dQw4w9WgXcQ";
byId.get("load-video").click();
await flush(5);
await poll();

byId.get("automatic-context").checked = false;
byId.get("automatic-context").dispatch("change");
byId.get("timeline").dispatch("click", {
  target: byId.get("timeline"),
  clientX: 500
});
await flush();
assert.equal(currentText(), "Current 0:50");

// Pictures may still be decoding while the hand reaches its next Address.
// The map and labels track the latest candidate. Only release makes a Step.
{
  const marker = byId.get("current-marker");
  const pointer = { target: marker, pointerId: 6, button: 0 };
  const move = clientX => dispatchDocument("pointermove", { ...pointer, clientX });
  const players = [env.tail(), env.center(), env.lead()];
  const pictures = () => players.map(player => player.currentTime);
  const depth = () => Number(byId.get("return-action").dataset.depth);
  const before = depth();
  marker.dispatch("pointerdown", { ...pointer, clientX: 500 });
  move(550);
  assert.deepEqual(pictures(), [45, 55, 65]);
  for (let x = 560; x <= 680; x += 10) move(x);
  await poll();
  assert.deepEqual(pictures(), [45, 55, 65], "A burst only asks for its first picture immediately.");
  assert.equal(marker.style.left, "68%");
  const pending = () => ["tail", "center", "lead"].map(role => byId.get(role + "-meta")["aria-busy"]);
  assert.deepEqual(pending(), ["true", "true", "true"]);
  assert.deepEqual(["tail", "center", "lead"].map(role => byId.get(role + "-meta").textContent),
    ["0:58.00", "1:08.00", "1:18.00"]);
  assert.equal(depth(), before);
  players.forEach(p => { p.deferNextPlacement = true; });
  await env.delay(180);
  players.forEach(p => p.applyPendingPlacement());
  await poll();
  assert.deepEqual(pending(), ["false", "false", "false"], "A still hand can wait for the picture.");
  assert.deepEqual(pictures(), [58, 68, 78], "A stationary grip finishes on the latest candidate.");
  move(610);
  dispatchDocument("pointerup", { ...pointer, clientX: 600 });
  await env.delay(400);
  assert.deepEqual(pictures(), [50, 60, 70], "The release wins over queued previews.");
  assert.equal(currentText(), "Current 1:00");
  assert.equal(depth(), before + 1);
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:50");

  marker.dispatch("pointerdown", { ...pointer, clientX: 500 });
  move(710);
  move(850);
  dispatchDocument("keydown", { key: "Escape" });
  await env.delay(400);
  assert.deepEqual(pictures(), [40, 50, 60]);
  assert.equal(depth(), before);
}

const forward = byId.get("step-forward");

// A single Nudge is much smaller than the drift allowed during playback.
// A wide Step Distance cannot make the previous three pictures current.
{
  const players = [env.tail(), env.center(), env.lead()];
  const pending = () => ["tail", "center", "lead"].map(role => byId.get(role + "-meta")["aria-busy"]);
  const lead = byId.get("lead-player-surface");
  players.forEach(player => { player.deferNextPlacement = true; });
  const nudge = { key: ".", code: "Period" };
  dispatchDocument("keydown", nudge);
  dispatchDocument("keyup", nudge);
  assert.deepEqual(players.map(player => player.currentTime), [40, 50, 60]);
  assert.deepEqual(pending(), ["true", "true", "true"]);
  assert.equal(lead["aria-disabled"], "true");
  players.forEach(player => player.applyPendingPlacement());
  await poll();
  assert.deepEqual(pending(), ["false", "false", "false"]);
  assert.equal(lead["aria-disabled"], "false");
  for (const state of [-1, 5, 3]) {
    env.lead().state = state;
    lead.click();
    assert.equal(env.center().currentTime, 50 + 1 / 24, "The clock alone cannot offer a picture.");
  }
  env.lead().state = 2;
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:50");
}

// A new press on a picture needs a matching Frame. Once a Step is under
// way the hand drives its repeats, even when the next picture is late.
{
  const lead = byId.get("lead-player-surface");
  const clock = role => byId.get(role + "-meta");
  const pending = role => clock(role)["aria-busy"];
  const before = Number(byId.get("return-action").dataset.depth);
  env.lead().deferNextPlacement = env.center().deferNextPlacement = true;
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 300 });
  await poll();
  assert.equal(currentText(), "Current 0:30");
  assert.equal(clock("lead").textContent, "0:40");
  assert.equal(pending("lead"), "true");
  assert.equal(pending("center"), "true");
  assert.equal(pending("tail"), "false");
  assert.equal(lead["aria-disabled"], "true");
  lead.click();
  assert.equal(currentText(), "Current 0:30", "A previous picture cannot place a new Step.");
  const now = Date.now;
  try {
    const start = now();
    Date.now = () => start + 4000;
    await poll();
    await env.delay(300);
    assert.equal(currentText(), "Current 0:30", "A stationary old clock is never a native scrub.");
    env.center().currentTime = 28.75;
    await poll();
    await env.delay(300);
    assert.equal(currentText(), "Current 0:30", "A late preceding keyframe still belongs to the seek.");
    assert.equal(Number(byId.get("return-action").dataset.depth), before + 1);
  } finally {
    Date.now = now;
  }
  env.center().applyPendingPlacement();
  env.lead().applyPendingPlacement();
  await poll();
  assert.equal(pending("lead"), "false");
  assert.equal(pending("center"), "false");
  assert.equal(lead["aria-disabled"], "false");
  // The clock can still be right when a picture starts buffering.
  env.lead().state = 3;
  lead.click();
  assert.equal(currentText(), "Current 0:30", "Read again at the press, even between ticks.");
  env.lead().state = 2;
  env.lead().deferNextPlacement = true;
  lead.dispatch("pointerdown", { button: 0, pointerId: 14 });
  assert.equal(currentText(), "Current 0:40");
  assert.equal(pending("center"), "false", "An immediate placement needs no cue.");
  assert.equal(pending("lead"), "true");
  await env.delay(350);
  dispatchDocument("pointerup", { pointerId: 14 });
  assert.equal(currentText(), "Current 1:00");
  env.lead().applyPendingPlacement();
  await poll();
  assert.equal(clock("lead").textContent, "1:10");
  assert.equal(pending("lead"), "true", "The older 0:50 placement cannot acknowledge 1:10.");
  env.lead().currentTime = 70;
  await poll();
  assert.equal(pending("lead"), "false");
  assert.equal(Number(byId.get("return-action").dataset.depth), before + 2);
  assert.equal(pending("center"), "false");
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:30");
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:50");
}

// Escape stops the physical hold AND the coalescing window. A later
// keyup, repeat or timer can't move the reader or start Automatic Context.
{
  const context = byId.get("automatic-context");
  context.checked = true;
  context.dispatch("change");
  const plays = () => env.center().commands.filter(([name]) => name === "play").length;
  const depth = () => Number(byId.get("return-action").dataset.depth);
  const d = { key: "d", code: "KeyD" };
  const a = { key: "a", code: "KeyA" };
  const pointer = { button: 0, pointerId: 19 };
  for (const route of ["key", "roll", "pointer", "tap", "blur"]) {
    const before = depth();
    const count = plays();
    if (route === "pointer") forward.dispatch("pointerdown", pointer);
    else dispatchDocument("keydown", d);
    if (route === "roll") dispatchDocument("keydown", a);
    else if (route === "tap" || route === "blur") dispatchDocument("keyup", d);
    else await env.delay(350);
    const stopped = currentText();
    const passage = byId.get("section-window").textContent;
    if (route === "blur") env.windowListeners.get("blur").forEach(fn => fn());
    else dispatchDocument("keydown", { key: "Escape" });
    assert.equal(byId.get("active-span-fill").dataset.pending, "false", route);
    assert.equal(forward.classList.contains("is-step-held"), false);
    dispatchDocument("keydown", { ...d, repeat: true });
    await env.delay(550);
    dispatchDocument("keyup", d);
    dispatchDocument("keyup", a);
    dispatchDocument("pointerup", pointer);
    await env.delay(300);
    assert.equal(currentText(), stopped, route);
    assert.equal(byId.get("section-window").textContent, passage, route);
    assert.equal(plays(), count, "A stopped " + route + " stays silent.");
    assert.equal(depth(), before + 1);
    byId.get("return-action").click();
    assert.equal(currentText(), "Current 0:50");
  }
  context.checked = false;
  context.dispatch("change");
}

forward.dispatch("pointerdown", { button: 0, pointerId: 7 });
assert.equal(currentText(), "Current 1:00", "Pointer press must Step immediately.");
assert.equal(forward.classList.contains("is-step-held"), true);

await env.delay(249);
assert.equal(currentText(), "Current 1:00");
await env.delay(1);
assert.equal(currentText(), "Current 1:10", "Repeat begins 250 ms after the press.");
await env.delay(99);
assert.equal(currentText(), "Current 1:10");
await env.delay(1);
assert.equal(currentText(), "Current 1:20", "Further repeats are 100 ms apart.");
assert.equal(
  env.center().currentTime,
  80,
  "Held Step must move the visible Center on each repeat, not only its semantic marker."
);
// Predictive chrome answers "what would this do" and "where would it land".
// While the operator is being performed several times a second, the movement
// itself is answering, and every one of these elements recomputes on every
// repeat -- which is what drew streaks across the map. Pressing the control
// also focuses it, and focus arms the operator preview, so the whole
// predictive apparatus must be checked, not only the Step targets.
assert.deepEqual(
  [
    "backward-target-marker",
    "forward-target-marker",
    "action-preview-fill",
    "preview-current-marker"
  ].filter(id => byId.get(id).hidden !== true),
  [],
  "No predictive chrome may be drawn while a Step gesture is running."
);

const sidePlacesBeforeRelease = {
  center: env.center().commands.filter(command => command[0] === "place").length,
  tail: env.tail().commands.filter(command => command[0] === "place").length,
  lead: env.lead().commands.filter(command => command[0] === "place").length
};
dispatchDocument("pointerup", { button: 0, pointerId: 7 });
await flush();
assert.equal(forward.classList.contains("is-step-held"), false);
assert.equal(byId.get("forward-target-marker").hidden, false,
  "Releasing the gesture restores the Step targets.");
assert.equal(env.center().currentTime, 80);
assert.equal(
  env.center().commands.filter(command => command[0] === "place").length,
  sidePlacesBeforeRelease.center,
  "Gesture settlement must not place an already aligned Center a second time."
);
assert.equal(
  env.tail().commands.filter(command => command[0] === "place").length,
  sidePlacesBeforeRelease.tail,
  "Gesture settlement must not translate Tail a second time."
);
assert.equal(
  env.lead().commands.filter(command => command[0] === "place").length,
  sidePlacesBeforeRelease.lead,
  "Gesture settlement must not translate Lead a second time."
);

byId.get("return-action").click();
await flush();
assert.equal(
  currentText(),
  "Current 0:50",
  "Undo must revert the entire held-button Step gesture in one operation."
);
assert.equal(env.center().currentTime, 50);

forward.dispatch("keydown", { key: "Enter", code: "Enter" });
assert.equal(
  currentText(),
  "Current 1:00",
  "Enter on a focused Step control must Step immediately on keyboard press."
);
await env.delay(375);
await flush();
assert.equal(
  currentText(),
  "Current 1:20",
  "Holding Enter on a focused Step control must use the same application cadence."
);
forward.dispatch("keyup", { key: "Enter", code: "Enter" });
await flush();
byId.get("return-action").click();
await flush();
assert.equal(
  currentText(),
  "Current 0:50",
  "A held keyboard control press must remain one Undo transaction."
);

for (const pointerId of [8, 9]) {
  forward.dispatch("pointerdown", { button: 0, pointerId });
  forward.dispatch("pointerup", { button: 0, pointerId });
  if (pointerId === 8) await env.delay(180);
}
assert.equal(currentText(), "Current 1:10");
await env.delay(300);
await flush();
byId.get("return-action").click();
await flush();
assert.equal(
  currentText(),
  "Current 0:50",
  "Undo must also revert a rapid sequence of repeated Step taps."
);

// The same cadence on the Step hotkey is the same operation and owes the same
// one transaction. Releasing a keyboard tap used to settle on the spot, so three
// quick presses of `d` became three entries while three clicks were one -- the
// route decided the history depth, which is not something a route may decide.
for (let index = 0; index < 3; index += 1) {
  dispatchDocument("keydown", { key: "d", code: "KeyD" });
  await flush(2);
  dispatchDocument("keyup", { key: "d", code: "KeyD" });
  await flush(2);
}
assert.equal(currentText(), "Current 1:20", "Three hotkey taps Step three times.");
await env.delay(300);
await flush();
byId.get("return-action").click();
await flush();
assert.equal(
  currentText(),
  "Current 0:50",
  "A rapid hotkey sequence is one transaction, exactly as the same taps on the control are."
);

// While the keys are up but the sequence is open, the next preview must
// know both the visited envelope and the original Active Span anchor.
{
  const press = key => {
    const code = "Key" + key.toUpperCase();
    dispatchDocument("keydown", { key, code });
    dispatchDocument("keyup", { key, code });
  };
  const extent = id => {
    const { left, width } = byId.get(id).style;
    return [left, width];
  };
  const depth = Number(byId.get("return-action").dataset.depth);
  // The preceding Go established 0–50. A shifted return to zero reaches
  // its anchor and collapses the relation, with no phantom travel band.
  const back = byId.get("step-backward");
  dispatchDocument("keydown", { key: "Shift", code: "ShiftLeft", shiftKey: true });
  back.dispatch("pointerenter");
  assert.equal(byId.get("preview-current-marker").style.left, "0%");
  assert.equal(byId.get("action-preview-fill").hidden, true);
  dispatchDocument("keydown", { key: "A", code: "KeyA", shiftKey: true });
  dispatchDocument("keyup", { key: "A", code: "KeyA", shiftKey: true });
  dispatchDocument("keyup", { key: "Shift", code: "ShiftLeft" });
  back.dispatch("pointerleave");
  assert.equal(currentText(), "Current 0:00");
  assert.equal(byId.get("active-span-fill").hidden, true);
  byId.get("return-action").click();

  press("d");
  back.dispatch("pointerenter");
  assert.deepEqual(extent("action-preview-fill"), ["50%", "10%"],
    "D then A would retain only the visited 50–60, even after arriving from zero.");
  assert.deepEqual(extent("active-span-fill"), ["0%", "60%"], "Preview moves nothing.");
  press("a");
  assert.deepEqual(extent("active-span-fill"), ["50%", "10%"]);
  assert.equal(byId.get("active-span-fill").dataset.pending, "true",
    "The surviving extent is still part of the open Step gesture.");
  forward.dispatch("pointerenter");
  assert.deepEqual(extent("action-preview-fill"), ["0%", "60%"],
    "A third tap still measures from the original frame.");
  press("d");
  assert.deepEqual(extent("active-span-fill"), ["0%", "60%"]);
  assert.equal(Number(byId.get("return-action").dataset.depth), depth + 1);
  await env.delay(300);
  assert.equal(byId.get("active-span-fill").dataset.pending, "false");
  assert.deepEqual(extent("active-span-fill"), ["0%", "60%"], "Settlement keeps the drawn extent.");
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:50");
}

// The latch belongs to the next matrix press. A physically unshifted D
// remains Step even while the latched button displays Next Pin.
byId.get("shift-layer-toggle").click();
dispatchDocument("keydown", { key: "d", code: "KeyD" });
assert.equal(currentText(), "Current 1:00");
assert.equal(byId.get("shift-layer-state").textContent, "On");
byId.get("shift-layer-toggle").click();

// Roll Shift down before the D key comes up. The character changes case,
// but the same physical key must end the gesture.
dispatchDocument("keydown", { key: "Shift", code: "ShiftLeft", shiftKey: true });
dispatchDocument("keyup", { key: "D", code: "KeyD", shiftKey: true });
assert.equal(forward.classList.contains("is-step-held"), false);
await env.delay(360);
assert.equal(currentText(), "Current 1:00", "Releasing D while holding Shift ends repetition.");
dispatchDocument("keydown", { key: "T", code: "KeyT", shiftKey: true });
dispatchDocument("keydown", { key: "F", code: "KeyF", shiftKey: true });
assert.equal(byId.get("focus-toggle-label").textContent, "Unfocus",
  "Holding Shift through Retain Section and Focus preserves the unchanged F operator.");
dispatchDocument("keyup", { key: "Shift", code: "ShiftLeft" });

// A later command has taken ownership even if the operating system is
// still sending repeats from the preceding key.
dispatchDocument("keydown", { key: "d", code: "KeyD" });
dispatchDocument("keydown", { key: "q", code: "KeyQ" });
const refined = currentText();
dispatchDocument("keydown", { key: "d", code: "KeyD", repeat: true });
assert.equal(currentText(), refined);
assert.equal(forward.classList.contains("is-step-held"), false);
dispatchDocument("keyup", { key: "d", code: "KeyD" });

console.log("Step gesture smoke passed: captured and fallback pointer release, keyboard hold, and human-cadence rapid taps on control and hotkey alike each retain one-operation Undo.");
