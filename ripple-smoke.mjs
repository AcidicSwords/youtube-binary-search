import assert from "node:assert/strict";
import { createSmokeEnvironment } from "./smoke-harness.mjs";

const env = createSmokeEnvironment();
const { byId, flush, poll, currentText, dispatchDocument } = env;

await import("./app.js");
window.onYouTubeIframeAPIReady();
await flush();

byId.get("youtube-url").value = "https://youtu.be/dQw4w9WgXcQ";
byId.get("load-video").click();
await flush(5);
await poll();
await flush(3);

const center = env.center();
const tail = env.tail();
const lead = env.lead();
const timelineChildren = byId.get("timeline").children.length;
const acceptedCurrent = currentText();
const historyBefore = byId.get("return-meta").textContent;
const activeSpanBefore = byId.get("section-window").textContent;

const shiftClickTimeline = async clientX => {
  byId.get("timeline").dispatch("click", {
    target: byId.get("timeline"),
    clientX,
    shiftKey: true
  });
  await flush(4);
};
const beginGhost = async direction => {
  dispatchDocument("keydown", { key: "g", code: "KeyG" });
  dispatchDocument("wheel", {
    target: byId.get("timeline"),
    deltaX: 0,
    deltaY: direction === "forward" ? -30 : 30
  });
  await flush(3);
};
const moveGhost = async direction => {
  dispatchDocument("wheel", {
    target: byId.get("timeline"),
    deltaX: 0,
    deltaY: direction === "forward" ? -30 : 30
  });
  await flush(3);
};
const ghostArrow = key => {
  const event = dispatchDocument("keydown", { key, code: key });
  assert.equal(event.defaultPrevented, true);
  dispatchDocument("keyup", { key, code: key });
};
const releaseGhost = async () => {
  dispatchDocument("keyup", { key: "g", code: "KeyG" });
  await flush(3);
};

// An observation has no standing as a navigation. Even when the incoming
// command cannot move, the next idle poll must not promote its Cursor to Go.
for (const key of ["q", "a", "A", "s", "z", "c"]) {
  await shiftClickTimeline(750);
  assert.equal(center.currentTime, 72.5);
  const event = { key, code: "Key" + key.toUpperCase(), shiftKey: key === "A" };
  dispatchDocument("keydown", event);
  dispatchDocument("keyup", event);
  await flush();
  assert.equal(center.currentTime, 0, key + " must return the displaced player to Current.");
  await poll();
  assert.equal(currentText(), acceptedCurrent);
  assert.equal(byId.get("return-meta").textContent, historyBefore);
}
await env.delay(320);
await poll();
assert.equal(currentText(), acceptedCurrent);
assert.equal(byId.get("return-meta").textContent, historyBefore);

// A backward scrub left the observed window before its End. It must not
// manufacture a pair of prospects (the empty Ghost read below checks this).
await shiftClickTimeline(600);
center.currentTime = 20;
await poll();
await flush();
assert.equal(center.currentTime, 0);
assert.equal(center.state, 2);

await shiftClickTimeline(980);

assert.equal(currentText(), acceptedCurrent,
  "Shift-click Ripple leaves committed Current unchanged.");
assert.equal(byId.get("return-meta").textContent, historyBefore,
  "Ripple acquisition creates no semantic history.");
assert.equal(byId.get("section-window").textContent, activeSpanBefore,
  "Ripple acquisition creates no Active Span.");
assert.equal(center.currentTime, 95.5,
  "Ripple reuses Context Duration and independently clips its start at Range.");
assert.equal(center.state, 1, "The shared Context transport observes Ripple.");
assert.match(byId.get("status").textContent, /Ripple observing 1:38.*Current remains 0:00/);

// Ripple introduces no dedicated Timeline object. Ordinary Cursor is the
// sufficient projection of observation away from committed Current.
for (const id of [
  "ripple-address-marker",
  "ripple-context-window-fill",
  "traversal-prospect-layer"
]) assert.equal(byId.has(id), false, `${id} is not a product DOM surface.`);
assert.equal(byId.get("timeline").children.length, timelineChildren,
  "Ripple creates no dynamic Timeline children.");
assert.equal(byId.get("cursor-marker").hidden, false,
  "Ripple observation projects the ordinary Cursor onto the Timeline.");
assert.equal(byId.get("cursor-time").textContent, "1:35.50");

await poll();
await flush(2);
assert.equal(byId.get("panorama-transport-state").textContent, "Context Frame");
assert.equal(tail.currentTime, 95.5);
assert.equal(lead.currentTime, 100);

// Taking over an incomplete Ripple cancels its Context and exposes no future.
// This separates completion-owned publication from cleanup after early publish.
await beginGhost("forward");
assert.match(byId.get("status").textContent, /forward end of the Traversal Trace/);
assert.equal(currentText(), acceptedCurrent,
  "An incomplete Ripple contributes nothing to Ghost.");
dispatchDocument("keydown", { key: "Escape", code: "Escape" });
dispatchDocument("keyup", { key: "g", code: "KeyG" });
await flush(3);

await shiftClickTimeline(980);

const playsBeforeRetarget = center.commands.filter(command => command[0] === "play").length;
await shiftClickTimeline(750);
assert.equal(center.currentTime, 72.5);
assert.equal(
  center.commands.filter(command => command[0] === "play").length,
  playsBeforeRetarget,
  "A later Ripple retargets the one running Context owner."
);
assert.equal(byId.get("timeline").children.length, timelineChildren);
await poll();
assert.equal(tail.currentTime, 72.5);
assert.equal(lead.currentTime, 77.5);

center.currentTime = 78;
await poll();
await flush(3);
assert.equal(center.state, 2);
assert.equal(center.currentTime, 0,
  "Completion restores Current-centred media instead of adopting the Ripple Address.");
assert.equal(currentText(), acceptedCurrent);
assert.equal(byId.get("return-meta").textContent, historyBefore);
assert.match(byId.get("status").textContent, /Ripple completed\. Future endpoints are 1:12\.5 and 1:17\.5/);
assert.equal(byId.get("timeline").children.length, timelineChildren);

// Complete a later Ripple. Its newest endpoint must sit in front of the whole
// earlier batch: forward Ghost is a stack, not a queue.
await shiftClickTimeline(500);
assert.equal(center.currentTime, 47.5);
center.currentTime = 53;
await poll();
await flush(3);
assert.match(byId.get("status").textContent, /Ripple completed\. Future endpoints are 0:47\.5 and 0:52\.5/);
assert.equal(currentText(), acceptedCurrent);

// Automatic Context is off by default. It can be toggled independently
// without interrupting a deliberate Ripple or changing its return point.
const automatic = byId.get("automatic-context");
assert.equal(automatic.checked, false);
await shiftClickTimeline(500);
assert.equal(center.currentTime, 47.5);
assert.equal(currentText(), acceptedCurrent);
for (const enabled of [true, false]) {
  automatic.checked = enabled;
  automatic.dispatch("change");
  await poll();
  assert.equal(center.state, 1);
  assert.equal(byId.get("panorama-transport-state").textContent, "Context Frame");
}
dispatchDocument("keydown", { key: "Escape", code: "Escape" });
await flush(3);
await poll();
assert.equal(center.currentTime, 0);
assert.notEqual(byId.get("panorama-transport-state").textContent, "Context Frame");

// Forward and backward are two directions in one Ghost stream. The first
// forward position is the later Ripple's End because the newest endpoint and
// the last completed Ripple are at the front.
await beginGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:52.5");
assert.equal(byId.get("active-span-fill").dataset.medium, "ghost",
  "Future and historical positions share one Ghost presentation.");
assert.match(byId.get("status").textContent, /Ghost forward.*0:52\.5/);

ghostArrow("ArrowLeft");
assert.equal(currentText(), "Ghost Candidate 0:00",
  "An arrow can reverse a wheel scan from a Ripple future to the Trace pivot.");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:52.5",
  "and moves forward into that same future again without switching readers.");

dispatchDocument("keydown", { key: "Escape", code: "Escape" });
dispatchDocument("keyup", { key: "g", code: "KeyG" });
await flush(3);
assert.equal(currentText(), acceptedCurrent);
assert.equal(byId.get("return-meta").textContent, historyBefore);

dispatchDocument("keydown", { key: "g", code: "KeyG" });
ghostArrow("ArrowRight");
dispatchDocument("keydown", { key: "ArrowRight", code: "ArrowRight", repeat: true });
assert.equal(currentText(), "Ghost Candidate 0:52.5", "One press reads exactly one occurrence.");
assert.equal(byId.get("return-meta").textContent, historyBefore);
await releaseGhost();
assert.equal(currentText(), "Current 0:52.5");
assert.equal(byId.get("return-meta").textContent, "Ghost Traverse",
  "Settling a Ripple future uses canonical Go under the one Ghost history label.");
assert.match(byId.get("status").textContent, /Ghost moved Current to 0:52\.5/);

// The settled future is now on the backward side. From there one held gesture
// can walk back, forward over it, onward into the remaining future, then reverse
// repeatedly without changing action or presentation.
await beginGhost("backward");
assert.equal(currentText(), "Ghost Candidate 0:00");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:52.5");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:47.5");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 1:17.5");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 1:12.5");
await moveGhost("backward");
assert.equal(currentText(), "Ghost Candidate 1:17.5");
await moveGhost("backward");
assert.equal(currentText(), "Ghost Candidate 0:47.5");
await moveGhost("backward");
assert.equal(currentText(), "Ghost Candidate 0:52.5");
await moveGhost("backward");
assert.equal(currentText(), "Ghost Candidate 0:00");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:52.5");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:47.5");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 1:17.5");
await releaseGhost();
assert.equal(currentText(), "Current 1:17.5");
assert.equal(byId.get("return-meta").textContent, "Ghost Traverse");

// Escape owns active Ripple cancellation. Publication happens only on
// successful completion, so there is no incomplete future batch to clean up.
byId.get("automatic-context").checked = true;
byId.get("automatic-context").dispatch("change");
await flush(2);
const currentBeforeCancel = currentText();
await shiftClickTimeline(400);
dispatchDocument("keydown", { key: "Escape", code: "Escape" });
await flush(3);
assert.equal(currentText(), currentBeforeCancel);
assert.equal(center.state, 2);
assert.match(byId.get("status").textContent, /Ripple cancelled/);
assert.equal(byId.get("timeline").children.length, timelineChildren);

// Editing Duration retargets the observation we are hearing, not the
// Current we left behind. Completion must publish exactly the revised pair.
await shiftClickTimeline(400);
const plays = center.commands.filter(([op]) => op === "play").length;
byId.get("context-duration").value = "2";
byId.get("context-duration").dispatch("change");
await flush();
assert.equal(center.currentTime, 39);
assert.equal(center.commands.filter(([op]) => op === "play").length, plays);
await poll();
assert.equal(tail.currentTime, 39);
assert.equal(lead.currentTime, 41);
// Leave the API reporting PLAYING until the requested Pause arrives.
const pause = center.pauseVideo;
const tailBefore = tail.commands.length;
const leadBefore = lead.commands.length;
center.pauseVideo = () => {};
center.currentTime = 41;
await poll();
assert.equal(byId.get("panorama-transport-state").textContent, "Context Frame");
assert.deepEqual(tail.commands.slice(tailBefore).filter(([op]) => op === "place"), [["place", 76.5]]);
assert.deepEqual(lead.commands.slice(leadBefore).filter(([op]) => op === "place"), [["place", 78.5]],
  "Ripple returns directly to the window at Current, without cycling through a stale Offset.");
center.pauseVideo = pause;
center.pauseVideo();
await flush();
assert.equal(currentText(), currentBeforeCancel);
assert.equal(center.currentTime, 77.5);
assert.match(byId.get("status").textContent, /Future endpoints are 0:39 and 0:41/);

await beginGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:41");
const duration = byId.get("context-duration");
duration.value = "4";
duration.dispatch("change");
await flush();
assert.equal(center.currentTime, 39, "A Duration change also follows the held Ghost Candidate.");
await moveGhost("forward");
assert.equal(currentText(), "Ghost Candidate 0:39");
dispatchDocument("keydown", { key: "Escape", code: "Escape" });
await releaseGhost();
assert.equal(currentText(), currentBeforeCancel);

// A running clock, even without its PLAYING message, confirms the
// observation. A later poll at End publishes the same two prospects.
const notify = center.emitState;
center.emitState = () => {};
await shiftClickTimeline(500);
center.emitState = notify;
assert.equal(center.currentTime, 48);
await poll();
center.currentTime = 52;
await poll();
await flush(3);
assert.match(byId.get("status").textContent, /Future endpoints are 0:48 and 0:52/);
assert.equal(currentText(), currentBeforeCancel);

console.log("Ripple smoke passed: ordinary Cursor with no Ripple-specific Timeline object, shared Context, completion-owned newest-first futures, one bidirectional Ghost stream, canonical future settlement, repeated reversal, cancellation, and Current/history non-effects.");
