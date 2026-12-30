import assert from "node:assert/strict";
import { createPanoramaController, PANORAMA_SIDE_MODE } from "./panorama.js";
import { YOUTUBE_STATE } from "./youtube.js";
import { PANORAMA_FRAME_ACTIVATION } from "./panorama-frame.js";

function element(tagName = "DIV") {
  const listeners = new Map();
  return {
    tagName,
    hidden: false,
    disabled: false,
    value: "",
    textContent: "",
    dataset: {},
    children: [],
    classList: { toggle() {} },
    addEventListener(type, listener) { listeners.set(type, listener); },
    click() { listeners.get("click")?.({ stopPropagation() {} }); },
    dispatch(type) { listeners.get(type)?.({ target: this }); },
    setAttribute(name, value) { this[name] = String(value); },
    getAttribute(name) { return this[name] ?? null; },
    replaceChildren(...children) { this.children = children; },
    appendChild(child) { this.children.push(child); return child; }
  };
}

function makeHarness({
  rates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
  deferredChapter = false,
  delayedPlay = false,
  ratesAfterPlay = null
} = {}) {
  const elements = new Map();
  const document = {
    hidden: false,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement(tag) { return element(tag.toUpperCase()); }
  };
  let preferences = {
    panoramaEnabled: true,
    tailVisible: true,
    leadVisible: true,
    tailRate: 0.5,
    leadRate: 2
  };
  let snapshot = {
    videoLoaded: true,
    videoId: "panorama-state-test",
    current: 50,
    range: { start: 0, end: 100 },
    stepDistance: { backward: 10, forward: 10, linked: true },
    panoramaCycle: { inner: 2, outer: 10, rate: 0.5 },
    pendingStep: false,
    dragging: false,
    rangeDragging: false,
    transportKind: "idle",
    center: { time: 50, rate: 1, state: YOUTUBE_STATE.PAUSED, availableRates: rates }
  };
  const adapters = new Map();
  const changes = [];
  function createPlayer(id, config) {
    let time = 0;
    let videoId = null;
    let rate = 1;
    let state = YOUTUBE_STATE.PAUSED;
    let availableRates = [...rates];
    const commands = [];
    const adapter = {
      commands,
      mute() { commands.push(["mute"]); },
      prepareVideo(requested, address) {
        videoId = requested;
        commands.push(["prepareVideo", address]);
        time = address;
        if (!deferredChapter) {
          state = YOUTUBE_STATE.CUED;
          config.events.onStateChange?.(state);
        }
      },
      place(address) { commands.push(["place", address]); time = address; },
      play() {
        commands.push(["play"]);
        if (!delayedPlay) {
          if (Array.isArray(ratesAfterPlay)) availableRates = [...ratesAfterPlay];
          state = YOUTUBE_STATE.PLAYING;
          config.events.onStateChange?.(state);
        }
      },
      pause() { commands.push(["pause"]); state = YOUTUBE_STATE.PAUSED; },
      setRate(value) {
        commands.push(["rate", value]);
        if (availableRates.includes(value)) {
          rate = value;
          config.events.onPlaybackRateChange?.(value);
        }
      },
      read() { return { videoId, time, rate, state, availableRates: [...availableRates] }; },
      setVideoId(id) { videoId = id; },
      raw() { return { getIframe: () => ({ setAttribute() {} }) }; },
      setTime(value) { time = value; },
      setState(value) { state = value; config.events.onStateChange?.(value); },
      setRates(value) { availableRates = [...value]; },
      finishChapter() { state = YOUTUBE_STATE.CUED; config.events.onStateChange?.(state); },
      finishPlay() {
        if (Array.isArray(ratesAfterPlay)) availableRates = [...ratesAfterPlay];
        state = YOUTUBE_STATE.PLAYING;
        config.events.onStateChange?.(state);
      },
      block() { config.events.onAutoplayBlocked?.(); },
      fail() { state = YOUTUBE_STATE.UNKNOWN; config.events.onError?.(2); },
      get time() { return time; },
      get rate() { return rate; },
      get state() { return state; }
    };
    adapters.set(id, adapter);
    config.events.onReady(adapter);
    return adapter;
  }

  const previousYT = globalThis.YT;
  globalThis.YT = { Player: function Player() {} };
  // The cycle runs on the wall clock, so the suite supplies its own and moves
  // it deliberately. Nothing here depends on how long the test took to run.
  let clock = 0;
  const controller = createPanoramaController({
    now: () => clock,
    document,
    getSnapshot: () => snapshot,
    getPreferences: () => preferences,
    setPreferences: patch => { preferences = { ...preferences, ...patch }; },
    onChange: field => changes.push(field),
    createPlayer,
    formatTime: value => String(value)
  });

  return {
    controller,
    elements,
    adapters,
    changes,
    get clock() { return clock; },
    set clock(value) { clock = value; },
    get snapshot() { return snapshot; },
    set snapshot(value) { snapshot = value; },
    get preferences() { return preferences; },
    tail() { return adapters.get("player-tail"); },
    lead() { return adapters.get("player-lead"); },
    restore() { globalThis.YT = previousYT; }
  };
}

{
  const h = makeHarness();
  try {
    h.controller.tick();
    assert.equal(h.tail().time, 40, "Initial Tail must show the frame represented by backward Step.");
    assert.equal(h.lead().time, 60, "Initial Lead must show the frame represented by forward Step.");
    assert.ok(h.tail().commands.some(command => command[0] === "prepareVideo"));
    assert.ok(h.tail().commands.some(command => command[0] === "place"), "Pre-activation parking must decode the represented frame after preparing the video.");

    const leadLoadsBeforeRecovery = h.lead().commands.filter(command => command[0] === "prepareVideo").length;
    h.lead().fail();
    assert.equal(h.controller.snapshot().leadRuntime.error, true);
    assert.equal(h.controller.snapshot().leadRuntime.ready, true, "A media error must not discard the reusable IFrame adapter.");
    h.elements.get("lead-collapse").click();
    h.elements.get("lead-restore").click();
    h.controller.tick();
    assert.equal(h.controller.snapshot().leadRuntime.error, false, "Restoring a failed pane must retry its source.");
    assert.ok(
      h.lead().commands.filter(command => command[0] === "prepareVideo").length > leadLoadsBeforeRecovery,
      "Lead recovery must reload the current video instead of remaining permanently unavailable."
    );

    const semanticActiveSpan = Object.freeze({ departure: 30, arrival: 50 });
    h.snapshot = { ...h.snapshot, activeSpan: semanticActiveSpan, transportKind: "context" };
    h.controller.tick();
    assert.equal(h.controller.snapshot().phase, "suspended");
    h.snapshot = { ...h.snapshot, transportKind: "idle" };
    const started = h.controller.playFromGesture({ center: 50 });
    assert.deepEqual(started, { tail: true, lead: true }, "A Context settled in the same gesture stack must not leave stale suspension behind.");
    assert.deepEqual(h.snapshot.activeSpan, semanticActiveSpan, "Physical Panorama activation must not mutate semantic Active Span.");
    assert.ok(["prepareVideo", "place"].includes(h.tail().commands.at(-2)?.[0]));
    assert.equal(h.tail().commands.at(-2)?.[1], 48, "A fresh cycle begins at the inner offset behind Center.");
    assert.deepEqual(h.tail().commands.at(-1), ["play"]);
    assert.ok(["prepareVideo", "place"].includes(h.lead().commands.at(-2)?.[0]));
    assert.equal(h.lead().commands.at(-2)?.[1], 52, "A fresh cycle begins at the inner offset ahead of Center.");
    assert.deepEqual(h.lead().commands.at(-1), ["play"]);
    assert.equal(h.controller.cycle().phase, "expanding");
    assert.equal(h.controller.cycle().frozen, false);

    h.snapshot = {
      ...h.snapshot,
      transportKind: "playback",
      center: { ...h.snapshot.center, time: 52, state: YOUTUBE_STATE.PLAYING }
    };
    h.controller.tick();
    assert.equal(h.tail().rate, 0.5, "Expansion applies the outward Tail rate z < c.");
    assert.equal(h.lead().rate, 1.5, "Expansion applies the outward Lead rate w > c.");
    // The cycle opens against the wall clock, not against elapsed Center source
    // time, so it takes the same real seconds at every Center rate. With a 0.5
    // step, one real second grows each side by 0.5 s.
    h.clock += 2000;
    h.controller.tick();
    assert.equal(h.controller.cycle().sides.tail.offset, 3);
    assert.equal(h.controller.cycle().sides.lead.offset, 3);
    assert.ok(h.tail().time < 52, "Tail must remain behind Center while it expands.");
    assert.ok(h.lead().time > 52, "Lead must remain ahead of Center while it expands.");

    h.controller.freeze("both");
    assert.equal(h.controller.snapshot().tailMode, PANORAMA_SIDE_MODE.FROZEN);
    assert.equal(h.controller.snapshot().leadMode, PANORAMA_SIDE_MODE.FROZEN);
    assert.equal(h.controller.cycle().frozen, true, "Freeze alone changes Stretching into Frozen.");
    assert.equal(h.controller.cycle().phase, "expanding", "Freeze preserves the cycling direction.");
    assert.deepEqual(h.snapshot.activeSpan, semanticActiveSpan, "Freeze changes runtime Panorama state only; it must not redefine Active Span.");
    const frozenTail = h.controller.cycle().sides.tail.offset;
    const frozenLead = h.controller.cycle().sides.lead.offset;
    assert.ok(frozenTail >= 2 && frozenTail <= 10, "A frozen offset stays inside the configured [x, y] bounds.");

    h.snapshot = {
      ...h.snapshot,
      transportKind: "idle",
      center: { ...h.snapshot.center, time: 52, state: YOUTUBE_STATE.PAUSED }
    };
    h.controller.pause({ center: 52, freeze: true });
    assert.equal(h.tail().state, YOUTUBE_STATE.PAUSED);
    assert.equal(h.lead().state, YOUTUBE_STATE.PAUSED);
    assert.equal(h.tail().time, 52 - frozenTail);
    assert.equal(h.lead().time, 52 + frozenLead);

    h.controller.translateToCurrent(60, { preserve: true });
    assert.equal(h.tail().time, 60 - frozenTail, "Whole-Panorama translation must preserve Tail's attained offset.");
    assert.equal(h.lead().time, 60 + frozenLead, "Whole-Panorama translation must preserve Lead's attained offset.");
    assert.equal(h.controller.getStepSelection("tail").distance, frozenTail);
  } finally {
    h.restore();
  }
}

// When a Frame already supplies the opening pair, the same Play gesture
// starts both pictures in place. A reported time alone cannot prove this
// if a different request is outstanding or the picture is still CUED.
for (const start of ["held", "near", "pending", "cued", "unidentified"]) {
  const h = makeHarness();
  try {
    const frame = { kind: "context", tail: 48, center: 50, lead: start === "pending" ? 53 : 52 };
    h.snapshot = { ...h.snapshot, panoramaFrame: frame };
    h.controller.tick();
    const [tail, lead] = [h.tail(), h.lead()];
    assert.deepEqual([tail.time, lead.time], [48, frame.lead]);
    if (start === "near") lead.setTime(51.98);
    if (start === "pending") lead.setTime(52);
    if (start === "cued") lead.setState(YOUTUBE_STATE.CUED);
    if (start === "unidentified") lead.setVideoId(null);
    h.snapshot = { ...h.snapshot, panoramaFrame: null };
    tail.commands.length = lead.commands.length = 0;
    h.controller.playFromGesture({ center: 50 });
    const placements = p => p.commands.filter(([op]) => op === "place");
    assert.deepEqual(placements(tail), [], "Play the exact paused Tail in place.");
    assert.deepEqual(placements(lead), start === "held" ? [] : [["place", 52]], start);
    for (const p of [tail, lead]) assert.deepEqual(p.commands.at(-1), ["play"]);
  } finally {
    h.restore();
  }
}

// A trusted Play can reach the sides before Center. A reading of
// the previous paused clock is not a new Pause. If one side gets ahead
// while Center waits, hold only that side and keep both placements.
{
  const h = makeHarness();
  try {
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.controller.tick();
    h.snapshot.transport = {
      kind: "playback", phase: "starting", observationPolicy: "panorama", actualRate: 1
    };
    h.controller.playFromGesture({ center: 50 });
    const players = [h.tail(), h.lead()];
    const previous = players.map(player => player.commands.length);
    const commands = i => players[i].commands.slice(previous[i]).map(([op]) => op);
    h.clock = 80;
    h.tail().setTime(49.83);
    h.controller.tick();
    assert.deepEqual(commands(0), []);
    assert.deepEqual(commands(1), []);
    assert.equal(h.controller.snapshot().span.available, false);
    assert.equal(h.controller.getStepSelection("lead"), null);

    h.clock = 150;
    h.tail().setTime(49.90);
    h.controller.tick();
    assert.deepEqual(commands(0), ["pause"]);
    assert.deepEqual(commands(1), []);
    h.clock = 4200;
    h.snapshot.transport.phase = "playing";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    for (const side of Object.values(h.controller.cycle().sides)) {
      assert.equal(side.offset, 0.25, "Unconfirmed time cannot open the Cycle.");
    }
    assert.ok(players.every(p => p.state === YOUTUBE_STATE.PLAYING));
    assert.equal(h.lead().rate, 1.25);
    assert.ok(!commands(0).includes("place") && !commands(1).includes("place"));
  } finally {
    h.restore();
  }
}

// Drive the physical clocks independently. A correct mathematical cycle
// alone says nothing about whether a decoder actually sits ahead of Center.
for (const delay of [0, 800]) {
  const h = makeHarness();
  try {
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    const placements = side => side.commands.filter(([key]) => key === "place").length;
    const initial = [placements(h.tail()), placements(h.lead())];
    for (h.clock = 100; h.clock <= 18_000; h.clock += 100) {
      h.snapshot.center.time += 0.1;
      h.tail().setTime(h.tail().time + 0.1 * h.tail().rate);
      if (h.clock > delay) h.lead().setTime(h.lead().time + 0.1 * h.lead().rate);
      h.controller.tick();
      assert.ok(h.tail().time < h.snapshot.center.time && h.snapshot.center.time < h.lead().time,
        `The physical sides crossed at ${h.clock} ms with ${delay} ms of decoder lag.`);
      if (!delay) {
        const offset = 2.5 - Math.abs(h.clock - 9000) / 4000;
        assert.ok(Math.abs(h.snapshot.center.time - h.tail().time - offset) < 1e-9,
          `Tail lost the cycle at ${h.clock} ms.`);
        assert.ok(Math.abs(h.lead().time - h.snapshot.center.time - offset) < 1e-9);
      }
      const selection = h.controller.getStepSelection("lead");
      const target = h.controller.cycle().sides.lead.offset;
      if (h.lead().time - h.snapshot.center.time < target / 2) {
        assert.equal(delay, 800, "A clean decoder keeps the entire opening leg.");
        assert.equal(selection, null, "A frame closer to Center than its target is still catching up.");
        assert.equal(h.elements.get("lead-meta").textContent, "Preparing frame");
        assert.equal(h.controller.snapshot().span.available, false);
      } else {
        assert.equal(selection?.address, h.lead().time, "Live Step takes the displayed frame.");
        assert.equal(h.elements.get("lead-meta").textContent, String(selection.address));
      }
    }
    assert.equal(placements(h.tail()), initial[0]);
    assert.ok(placements(h.lead()) <= initial[1] + (delay ? 4 : 0),
      "No corrective seeks on clean playback, bounded intervention on a late start.");

    h.lead().setTime(h.snapshot.center.time - 0.1);
    assert.equal(h.controller.getStepSelection("lead"), null, "A stale frame cannot offer a wrong-way Step.");
    h.snapshot.center.state = YOUTUBE_STATE.BUFFERING;
    const held = [h.tail(), h.lead()].map(side => [side, side.commands.length]);
    const offset = h.controller.cycle().sides.tail.offset;
    for (let i = 0; i < 12; i++) {
      h.clock += 100;
      h.controller.tick();
    }
    assert.equal(h.controller.cycle().sides.tail.offset, offset, "Buffering holds the attained relation.");
    for (const [side, before] of held) {
      assert.deepEqual(side.commands.slice(before), [["pause"]],
        "A Center stall holds each decoder once, at its existing rate.");
    }
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    assert.equal(h.controller.cycle().sides.tail.offset, offset, "Resume never replays a stall.");
    assert.equal(h.controller.cycle().frozen, false);
    h.lead().block();
    const commands = h.lead().commands.length;
    h.clock += 1000;
    h.controller.tick();
    assert.equal(h.controller.getStepSelection("lead"), null);
    assert.equal(h.lead().commands.length, commands, "A blocked side waits for another gesture.");
    h.controller.freeze();
    assert.equal(h.controller.snapshot().span.available, false,
      "A blocked pane cannot supply a retainable Panorama Window.");
    h.controller.playFromGesture({ center: h.snapshot.center.time });
    h.controller.tick();
    assert.equal(h.lead().state, YOUTUBE_STATE.PLAYING);
    assert.ok(h.controller.getStepSelection("lead"));
  } finally {
    h.restore();
  }
}

// Buffering can interrupt a rate correction. Leave the stationary
// decoder alone until it has a moving picture to correct. The other
// side and the Cycle can still turn, freeze or resume in the meantime.
for (const action of ["continue", "freeze", "resume", "turn"]) {
  const h = makeHarness();
  try {
    const c = h.controller;
    c.tick();
    c.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    const tail = h.tail(), lead = h.lead();
    lead.setState(YOUTUBE_STATE.BUFFERING);
    c.tick();
    assert.equal(lead.rate, 1.5, "The opening request includes the leg speed.");
    lead.finishPlay();
    c.tick();
    const step = ms => {
      h.clock += ms;
      h.snapshot.center.time += ms / 1000;
      for (const side of [tail, lead]) {
        if (side.state === YOUTUBE_STATE.PLAYING) side.setTime(side.time + ms * side.rate / 1000);
      }
      c.tick();
    };
    const turn = action === "turn";
    // With a 2–10 s offset and 0.5× differential, the turn falls at 16 s.
    for (let i = 0; i < (turn ? 156 : 12); i++) step(100);
    lead.setState(YOUTUBE_STATE.BUFFERING);
    step(150);
    lead.finishPlay();
    c.tick();
    assert.equal(lead.rate, 2);
    const from = lead.commands.length;
    lead.setState(YOUTUBE_STATE.BUFFERING);
    step(100);
    if (action === "freeze" || action === "resume") c.freeze();
    if (action === "resume") c.stretch();
    step(turn ? 200 : 100);
    assert.equal(c.snapshot().span.available, false);
    assert.equal(c.getStepSelection("lead"), null);
    assert.deepEqual(lead.commands.slice(from), []);
    assert.equal(tail.rate, action === "freeze" ? 1 : turn ? 1.5 : 0.5);
    lead.finishPlay();
    c.tick();
    for (let i = 0; i < 20; i++) step(100);
    assert.equal(c.cycle().frozen, action === "freeze");
    assert.equal(lead.rate, action === "freeze" ? 1 : turn ? 0.5 : 1.5);
    assert.equal(c.getStepSelection("lead")?.address, lead.time);
    assert.equal(c.snapshot().span.available, true);
    assert.ok(lead.commands.slice(from).every(([name]) => name === "rate"));
  } finally {
    h.restore();
  }
}

// A shared stall can begin in either order. Keep a buffering side's
// request in flight. If it finishes first, hold it until Center resumes.
for (const frozen of [false, true]) {
  const h = makeHarness();
  try {
    const { PLAYING, BUFFERING, PAUSED } = YOUTUBE_STATE;
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = PLAYING;
    h.controller.tick();
    if (frozen) h.controller.freeze();
    const tail = h.tail(), lead = h.lead();
    const t = tail.commands.length, l = lead.commands.length;
    tail.setState(BUFFERING);
    h.snapshot.center.state = BUFFERING;
    lead.setState(BUFFERING);
    h.controller.tick();
    h.clock += 750;
    h.controller.tick();
    assert.equal(h.controller.snapshot().span.available, false);
    assert.deepEqual(tail.commands.slice(t), []);
    assert.deepEqual(lead.commands.slice(l), []);
    lead.finishPlay();
    assert.equal(lead.state, PAUSED);
    h.controller.tick();
    assert.deepEqual(lead.commands.slice(l), [["pause"]]);
    h.snapshot.center.state = PLAYING;
    h.controller.tick();
    assert.equal(lead.state, PLAYING);
    assert.equal(tail.state, BUFFERING);
    tail.finishPlay();
    h.controller.tick();
    assert.deepEqual(tail.commands.slice(t), []);
    assert.equal(h.controller.snapshot().span.available, true);
    assert.equal(h.controller.cycle().frozen, frozen);
  } finally {
    h.restore();
  }
}

// A stall can cover an entire turn with no intervening poll. The last
// fraction of motion up to its onset counts. Time between samples of a
// stopped Center never counts, even at a different Center rate.
for (const rate of [0.5, 1, 1.5]) {
  const h = makeHarness();
  try {
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.snapshot.center.rate = rate;
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    const sample = (ms, elapsed, offset, state, leadDelay = 0) => {
      h.clock = ms;
      const center = 50 + rate * elapsed / 1000;
      h.snapshot.center.time = center;
      h.snapshot.center.state = state;
      h.tail().setTime(center - offset);
      h.lead().setTime(center + offset - leadDelay);
      h.controller.tick();
      for (const side of Object.values(h.controller.cycle().sides)) {
        assert.ok(Math.abs(side.offset - offset) < 1e-9,
          `After ${elapsed} running ms at ${rate}×, expected ${offset}, got ${side.offset}.`);
      }
    };
    const { PLAYING, BUFFERING } = YOUTUBE_STATE;
    sample(0, 0, 0.25, PLAYING);
    for (let ms = 1000; ms <= 8000; ms += 1000) {
      sample(ms, ms, 0.25 + ms / 4000, PLAYING);
    }
    sample(8900, 8900, 2.475, PLAYING);
    sample(8980, 8980, 2.495, BUFFERING);
    sample(28317, 8980, 2.495, PLAYING);
    sample(28337, 9000, 2.5, PLAYING);
    assert.equal(h.tail().rate, rate + 0.25);
    sample(28397, 9060, 2.485, BUFFERING);
    sample(28497, 9060, 2.485, BUFFERING);
    const before = h.lead().commands.length;
    sample(28549, 9060, 2.485, PLAYING, 0.1);
    assert.equal(h.lead().rate, rate, "Let a late Lead recover the missing tenth while closing.");
    sample(28949, 9460, 2.385, PLAYING);
    assert.equal(h.lead().rate, rate - 0.25);
    assert.ok(!h.lead().commands.slice(before).some(([key]) => key === "place"));
  } finally {
    h.restore();
  }
}

// A delayed rate acknowledgement can leave a side late without a BUFFERING
// event. Recover by changing the rate, then return to the same outward leg.
{
  const h = makeHarness();
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    const before = h.lead().commands.length;
    h.clock = 1000;
    h.snapshot.center.time = 51;
    h.tail().setTime(48.5);
    h.lead().setTime(53.1);
    h.controller.tick();
    assert.equal(h.lead().rate, 2);
    assert.equal(h.controller.getStepSelection("lead"), null);
    h.clock = 1800;
    h.snapshot.center.time = 51.8;
    h.tail().setTime(48.9);
    h.lead().setTime(54.7);
    h.controller.tick();
    assert.equal(h.lead().rate, 1.5);
    assert.equal(h.controller.getStepSelection("lead").address, 54.7);
    assert.deepEqual(h.lead().commands.slice(before), [["rate", 2], ["rate", 1.5]]);
  } finally {
    h.restore();
  }
}

// Freeze and Stretch can both arrive before the player acknowledges
// the first rate request. The second command must supersede the first
// even though the current reading already matches the final wish.
{
  const h = makeHarness();
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    const side = h.lead();
    const rate = side.rate;
    const apply = side.setRate;
    const pending = [];
    side.setRate = value => pending.push(value);
    h.controller.freeze();
    h.controller.stretch();
    h.controller.tick();
    assert.deepEqual(pending, [1, rate]);
    for (const value of pending) apply(value);
    h.controller.tick();
    assert.equal(side.rate, rate);
    assert.deepEqual(pending, [1, rate], "Identical polls do not repeat either command.");
  } finally {
    h.restore();
  }
}

// A real seek can incur the same buffering cost as the one it corrects.
// Each decoder owns its own clock. Only PLAYING advances it.
// Keep the fast case strict. A repeatedly late decoder gets time to
// converge, but has to rejoin the same leg without chasing it forever.
for (const [rate, delay, settled] of [
  [0.5, 400, 2000], [1, 400, 2000], [1.5, 400, 2000],
  [1.5, 1800, 9000], [1.5, 3000, 16_000]
]) {
  const h = makeHarness();
  try {
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.snapshot.center.rate = rate;
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    let corrections = 0;
    const players = [h.tail(), h.lead()];
    for (const player of players) {
      const place = player.place;
      player.setState(YOUTUBE_STATE.BUFFERING);
      player.readyAt = delay;
      player.place = address => {
        corrections += 1;
        place(address);
        player.setState(YOUTUBE_STATE.BUFFERING);
        player.readyAt = h.clock + delay;
      };
    }
    for (h.clock = 100; h.clock <= 18_000; h.clock += 100) {
      const center = h.snapshot.center.time += rate / 10;
      for (const player of players) {
        if (player.state === YOUTUBE_STATE.PLAYING) player.setTime(player.time + player.rate / 10);
        if (player.readyAt === h.clock) player.finishPlay();
      }
      h.controller.tick();
      if (h.clock < delay) assert.equal(h.controller.snapshot().span.available, false);
      for (const [role, player] of [["tail", h.tail()], ["lead", h.lead()]]) {
        const step = h.controller.getStepSelection(role);
        if (h.clock < settled && !step) continue;
        assert.equal(player.state, YOUTUBE_STATE.PLAYING);
        assert.equal(step?.address, player.time, `${role} at ${h.clock} ms after ${delay} ms seeks`);
        assert.ok(role === "tail" ? player.time < center : player.time > center);
      }
    }
    assert.ok(corrections <= (delay <= 400 ? 2 : 4),
      "A delayed placement must converge without chasing Center.");
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness();
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    h.controller.freeze();
    h.clock = 100;
    h.snapshot.center.time = 50.1;
    h.tail().setTime(48.04);
    h.lead().setTime(52.17);
    h.controller.tick();
    const window = h.controller.snapshot().span;
    assert.ok(window.available && window.frozen);
    const retain = h.elements.get("retain-panorama-window");
    assert.equal(retain.disabled, false);
    assert.equal(h.controller.frozenWindow(null), null, "A missing Center sample cannot reuse the last one.");
    assert.equal(window.start, h.controller.getStepSelection("tail").address);
    assert.equal(window.end, h.controller.getStepSelection("lead").address);
    assert.equal(window.start, 48.04);
    assert.equal(window.end, 52.17);
    h.snapshot.center.time += 0.02;
    h.tail().setTime(48.06);
    h.lead().setTime(52.19);
    assert.deepEqual(h.controller.frozenWindow(), { start: 48.06, center: h.snapshot.center.time, end: 52.19 },
      "Retain samples all three clocks on activation.");
    h.snapshot.center.state = YOUTUBE_STATE.BUFFERING;
    assert.equal(h.controller.frozenWindow(), null, "Unconfirmed Center invalidates both sides.");
    assert.equal(h.controller.getStepSelection("tail"), null);
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    const held = h.controller.cycle();
    h.lead().setState(YOUTUBE_STATE.BUFFERING);
    assert.equal(retain.disabled, true);
    assert.equal(h.controller.frozenWindow(), null, "Do not save a stale Window between ticks.");
    assert.equal(h.controller.snapshot().span.available, false, "Withdraw the Window on the same event.");
    h.lead().finishPlay();
    const returned = h.controller.snapshot().span;
    assert.equal(retain.disabled, false);
    assert.ok(returned.available && returned.frozen, "The two pictures are usable again before a poll.");
    assert.equal(returned.start, 48.06);
    assert.equal(returned.end, 52.19);
    assert.deepEqual(h.controller.cycle(), held, "Restoring availability cannot drive the Cycle.");
    const placements = () => [h.tail(), h.lead()].flatMap(p =>
      p.commands.filter(([key]) => ["place", "play", "pause"].includes(key)));
    const before = placements();
    h.controller.stretch();
    assert.equal(retain.disabled, true);
    assert.deepEqual(placements(), before, "Resume a moving Window by rate alone.");
    h.lead().setTime(58);
    h.lead().setState(YOUTUBE_STATE.BUFFERING);
    h.controller.tick();
    const offset = h.controller.cycle().sides.lead.offset;
    h.controller.freeze();
    assert.equal(h.controller.cycle().sides.lead.offset, offset,
      "Freeze cannot acquire a stale decoder address during buffering.");
    assert.equal(h.controller.snapshot().span.available, false);
    assert.equal(h.controller.getStepSelection("lead"), null);
  } finally {
    h.restore();
  }
}

// In a narrow Focus a side can show the remaining distance and be stepped
// to even though it has no room for the Cycle's configured inner offset.
{
  const h = makeHarness();
  try {
    h.snapshot.range = { start: 49.755, end: 50.245 };
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    const toggle = h.elements.get("panorama-both-toggle");
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Parked");
    assert.equal(toggle.disabled, true);
    assert.equal(h.controller.getStepSelection("tail").address, 49.755);
    assert.equal(h.controller.getStepSelection("lead").address, 50.245);
    toggle.click();
    assert.equal(h.controller.cycle().frozen, false, "No cycling side means no pending Freeze.");
    h.snapshot.center.time = 50.01;
    h.controller.tick();
    assert.equal(toggle.disabled, false);
    assert.match(toggle.getAttribute("aria-label"), /Freeze Panorama · Tail/);
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Cycling out");
  } finally {
    h.restore();
  }
}

// A side that finishes just before the closing edge must keep its last
// picture. In particular, a pause at End must not re-seek an ended video.
for (const state of [YOUTUBE_STATE.PAUSED, YOUTUBE_STATE.ENDED]) {
  const h = makeHarness();
  try {
    h.snapshot.range = { start: 40, end: 53 };
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    h.lead().setTime(53);
    h.lead().setState(state);
    const before = h.lead().commands.length;
    for (h.clock = state === YOUTUBE_STATE.ENDED ? 1700 : 2000; h.clock <= 3000; h.clock += 100) {
      h.snapshot.center.time = 50 + h.clock / 1000;
      h.controller.tick();
    }
    h.controller.pause({ center: 53 });
    assert.ok(h.lead().commands.slice(before).every(([key]) => key === "rate"),
      "An ended Lead stays still while Center catches up.");
  } finally {
    h.restore();
  }
}

// The closing edge is both a Focus boundary and, for a full Range, the
// point where a raw player would rewind if given another Play.
for (const state of [YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.ENDED]) {
  const h = makeHarness();
  try {
    h.snapshot.range = { start: 40, end: 53 };
    h.snapshot.panoramaCycle = { inner: 0.25, outer: 2.5, rate: 0.25 };
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.controller.tick();
    h.clock = 2400;
    h.snapshot.center.time = 52.4;
    h.tail().setTime(51.8);
    h.lead().setTime(53);
    h.lead().setState(state);
    const before = h.lead().commands.length;
    h.controller.tick();
    assert.notEqual(h.lead().state, YOUTUBE_STATE.PLAYING);
    assert.equal(h.controller.getStepSelection("lead").address, 53);
    assert.equal(h.tail().rate, 2);
    assert.equal(h.elements.get("lead-offset-label").textContent, "Paused");
    assert.equal(h.elements.get("panorama-rate-state").textContent, "Tail 2× · Center 1×");
    h.clock += 100;
    h.snapshot.center.time += 0.1;
    h.tail().setTime(h.tail().time + h.tail().rate / 10);
    h.controller.tick();
    assert.equal(h.controller.getStepSelection("tail").address, 52);
    assert.ok(!h.lead().commands.slice(before).some(([key]) => key === "play"));
  } finally {
    h.restore();
  }
}

// Removing a participant is not a phase change. Bring it back into an
// already moving or frozen relation without re-placing the surviving side.
{
  const h = makeHarness();
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot.transportKind = "playback";
    h.snapshot.center.state = YOUTUBE_STATE.PLAYING;
    h.snapshot.center.time = 52;
    h.clock = 2000;
    h.controller.tick();
    for (const frozen of [false, true]) {
      if (frozen) h.controller.freeze();
      const commands = h.tail().commands.length;
      h.elements.get("lead-collapse").click();
      assert.doesNotMatch(h.elements.get("panorama-rate-state").textContent, /Lead/);
      h.elements.get("lead-restore").click();
      assert.equal(h.controller.cycle().frozen, frozen);
      assert.equal(h.tail().commands.length, commands, "Tail never left.");
      assert.deepEqual([h.tail().time, h.lead().time], [49, 55]);
    }
    h.elements.get("panorama-toggle").click();
    h.elements.get("panorama-toggle").click();
    assert.equal(h.controller.cycle().frozen, false);
    assert.deepEqual([h.tail().time, h.lead().time], [50, 54],
      "Returning from Center alone refolds about the Cursor, not the Playback departure.");
  } finally {
    h.restore();
  }
}

// Resolve a wider preference as one pair at the confirmed Center rate.
// When the ladder narrows, both sides and the clock must narrow together.
{
  const h = makeHarness();
  try {
    h.snapshot = {
      ...h.snapshot,
      panoramaCycle: { inner: 0.25, outer: 2.5, rate: 0.75 },
      transportKind: "playback",
      center: { ...h.snapshot.center, rate: 0.5, state: YOUTUBE_STATE.PLAYING }
    };
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.controller.tick();
    assert.deepEqual([h.tail().rate, h.lead().rate], [0.25, 0.75]);
    h.clock += 1000;
    h.controller.tick();
    assert.equal(h.controller.cycle().sides.lead.offset, 0.5);
    assert.equal(h.controller.cycle().configured.rate, 0.75);
    h.snapshot = { ...h.snapshot, center: { ...h.snapshot.center, rate: 1 } };
    h.controller.tick();
    assert.deepEqual([h.tail().rate, h.lead().rate], [0.25, 1.75]);
    assert.equal(h.controller.cycle().sides.lead.offset, 0.5);
    h.clock += 1000;
    h.controller.tick();
    assert.equal(h.controller.cycle().sides.lead.offset, 1.25);
    h.tail().setRates([0.5, 0.75, 1, 1.25, 1.5]);
    h.controller.tick();
    assert.deepEqual([h.tail().rate, h.lead().rate], [0.5, 1.5]);
    h.controller.resumeAt({ center: 30 });
    assert.deepEqual([h.tail().time, h.lead().time], [29.75, 30.25],
      "A discontinuity places the fresh inner pair immediately, before the next tick.");
  } finally {
    h.restore();
  }
}

// The same rate step stays symmetric about the actual Center.
{
  const h = makeHarness({ rates: [0.5, 1, 1.5, 2, 3] });
  try {
    h.snapshot = {
      ...h.snapshot,
      center: { ...h.snapshot.center, rate: 2 }
    };
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot = {
      ...h.snapshot,
      transportKind: "playback",
      center: {
        ...h.snapshot.center,
        time: 52,
        rate: 1.5,
        state: YOUTUBE_STATE.PLAYING
      }
    };
    h.controller.tick();
    // The step either side of Center is an interval, not a fraction of it.
    // Scaling it with Center -- tail = C(1-z), lead = C(1+z) -- is identical at
    // 1x and wrong everywhere else: the gap would open faster the faster you
    // played, so a cycle would last a different number of seconds at every
    // rate. A fixed step keeps the difference at one rung wherever Center sits.
    assert.equal(h.tail().rate, 1,
      "At Center 1.5×, a 0.5 step puts Tail one step below at 1×.");
    assert.equal(h.lead().rate, 2,
      "and Lead one step above at 2×.");
    h.clock += 2000;
    h.controller.tick();
    assert.equal(h.controller.cycle().sides.tail.offset, 3);
    assert.equal(h.controller.cycle().sides.lead.offset, 3,
      "Equal rate distance through Center must produce equal offsets.");
    assert.match(h.elements.get("panorama-rate-state").textContent, /Center 1\.5×/,
      "The Panorama readout reports the observed Center rate, not a fixed 1×.");

    h.controller.freeze("both");
    assert.equal(h.tail().rate, 1.5);
    assert.equal(h.lead().rate, 1.5,
      "Frozen sides follow Center exactly so the attained offsets remain fixed.");
  } finally {
    h.restore();
  }
}

// The Outer Offset is one Panorama-level configuration. Editing it reconciles the
// live relation without becoming a Freeze and without writing Session state.
{
  const h = makeHarness();
  try {
    h.controller.tick();
    h.snapshot = {
      ...h.snapshot,
      panoramaCycle: { inner: 2, outer: 20, rate: 0.5 }
    };
    assert.equal(h.controller.reconfigureOffset(), true);
    assert.equal(
      h.tail().time,
      30,
      "A side already following its configured Outer Offset follows the new one."
    );
    assert.equal(
      h.lead().time,
      70,
      "Both sides reconcile against the one configured Panorama relation."
    );

    h.controller.playFromGesture({ center: 50 });
    h.snapshot = {
      ...h.snapshot,
      transportKind: "playback",
      center: { ...h.snapshot.center, time: 52, state: YOUTUBE_STATE.PLAYING }
    };
    h.controller.tick();
    h.clock += 4000;
    h.controller.tick();
    h.controller.freeze("both");
    const partial = h.controller.cycle().sides.tail.offset;
    assert.ok(partial > 2 && partial < 20, "The Panorama was Frozen part-way through its cycle.");
    h.snapshot = {
      ...h.snapshot,
      panoramaCycle: { inner: 2, outer: 30, rate: 0.5 }
    };
    h.controller.reconfigureOffset();
    assert.equal(
      h.controller.cycle().sides.tail.offset,
      partial,
      "A partial frozen relation must remain frozen when only its configured Outer Offset changes."
    );
    assert.equal(h.controller.cycle().frozen, true, "Configuration edits are not a Freeze or a Stretch.");
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness({
    deferredChapter: true,
    delayedPlay: true
  });
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    const tailPlays = h.tail().commands.filter(command =>
      command[0] === "play"
    ).length;
    h.elements.get("tail-collapse").click();
    assert.equal(
      h.controller.getStepSelection("tail"),
      null,
      "A hidden pane must immediately stop being a Step source."
    );
    assert.equal(h.controller.snapshot().tail.visible, false);
    assert.equal(
      h.controller.snapshot().span.available,
      false,
      "Removing either side must invalidate the published two-sided Panorama span."
    );
    const tailCommands = h.tail().commands.length;
    h.controller.tick();
    h.controller.tick();
    assert.equal(
      h.tail().commands.length,
      tailCommands,
      "A hidden pane must remain dormant across polling ticks."
    );
    h.tail().finishChapter();
    assert.equal(
      h.tail().commands.filter(command => command[0] === "play").length,
      tailPlays,
      "A delayed CUED event must not revive a pane hidden after Play was requested."
    );

    h.elements.get("panorama-toggle").click();
    assert.equal(h.controller.snapshot().phase, "off");
    assert.equal(h.controller.snapshot().span.available, false);
    assert.equal(h.controller.getStepSelection("lead"), null);
    const leadCommands = h.lead().commands.length;
    h.controller.tick();
    h.controller.tick();
    assert.equal(
      h.lead().commands.length,
      leadCommands,
      "Panorama Off must not keep issuing hidden player commands."
    );
    h.lead().finishChapter();
    assert.equal(
      h.lead().commands.filter(command => command[0] === "play").length,
      0,
      "A delayed side callback must respect a later Panorama Off transition."
    );
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness();
  try {
    h.snapshot = {
      ...h.snapshot,
      panoramaCycle: { inner: 1, outer: 2.5, rate: 0.5 },
      panoramaFrame: {
        kind: "step",
        activation: { kind: PANORAMA_FRAME_ACTIVATION.STEP_TO_ADDRESS },
        start: 35,
        center: 50,
        end: 72,
        backwardDistance: 15,
        forwardDistance: 22
      }
    };
    h.controller.tick();
    assert.equal(h.tail().time, 35, "Step preview must use the semantic Backward destination, not Panorama Offset.");
    assert.equal(h.lead().time, 72, "Step preview must use the semantic Forward destination, not Panorama Offset.");
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Step Frame");
    assert.equal(h.controller.snapshot().span.frozen, false, "A temporary preview must not become a Frozen Panorama span.");
    assert.equal(h.controller.getStepSelection("tail").distance, 15);
    assert.equal(h.controller.getStepSelection("tail").address, 35);
    assert.equal(h.controller.getStepSelection("lead").distance, 22);
    assert.equal(h.controller.getStepSelection("lead").address, 72);
    assert.equal(h.elements.get("tail-player-surface").getAttribute("aria-disabled"), "false");
    assert.equal(h.elements.get("lead-player-surface").getAttribute("aria-disabled"), "false");
    assert.equal(h.elements.get("panorama-both-toggle").disabled, true,
      "A Panorama Frame makes the combined Stretch/Freeze control non-actionable.");

    const parked = [h.tail(), h.lead()].map(side => side.commands.length);
    for (let i = 0; i < 12; i++) h.controller.tick();
    assert.deepEqual([h.tail(), h.lead()].map(side => side.commands.length), parked,
      "A stable Frame issues no media commands while the reader thinks.");
    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: { ...h.snapshot.panoramaFrame, start: 35.05, end: 71.95 }
    };
    h.controller.tick();
    assert.equal(h.tail().time, 35.05, "A deliberate near-frame placement survives decoder tolerance.");
    assert.equal(h.lead().time, 71.95);
    assert.equal(h.controller.getStepSelection("tail").address, h.tail().time);

    // A stationary keyframe earns one retry. It stays unconfirmed without
    // repeatedly interrupting the decoder. A new request still goes through.
    const lead = h.lead();
    const place = lead.place;
    let retries = 0;
    lead.setTime(71.85);
    lead.place = () => { retries++; };
    for (let i = 0; i < 5; i++) {
      h.clock += 500;
      h.controller.tick();
      assert.equal(h.controller.getStepSelection("lead"), null);
    }
    assert.equal(retries, 1);
    lead.place = place;

    // A fine Step may be smaller than ordinary decoder drift. The same
    // tolerance must govern availability and recovery.
    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: { ...h.snapshot.panoramaFrame, end: 50.1, forwardDistance: .1 }
    };
    h.controller.tick();
    h.lead().setTime(50);
    h.controller.tick();
    assert.equal(h.controller.getStepSelection("lead"), null);
    assert.equal(h.elements.get("lead-meta").getAttribute("aria-busy"), "true");
    assert.equal(h.elements.get("lead-meta").textContent, "50.1");
    h.clock += 500;
    h.controller.tick();
    assert.equal(h.lead().time, 50.1, "Reestablish a missing near picture.");
    assert.equal(h.controller.getStepSelection("lead").address, 50.1);
    assert.equal(h.elements.get("lead-meta").getAttribute("aria-busy"), "false");
    h.lead().setVideoId("another-video");
    assert.equal(h.controller.getStepSelection("lead"), null);
    h.lead().setVideoId(h.snapshot.videoId);

    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: {
        kind: "step",
        start: 35,
        center: 50,
        end: 72,
        backwardDistance: 15,
        forwardDistance: 22
      }
    };
    h.controller.tick();
    assert.equal(h.controller.getStepSelection("tail"), null,
      "Step-shaped geometry without an activation contract remains observation-only.");
    assert.equal(h.elements.get("tail-player-surface").getAttribute("aria-disabled"), "true");

    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: {
        kind: "refine",
        start: 42,
        center: 50,
        end: 63
      }
    };
    h.controller.tick();
    assert.equal(h.tail().time, 42);
    assert.equal(h.lead().time, 63);
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Refine Frame");
    assert.equal(h.controller.getStepSelection("tail"), null);
    assert.equal(h.controller.getStepSelection("lead"), null);

    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: {
        kind: "reopen",
        start: 25,
        center: 50,
        end: 75
      }
    };
    h.controller.tick();
    assert.equal(h.tail().time, 25);
    assert.equal(h.lead().time, 75);
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Reopen Frame");
    assert.equal(h.controller.getStepSelection("tail"), null);
    assert.equal(h.controller.getStepSelection("lead"), null);

    h.snapshot = {
      ...h.snapshot,
      transportKind: "context",
      center: {
        ...h.snapshot.center,
        time: 48.25,
        state: YOUTUBE_STATE.PLAYING
      },
      panoramaFrame: {
        kind: "context",
        start: 47.5,
        center: 50,
        end: 52.5
      }
    };
    h.controller.tick();
    assert.equal(h.tail().time, 47.5, "Context preview must park Tail on the first observed frame.");
    assert.equal(h.lead().time, 52.5, "Context preview must park Lead on the last observed frame.");
    assert.equal(h.elements.get("center-meta").textContent, "48.25", "Context Center meta must follow the playing Cursor.");
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Context Frame");
    assert.equal(h.controller.getStepSelection("tail"), null);
    assert.equal(h.controller.getStepSelection("lead"), null);
    assert.equal(h.elements.get("tail-player-surface").getAttribute("aria-disabled"), "true");
    assert.equal(h.elements.get("lead-player-surface").getAttribute("aria-disabled"), "true");

    h.controller.previewExtent({
      kind: "section",
      start: 20,
      center: 40,
      end: 80
    });
    assert.equal(h.tail().time, 20, "Direct Section preview must override the ambient Context preview.");
    assert.equal(h.lead().time, 80);
    h.controller.clearPreview();
    assert.equal(h.tail().time, 47.5, "Clearing direct preview must restore the active Context bounds.");
    assert.equal(h.lead().time, 52.5);
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness();
  try {
    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: {
        kind: "step",
        activation: { kind: PANORAMA_FRAME_ACTIVATION.STEP_TO_ADDRESS },
        start: 40,
        center: 50,
        end: 60,
        backwardDistance: 10,
        forwardDistance: 10
      }
    };
    h.controller.tick();
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Step Frame");

    const started = h.controller.playFromGesture({ center: 50 });
    assert.deepEqual(
      started,
      { tail: true, lead: true },
      "Playback activation must replace an idle operator preview with a fresh live Panorama."
    );
    h.snapshot = {
      ...h.snapshot,
      panoramaFrame: null,
      transportKind: "playback",
      center: {
        ...h.snapshot.center,
        time: 52,
        state: YOUTUBE_STATE.PLAYING
      }
    };
    h.tail().setTime(51);
    h.lead().setTime(54);
    h.controller.tick();
    assert.doesNotMatch(
      h.elements.get("panorama-transport-state").textContent,
      /preview/,
      "Stretch/Freeze playback must not retain the preceding operator-preview presentation."
    );
    assert.equal(h.tail().rate, 0.5);
    assert.equal(h.lead().rate, 1.5);
    assert.equal(h.elements.get("panorama-both-toggle").disabled, false,
      "Ordinary playback restores the combined Stretch/Freeze control.");
  } finally {
    h.restore();
  }
}

// An in-flight load has one owner, even if the reader keeps moving
// faster than the iframe. Late callbacks cannot own a different video.
{
  const h = makeHarness({ deferredChapter: true });
  try {
    h.controller.tick();
    const first = h.snapshot.videoId;
    const tail = h.tail();
    const cues = () => tail.commands.filter(([key]) => key === "prepareVideo");
    for (let i = 1; i <= 5; i++) {
      h.clock += 100;
      h.snapshot.current = 50 + i * 2;
      h.controller.translateToCurrent(h.snapshot.current);
      h.controller.tick();
    }
    assert.equal(cues().length, 1);
    assert.ok(!tail.commands.some(([key]) => key === "place" || key === "play"));
    tail.finishChapter();
    assert.equal(tail.time, 50);
    h.controller.resetSources();
    h.snapshot = { ...h.snapshot, current: 35, videoId: "replacement" };
    h.controller.tick();
    assert.equal(cues().length, 2);
    const commands = tail.commands.length;
    tail.setVideoId(first);
    tail.finishChapter();
    tail.fail();
    tail.block();
    tail.finishPlay();
    assert.deepEqual(tail.commands.slice(commands), [["pause"]]);
    const stale = h.controller.snapshot().tailRuntime;
    assert.equal(stale.error || stale.sourceReady || stale.blocked, false);
    assert.equal(h.controller.activationState().ready, false);
    assert.equal(h.controller.getStepSelection("tail"), null);

    h.clock += 6000;
    h.controller.tick();
    assert.equal(h.controller.activationState().ready, true,
      "An unresponsive side cannot keep the Center Play button disabled.");
    assert.equal(h.controller.activationState().available.tail, false);
    assert.equal(h.controller.getStepSelection("tail"), null);
    assert.equal(cues().length, 2, "Waiting never restarts the decoder.");
    tail.setVideoId(h.snapshot.videoId);
    tail.finishChapter();
    h.lead().finishChapter();
    assert.equal(h.controller.activationState().ready, true);
    assert.equal(tail.time, 25);
    assert.equal(h.controller.getStepSelection("tail").address, 25);
    const settled = tail.commands.length;
    tail.finishChapter();
    assert.equal(tail.commands.length, settled, "Duplicate CUED cannot replay a settled Frame.");
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness({ delayedPlay: true });
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.controller.resetSources();
    h.tail().finishPlay();
    assert.equal(h.controller.snapshot().tailRuntime.sourceReady, false);
    assert.equal(
      h.tail().state,
      YOUTUBE_STATE.PAUSED,
      "A late PLAYING event from a reset source must not inherit current Center playback intent."
    );
    assert.equal(
      h.controller.snapshot().tailRuntime.pendingPlay,
      false,
      "Reset source callbacks must clear stale play intent."
    );
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness({ rates: [1] });
  try {
    h.controller.tick();
    h.controller.playFromGesture({ center: 50 });
    h.snapshot = {
      ...h.snapshot,
      transportKind: "playback",
      center: { ...h.snapshot.center, time: 51, state: YOUTUBE_STATE.PLAYING }
    };
    h.controller.tick();
    const field = h.controller.snapshot();
    assert.equal(field.tailRuntime.rateAvailable, false, "A 1x-only source cannot supply cycling rates.");
    assert.equal(field.leadRuntime.rateAvailable, false);
    // The pure cycling state machine still owns the relation, so a source
    // without directional rates degrades to placement rather than getting stuck.
    h.clock += 1000;
    h.controller.tick();
    assert.equal(h.controller.cycle().sides.tail.offset, 2.5);
    assert.equal(h.controller.cycle().sides.lead.offset, 2.5);
    assert.ok(h.tail().time < 51, "Tail must remain behind Center.");
    assert.ok(h.lead().time > 51, "Lead must remain ahead of Center.");
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness();
  try {
    h.snapshot = {
      ...h.snapshot,
      panoramaCycle: { inner: 1, outer: 2.5, rate: 0.5 }
    };
    h.controller.tick();
    assert.equal(h.tail().time, 47.5);
    assert.equal(h.lead().time, 52.5);
    assert.equal(
      h.controller.previewExtent({ kind: "unknown", center: 50 }),
      false,
      "Unknown preview kinds must not acquire the Panorama."
    );
    assert.equal(
      h.controller.previewExtent({ kind: "section", center: 50 }),
      false,
      "A Section preview must supply both exact endpoints."
    );
    assert.equal(
      h.controller.previewExtent({
        kind: "section",
        start: 20,
        center: 50,
        end: 90
      }),
      true
    );
    assert.equal(h.tail().time, 20, "Section preview must put Tail on the Start Pin.");
    assert.equal(h.lead().time, 90, "Section preview must put Lead on the End Pin.");
    assert.equal(h.elements.get("center-meta").textContent, "50");
    assert.equal(h.elements.get("tail-meta").textContent, "20");
    assert.equal(h.elements.get("lead-meta").textContent, "90");
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Section Frame");
    h.controller.tick();
    assert.equal(h.tail().time, 20, "Polling must not dislodge an active Section preview.");
    assert.equal(h.lead().time, 90, "Polling must preserve the exact preview End.");
    assert.equal(h.elements.get("panorama-span-label").textContent, "20–90");

    assert.doesNotThrow(() => {
      h.controller.previewExtent({
        kind: "section",
        start: 50,
        center: 50,
        end: 90
      });
    }, "A Section preview may collapse onto one endpoint during direct manipulation.");
    assert.equal(h.tail().time, 50, "A collapsed Start preview must keep Tail at Center.");
    assert.equal(h.lead().time, 90, "A collapsed Start preview must preserve Lead.");

    assert.doesNotThrow(() => {
      h.controller.previewExtent({
        kind: "section",
        start: 50,
        center: 50,
        end: 50
      });
    }, "A momentarily zero-width Section preview must remain renderable.");
    assert.equal(h.tail().time, 50);
    assert.equal(h.lead().time, 50);

    h.controller.clearPreview();
    assert.equal(h.tail().time, 47.5, "Ending preview must restore the configured Tail relation.");
    assert.equal(h.lead().time, 52.5, "Ending preview must restore the configured Lead relation.");

    h.controller.previewExtent({
      kind: "pin",
      start: 0,
      center: 1,
      end: 3.5
    });
    assert.equal(h.tail().time, 0, "Pin preview Panorama must clamp Tail at Range Start.");
    assert.equal(h.lead().time, 3.5, "Pin preview Panorama must use its supplied spatial Step target.");
    assert.equal(h.elements.get("panorama-transport-state").textContent, "Pin Frame");
  } finally {
    h.restore();
  }
}

{
  const h = makeHarness();
  try {
    h.controller.tick();
    h.snapshot = {
      ...h.snapshot,
      current: 0,
      range: { start: 0, end: 100 },
      center: { ...h.snapshot.center, time: 0, state: YOUTUBE_STATE.PAUSED }
    };
    h.controller.translateToCurrent(0, { preserve: true });
    assert.equal(h.tail().time, 0);
    h.snapshot = {
      ...h.snapshot,
      current: 20,
      center: { ...h.snapshot.center, time: 20, state: YOUTUBE_STATE.PAUSED }
    };
    h.controller.translateToCurrent(20, { preserve: true });
    assert.equal(h.tail().time, 10, "Leaving a Range boundary must restore the remembered configured Tail extent.");
  } finally {
    h.restore();
  }
}


{
  const h = makeHarness({
    rates: [1],
    deferredChapter: true,
    delayedPlay: true,
    ratesAfterPlay: [0.5, 1, 1.5, 2]
  });
  try {
    h.controller.tick();
    assert.equal(h.controller.activationState().ready, false, "Center Play must wait until visible side sources are cued.");
    const tailLoadCount = h.tail().commands.filter(command => command[0] === "prepareVideo").length;
    const leadLoadCount = h.lead().commands.filter(command => command[0] === "prepareVideo").length;
    h.tail().finishChapter();
    h.lead().finishChapter();
    assert.equal(h.controller.activationState().ready, true);

    const started = h.controller.playFromGesture({ center: 50 });
    assert.deepEqual(started, { tail: true, lead: true });
    assert.equal(h.tail().commands.filter(command => command[0] === "prepareVideo").length, tailLoadCount, "Trusted Play must not reload Tail.");
    assert.equal(h.lead().commands.filter(command => command[0] === "prepareVideo").length, leadLoadCount, "Trusted Play must not reload Lead.");
    assert.deepEqual(h.tail().commands.slice(-2), [["place", 48], ["play"]]);
    assert.deepEqual(h.lead().commands.slice(-2), [["place", 52], ["play"]]);

    h.snapshot = {
      ...h.snapshot,
      transportKind: "playback",
      center: { ...h.snapshot.center, time: 50.5, state: YOUTUBE_STATE.PLAYING }
    };
    h.controller.tick();
    for (let i = 0; i < 4; i++) {
      h.clock += 100;
      h.controller.tick();
    }
    assert.equal(h.tail().commands.filter(([key]) => key === "play").length, 1,
      "Await confirmation before repeating a pending playback command.");
    assert.equal(h.controller.getStepSelection("lead"), null);
    assert.equal(h.controller.snapshot().tailMode, PANORAMA_SIDE_MODE.STRETCHING, "Temporary 1× availability must not collapse Tail before playback confirms rates.");
    assert.equal(h.controller.snapshot().leadMode, PANORAMA_SIDE_MODE.STRETCHING, "Temporary 1× availability must not collapse Lead before playback confirms rates.");

    h.tail().finishPlay();
    h.lead().finishPlay();
    h.snapshot = {
      ...h.snapshot,
      center: { ...h.snapshot.center, time: 51, state: YOUTUBE_STATE.PLAYING }
    };
    h.controller.tick();
    assert.equal(h.tail().rate, 0.5);
    assert.equal(h.lead().rate, 1.5);
  } finally {
    h.restore();
  }
}

console.log("Panorama runtime tests passed: decoded paused frames, Panorama Frame placement, one-rung side steps that keep the cycle the same length at every Center rate, Freeze isolation, Panorama-level Offset reconciliation, dormant hidden/off panes, stale-event rejection, exact pause, whole-Panorama Step geometry, direct-manipulation Frames, unsupported-rate fallback, and boundary recovery.");
