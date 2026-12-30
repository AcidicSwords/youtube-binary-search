import assert from "node:assert/strict";
import { createSmokeEnvironment } from "./smoke-harness.mjs";
import { createGuide, ensurePin } from "./guide.js";

const env = createSmokeEnvironment();
const { byId, flush, poll, dispatchDocument, currentText } = env;

await import("./app.js");
window.onYouTubeIframeAPIReady();
await flush();

byId.get("youtube-url").value = "https://youtu.be/dQw4w9WgXcQ";
byId.get("load-video").click();
await flush(5);
await poll();
await flush(3);

byId.get("automatic-context").checked = false;
byId.get("automatic-context").dispatch("change");
for (const clientX of [250, 500]) {
  byId.get("timeline").dispatch("click", {
    target: byId.get("timeline"),
    clientX
  });
  await flush();
}
assert.equal(currentText(), "Current 0:50");
assert.match(byId.get("section-window").textContent, /0:25–0:50/);

const center = env.center();
const tail = env.tail();
const lead = env.lead();
byId.get("center-transport-surface").click();
await flush();
assert.match(byId.get("status").textContent, /Playing through Range/);

// The IFrame clock can advance between two reads in one poll. A stable
// picture supplies the rate choice, both offsets and every projected operand.
await poll();
{
  const players = [tail, center, lead];
  const reads = [0, 0, 0];
  const times = [49.85, 50.1, 50.35];
  try {
    players.forEach((player, i) => {
      player.getCurrentTime = () => times[i] + 0.017 * reads[i]++;
    });
    await poll();
    assert.deepEqual(reads, [1, 1, 1]);
    for (const id of ["center-meta", "cursor-time"]) {
      assert.equal(byId.get(id).textContent, "0:50.10");
    }
    assert.equal(byId.get("pin-at-cursor").textContent, "Cursor 0:50.10");
    assert.match(byId.get("section-at-cursor").textContent, /0:25–0:50\.10$/);
    assert.equal(byId.get("retain-meta").textContent, "0:50.10\nCursor");
    assert.match(byId.get("step-forward-meta").textContent, /^to 1:00\.10\n/);
    for (const id of ["tail-offset-state", "lead-offset-state"]) {
      assert.equal(byId.get(id).textContent, "0.25s");
    }
    // A view-only redraw must not move Cursor ahead of the two bounds.
    for (let i = 0; i < 2; i++) {
      dispatchDocument("keydown", { key: "x", code: "KeyX" });
      dispatchDocument("keyup", { key: "x", code: "KeyX" });
      assert.equal(byId.get("cursor-time").textContent, byId.get("center-meta").textContent);
      assert.equal(byId.get("pin-at-cursor").textContent, "Cursor 0:50.10");
    }
  } finally {
    for (const player of players) delete player.getCurrentTime;
  }
}

// A confirmed Center restart can release the two paused sides in the
// same turn. Waiting for a poll would add up to another tick of drift.
{
  const states = () => [tail.state, center.state, lead.state];
  const commands = [tail, lead].map(player => player.commands.length);
  center.state = 3;
  center.emitState(3);
  await flush();
  assert.deepEqual(states(), [2, 3, 2], "Both sides wait before the next poll.");
  await poll();
  await flush();
  assert.deepEqual(states(), [2, 3, 2]);
  center.state = 1;
  center.emitState(1);
  await flush();
  assert.deepEqual(states(), [1, 1, 1], "Both sides resume before the next poll.");
  await poll();
  for (const [i, side] of [tail, lead].entries()) {
    const actions = side.commands.slice(commands[i]).map(([op]) => op);
    assert.deepEqual(actions.filter(op => op !== "rate"), ["pause", "mute", "play"],
      "An intact picture needs no new seek or second Play.");
  }
}

center.currentTime = 58;
tail.currentTime = 54;
lead.currentTime = 66;
await poll();

assert.equal(byId.get("active-span-fill").dataset.live, "true");
assert.equal(byId.get("neighborhood-backward-bound").dataset.live, "true");
assert.equal(byId.get("neighborhood-forward-bound").dataset.live, "true");
assert.equal(
  currentText(),
  "Current 0:50",
  "Live playback projection must not commit semantic Current before pause."
);

const placements = player => player.commands.filter(([op]) => op === "place").map(([, time]) => time);
const tailStart = placements(tail).length;
const leadStart = placements(lead).length;
const pausesBeforeSpace = {
  center: center.commands.filter(command => command[0] === "pause").length,
  tail: tail.commands.filter(command => command[0] === "pause").length,
  lead: lead.commands.filter(command => command[0] === "pause").length
};
dispatchDocument("keydown", { key: " ", code: "Space" });
await flush();
await poll();

assert.equal(currentText(), "Current 0:58");
assert.equal(byId.get("section-window").textContent, "Active Span 0:25–0:58");
assert.equal(byId.get("active-span-fill").dataset.live, "false");
assert.equal(
  center.commands.filter(command => command[0] === "pause").length,
  pausesBeforeSpace.center + 1
);
assert.equal(
  tail.commands.filter(command => command[0] === "pause").length,
  pausesBeforeSpace.tail + 1
);
assert.equal(
  lead.commands.filter(command => command[0] === "pause").length,
  pausesBeforeSpace.lead + 1
);

assert.deepEqual(placements(tail).slice(tailStart), [48]);
assert.deepEqual(placements(lead).slice(leadStart), [68],
  "Pause goes straight to the new Step Frame without seeking through the departure.");

// Focus turns the Active Span into the sole playback loop operand.
byId.get("focus-toggle").click();
await flush();
assert.equal(byId.get("range-label").textContent, "0:25–0:58");
assert.equal(byId.get("focus-toggle-label").textContent, "Unfocus");
assert.deepEqual(placements(tail).slice(tailStart), [48], "Focus keeps an unchanged Step picture.");
assert.deepEqual(placements(lead).slice(leadStart), [68, 58], "Focus clips Lead once at Range End.");

byId.get("switch-end").click();
await flush();
assert.equal(currentText(), "Current 0:25");

byId.get("center-transport-surface").click();
await flush();
assert.equal(center.state, 1);
center.currentTime = 25;
await poll();

const historyDepth = () => Number(byId.get("return-action").dataset.depth);
const historyBeforeWrap = historyDepth();
assert.ok(historyBeforeWrap > 0);
const placesBeforeWrap = {
  tail: tail.commands.filter(command => command[0] === "place").length,
  lead: lead.commands.filter(command => command[0] === "place").length
};
center.currentTime = 58;
await poll();

assert.equal(center.currentTime, 25, "Proper Range playback must wrap to Range start.");
assert.equal(currentText(), "Current 0:25", "A Range wrap must not commit Current.");
assert.match(byId.get("section-window").textContent, /0:25–0:58/);
assert.equal(historyDepth(), historyBeforeWrap, "A wrap must create no Undo entry.");
assert.equal(byId.get("return-meta").textContent, "Playback", "Undo would settle and reverse the live passage first.");
assert.equal(
  tail.commands.filter(command => command[0] === "place").length,
  placesBeforeWrap.tail,
  "Tail has no backward extent at Range start and must not be placed outside Range."
);
assert.equal(
  lead.commands.filter(command => command[0] === "place").length,
  placesBeforeWrap.lead + 1,
  "A Range wrap must rebase Lead exactly once."
);

// An ENDED delayed past a poll-owned wrap describes the preceding pass.
center.currentTime = 26;
const afterWrap = center.commands.length;
center.emitState(0);
await flush();
assert.equal(center.currentTime, 26, "A duplicate ENDED cannot rewind the next pass.");
assert.equal(center.commands.length, afterWrap);
center.emitState(3);
await flush();
center.currentTime = 58;
await poll();
await flush();
assert.equal(center.currentTime, 25, "Late BUFFERING cannot suppress the next crossing.");
assert.equal(historyDepth(), historyBeforeWrap);

const placesBeforeEnded = {
  tail: tail.commands.filter(command => command[0] === "place").length,
  lead: lead.commands.filter(command => command[0] === "place").length
};
center.currentTime = 58;
center.emitState(0);
await flush();
assert.equal(center.currentTime, 25, "YouTube ENDED must use the same Range-wrap owner.");
assert.equal(
  tail.commands.filter(command => command[0] === "place").length,
  placesBeforeEnded.tail
);
assert.equal(
  lead.commands.filter(command => command[0] === "place").length,
  placesBeforeEnded.lead + 1
);

// Stop inside the focused Range, then Unfocus. The Range stack restores the
// full video without changing the source-contiguous playback settlement.
center.currentTime = 30;
dispatchDocument("keydown", { key: " ", code: "Space" });
await flush();
assert.equal(currentText(), "Current 0:30");
assert.equal(historyDepth(), historyBeforeWrap + 1, "The complete series of wraps settles once.");
byId.get("focus-toggle").click();
await flush();
assert.equal(byId.get("range-label").textContent, "0:00–1:40");

// Full-video playback has no internal Range wrap and settles at source end.
dispatchDocument("keydown", { key: " ", code: "Space" });
await flush();
center.currentTime = 100;
center.emitState(0);
await flush();
assert.equal(center.currentTime, 100);
assert.equal(currentText(), "Current 1:40");

// Video Cartography is a video player before it is anything else. Variable-speed
// playback is an established capability, and the Panorama -- experimental, and
// arguably a better way to see ahead and behind -- may not cost the reader that
// capability. Shift carries a rate on the play command; the sides suspend
// because no side rate holds their offset once Center's rate changes.
const sidePlays = () => tail.commands.filter(command => command[0] === "play").length
  + lead.commands.filter(command => command[0] === "play").length;

// The suite arrives here at the very end of the video, where a play command has
// nothing to play. Return to somewhere playable first.
byId.get("full-video-range").click();
await flush(3);
byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 300 });
await flush(3);
await poll();

const rateSelect = byId.get("playback-rate");
assert.deepEqual(
  rateSelect.options.map(option => Number(option.value)),
  center.getAvailablePlaybackRates(),
  "The offered rates are exactly what this player reports it can play: no ladder is assumed."
);
assert.equal(rateSelect.value, "2", "It defaults to the nearest offered rate to 2x.");

const settle = async () => {
  await flush(4);
  await poll();
  await flush(4);
  await poll();
};

// Pause can arrive before a slow iframe has confirmed Play. The second
// Space releases the reader now and owns that late confirmation once.
{
  const depth = historyDepth();
  center.deferNextPlayState = true;
  center.rate = 1.5; // Rate confirmation precedes Center's PLAYING.
  dispatchDocument("keydown", { key: " ", code: "Space" });
  const pending = [tail, lead].map(side => side.commands.length);
  await flush();
  await poll();
  for (const [i, side] of [tail, lead].entries()) {
    assert.deepEqual(side.commands.slice(pending[i]).filter(([op]) => op !== "rate"), [],
      "A paused reading before Play confirmation cannot cancel the side starts.");
  }
  assert.equal(byId.get("panorama-window-fill").hidden, true);
  assert.equal(byId.get("center-transport-surface")["aria-label"], "Pause");
  dispatchDocument("keydown", { key: " ", code: "Space" });
  await flush();
  assert.equal(byId.get("center-transport-surface")["aria-pressed"], "false");
  center.applyPendingPlayState();
  await settle();
  assert.equal(center.state, 2);
  assert.equal(currentText(), "Current 0:30");
  assert.equal(historyDepth(), depth);
}

// A clock can confirm an owned start or stop even if the notification
// disappears. A late start still belongs to the second Space that cancelled it.
{
  const toggle = () => dispatchDocument("keydown", { key: " ", code: "Space" });
  const button = byId.get("center-transport-surface");
  const emit = center.emitState;
  const depth = historyDepth();
  center.emitState = () => {};
  try {
    center.deferNextPlayState = true;
    toggle();
    toggle();
    center.applyPendingPlayState();
    await settle();
    assert.equal(center.state, 2);
    assert.equal(historyDepth(), depth);

    toggle();
    center.state = 3;
    await settle();
    toggle();
    await settle();
    assert.equal(button["aria-pressed"], "false", "Pause while buffering also releases the reader.");

    toggle();
    await settle();
    center.currentTime = 32;
    await poll();
    toggle();
    await settle();
    assert.equal(button["aria-pressed"], "false");
    assert.equal(currentText(), "Current 0:32");
    assert.equal(historyDepth(), depth + 1);
  } finally {
    center.emitState = emit;
  }
  byId.get("return-action").click();
  await settle();
  assert.equal(currentText(), "Current 0:30");
}

dispatchDocument("keydown", { key: " ", code: "Space" });
await settle();
assert.equal(center.rate, 1, "Plain Space plays Center at 1x.");
dispatchDocument("keydown", { key: " ", code: "Space" });
await settle();

const sidePlaysBeforeShift = sidePlays();
dispatchDocument("keydown", { key: " ", code: "Space", shiftKey: true });
await settle();
assert.equal(center.rate, 2, "Shift+Space plays Center at the configured rate.");
assert.equal(center.state, 1, "Center is running.");
assert.equal(sidePlays(), sidePlaysBeforeShift,
  "and the Panorama suspends rather than drifting: no side is asked to play.");

// Suspension is a condition, not a single command. Later ticks must not find
// Center running and start the sides cycling behind it.
await settle();
await settle();
assert.equal(sidePlays(), sidePlaysBeforeShift,
  "The Panorama stays suspended for as long as Center's rate is not 1x.");

dispatchDocument("keydown", { key: " ", code: "Space", shiftKey: true });
await settle();
assert.equal(center.rate, 2,
  "Settling playback pauses its transport without issuing an unrelated rate command.");
assert.equal(center.state, 2);

// The rate is a stored preference, and changing it during a Shift playback
// retunes that playback rather than starting another.
dispatchDocument("keydown", { key: " ", code: "Space", shiftKey: true });
await flush(4);
rateSelect.value = "1.5";
rateSelect.dispatch("change", { target: rateSelect });
await flush(3);
assert.equal(center.rate, 1.5, "Choosing a rate mid-playback retunes that playback.");
assert.equal(
  JSON.parse(env.localStorage.values.get("binary-youtube-reader:preferences:v1")).playbackRate,
  1.5,
  "The chosen rate is remembered."
);

// Active policy changes stay inside this one Playback transaction. Switching
// from fixed Shift to Textured changes both policy dimensions together, and
// switching back suspends only Panorama rather than settling Playback.
const historyBeforePolicyChanges = byId.get("return-meta").textContent;
const sidePlaysBeforeTextured = sidePlays();
byId.get("textured-playback").checked = true;
byId.get("textured-playback").dispatch("change", { target: byId.get("textured-playback") });
await flush(4); await poll(); await flush(2);
assert.equal(center.state, 1, "Fixed to Textured keeps the active Playback running.");
assert.equal(center.rate, 1, "Neutral Effective Weight resolves the Textured rate to 1x.");
assert.ok(sidePlays() > sidePlaysBeforeTextured,
  "The same atomic transition restores Panorama when the confirmed rate is eligible.");
assert.equal(byId.get("return-meta").textContent, historyBeforePolicyChanges,
  "Reconfiguring an active Playback creates no Session history.");

byId.get("textured-playback").checked = false;
byId.get("textured-playback").dispatch("change", { target: byId.get("textured-playback") });
await flush(4); await poll(); await flush(2);
assert.equal(center.state, 1, "Textured to fixed also keeps the Playback transaction running.");
assert.equal(center.rate, 1.5, "The retained fixed wish is restored.");
assert.equal(byId.get("panorama-transport-state").textContent, "Panorama suspended",
  "Returning to fixed Shift changes observation policy back to Center-only.");
assert.equal(byId.get("return-meta").textContent, historyBeforePolicyChanges);

// YouTube commonly reports only 1x until the iframe has entered playback, so an
// offer read once at load would strand the control at 1x for the session.
// Unknown is not unsupported: the offer is re-read, and the stored wish returns
// to the rate it asked for as soon as that rate is actually offered.
rateSelect.value = "2";
rateSelect.dispatch("change", { target: rateSelect });
await flush(3);
center.getAvailablePlaybackRates = () => [1];
await poll();
await flush(3);
assert.deepEqual(rateSelect.options.map(option => option.value), ["1", "2"],
  "The control distinguishes the only offered rate from the retained fixed wish.");
assert.match(rateSelect.options[1].textContent, /wish/);
assert.match(byId.get("playback-rate-value").textContent, /2.*wish.*1.*offered/);
center.getAvailablePlaybackRates = () => [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
await poll();
await flush(3);
assert.deepEqual(rateSelect.options.map(option => Number(option.value)),
  [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
  "A later, fuller offer replaces it.");
assert.equal(rateSelect.value, "2",
  "and the remembered wish returns to the rate it asked for.");

// Following weighting: the rate is read off the map at the Address being watched,
// so it changes as playback crosses Section boundaries. Weight says how much
// attention ground is owed; rate runs opposite to it.
{
  const { descendants } = await import("./smoke-harness.mjs");
  byId.get("full-video-range").click();
  await flush(3);
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 200 });
  await env.delay(350); await flush(3);
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 400 });
  await env.delay(350); await flush(3);
  byId.get("section-retain-form").dispatch("submit");
  await flush(3);
  byId.get("release").click();
  await flush(3);

  const rows = descendants(byId.get("sections-list")).filter(node => node.dataset.sectionGo);
  byId.get("sections-list").dispatch("click", { target: rows[0] });
  await env.delay(350); await flush(3);
  // Weight is assigned in the Guide, where the value lives.
  const weightSelect = descendants(byId.get("sections-list"))
    .find(node => node.dataset.sectionWeighting !== undefined);
  weightSelect.value = "2";
  byId.get("sections-list").dispatch("change", { target: weightSelect });
  await env.delay(350);
  await flush(3);

  byId.get("textured-playback").checked = true;
  byId.get("textured-playback").dispatch("change", { target: byId.get("textured-playback") });
  await flush(3);
  assert.equal(byId.get("playback-rate").disabled, true,
    "The fixed rate is not what Shift uses while the rate follows weight, and says so.");

  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 50 });
  await env.delay(350); await flush(3);
  env.document.activeElement = null;
  dispatchDocument("keydown", { key: " ", code: "Space", shiftKey: true });
  await flush(4); await poll();
  assert.equal(center.rate, 1,
    "Ground nobody deformed plays at the speed it always did.");

  center.currentTime = 25;
  await poll(); await flush(2);
  // One rate step per octave of Weight: a 2x Section plays at 0.75x, not the
  // 0.5x an exact inversion would ask for. The aim is a readable texture, not
  // constant Timeline velocity.
  assert.equal(center.rate, 0.75,
    "Crossing into expanded ground slows the playback by one step without restarting it.");

  // Following Weight is a Panorama observation, not a Center-only one.
  //
  // The sides sit one rate rung either side of Center, so they hold their
  // relation at any Center the ladder can surround -- which is the whole reason
  // the texture is one step per octave rather than an inverse. This used to
  // declare Center-only, so choosing to follow Weight meant choosing to lose the
  // Panorama, and the two could never be used together.
  await flush(2);
  assert.notEqual(byId.get("panorama-transport-state").textContent, "Panorama suspended",
    "A weighted playback keeps its Panorama.");
  assert.match(byId.get("panorama-rate-state").textContent,
    /Tail 0\.5× · Center 0\.75× · Lead 1×/,
    "and the sides sit exactly one rung either side of the weighted Center.");
  const insideRate = center.rate;

  center.currentTime = 60;
  await poll(); await flush(2);
  assert.equal(center.rate, 1, "and leaving it returns to neutral.");

  // Only a bucket change reaches the player: the ladder is coarse on purpose.
  const commandsBefore = center.commands.length;
  center.currentTime = 61;
  await poll(); await flush(2);
  center.currentTime = 62;
  await poll(); await flush(2);
  assert.equal(center.commands.length, commandsBefore,
    "Staying inside one bucket issues no player command at all.");

  // Following Weight is a Panorama observation, not a Center-only one.
  //
  // The sides sit one rate rung either side of Center, so they hold their
  // relation at any Center the ladder can surround -- which is the whole reason
  // the texture is one step per octave rather than an inverse. This used to
  // declare Center-only, so choosing to follow Weight meant choosing to lose the
  // Panorama, and the two features could never be used together.
  const sidePlaysAtNeutral = sidePlays();
  center.currentTime = 25;
  await poll(); await flush(2);
  assert.equal(center.rate, insideRate);
  assert.ok(sidePlays() >= sidePlaysAtNeutral,
    "The Panorama continues across the whole Textured Playback rather than folding at boundaries.");

  dispatchDocument("keydown", { key: " ", code: "Space", shiftKey: true });
  await settle();
  assert.equal(center.rate, insideRate,
    "Ending playback pauses its transport without issuing an unrelated native-rate command.");
  assert.equal(center.state, 2, "Ending Textured Playback still pauses Center exactly.");
}

// Setup jumps visit 20, 80, 60. Play from 60 through one or two wraps
// and stop at 25. Only a complete intervening lap can offer 30, 40, 50.
for (const wraps of [1, 2]) {
  byId.get("youtube-url").value = `loop-start${wraps}`;
  byId.get("load-video").click();
  await flush(5);
  await poll();
  const timeline = byId.get("timeline");
  for (const clientX of [200, 800]) {
    timeline.dispatch("click", { target: timeline, clientX });
    await flush();
  }
  byId.get("focus-toggle").click();
  await flush();
  timeline.dispatch("click", { target: timeline, clientX: 2000 / 3 });
  await flush();
  assert.equal(currentText(), "Current 1:00");
  const space = () => dispatchDocument("keydown", { key: " ", code: "Space" });
  space();
  await flush();
  for (let lap = 0; lap < wraps; lap++) {
    await poll();
    // Watch the approach. A single instantaneous jump would be a scrub.
    for (let second = center.currentTime + 2; second < 79.98; second += 2) {
      center.currentTime = second;
      await poll();
    }
    center.currentTime = 79.98;
    await poll();
    assert.equal(center.currentTime, 79.98, "A proper Range includes its last 20 ms.");
    center.deferNextPlacement = true;
    center.currentTime = 80;
    await poll();
    assert.equal(center.pendingPlacement, 20);
    await poll();
    assert.equal(byId.get("cursor-time").textContent, "—",
      "The last decoded End is not a sample from the next pass.");
    assert.equal(byId.get("pin-at-cursor").textContent, "Range Start 0:20",
      "A command during re-entry will use the rebased Start.");
    center.applyPendingPlacement();
    assert.equal(center.currentTime, 20);
  }
  await poll();
  center.currentTime = 22;
  await poll();
  center.currentTime = 24;
  await poll();
  center.currentTime = 25;
  await poll();
  space();
  await flush();
  assert.equal(currentText(), "Current 0:25");
  const expected = [
    20,
    ...(wraps === 2 ? [80, 70, 60, 50, 40, 30, 20] : []),
    80, 70, 60, 80
  ];
  dispatchDocument("keydown", { key: "g", code: "KeyG" });
  for (const address of expected) {
    dispatchDocument("wheel", { target: timeline, deltaY: 30, deltaX: 0 });
    await flush();
    const actual = Number(byId.get("current-marker").dataset.ghostCandidate);
    assert.ok(Math.abs(actual - address) < 1e-6, `Expected ${address}, got ${actual} after ${wraps} wrap(s)`);
  }
  dispatchDocument("keydown", { key: "Escape", code: "Escape" });
  dispatchDocument("keyup", { key: "g", code: "KeyG" });
  byId.get("return-action").click();
  await flush();
  assert.equal(currentText(), "Current 1:00", "All laps settle in one transaction.");
}

// A requested Pause can precede the last playing sample of this lap.
// The player may still be running until it acknowledges the command.
{
  const space = () => dispatchDocument("keydown", { key: " ", code: "Space" });
  const before = historyDepth();
  space();
  await flush();
  await poll();
  center.currentTime = 79.98;
  await poll();
  const pause = center.pauseVideo;
  const first = center.commands.length;
  center.pauseVideo = () => center.commands.push(["pause"]);
  try {
    space();
    center.currentTime = 80;
    await poll();
    const issued = center.commands.slice(first).map(([name]) => name);
    assert.equal(issued[0], "pause");
    assert.ok(!issued.includes("play") && !issued.includes("place"),
      "A pending Pause at Range End must win over starting another lap.");
  } finally {
    center.pauseVideo = pause;
  }
  center.state = 2;
  center.emitState(2);
  await poll();
  assert.equal(currentText(), "Current 1:20");
  assert.equal(historyDepth(), before + 1, "A delayed Pause still settles exactly once.");
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 1:00");
}

// A native scrub is a jump within one live transport. Ghost can return to
// the two passages but must never offer a grid across their unseen gap.
{
  byId.get("youtube-url").value = "nativejmp01";
  byId.get("load-video").click();
  await settle();
  byId.get("center-transport-surface").click();
  await settle();
  center.currentTime = 2;
  await poll();
  center.state = 3;
  center.emitState(3);
  await settle();
  center.currentTime = 72;
  center.state = 1;
  center.emitState(1);
  await settle();
  center.currentTime = 74;
  center.pauseVideo();
  await settle();
  assert.equal(historyDepth(), 1);
  assert.equal(currentText(), "Current 1:14");
  dispatchDocument("keydown", { key: "g", code: "KeyG" });
  for (const address of [72, 2, 0]) {
    dispatchDocument("wheel", { target: byId.get("timeline"), deltaY: 30, deltaX: 0 });
    await flush();
    assert.equal(Number(byId.get("current-marker").dataset.ghostCandidate), address);
  }
  dispatchDocument("keydown", { key: "Escape", code: "Escape" });
  dispatchDocument("keyup", { key: "g", code: "KeyG" });
}

// Pulling a boundary over Current is one arrival. Neither the clamped
// intermediate positions nor simply reopening the Range are visits.
{
  byId.get("youtube-url").value = "range-drag1";
  byId.get("load-video").click();
  await flush(5);
  await poll();
  const target = byId.get("range-start-handle");
  const pointer = { target, pointerId: 123, button: 0 };
  const frame = () => byId.get("panorama").dataset.frameOwner;
  const resting = frame();
  target.dispatch("pointerdown", { ...pointer, clientX: 0 });
  dispatchDocument("pointermove", { ...pointer, clientX: 150 });
  assert.notEqual(frame(), resting);
  dispatchDocument("pointercancel", pointer);
  await flush();
  await poll();
  assert.equal(center.currentTime, 0, "Cancel returns the picture to the opening Current.");
  assert.equal(frame(), resting, "Cancel releases the Range Frame.");
  assert.equal(historyDepth(), 0);
  target.dispatch("pointerdown", { ...pointer, clientX: 0 });
  dispatchDocument("pointermove", { ...pointer, clientX: 150 });
  assert.equal(center.currentTime, 15, "Center shows Current clamped by the moving boundary.");
  dispatchDocument("pointermove", { ...pointer, clientX: 250 });
  assert.equal(byId.get("panorama-span-label").textContent, "0:25.00–1:40.00");
  dispatchDocument("pointerup", { ...pointer, clientX: 300 });
  await flush();
  assert.equal(currentText(), "Current 0:30");
  assert.equal(frame(), resting, "A Range release gives the pictures back to the operator.");
  assert.equal(historyDepth(), 1);
  byId.get("full-video-range").click();
  dispatchDocument("keydown", { key: "g", code: "KeyG" });
  dispatchDocument("wheel", { target: byId.get("timeline"), deltaY: 30, deltaX: 0 });
  await flush();
  assert.equal(byId.get("current-marker").dataset.ghostCandidate, "0");
  dispatchDocument("keydown", { key: "Escape", code: "Escape" });
  dispatchDocument("keyup", { key: "g", code: "KeyG" });
}

// Native seek and Play can arrive before the paused scrub settles. The
// departure is still a real visit. Ghost must skip the unwatched interior.
{
  byId.get("youtube-url").value = "nativejmp01";
  byId.get("load-video").click();
  await flush(5);
  await poll();
  center.currentTime = 60;
  await poll();
  center.playVideo();
  await flush();
  center.currentTime = 64;
  center.pauseVideo();
  await flush();
  assert.equal(historyDepth(), 2);
  assert.equal(currentText(), "Current 1:04");
  dispatchDocument("keydown", { key: "g", code: "KeyG" });
  for (const address of [60, 0]) {
    dispatchDocument("wheel", { target: byId.get("timeline"), deltaY: 30, deltaX: 0 });
    await flush();
    assert.equal(byId.get("current-marker").dataset.ghostCandidate, String(address),
      "Encounter the Playback departure, then the source of the native jump.");
  }
  dispatchDocument("keydown", { key: "Escape", code: "Escape" });
  dispatchDocument("keyup", { key: "g", code: "KeyG" });

  // A command after a native scrub consumes the current position, even
  // inside the coalescing window for repeated native scrubs.
  center.currentTime = 20;
  await poll();
  byId.get("refine-forward").click();
  await flush();
  assert.equal(currentText(), "Current 1:00");
  byId.get("return-action").click();
  await flush();
  assert.equal(currentText(), "Current 0:20");
  assert.equal(byId.get("return-meta").textContent, "Native Go");
  byId.get("return-action").click();
  await flush();
  assert.equal(currentText(), "Current 1:04");
}

// YouTube may park on the preceding keyframe when data isn't buffered.
// A stationary Cursor must not become a new traversal as time passes.
{
  const clock = Date.now;
  const seek = center.seekTo;
  try {
    const start = clock();
    Date.now = () => start;
    center.seekTo = time => seek.call(center, time - 1.25);
    byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 500 });
    center.seekTo = seek;
    await flush();
    assert.equal(center.currentTime, 48.75);
    const depth = historyDepth();
    await poll();
    Date.now = () => start + 4000;
    await poll();
    await env.delay(250);
    assert.equal(currentText(), "Current 0:50");
    assert.equal(historyDepth(), depth);
    assert.equal(byId.get("cursor-time").textContent, "0:48.75");
    center.currentTime = 38;
    await poll();
    await env.delay(250);
    assert.equal(currentText(), "Current 0:38");
    assert.equal(historyDepth(), depth + 1, "A subsequent native scrub still counts exactly once.");

    center.seekTo = time => seek.call(center, time - 1.25);
    byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 500 });
    center.seekTo = seek;
    await flush();
    center.playVideo();
    await flush();
    center.currentTime = 49.2;
    await poll();
    center.pauseVideo();
    await flush();
    assert.equal(currentText(), "Current 0:50", "Pausing before entry is not backward traversal.");
    assert.equal(center.currentTime, 50);
    assert.equal(historyDepth(), depth + 2, "A pre-entry Pause adds no Native Go or Playback.");
  } finally {
    center.seekTo = seek;
    Date.now = clock;
  }
}

// The solid marker remains accepted. The next operator, including a key
// pressed without pausing, must consume precisely the live geometry shown.
async function watchFromStart(id, seconds) {
  byId.get("youtube-url").value = id;
  byId.get("load-video").click();
  await flush(5);
  await poll();
  byId.get("center-transport-surface").click();
  await flush();
  await poll();
  center.currentTime = seconds;
  await poll();
  assert.equal(currentText(), "Current 0:00");
  assert.equal(byId.get("current-marker").dataset.acceptedAddress, "0");
  assert.equal(historyDepth(), 0, "A live prediction writes no history.");
  assert.equal(byId.get("return-action").disabled, false);
  assert.equal(byId.get("active-span-fill").dataset.live, "true");
  assert.equal(byId.get("pin-current-position").hidden, true);
  assert.equal(byId.get("pin-at-cursor").textContent, `Cursor 0:${seconds}.00`);
  assert.equal(byId.get("section-at-cursor").textContent, `Live Active Span 0:00–0:${seconds}.00`);
}

// A Pause command can take effect immediately while its callback is still
// in flight. A subsequent Play owns Center by the time that message lands.
{
  await watchFromStart("latepause01", 20);
  const emit = center.emitState;
  const delayed = [];
  center.emitState = function (state) {
    if (state === 2) delayed.push(state);
    else emit.call(this, state);
  };
  byId.get("timeline").dispatch("click", { target: byId.get("timeline"), clientX: 500 });
  await settle();
  center.emitState = emit;
  assert.deepEqual(delayed, [2]);
  byId.get("center-transport-surface").click();
  await settle();
  center.currentTime = 51;
  center.emitState(delayed[0]);
  center.emitState(delayed[0]); // duplicated after the acknowledgement was consumed
  await settle();
  assert.equal(byId.get("center-transport-surface")["aria-label"], "Pause");
  assert.equal(currentText(), "Current 0:50", "The first Pause cannot commit the second pass.");
  center.currentTime = 52;
  center.emitState(2); // this time the state read follows its event
  await flush();
  center.state = 2;
  await settle();
  assert.equal(currentText(), "Current 0:52", "A real native Pause still settles the pass.");
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:50");
}

// A notification from the last pass cannot accept the Ghost under the hand.
{
  await watchFromStart("staleplay01", 20);
  byId.get("center-transport-surface").click();
  await settle();
  assert.equal(center.state, 2);
  dispatchDocument("keydown", { key: "g", code: "KeyG" });
  dispatchDocument("wheel", { target: byId.get("timeline"), deltaX: 0, deltaY: 30 });
  await settle();
  const marker = byId.get("current-marker");
  const before = historyDepth();
  assert.equal(marker.dataset.ghostActive, "true");
  const candidate = marker.dataset.ghostCandidate;
  center.emitState(1);
  await settle();
  assert.equal(marker.dataset.ghostActive, "true", "A stale Play cannot accept a Ghost.");
  assert.equal(marker.dataset.ghostCandidate, candidate);
  assert.equal(historyDepth(), before);
  dispatchDocument("keydown", { key: "Escape", code: "Escape" });
  dispatchDocument("keyup", { key: "g", code: "KeyG" });
  await settle();
  assert.equal(currentText(), "Current 0:20");

  // Conversely the notification may precede a real native start.
  center.emitState(1);
  await flush(4);
  center.state = 1;
  await settle();
  assert.equal(byId.get("center-transport-surface")["aria-label"], "Pause");
  center.currentTime = 23;
  center.pauseVideo();
  await settle();
  assert.equal(currentText(), "Current 0:23");
}

// A side and its departure are one observation. A later Center read can
// make a photographed quarter-second Step look shorter than the 40 ms floor.
for (const role of ["lead", "tail", "window", "guide"]) {
  const id = "live-" + role.padEnd(6, "0");
  await watchFromStart(id, 51);
  tail.currentTime = 50.75;
  lead.currentTime = 51.25;
  const readout = byId.get("retain-panorama-window");
  assert.equal(readout.disabled, true);
  byId.get("panorama-both-toggle").click();
  assert.equal(readout.disabled, false);
  const media = () => [tail, center, lead].map(p => [p.commands.length, p.state, p.rate]);
  const before = media();
  const span = () => [byId.get("active-span-fill").style.width, byId.get("active-span-fill").dataset.live];
  const liveSpan = span();
  if (role === "window" || role === "guide") {
    // The last painted pair was valid, but Lead has slipped behind Center
    // between ticks. Refuse the capture without moving or saving anything.
    lead.currentTime = 50.98;
    if (role === "window") readout.click();
    else {
      byId.get("section-source").value = "panorama-span";
      byId.get("section-retain-form").dispatch("submit");
    }
    assert.match(byId.get("status").textContent, /No Section saved.*Window/);
    assert.equal(historyDepth(), 0);
    assert.deepEqual(media(), before);
    assert.deepEqual(span(), liveSpan);
    lead.currentTime = 51.25;
  }
  let first = true;
  center.getCurrentTime = () => {
    if (!first) return 51.23;
    first = false;
    return 51;
  };
  try {
    if (role === "guide") {
      byId.get("section-label").value = "Named";
      byId.get("section-source").value = "panorama-span";
      byId.get("section-retain-form").dispatch("submit");
    } else if (role === "window") {
      byId.get("section-label").value = "Draft";
      byId.get("section-source").value = "selected-pins";
      readout.click();
    } else {
      byId.get(role + "-player-surface").click();
    }
  } finally {
    delete center.getCurrentTime;
  }
  await flush();
  if (role === "window" || role === "guide") {
    assert.equal(byId.get("sections-list-count").textContent, "1");
    assert.equal(currentText(), "Current 0:00");
    assert.equal(historyDepth(), 1, "Only the Retain is committed.");
    assert.deepEqual(span(), liveSpan);
    assert.equal(byId.get("panorama-transport-state").textContent, "Frozen");
    assert.deepEqual(media(), before, "Window Retain issues no commands.");
    const saved = JSON.parse(env.localStorage.getItem("binary-youtube-reader:v9:" + id));
    assert.equal(saved.sections[0].provenance, "panorama-span");
    assert.equal(saved.sections[0].label, role === "guide" ? "Named" : "");
    assert.deepEqual(saved.pins.map(pin => pin.t), [50.75, 51.25]);
    if (role === "window") {
      readout.click();
      assert.match(byId.get("status").textContent, /already exists.*selected/);
      assert.equal(historyDepth(), 1);
      assert.equal(byId.get("section-label").value, "Draft");
      assert.equal(byId.get("section-source").value, "selected-pins");
      assert.deepEqual(media(), before);
    } else {
      // Freeze holds the relation. Both clocks keep moving in Guide too.
      byId.get("section-source").value = "panorama-span";
      byId.get("section-source").dispatch("change");
      tail.currentTime = 51;
      center.currentTime = 51.25;
      lead.currentTime = 51.5;
      await poll();
      const pair = byId.get("panorama-span-label").textContent;
      assert.equal(pair, "0:51.00–0:51.50");
      assert.equal(byId.get("section-window").textContent, "Panorama " + pair);
    }
    center.currentTime = 52;
    byId.get("return-action").click();
    assert.equal(currentText(), "Current 0:00", "Undo cancels the settled Playback first.");
    assert.equal(byId.get("sections-list-count").textContent, "1");
    byId.get("return-action").click();
    assert.equal(byId.get("sections-list-count").textContent, "0");
    continue;
  } else {
    assert.equal(currentText(), role === "lead" ? "Current 0:51.25" : "Current 0:50.75");
    assert.match(byId.get("status").textContent, role === "lead" ? /Stepped Forward/ : /Stepped Backward/);
    assert.equal(byId.get("status")["aria-busy"], "true");
  }
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:51", "Undo returns to the observed Center.");
  assert.equal(byId.get("status")["aria-busy"], "false");
  byId.get("return-action").click();
  assert.equal(currentText(), "Current 0:00");
}

await watchFromStart("live-span01", 30);
assert.equal(byId.get("refine-backward").disabled, false);
assert.equal(byId.get("step-backward").disabled, false);
assert.equal(byId.get("switch-end").disabled, false);
assert.equal(byId.get("focus-toggle").disabled, false);
assert.equal(byId.get("save-section").disabled, false);
byId.get("shift-layer-toggle").click();
assert.equal(byId.get("retain").disabled, false);
assert.equal(byId.get("retain-meta").textContent, "0:00–\n0:30.00");
assert.match(byId.get("retain").title, /0:00–0:30\.00 → Section/);
assert.equal(byId.get("backward-meta").textContent, "to 0:15.00\nfrom 0:30.00");
byId.get("retain").click();
await flush();
assert.equal(currentText(), "Current 0:30");
assert.equal(byId.get("sections-list-count").textContent, "1");
assert.match(byId.get("section-window").textContent, /0:00–0:30/);
assert.equal(byId.get("section-window").hidden, false);
byId.get("return-action").click();
await flush();
assert.equal(byId.get("sections-list-count").textContent, "0");
assert.equal(currentText(), "Current 0:30", "Undo Retain must keep watched coverage.");
byId.get("return-action").click();
await flush();
assert.equal(currentText(), "Current 0:00", "Undo Playback must restore the departure.");
assert.equal(byId.get("return-action").disabled, true);

await watchFromStart("live-refine", 32);
assert.equal(byId.get("backward-meta").textContent, "to 0:16.00\nkeep 0:00");
byId.get("refine-backward").dispatch("focus");
assert.equal(byId.get("preview-current-marker").style.left, "16%");
byId.get("refine-backward").click();
await flush();
assert.equal(currentText(), "Current 0:16");
byId.get("return-action").click();
assert.equal(currentText(), "Current 0:32");

await watchFromStart("live-focus1", 26);
byId.get("focus-toggle").click();
assert.equal(byId.get("range-label").textContent, "0:00–0:26");
assert.equal(currentText(), "Current 0:26");

await watchFromStart("live-range1", 28);
byId.get("range-start-here").click();
assert.equal(byId.get("range-label").textContent, "0:28–1:40");
assert.equal(currentText(), "Current 0:28");

// A Nudge must first settle what was watched, just like a regular Step.
byId.get("nudge-distance").value = "0.5";
byId.get("nudge-distance").dispatch("change");
await watchFromStart("live-nudge1", 30);
dispatchDocument("keydown", { key: ".", code: "Period" });
assert.equal(currentText(), "Current 0:30.5");
byId.get("return-action").click();
assert.equal(currentText(), "Current 0:30", "Undo Nudge retains the watched passage.");
byId.get("return-action").click();
assert.equal(currentText(), "Current 0:00");

// Traversal must cross a Pin behind the Cursor, never go back to it.
const pinsId = "live-pins01";
const landmarks = createGuide(pinsId);
ensurePin(landmarks, 12);
ensurePin(landmarks, 48);
localStorage.setItem(`binary-youtube-reader:v9:${pinsId}`, JSON.stringify(landmarks));
await watchFromStart(pinsId, 24);
byId.get("shift-layer-toggle").click();
assert.match(byId.get("step-forward-meta").textContent, /0:48/);
byId.get("step-forward").click();
await flush();
assert.equal(currentText(), "Current 0:48");
byId.get("return-action").click();
assert.equal(currentText(), "Current 0:24");

// The same three clocks can offer a coarser ladder. Take one whole pair
// for both legs, with the stored spread unchanged when the full offer returns.
{
  let ladder = [0.5, 1, 1.5];
  for (const player of [tail, center, lead]) player.getAvailablePlaybackRates = () => ladder;
  const preference = byId.get("panorama-cycle-rate").value;
  byId.get("center-transport-surface").click();
  await flush();
  await poll();
  assert.deepEqual([tail.rate, center.rate, lead.rate], [0.5, 1, 1.5]);
  const starts = center.commands.filter(([key]) => key === "play").length;
  ladder = [0.5, 0.75, 1, 1.25, 1.5];
  await poll();
  assert.deepEqual([tail.rate, center.rate, lead.rate], [0.75, 1, 1.25]);
  assert.equal(byId.get("panorama-cycle-rate").value, preference);
  assert.equal(center.commands.filter(([key]) => key === "play").length, starts);
}

console.log("Transport coherence smoke passed: live projection, Range loops and watched passages, native playback, Fixed Shift and Textured Playback.");
