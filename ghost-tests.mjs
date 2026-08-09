// Ghost Traverse against a live Session.
//
// The ledger suite proves what the Traversal Trace offers. This one proves what happens
// when a recalled Address is applied to a real semantic model: that the world
// the reader built survives the recall completely, that what appears is an
// ordinary Active Span, and that one held gesture is one Undo.
import assert from "node:assert/strict";
import {
  createSession,
  goTo,
  step,
  refine,
  saveExtentAsSection,
  setGuideSectionWeighting,
  ghostTraverse,
  settleGhostSequence,
  checkpoint,
  undo,
  focusSection
} from "./session.js";
import { EPSILON } from "./range-geometry.js";
import { projectionForModel } from "./timeline-projection.js";
import { createGuide } from "./guide.js";
import {
  createTraversalTrace,
  appendAtomicTraversal,
  appendObservedPassages,
  beginGhostRead,
  moveGhostRead
} from "./traversal-trace.js";

const DURATION = 300;
const RANGE = { start: 0, end: DURATION };

function projectionFor(session) {
  return projectionForModel(session.model);
}

// A world worth returning to: retained structure, a non-neutral Weight, a
// title, and a Group. None of it may move when Ghost does.
function buildWorld() {
  let session = createSession({ duration: DURATION, guide: createGuide("world") });
  session = goTo(session, 40, { operator: "timeline" }).session;
  session = goTo(session, 120, { operator: "timeline" }).session;
  const saved = saveExtentAsSection(session, { start: 40, end: 120 }, { label: "Middle" });
  session = saved.session;
  const sectionId = session.model.guide.sections.at(-1).id;
  session = setGuideSectionWeighting(session, sectionId, 2).session;
  session = goTo(session, 200, { operator: "timeline" }).session;
  return { session, sectionId };
}

function worldFingerprint(model) {
  return JSON.stringify({
    pins: model.guide.pins.map(pin => [pin.id, pin.t, pin.kind]).sort(),
    sections: model.guide.sections.map(section => [
      section.id, section.startPinId, section.endPinId, section.weighting, section.label || null
    ]).sort(),
    groups: model.guide.groups.map(group => [
      group.id, group.label || null, group.weightsEnabled
    ]).sort(),
    shownGroupId: model.guide.shownGroupId,
    range: [model.range.start, model.range.end],
    focus: model.focus ? [model.focus.kind, model.focus.sectionId || null] : null,
    stepDistance: model.stepDistance,
    duration: model.duration
  });
}

// ---------------------------------------------------------------------------
// The semantic world survives the recall entirely
// ---------------------------------------------------------------------------
{
  const { session } = buildWorld();
  const before = worldFingerprint(session.model);
  const anchor = session.model.neighborhood.C;

  const ghosted = ghostTraverse(session, 40, {
    anchor,
    direction: "backward",
    originNeighborhood: session.model.neighborhood,
    originNeighborhoodBasis: session.model.neighborhoodBasis,
    projection: projectionFor(session)
  });
  assert.equal(ghosted.changed, true);
  assert.equal(worldFingerprint(ghosted.session.model), before,
    "Recalling an earlier Address changes no Pin, Section, Group, Weight, title, Range or Focus.");
  assert.equal(ghosted.session.model.neighborhood.C, 40, "Only Current moves.");
  assert.equal(ghosted.place, 40, "and the player is asked to follow it.");

  // What appears is an ordinary Active Span, so every other operator can
  // act on it without knowing where it came from.
  const interval = ghosted.session.model.activeSpan;
  assert.equal(interval.medium, "ghost", "It is marked as recalled,");
  assert.equal(interval.start, 40);
  assert.equal(interval.end, anchor, "spans from the recalled Address to the Anchor,");
  assert.equal(interval.activeEnd, "start",
    "and the recalled end is the active one: the Anchor is what stays fixed.");
  assert.equal(interval.direction, "backward");

  // Forward recall anchors the same way from the other side.
  const forward = ghostTraverse(session, 260, {
    anchor,
    direction: "forward",
    originNeighborhood: session.model.neighborhood,
    projection: projectionFor(session)
  });
  assert.equal(forward.session.model.activeSpan.activeEnd, "end");
  assert.equal(forward.session.model.activeSpan.start, anchor);
}

// ---------------------------------------------------------------------------
// Focus and Range are the world Ghost is inside
// ---------------------------------------------------------------------------
{
  const { session, sectionId } = buildWorld();
  const focused = focusSection(session, sectionId, { projection: projectionFor(session) });
  assert.equal(focused.changed, true);
  const inFocus = focused.session;
  const anchor = inFocus.model.neighborhood.C;

  // A recalled Address outside the focused Range is refused, not clamped onto a
  // different point and not escaped by leaving Focus.
  const outside = ghostTraverse(inFocus, 10, {
    anchor,
    direction: "backward",
    projection: projectionFor(inFocus)
  });
  assert.equal(outside.changed, false);
  assert.equal(outside.reason, "ghost-outside-range");
  assert.equal(outside.session.model.focus?.sectionId, sectionId, "Focus is untouched by the refusal.");

  const inside = ghostTraverse(inFocus, 60, {
    anchor,
    direction: "backward",
    projection: projectionFor(inFocus)
  });
  assert.equal(inside.changed, true);
  assert.equal(inside.session.model.focus?.sectionId, sectionId, "and untouched by a successful recall.");
  assert.deepEqual(
    [inside.session.model.range.start, inside.session.model.range.end],
    [inFocus.model.range.start, inFocus.model.range.end],
    "Ghost never widens Range or opens Full Video to reach a recalled point."
  );
}

// ---------------------------------------------------------------------------
// One held gesture is one Undo, and Undo returns to the Anchor
// ---------------------------------------------------------------------------
{
  const { session } = buildWorld();
  const originModel = session.model;
  const anchor = originModel.neighborhood.C;
  const worldBefore = worldFingerprint(originModel);
  const historyBefore = session.history.length;

  // Every wheel notch amends one captured origin, so the gesture writes nothing
  // to history while it is being held.
  let gesturing = session;
  for (const address of [160, 120, 40]) {
    const amended = ghostTraverse(gesturing, address, {
      anchor,
      direction: "backward",
      originNeighborhood: originModel.neighborhood,
      originNeighborhoodBasis: originModel.neighborhoodBasis,
      projection: projectionFor(session),
      amend: true
    });
    assert.equal(amended.changed, true);
    gesturing = amended.session;
    assert.equal(gesturing.history.length, historyBefore,
      "A held Ghost gesture appends no history while it moves.");
  }

  const settled = checkpoint(gesturing, "Ghost Traverse", originModel);
  assert.equal(settled.session.history.length, historyBefore + 1,
    "Releasing writes exactly one transaction.");
  assert.equal(settled.session.history.at(-1).label, "Ghost Traverse");

  const returned = undo(settled.session);
  assert.equal(returned.changed, true);
  assert.equal(returned.session.model.neighborhood.C, anchor,
    "One Undo returns to the Anchor the gesture began from.");
  assert.equal(worldFingerprint(returned.session.model), worldBefore,
    "and the structure built before Ghost is still there, because Ghost never touched it.");
}

// ---------------------------------------------------------------------------
// A gesture that wanders and comes back retains what it crossed
// ---------------------------------------------------------------------------
{
  const { session } = buildWorld();
  const anchor = session.model.neighborhood.C;

  // Out to 40 and back to the Anchor: net displacement nothing, but the reader
  // crossed a positive extent and that extent is what they now have in view.
  let gesturing = session;
  for (const address of [120, 40, 120, anchor]) {
    const amended = ghostTraverse(gesturing, address, {
      anchor,
      direction: address <= 120 ? "backward" : "forward",
      originNeighborhood: session.model.neighborhood,
      projection: projectionFor(session),
      amend: true
    });
    if (amended.changed) gesturing = amended.session;
  }
  assert.equal(Math.abs(gesturing.model.neighborhood.C - anchor) <= EPSILON, true,
    "The gesture ended where it started.");

  const settled = settleGhostSequence(gesturing, {
    changed: true,
    anchor,
    visitedMinimum: 40,
    visitedMaximum: anchor,
    lastSourceDirection: "forward",
    projection: projectionFor(session)
  });
  assert.equal(settled.changed, true);
  assert.equal(settled.session.model.activeSpan.start, 40);
  assert.equal(settled.session.model.activeSpan.end, anchor,
    "The positive extent crossed is retained, exactly as a Step Reversal retains its own.");
  assert.equal(settled.session.model.activeSpan.activeEnd, "end",
    "The last source movement supplies the viewpoint.");

  // A gesture that never left has nothing to retain.
  const still = settleGhostSequence(session, {
    changed: true,
    anchor,
    visitedMinimum: anchor,
    visitedMaximum: anchor,
    projection: projectionFor(session)
  });
  assert.equal(still.changed, false);
  assert.equal(still.reason, "ghost-round-trip");

  // A gesture that ended somewhere else keeps the Active Span it already drew.
  const displaced = settleGhostSequence(gesturing, {
    changed: true,
    anchor: 40,
    visitedMinimum: 40,
    visitedMaximum: anchor,
    projection: projectionFor(session)
  });
  assert.equal(displaced.changed, false);
  assert.equal(displaced.reason, "ghost-displaced");
}

// ---------------------------------------------------------------------------
// Recall lands on what was recorded, not on what the map would compute now
// ---------------------------------------------------------------------------
{
  // A Refine under one Weight map reached an exact source Address. Change the
  // map, then recall it: Ghost must land where the reader actually was, not
  // recompute a midpoint from terrain that did not exist at the time.
  const { session, sectionId } = buildWorld();
  const departure = session.model.neighborhood.C;
  const refined = refine(session, "backward", { projection: projectionFor(session) });
  assert.equal(refined.changed, true);
  const recorded = refined.session.model.neighborhood.C;

  let traversalTrace = createTraversalTrace(departure);
  traversalTrace = appendAtomicTraversal(traversalTrace, {
    from: departure,
    to: recorded,
    cause: "refineBackward"
  }).traversalTrace;

  // The terrain moves underneath.
  const reweighted = setGuideSectionWeighting(refined.session, sectionId, 0.25).session;
  const wouldBeNow = refine(reweighted, "backward", {
    projection: projectionForModel(reweighted.model)
  });
  assert.notEqual(
    Math.abs(wouldBeNow.session.model.neighborhood.C - recorded) <= EPSILON,
    true,
    "The same operator under the new map would reach somewhere else."
  );

  const ghostRead = beginGhostRead(traversalTrace, {
    current: recorded,
    range: RANGE,
    projection: projectionForModel(reweighted.model),
    stepDistance: { backward: 5, forward: 5 }
  });
  const moved = moveGhostRead(traversalTrace, ghostRead, "backward");
  assert.equal(moved.changed, true);
  assert.equal(moved.address, departure,
    "Ghost recalls the Address the reader occupied, and never re-executes the operator.");
}

// ---------------------------------------------------------------------------
// Historical settlement becomes the newest Trace occurrence
// ---------------------------------------------------------------------------
{
  // A -> B -> C is chronological evidence. Settling a Ghost Candidate at B is
  // an ordinary accepted movement C -> B, so the next gesture pivots at the
  // newest B and reads C, then the old B, then A. No cross-gesture cursor is
  // required to remember where the previous scan stopped.
  const [A, B, C] = [30, 60, 90];
  let session = createSession({ duration: DURATION, guide: createGuide("lifo") });
  let traversalTrace = createTraversalTrace(A);
  session = goTo(session, A, { operator: "timeline" }).session;
  for (const [from, to] of [[A, B], [B, C]]) {
    session = goTo(session, to, { operator: "timeline" }).session;
    traversalTrace = appendAtomicTraversal(traversalTrace, { from, to, cause: "go" }).traversalTrace;
  }
  const streamBefore = traversalTrace.records.length;

  // Scan backward to B. The accepted Session and Trace stay untouched until
  // settlement.
  let ghostRead = beginGhostRead(traversalTrace, {
    current: C,
    frozenStreamEnd: traversalTrace.records.length,
    range: RANGE,
    projection: projectionFor(session),
    stepDistance: { backward: 5, forward: 5 }
  });
  const moved = moveGhostRead(traversalTrace, ghostRead, "backward");
  assert.equal(moved.address, B);
  const gesturing = ghostTraverse(session, B, {
    anchor: C,
    direction: "backward",
    originNeighborhood: session.model.neighborhood,
    projection: projectionFor(session),
    amend: true
  }).session;
  assert.equal(session.model.neighborhood.C, C,
    "Ghost scan leaves accepted Current fixed.");
  assert.equal(traversalTrace.records.length, streamBefore,
    "and Ghost scan appends no evidence.");

  session = gesturing;
  traversalTrace = appendAtomicTraversal(traversalTrace, {
    from: C,
    to: B,
    cause: "ghost-traverse"
  }).traversalTrace;
  assert.equal(traversalTrace.records.length, streamBefore + 1,
    "Historical settlement appends one ordinary movement occurrence.");

  let nextRead = beginGhostRead(traversalTrace, {
    current: B,
    frozenStreamEnd: traversalTrace.records.length,
    range: RANGE,
    projection: projectionFor(session),
    stepDistance: { backward: 5, forward: 5 }
  });
  const recalled = [];
  for (const expected of [C, B, A]) {
    const previous = moveGhostRead(traversalTrace, nextRead, "backward");
    assert.equal(previous.address, expected);
    recalled.push(previous.address);
    nextRead = previous.read;
  }
  assert.deepEqual(recalled, [C, B, A],
    "The newest accepted occurrence is the pivot for a true historical LIFO.");
}

console.log("Ghost tests passed: the semantic world survives a scan untouched, Focus and Range bound it, a held gesture is one Undo that returns to the Anchor, a round trip retains the extent it crossed, recall lands on recorded Addresses rather than recomputed ones, and historical settlement becomes the newest chronological occurrence.");
