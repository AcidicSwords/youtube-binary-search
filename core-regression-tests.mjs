import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EPSILON,
  NEIGHBORHOOD_BASIS,
  createRoot,
  getTargets,
  seedNeighborhoodFromMovement,
  isRangeNeighborhood
} from "./range-geometry.js";
import {
  createGuide,
  ensurePin,
  createSectionFromTimes,
  resolveSection
} from "./guide.js";
import {
  createSession,
  copy,
  snapshotModel,
  goTo,
  refine,
  localRefine,
  refineActiveSpanRelation,
  reopen,
  step,
  setRange,
  previewRange,
  focusSection,
  deleteGuideSection,
  renameGuidePin,
  undo,
  projectPlayback,
  completePlayback
} from "./session.js";

const range = { start: 0, end: 480 };
assert.deepEqual(seedNeighborhoodFromMovement(120, 180, range), { L: 0, C: 180, R: 300, level: 0 });
assert.deepEqual(seedNeighborhoodFromMovement(180, 120, range), { L: 0, C: 120, R: 300, level: 0 });
assert.deepEqual(seedNeighborhoodFromMovement(430, 470, range), { L: 350, C: 470, R: 480, level: 0 });
assert.deepEqual(seedNeighborhoodFromMovement(40, 10, range), { L: 0, C: 10, R: 100, level: 0 });
assert.equal(isRangeNeighborhood(createRoot(0, 120, 480), range), true);
assert.equal(isRangeNeighborhood(seedNeighborhoodFromMovement(120, 180, range), range), false);

// Direct Go creates Current, Active Span, and movement scale.
let session = createSession({ duration: 480, current: 120 });
let moved = goTo(session, 180, { operator: "timeline", label: "Timeline Click" });
assert.equal(moved.changed, true);
session = moved.session;
assert.deepEqual({ start: session.model.activeSpan.start, end: session.model.activeSpan.end }, { start: 120, end: 180 });
assert.deepEqual(session.model.neighborhood, { L: 0, C: 180, R: 300, level: 0 });
assert.equal(session.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);
assert.deepEqual(getTargets(session.model.neighborhood), { backward: 90, forward: 240 });

// Refine subdivides the movement-seeded Neighborhood and Undo restores it.
const beforeRefine = snapshotModel(session.model);
session = refine(session, "backward").session;
assert.equal(session.model.neighborhood.C, 90);
assert.equal(session.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);
session = undo(session).session;
assert.deepEqual(session.model.neighborhood, beforeRefine.neighborhood);
assert.equal(session.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);

// Reopen restores Range scale and preserves Active Span geometry while updating
// the search frame stored at its active endpoint.
const intervalBeforeReopen = copy(session.model.activeSpan);
session = reopen(session).session;
assert.deepEqual(session.model.neighborhood, { L: 0, C: 180, R: 480, level: 0 });
assert.equal(session.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.RANGE);
assert.deepEqual(
  {
    start: session.model.activeSpan.start,
    end: session.model.activeSpan.end,
    departure: session.model.activeSpan.departure,
    arrival: session.model.activeSpan.arrival
  },
  {
    start: intervalBeforeReopen.start,
    end: intervalBeforeReopen.end,
    departure: intervalBeforeReopen.departure,
    arrival: intervalBeforeReopen.arrival
  }
);
assert.deepEqual(session.model.activeSpan.arrivalNeighborhood.neighborhood, session.model.neighborhood);
session = undo(session).session;
assert.deepEqual(session.model.neighborhood, { L: 0, C: 180, R: 300, level: 0 });

// Same-address Go is a true no-op; it never substitutes for Reopen.
const sameBefore = snapshotModel(session.model);
const sameHistory = session.history.length;
const same = goTo(session, 180, { operator: "timeline", label: "Timeline Click" });
assert.equal(same.changed, false);
assert.equal(same.reason, "same-address");
assert.equal(same.session, session);
assert.equal(same.session.history.length, sameHistory);
assert.deepEqual(same.session.model, sameBefore);

// Old Range-level Refine remains available through explicit Reopen.
let oldEquivalent = createSession({ duration: 480, current: 120 });
oldEquivalent = goTo(oldEquivalent, 180, { operator: "timeline" }).session;
oldEquivalent = reopen(oldEquivalent).session;
oldEquivalent = refine(oldEquivalent, "forward").session;
assert.equal(oldEquivalent.model.neighborhood.C, 330);

// Step preserves the origin Neighborhood and keeps its approached endpoint fixed
// while the prospective midpoint still has a full Step of headroom.
let stepped = createSession({ duration: 480, current: 120 });
stepped = goTo(stepped, 180, { operator: "timeline" }).session; // 0—180—300
const stepOrigin = snapshotModel(stepped.model);
stepped = step(stepped, "forward", 20, {
  departure: 180,
  originNeighborhood: stepOrigin.neighborhood,
  originNeighborhoodBasis: stepOrigin.neighborhoodBasis
}).session;
assert.deepEqual(stepped.model.neighborhood, { L: 0, C: 200, R: 300, level: 0 });
assert.equal(stepped.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);
stepped = step(stepped, "forward", 100, {
  departure: 180,
  originNeighborhood: stepOrigin.neighborhood,
  originNeighborhoodBasis: stepOrigin.neighborhoodBasis,
  amend: true
}).session;
assert.deepEqual(stepped.model.neighborhood, { L: 0, C: 300, R: 480, level: 0 });
assert.equal(stepped.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.RANGE);
assert.deepEqual(getTargets(stepped.model.neighborhood), { backward: 150, forward: 390 });
assert.deepEqual(
  { start: stepped.model.activeSpan.start, end: stepped.model.activeSpan.end },
  { start: 120, end: 300 },
  "Step must extend the Active Span established by timeline traversal rather than replace it from the first Step departure."
);

let boundaryPush = createSession({ duration: 100, current: 50 });
boundaryPush = refine(boundaryPush, "backward").session;
boundaryPush = step(boundaryPush, "forward", 25).session;
assert.deepEqual(boundaryPush.model.neighborhood, { L: 0, C: 50, R: 100, level: 0 });
assert.equal(getTargets(boundaryPush.model.neighborhood).forward, 75);

// Step edits the active Active Span around its original departure anchor.
let drawnActiveSpan = createSession({ duration: 100, current: 20 });
drawnActiveSpan = goTo(drawnActiveSpan, 40, { operator: "timeline" }).session;
drawnActiveSpan = step(drawnActiveSpan, "forward", 10).session;
assert.deepEqual(
  { start: drawnActiveSpan.model.activeSpan.start, end: drawnActiveSpan.model.activeSpan.end },
  { start: 20, end: 50 },
  "Step outward extends the active Active Span."
);
drawnActiveSpan = step(drawnActiveSpan, "backward", 10).session;
assert.deepEqual(
  { start: drawnActiveSpan.model.activeSpan.start, end: drawnActiveSpan.model.activeSpan.end },
  { start: 20, end: 40 },
  "Step inward shrinks the active Active Span."
);
drawnActiveSpan = step(drawnActiveSpan, "backward", 30).session;
assert.deepEqual(
  {
    start: drawnActiveSpan.model.activeSpan.start,
    end: drawnActiveSpan.model.activeSpan.end,
    departure: drawnActiveSpan.model.activeSpan.departure,
    arrival: drawnActiveSpan.model.activeSpan.arrival,
    direction: drawnActiveSpan.model.activeSpan.direction
  },
  { start: 10, end: 20, departure: 20, arrival: 10, direction: "backward" },
  "Crossing the anchor redraws the Active Span in the opposite direction."
);

let collapsedActiveSpan = createSession({ duration: 100, current: 20 });
collapsedActiveSpan = goTo(collapsedActiveSpan, 40, { operator: "timeline" }).session;
collapsedActiveSpan = step(collapsedActiveSpan, "backward", 20).session;
assert.equal(collapsedActiveSpan.model.activeSpan, null, "Landing on the anchor collapses the Active Span.");
collapsedActiveSpan = step(collapsedActiveSpan, "forward", 10).session;
assert.deepEqual(
  { start: collapsedActiveSpan.model.activeSpan.start, end: collapsedActiveSpan.model.activeSpan.end },
  { start: 20, end: 30 },
  "The next Step redraws from the collapsed anchor."
);

let refinedDraw = createSession({ duration: 100, current: 50 });
refinedDraw = refine(refinedDraw, "forward").session;
assert.deepEqual(
  { start: refinedDraw.model.activeSpan.start, end: refinedDraw.model.activeSpan.end },
  { start: 50, end: 75 }
);
const refinedBeforeStep = snapshotModel(refinedDraw.model);
refinedDraw = step(refinedDraw, "backward", 5).session;
assert.deepEqual(
  { start: refinedDraw.model.activeSpan.start, end: refinedDraw.model.activeSpan.end },
  { start: 50, end: 70 },
  "Step must trim a Refine-established Active Span without replacing its anchor."
);
refinedDraw = undo(refinedDraw).session;
assert.deepEqual(refinedDraw.model.activeSpan, refinedBeforeStep.activeSpan, "Undo restores the preceding resized-Active Span checkpoint exactly.");

// A coalesced Step result depends on origin plus final destination, not the path.
let pathA = createSession({ duration: 100, current: 20 });
pathA = goTo(pathA, 40, { operator: "timeline" }).session; // 20—40—60
const pathOrigin = snapshotModel(pathA.model);
pathA = step(pathA, "forward", 15, {
  departure: 40,
  originNeighborhood: pathOrigin.neighborhood,
  originNeighborhoodBasis: pathOrigin.neighborhoodBasis
}).session;
pathA = step(pathA, "forward", 15, {
  departure: 40,
  originNeighborhood: pathOrigin.neighborhood,
  originNeighborhoodBasis: pathOrigin.neighborhoodBasis,
  amend: true
}).session;
pathA = step(pathA, "backward", 15, {
  departure: 40,
  originNeighborhood: pathOrigin.neighborhood,
  originNeighborhoodBasis: pathOrigin.neighborhoodBasis,
  amend: true
}).session;
let pathB = createSession({ duration: 100, current: 20 });
pathB = goTo(pathB, 40, { operator: "timeline" }).session;
pathB = step(pathB, "forward", 15, {
  departure: 40,
  originNeighborhood: pathOrigin.neighborhood,
  originNeighborhoodBasis: pathOrigin.neighborhoodBasis
}).session;
assert.deepEqual(pathA.model.neighborhood, pathB.model.neighborhood);
assert.equal(pathA.model.neighborhoodBasis, pathB.model.neighborhoodBasis);
assert.deepEqual(
  pathA.model.activeSpan && { start: pathA.model.activeSpan.start, end: pathA.model.activeSpan.end },
  pathB.model.activeSpan && { start: pathB.model.activeSpan.start, end: pathB.model.activeSpan.end }
);

// Native playback preserves local basis, the opposite Active Span endpoint, and
// the receding Current Neighborhood side while translating the approached side.
let continued = createSession({ duration: 480, current: 120 });
continued = goTo(continued, 180, { operator: "timeline" }).session;
const continuedReturn = snapshotModel(continued.model);
continued = completePlayback(continued, {
  current: 200,
  departure: 180,
  parentNeighborhood: copy(continued.model.neighborhood),
  parentNeighborhoodBasis: continued.model.neighborhoodBasis,
  wrapped: false,
  returnModel: continuedReturn
}).session;
assert.deepEqual(continued.model.neighborhood, { L: 0, C: 200, R: 320, level: 0 });
assert.equal(continued.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);
continued = completePlayback(continued, {
  current: 300,
  departure: 200,
  parentNeighborhood: copy(continued.model.neighborhood),
  parentNeighborhoodBasis: continued.model.neighborhoodBasis,
  wrapped: false,
  returnModel: snapshotModel(continued.model)
}).session;
assert.equal(continued.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);
assert.deepEqual(continued.model.neighborhood, { L: 0, C: 300, R: 420, level: 0 });
assert.deepEqual({ start: continued.model.activeSpan.start, end: continued.model.activeSpan.end }, { start: 120, end: 300 });

// Range operations preserve only wholly contained Active Spans.
let ranged = createSession({ duration: 100, current: 20 });
ranged = goTo(ranged, 40, { operator: "timeline" }).session;
const containedActiveSpan = copy(ranged.model.activeSpan);
ranged = setRange(ranged, 10, 50, 40).session;
assert.deepEqual(
  {
    start: ranged.model.activeSpan.start,
    end: ranged.model.activeSpan.end,
    departure: ranged.model.activeSpan.departure,
    arrival: ranged.model.activeSpan.arrival
  },
  {
    start: containedActiveSpan.start,
    end: containedActiveSpan.end,
    departure: containedActiveSpan.departure,
    arrival: containedActiveSpan.arrival
  }
);
assert.deepEqual(ranged.model.activeSpan.arrivalNeighborhood.neighborhood, ranged.model.neighborhood);
ranged = setRange(ranged, 30, 50, 40).session;
assert.equal(ranged.model.activeSpan, null);
let previewed = createSession({ duration: 100, current: 20 });
previewed = goTo(previewed, 40, { operator: "timeline" }).session;
previewed = previewRange(previewed, 30, 60, 40).session;
assert.equal(previewed.model.activeSpan, null);

// Focus is a Range operation, not a traversal: relocation creates no Active Span.
const focusGuide = createGuide("video");
const retained = createSectionFromTimes(focusGuide, 100, 200, { label: "Active" }).section;
let focused = createSession({ duration: 480, current: 20, guide: focusGuide });
focused = goTo(focused, 40, { operator: "timeline" }).session;
assert.ok(focused.model.activeSpan);
const focusResult = focusSection(focused, retained.id);
assert.equal(focusResult.changed, true);
focused = focusResult.session;
assert.equal(focused.model.neighborhood.C, 150);
assert.equal(focused.model.activeSpan, null);
assert.equal(focused.model.focus.sectionId, retained.id);
assert.deepEqual(focused.model.range, { start: 100, end: 200 });
assert.equal(focused.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.RANGE);

// Direct Go outside Focus is the explicit composite Leave Section + Go.
const outside = goTo(focused, 300, { operator: "timeline", label: "Timeline Click" });
assert.equal(outside.changed, true);
assert.equal(outside.leftFocus, true);
assert.equal(outside.label, "Leave Section + Timeline Click");
assert.equal(outside.session.model.focus, null);
assert.deepEqual(outside.session.model.range, { start: 0, end: 480 });
assert.deepEqual(outside.session.model.neighborhood, { L: 0, C: 300, R: 480, level: 0 });
assert.deepEqual({ start: outside.session.model.activeSpan.start, end: outside.session.model.activeSpan.end }, { start: 150, end: 300 });

// Focused Section deletion clears Focus and presentation state; Undo restores all.
let deleteFocused = createSession({ duration: 480, current: 150, guide: focusGuide });
deleteFocused = focusSection(deleteFocused, retained.id).session;
const deleted = deleteGuideSection(deleteFocused, retained.id);
assert.equal(deleted.changed, true);
assert.equal(deleted.session.model.focus, null);
assert.deepEqual(deleted.session.model.range, { start: 0, end: 480 });
assert.equal(resolveSection(deleted.session.model.guide, retained.id), null);
const restored = undo(deleted.session).session;
assert.equal(restored.model.focus.sectionId, retained.id);
assert.ok(resolveSection(restored.model.guide, retained.id));
assert.deepEqual(restored.model.range, { start: 100, end: 200 });

// Any Guide edit repairs an impossible stale Focus defensively.
const staleGuide = createGuide("video");
const stalePin = ensurePin(staleGuide, 50, { label: "Fifty" }).pin;
let stale = createSession({ duration: 480, current: 150, guide: staleGuide });
stale.model.focus = { sectionId: "missing", returnRange: { start: 0, end: 480 } };
stale.model.range = { start: 100, end: 200 };
stale.model.neighborhood = createRoot(100, 150, 200);
stale.model.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
const reconciled = renameGuidePin(stale, stalePin.id, "Renamed");
assert.equal(reconciled.changed, true);
assert.equal(reconciled.session.model.focus, null);
assert.deepEqual(reconciled.session.model.range, { start: 0, end: 480 });
assert.equal(reconciled.focusReconciled, true);

// Native playback is the sole continuous settlement operation.
let playbackSession = createSession({ duration: 480, current: 120 });
playbackSession = goTo(playbackSession, 180, { operator: "timeline" }).session;
const playbackOrigin = snapshotModel(playbackSession.model);
const playbackOptions = {
  current: 195,
  departure: 180,
  parentNeighborhood: copy(playbackSession.model.neighborhood),
  parentNeighborhoodBasis: playbackSession.model.neighborhoodBasis,
  returnModel: snapshotModel(playbackSession.model)
};
const playbackProjection = projectPlayback(playbackSession.model, playbackOptions);
assert.deepEqual(
  playbackSession.model,
  playbackOrigin,
  "Live playback projection must not mutate Session before settlement."
);
playbackSession = completePlayback(playbackSession, playbackOptions).session;
assert.equal(playbackSession.model.neighborhoodBasis, NEIGHBORHOOD_BASIS.MOVEMENT);
assert.deepEqual(playbackSession.model.neighborhood, { L: 0, C: 195, R: 315, level: 0 });
assert.deepEqual({ start: playbackSession.model.activeSpan.start, end: playbackSession.model.activeSpan.end }, { start: 120, end: 195 });
assert.deepEqual(playbackProjection.model.neighborhood, playbackSession.model.neighborhood);
assert.equal(playbackProjection.model.neighborhoodBasis, playbackSession.model.neighborhoodBasis);
for (const key of ["start", "end", "departure", "arrival", "operator", "mode"]) {
  assert.deepEqual(
    playbackProjection.model.activeSpan[key],
    playbackSession.model.activeSpan[key],
    `Live and settled playback must agree on Active Span ${key}.`
  );
}
assert.deepEqual(
  playbackProjection.model.activeSpan.departureNeighborhood,
  playbackSession.model.activeSpan.departureNeighborhood
);
assert.deepEqual(
  playbackProjection.model.activeSpan.arrivalNeighborhood,
  playbackSession.model.activeSpan.arrivalNeighborhood
);

assert.ok(EPSILON > 0);

// Repository-level contracts for the narrow UI/application patches.
const appSource = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const sessionSource = readFileSync(new URL("./session.js", import.meta.url), "utf8");
const viewSource = readFileSync(new URL("./view.js", import.meta.url), "utf8");
const cssSource = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
assert.match(sessionSource, /originNeighborhood: sequence\.originModel\.neighborhood/, "Rapid Step must derive spatial state from its origin.");
assert.match(sessionSource, /activeSpanDeparture: sequence\.activeSpanDeparture/, "Pending Step must freeze the Active Span anchor across repeat.");
assert.match(
  appSource,
  /createStepGestureController\([\s\S]*finish:[\s\S]*completePendingStep/,
  "Every held Step gesture must settle its repeated movement as one transaction."
);
assert.match(sessionSource, /stepActiveSpanAnchor[\s\S]*activeSpanDeparture/, "Session must separate Step movement departure from the Active Span anchor.");
// One midpoint, two different results. Assert the actual readout and
// transitions, so sharing the endpoint rule cannot conceal either case.
{
  const initial = createSession({ duration: 100 });
  const atHalf = refine(initial, "forward").session;
  const target = getTargets(atHalf.model.neighborhood).forward;
  assert.equal(target, 75);
  for (const [operation, local, departure, relation] of [
    [refine, false, 0, "retain"], [localRefine, true, 50, "draw"]
  ]) {
    const predicted = refineActiveSpanRelation(atHalf.model, target, local);
    const moved = operation(atHalf, "forward");
    assert.deepEqual(predicted, { departure, relation });
    assert.equal(moved.refineRelation, predicted.relation);
    assert.equal(moved.session.model.activeSpan.departure, predicted.departure);
    assert.equal(moved.session.model.activeSpan.arrival, target);
    assert.deepEqual(undo(moved.session).session.model, atHalf.model);
  }
}
assert.match(sessionSource, /export function focusActiveSpan[\s\S]*FOCUS_KIND\.ACTIVE_SPAN/,
  "The Active Span must be focusable without a Guide record.");
assert.match(appSource, /Left the focused Section and opened Full Video/, "Composite direct Go must disclose its Range escape.");
assert.match(appSource, /createPlaybackTransport/, "Native playback must own continuous settlement.");
assert.doesNotMatch(appSource, /startSkim|createSkimTransport|desiredSkimRate/, "Skim must be removed from the runtime.");
assert.match(viewSource, /neighborhoodBasis === NEIGHBORHOOD_BASIS\.MOVEMENT/, "Current Neighborhood presentation must distinguish movement scale.");
assert.doesNotMatch(viewSource, /skim/i, "The projection layer must not expose retired Skim controls.");
assert.match(cssSource, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/, "Hidden state must override component display rules.");

console.log("Core regression tests passed: direct scale, Refine, endpoint frames, composable Step intervals, native playback, Range, Focus, Guide, Active Span boundaries, and Undo.");
