import assert from "node:assert/strict";
import {
  PANORAMA_DIRECTION,
  PANORAMA_SIDE_RATE_STEPS,
  DEFAULT_PANORAMA_CYCLE,
  normalizePanoramaCycle,
  panoramaSideRates,
  panoramaTargetOffset,
  sideRateStepFromResponse,
  effectiveCycleBounds,
  createPanoramaCycle,
  panoramaSideRate,
  advanceCycle,
  freezeCycle,
  stretchCycle,
  rebasePanoramaCycle,
  restartPanoramaCycle
} from "./panorama-geometry.js";

const cycle = { inner: 2, outer: 10, rate: 0.5 };
const bothOperational = {
  tail: { operational: true, available: 1000 },
  lead: { operational: true, available: 1000 }
};

// The cycle opens against the wall clock, so a step here is one real second
// rather than one second of elapsed Center source time. That is the whole point
// of the change: at 1.5x, a source second is not a second.
let clock = 0;
function run(runtime, steps, options = {}) {
  let state = runtime;
  const seen = [];
  for (let index = 0; index < steps; index += 1) {
    clock += (options.seconds ?? 1) * 1000;
    state = advanceCycle(state, {
      cycle: options.cycle || cycle,
      now: clock,
      sides: options.sides || bothOperational
    });
    seen.push(state);
  }
  return { state, seen };
}
function begin(configured = cycle) {
  const started = stretchCycle(createPanoramaCycle(configured, clock), configured);
  return { ...started, startedAt: clock, startingOffset: configured.inner, offset: configured.inner };
}

// Configuration
{
  assert.deepEqual(
    DEFAULT_PANORAMA_CYCLE,
    { inner: 0.25, outer: 2.5, rate: 0.25 },
    "The shipped Panorama is a conservative local horizon."
  );
  assert.deepEqual(
    panoramaSideRates(DEFAULT_PANORAMA_CYCLE.rate),
    { center: 1, tailRate: 0.75, leadRate: 1.25 }
  );
  assert.deepEqual(normalizePanoramaCycle({ inner: 3, outer: 12, rate: 0.25 }),
    { inner: 3, outer: 12, rate: 0.25 });
  assert.ok(normalizePanoramaCycle({ inner: 30, outer: 12 }).inner < 12,
    "The inner offset can never reach or exceed the outer offset.");
  assert.deepEqual(normalizePanoramaCycle(null), DEFAULT_PANORAMA_CYCLE);
  assert.equal(normalizePanoramaCycle({ rate: 4 }).rate, DEFAULT_PANORAMA_CYCLE.rate);

  // z < c < w with c − z = w − c
  for (const rate of PANORAMA_SIDE_RATE_STEPS) {
    const pair = panoramaSideRates(rate);
    assert.ok(pair.tailRate < pair.center && pair.center < pair.leadRate);
    assert.ok(
      Math.abs((pair.center - pair.tailRate) - (pair.leadRate - pair.center)) < 1e-9,
      "The cycling rate pair must be symmetric about Center rate."
    );
  }
  assert.deepEqual(panoramaSideRates(0.25), { center: 1, tailRate: 0.75, leadRate: 1.25 });

  // The step either side of Center is an interval on the rate ladder, not a
  // fraction of Center. Scaling it -- tail = C(1-z), lead = C(1+z) -- is
  // identical at 1x and wrong everywhere else: the gap between Center and a side
  // would grow with Center, so the Panorama would open faster the faster you played
  // and a cycle would last a different number of seconds at every rate.
  assert.deepEqual(panoramaSideRates(0.5, 2), { center: 2, tailRate: 1.5, leadRate: 2.5 },
    "Changing Center rate moves the whole relation without changing its size.");
  for (const centerRate of [0.5, 0.75, 1, 1.25, 1.5, 1.75]) {
    const pair = panoramaSideRates(0.25, centerRate);
    assert.ok(
      Math.abs((pair.center - pair.tailRate) - 0.25) < 1e-9
      && Math.abs((pair.leadRate - pair.center) - 0.25) < 1e-9,
      `Both sides stay exactly one step from Center at ${centerRate}x.`
    );
  }
  // Symmetry survives a Center rate too low to freeze the step below it: Tail
  // floors at 0 rather than going backwards, which is the one asymmetry the
  // ladder can force and the reason such a Center has no Panorama triplet.
  const narrow = panoramaSideRates(0.75, 0.5);
  assert.equal(narrow.tailRate, 0, "A step wider than Center cannot reverse Tail.");
  assert.equal(narrow.leadRate, 1.25);
  const wide = panoramaSideRates(0.75, 2);
  assert.ok(Math.abs((wide.center - wide.tailRate) - (wide.leadRate - wide.center)) < 1e-9,
    "Wherever both sides fit, the relation stays symmetric about Center.");
  assert.equal(sideRateStepFromResponse({ tailRate: 0.5, leadRate: 2 }), 0.75);
  assert.equal(sideRateStepFromResponse({ tailRate: 0.75, leadRate: 1.25 }), 0.25);
}

// Range clipping never reduces the minimum offset. x is a law, not a preference.
{
  const clipped = effectiveCycleBounds(cycle, 4);
  assert.deepEqual({ inner: clipped.inner, outer: clipped.outer }, { inner: 2, outer: 4 });
  assert.equal(clipped.operational, true, "Room for x and more than x is cycleable.");

  const tooTight = effectiveCycleBounds(cycle, 1);
  assert.equal(tooTight.inner, 2, "The configured inner offset is never silently reduced.");
  assert.equal(tooTight.operational, false,
    "A side with less room than x cannot preserve the minimum offset and must not cycle.");
  assert.equal(tooTight.parked, 1, "It still shows the frame its remaining room allows.");

  assert.equal(effectiveCycleBounds(cycle, 0).operational, false);
  assert.equal(effectiveCycleBounds(cycle, 1000).operational, true);
}

// 0 < inner < outer is enforced, never merely clamped to equality.
{
  const collapsed = normalizePanoramaCycle({ inner: 10, outer: 10, rate: 0.5 });
  assert.ok(collapsed.inner < collapsed.outer,
    "A collapsed pair must be pushed strictly inside the outer offset.");
  assert.ok(collapsed.inner > 0);
  const inverted = normalizePanoramaCycle({ inner: 30, outer: 12 });
  assert.ok(inverted.inner < inverted.outer && inverted.inner > 0);
}

// Rate assignment per phase
{
  assert.equal(panoramaSideRate({ role: "tail", phase: PANORAMA_DIRECTION.EXPANDING, rate: 0.5 }), 0.5);
  assert.equal(panoramaSideRate({ role: "lead", phase: PANORAMA_DIRECTION.EXPANDING, rate: 0.5 }), 1.5);
  assert.equal(panoramaSideRate({ role: "tail", phase: PANORAMA_DIRECTION.CONTRACTING, rate: 0.5 }), 1.5,
    "Contraction exchanges the side rates so Tail catches Center.");
  assert.equal(panoramaSideRate({ role: "lead", phase: PANORAMA_DIRECTION.CONTRACTING, rate: 0.5 }), 0.5);
  assert.equal(panoramaSideRate({ role: "lead", phase: PANORAMA_DIRECTION.EXPANDING, rate: 0.5, waiting: true }), 1,
    "A side waiting at a cycling boundary runs at Center rate.");
  assert.equal(panoramaSideRate({ role: "tail", phase: PANORAMA_DIRECTION.EXPANDING, rate: 0.5, frozen: true }), 1);
}

// Expansion, barrier, contraction, and the full cycle
{
  let state = begin();
  state = run(state, 0).state || state;
  assert.equal(state.startingOffset, 2, "Cycling starts at the inner boundary.");
  const expanded = run(state, 4);
  state = expanded.state;
  assert.equal(state.sides.tail.offset, 4, "Offset grows by the configured fractional spread.");
  assert.equal(state.phase, PANORAMA_DIRECTION.EXPANDING);

  const phases = [];
  for (let index = 0; index < 80; index += 1) {
    const previous = state.phase;
    clock += 1000;
    state = advanceCycle(state, { cycle, now: clock, sides: bothOperational });
    if (state.phase !== previous) phases.push(state.phase);
  }
  assert.equal(phases[0], PANORAMA_DIRECTION.CONTRACTING,
    "Reaching the outer boundary on every operational side begins contraction.");
  assert.equal(phases[1], PANORAMA_DIRECTION.EXPANDING, "The cycle repeats: x → expand → y → contract → x.");
  assert.ok(phases.length >= 3, "Cycling continues until Freeze is deliberately chosen.");
}

// A turn reports the direction it is heading in, not the one it arrived by
{
  // Resuming a leg that already stands at the outer bound, with no time yet
  // elapsed, is the exact case a Stretch after a fully attained Freeze produces.
  // The Panorama is at its maximum, so the only thing it can do next is come back,
  // and that is what the side rates must be told. Reading it as still expanding
  // made the answer depend on whether the resume and the tick that followed it
  // landed in the same millisecond -- which is not a question the geometry is
  // allowed to have an opinion about.
  const atOuter = panoramaTargetOffset({
    direction: PANORAMA_DIRECTION.EXPANDING,
    startedAt: 5000,
    startingOffset: cycle.outer,
    inner: cycle.inner,
    outer: cycle.outer,
    now: 5000,
    driftRate: cycle.rate
  });
  assert.deepEqual(atOuter, { offset: cycle.outer, direction: PANORAMA_DIRECTION.CONTRACTING });

  // The inner turn is the mirror of it, and already reads this way: a
  // contraction that has arrived turns outward.
  const atInner = panoramaTargetOffset({
    direction: PANORAMA_DIRECTION.CONTRACTING,
    startedAt: 5000,
    startingOffset: cycle.inner,
    inner: cycle.inner,
    outer: cycle.outer,
    now: 5000,
    driftRate: cycle.rate
  });
  assert.deepEqual(atInner, { offset: cycle.inner, direction: PANORAMA_DIRECTION.EXPANDING });

  // A resumed leg starts at a difference of two source clocks. Subtraction
  // noise must not give the decoders a whole extra tick in the old direction.
  const resumed = { inner: 0.25, outer: 2.5, driftRate: 0.25, startingOffset: 73.1 - 71.575 };
  assert.deepEqual(panoramaTargetOffset({ ...resumed, now: 3900 }),
    { offset: 2.5, direction: PANORAMA_DIRECTION.CONTRACTING });
  assert.deepEqual(panoramaTargetOffset({ ...resumed, now: 12900 }),
    { offset: 0.25, direction: PANORAMA_DIRECTION.EXPANDING });
  assert.equal(panoramaTargetOffset({ ...resumed, now: 3899.999 }).direction, PANORAMA_DIRECTION.EXPANDING);

  // Nothing between the turns changes: an ordinary outward leg is still outward
  // right up to the bound.
  const midway = panoramaTargetOffset({
    direction: PANORAMA_DIRECTION.EXPANDING,
    startedAt: 0,
    startingOffset: cycle.inner,
    inner: cycle.inner,
    outer: cycle.outer,
    now: 15000,
    driftRate: cycle.rate
  });
  assert.deepEqual(midway, { offset: 9.5, direction: PANORAMA_DIRECTION.EXPANDING });
}

// Offsets always remain inside the effective bounds and never cross Center
{
  let state = begin();
  for (let index = 0; index < 400; index += 1) {
    clock += 700;
    state = advanceCycle(state, { cycle, now: clock, sides: bothOperational });
    for (const role of ["tail", "lead"]) {
      assert.ok(state.sides[role].offset >= cycle.inner - 1e-9,
        "Cycling must never reach or cross Center.");
      assert.ok(state.sides[role].offset <= cycle.outer + 1e-9,
        "Cycling must stay within the configured outer offset.");
    }
  }
}

// A clipped side lowers the shared bound; it does not desynchronize the pair
{
  // Tail has room for x but not for y. The Panorama cycles as one relation, so
  // the pair turns around at the room the more constrained side actually has.
  // Letting the unclipped side run on to its own bound -- which is what a
  // per-side barrier did -- would leave Tail and Lead unequally displaced from
  // Center, which is the one relation the Panorama exists to freeze.
  const asymmetric = {
    tail: { operational: true, available: 4 },
    lead: { operational: true, available: 1000 }
  };
  let state = begin();
  state = run(state, 4, { sides: asymmetric }).state;
  assert.equal(state.sides.tail.offset, 4, "A clipped side clamps exactly to its effective outer bound.");
  assert.equal(state.sides.lead.offset, 4,
    "and the unclipped side turns with it, so the two stay symmetric.");
  state = run(state, 1, { sides: asymmetric }).state;
  assert.equal(state.phase, PANORAMA_DIRECTION.CONTRACTING,
    "The shared bound is the clipped one, so contraction begins there.");

  let contracted = state;
  for (let index = 0; index < 12; index += 1) {
    clock += 1000;
    contracted = advanceCycle(contracted, { cycle, now: clock, sides: asymmetric });
  }
  assert.equal(contracted.sides.tail.offset, contracted.sides.lead.offset,
    "Both sides remain equally displaced from Center throughout.");
}

// Sides that cannot freeze the minimum offset are excluded from the barrier
{
  const oneSided = {
    // Room for less than x: excluded by the law, not by visibility.
    tail: { operational: true, available: 1 },
    lead: { operational: true, available: 1000 }
  };
  let state = begin();
  state = run(state, 30, { sides: oneSided }).state;
  assert.equal(state.phase, PANORAMA_DIRECTION.CONTRACTING,
    "A dormant side must not stall the Panorama at its outer boundary.");
  assert.equal(state.sides.tail.excluded, true,
    "A side without room for the configured inner offset must not stall the Panorama.");
}

// Freeze preserves the attained relation and the resumption direction
{
  let state = begin();
  state = run(state, 6).state;
  const attained = state.sides.lead.offset;
  assert.ok(attained > cycle.inner && attained < cycle.outer, "Freeze is taken mid-cycle.");
  const frozen = freezeCycle(state, cycle);
  assert.equal(frozen.frozen, true);
  clock += 5000;
  const stillFrozen = advanceCycle(frozen, { cycle, now: clock, sides: bothOperational });
  assert.equal(stillFrozen.sides.lead.offset, attained, "Freeze preserves each attained offset.");
  assert.equal(stillFrozen.sides.tail.rate, 1, "Every frozen side runs at Center rate.");
  assert.equal(stillFrozen.phase, PANORAMA_DIRECTION.EXPANDING, "Freeze preserves the cycling direction.");

  // Resuming rebases the leg onto the relation actually on screen, so the frozen
  // seconds cost nothing: the cycle continues from where it stopped.
  const restarted = rebasePanoramaCycle(stretchCycle(stillFrozen, cycle), clock, attained);
  clock += 1000;
  const resumed = advanceCycle(restarted, { cycle, now: clock, sides: bothOperational });
  assert.ok(resumed.sides.lead.offset > attained, "Stretch resumes from the attained relation.");
}

// Contraction direction is preserved across a Freeze as well
{
  let state = begin();
  while (state.phase === PANORAMA_DIRECTION.EXPANDING) {
    clock += 1000;
    state = advanceCycle(state, { cycle, now: clock, sides: bothOperational });
  }
  state = run(state, 2).state;
  assert.equal(state.phase, PANORAMA_DIRECTION.CONTRACTING);
  const frozen = freezeCycle(state, cycle);
  const restarted = rebasePanoramaCycle(
    stretchCycle(frozen, cycle), clock, state.sides.tail.offset
  );
  clock += 1000;
  const resumed = advanceCycle(restarted, { cycle, now: clock, sides: bothOperational });
  assert.equal(resumed.phase, PANORAMA_DIRECTION.CONTRACTING);
  assert.ok(resumed.sides.tail.offset < state.sides.tail.offset);
}

// A resumption must command the rates of the phase it is actually in. Using the
// outward pair unconditionally contradicts a preserved contracting phase.
{
  let state = begin();
  while (state.phase === PANORAMA_DIRECTION.EXPANDING) {
    clock += 1000;
    state = advanceCycle(state, { cycle, now: clock, sides: bothOperational });
  }
  assert.equal(state.phase, PANORAMA_DIRECTION.CONTRACTING);
  for (const role of ["tail", "lead"]) {
    const resumed = panoramaSideRate({
      role,
      phase: state.phase,
      rate: cycle.rate,
      waiting: state.sides[role].waiting,
      frozen: false
    });
    const outward = panoramaSideRate({
      role,
      phase: PANORAMA_DIRECTION.EXPANDING,
      rate: cycle.rate
    });
    assert.notEqual(resumed, outward,
      `Resuming a contracting ${role} must not command the outward rate.`);
  }
  assert.equal(
    panoramaSideRate({ role: "tail", phase: state.phase, rate: cycle.rate }),
    1.5,
    "A contracting Tail catches Center."
  );
}

// A resumed leg must traverse later turns continuously. Compare dense and
// sparse polling with one direct read from the same off-centre origin.
for (const phase of Object.values(PANORAMA_DIRECTION)) {
  const configured = DEFAULT_PANORAMA_CYCLE;
  const origin = rebasePanoramaCycle({ ...begin(configured), phase }, 0, 1.5);
  let state = origin;
  for (const now of [100, 3900, 4000, 4100, 4950, 5050, 5100, 13000, 13011, 29700, 87500]) {
    state = advanceCycle(state, { cycle: configured, now, sides: bothOperational });
    const direct = advanceCycle(origin, { cycle: configured, now, sides: bothOperational });
    assert.ok(Math.abs(state.offset - direct.offset) < 1e-9,
      `Resuming ${phase} must not jump at a turn (+${now}ms).`);
    assert.equal(state.phase, direct.phase);
  }
}

// As Center approaches Range End, less room for Lead constrains the pair.
// A moving wall cannot retroactively change how many laps have elapsed.
{
  const configured = DEFAULT_PANORAMA_CYCLE;
  assert.equal(effectiveCycleBounds(configured, 0.249).operational, false);
  assert.equal(effectiveCycleBounds(configured, 0.25).operational, true);
  let state = stretchCycle(createPanoramaCycle(configured));
  for (let index = 0; index <= 25; index++) {
    const room = (25 - index) / 10;
    const previous = state.offset;
    state = advanceCycle(state, {
      cycle: configured, now: 35000 + index * 100,
      sides: { ...bothOperational, lead: { operational: true, available: room } }
    });
    if (index > 0) {
      const limit = Math.max(0.025, room >= configured.inner ? previous - room : 0);
      assert.ok(Math.abs(state.offset - previous) <= limit + 1e-9,
        `The wall constrains an attained offset without replaying the cycle at ${room}s.`);
    }
    if (room >= configured.inner) {
      assert.equal(state.sides.tail.offset, state.sides.lead.offset);
      assert.ok(state.offset >= configured.inner && state.offset <= room + 1e-9);
    } else {
      assert.equal(state.sides.lead.excluded, true);
      assert.ok(state.sides.lead.offset <= room);
    }
  }
}

// Changing the rate or widening the relation begins at the offset attained
// by the previous rate. Only *future* motion uses the new speed.
{
  const configured = DEFAULT_PANORAMA_CYCLE;
  let state = stretchCycle(createPanoramaCycle(configured));
  state = advanceCycle(state, { cycle: configured, now: 4000, sides: bothOperational });
  const faster = { ...configured, rate: 0.75, outer: 4 };
  state = advanceCycle(state, { cycle: faster, now: 4100, sides: bothOperational });
  assert.ok(Math.abs(state.offset - 1.275) < 1e-9);
  state = advanceCycle(state, { cycle: faster, now: 5100, sides: bothOperational });
  assert.ok(Math.abs(state.offset - 2.025) < 1e-9);
}

// A Weight bucket change is not a discontinuity
{
  // Center crossing into another Weight bucket changes the triplet, and nothing
  // else. The sides still differ from Center by one rung, so the offset still
  // opens at the same speed and still reaches maximum at the moment it was
  // always going to. Restarting here -- which a per-rate cycle would have to do
  // -- would make the Panorama twitch at every Section boundary.
  clock = 0;
  let state = begin();
  state = run(state, 4).state;                       // four real seconds in
  const midOffset = state.sides.tail.offset;
  const deadline = state.startedAt + ((cycle.outer - cycle.inner) / cycle.rate) * 1000;
  assert.ok(midOffset > cycle.inner && midOffset < cycle.outer, "Taken mid-cycle.");

  // The bucket changes: Center moves 1x -> 0.75x -> 1.25x. Nothing touches the
  // phase, so the same call with a different centerRate continues the same leg.
  for (const centerRate of [0.75, 1.25]) {
    clock += 1000;
    const before = state;
    state = advanceCycle(state, { cycle, now: clock, centerRate, sides: bothOperational });
    assert.equal(state.startedAt, before.startedAt, "The leg is not restarted.");
    assert.equal(state.startingOffset, before.startingOffset, "nor rebased.");
    assert.equal(state.phase, PANORAMA_DIRECTION.EXPANDING, "and it keeps its direction.");
    assert.ok(state.sides.tail.offset > before.sides.tail.offset,
      "The offset continues from where it was.");
    assert.equal(state.sides.tail.offset, state.sides.lead.offset,
      "Both sides remain symmetric across the change.");
    // The sides still sit exactly one rung either side of the new Center.
    assert.ok(Math.abs((centerRate - state.sides.tail.rate) - cycle.rate) < 1e-9);
    assert.ok(Math.abs((state.sides.lead.rate - centerRate) - cycle.rate) < 1e-9);
  }

  // The originally scheduled arrival is unchanged by either crossing.
  clock = deadline;
  state = advanceCycle(state, { cycle, now: clock, centerRate: 1.25, sides: bothOperational });
  assert.equal(state.sides.tail.offset, cycle.outer,
    "Maximum arrives when it was always going to, whatever the buckets did.");
}

// Panorama returning after an extreme rate begins again at the inner offset
{
  // While Center plays alone the sides freeze positions that stop describing
  // anything. Restoring that stale relation would put Tail and Lead somewhere
  // unrelated to Center; a fresh inner-offset leg keeps all three locally
  // related. This is the only resumption that discards phase.
  clock = 0;
  let state = begin();
  state = run(state, 6).state;
  assert.ok(state.sides.tail.offset > cycle.inner, "The Panorama was open when Panorama was lost.");
  // The leg it was on genuinely started somewhere other than the inner offset,
  // so a restart is something that can be observed rather than assumed.
  state = rebasePanoramaCycle(state, clock, state.sides.tail.offset);
  assert.ok(state.startingOffset > cycle.inner);

  clock += 30000;
  const resumed = restartPanoramaCycle(state, cycle, clock);
  assert.equal(resumed.startingOffset, cycle.inner, "It resumes at the inner offset,");
  assert.equal(resumed.startedAt, clock, "on a fresh leg,");
  assert.equal(resumed.phase, PANORAMA_DIRECTION.EXPANDING, "expanding outward.");

  clock += ((cycle.outer - cycle.inner) / cycle.rate) * 1000;
  const reopened = advanceCycle(resumed, { cycle, now: clock, sides: bothOperational });
  assert.equal(reopened.sides.tail.offset, cycle.outer,
    "and takes the full outward duration from there, exactly as any other leg.");
}

console.log("Panorama Cycle tests passed: one-rung side steps that keep the cycle the same length at every Center rate, a wall-clock phase, turns that report the direction they are heading in, bounded expansion/contraction, Range clipping that lowers the shared bound rather than desynchronizing the pair, exclusion, deliberate Freeze, phase-aware resumption, Weight-bucket crossings that keep both phase and deadline, and a fresh inner-offset leg when Panorama returns.");
