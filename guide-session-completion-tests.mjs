import assert from "node:assert/strict";
import {
  DEFAULT_GROUP_ID,
  createGuide,
  createGroup,
  createSectionFromTimes,
  ensurePin,
  renamePin,
  groupDeletionPlan,
  deleteGroup
} from "./guide.js";
import {
  canonicalNeighborhoodDirections,
  createSession,
  snapshotModel,
  planGuideGroupDeletion,
  deleteGuideGroup,
  goToGuideSection,
  focusSection,
  moveGuidePin,
  moveGuideSection,
  retainActiveSpanAsSection,
  linkGuidePins,
  unlinkGuideSectionEndpoint,
  workFromExtent,
  step,
  settleStepSequence,
  switchActiveEnd,
  undo
} from "./session.js";

assert.deepEqual(
  canonicalNeighborhoodDirections({ L: 10, C: 20, R: 30, level: 4 }),
  { backward: 10, current: 20, forward: 30, level: 4 },
  "Session exposes canonical Neighborhood directions at its presentation boundary."
);

// A cut remains shared until Unlink. Afterwards, identical Addresses do
// not let an edit on the right rewrite the working extent on the left.
{
  const guide = createGuide("known-edges");
  const a = createSectionFromTimes(guide, 10, 20, { label: "Before" }).section;
  const b = createSectionFromTimes(guide, 20, 30, { label: "After" }).section;
  const session = createSession({ duration: 100, guide });
  const left = goToGuideSection(session, a.id).session;
  const split = unlinkGuideSectionEndpoint(left, b.id, "start");
  const covered = workFromExtent(split.session, { start: 10, end: 20 });
  assert.equal(covered.changed, false);
  assert.equal(covered.session.model.activeSpan.sectionId, a.id);
  const rightPin = split.value.section.startPinId;
  assert.notEqual(rightPin, a.endPinId);
  const edit = moveGuidePin(split.session, rightPin, 24, { exact: true });
  assert.ok(edit.changed);
  assert.equal(edit.session.model.activeSpan.end, 20);
  assert.equal(moveGuideSection(split.session, b.id, 3).session.model.activeSpan.end, 20);
  assert.equal(moveGuidePin(split.session, a.endPinId, 18).session.model.activeSpan.end, 18);
  const right = goToGuideSection(undo(edit.session).session, b.id).session;
  const retained = retainActiveSpanAsSection(right, "Copy from Guide");
  assert.equal(retained.value.section.startPinId, rightPin);
  const savedId = retained.value.section.id;
  assert.equal(retained.session.model.activeSpan.sectionId, savedId);
  const detached = unlinkGuideSectionEndpoint(retained.session, savedId, "end");
  assert.equal(moveGuidePin(detached.session, detached.value.section.endPinId, 28).session.model.activeSpan.end, 28);
  assert.equal(moveGuidePin(detached.session, b.endPinId, 27).session.model.activeSpan.end, 30);
  const switched = switchActiveEnd(right).session;
  assert.equal(moveGuidePin(switched, rightPin, 21).session.model.activeSpan.start, 21);
  assert.equal(moveGuidePin(switched, a.endPinId, 18).session.model.activeSpan.start, 20);

  // A deliberate Link is one transaction, even from a different Address.
  // The working Section must follow its source Pin before that id is retired.
  const moved = moveGuidePin(right, rightPin, 24).session;
  const joined = linkGuidePins(moved, rightPin, a.endPinId);
  assert.ok(joined.changed);
  assert.equal(joined.value.pin.id, a.endPinId);
  assert.equal(joined.session.model.activeSpan.start, 20);
  assert.equal(joined.session.model.activeSpan.sectionId, b.id);
  assert.equal(joined.session.history.length, moved.history.length + 1);
  assert.deepEqual(undo(joined.session).session.model, moved.model);
  const refused = linkGuidePins(moved, rightPin, b.endPinId);
  assert.equal(refused.changed, false);
  assert.equal(refused.session, moved);
  assert.equal(linkGuidePins(edit.session, rightPin, a.endPinId).session.model.activeSpan.end, 20);
}

// Guide accepts an exact edit within Focus. A failed Link must discard
// even the move that would have put the two Pins at the same Address.
{
  const guide = createGuide("link-focus");
  const section = createSectionFromTimes(guide, 20, 35, { label: "Detail" }).section;
  const inside = ensurePin(guide, 24).pin;
  const outside = ensurePin(guide, 12).pin;
  const conflict = ensurePin(guide, 27, { label: "Other" }).pin;
  renamePin(guide, section.startPinId, "First");
  const session = focusSection(createSession({ duration: 70, current: 21, guide }), section.id).session;
  const join = pin => linkGuidePins(session, section.startPinId, pin.id);
  assert.equal(join(outside).reason, "outside-range");
  assert.equal(join(conflict).reason, "label-conflict");
  assert.equal(join(conflict).session, session);
  assert.equal(session.model.guide.pins.find(pin => pin.id === section.startPinId).t, 20);
  const joined = join(inside);
  assert.ok(joined.rangeChanged);
  assert.equal(joined.place, 24);
  assert.equal(joined.value.pin.label, "First");
  assert.deepEqual(joined.session.model.range, { start: 24, end: 35 });
  assert.deepEqual(undo(joined.session).session.model, session.model);
}

function buildGroups() {
  const guide = createGuide("completion-groups");
  const terrain = createGroup(guide, "Terrain");
  const detail = createGroup(guide, "Detail");
  const section = createSectionFromTimes(guide, 10, 30, {
    groupId: terrain.id,
    label: "Terrain detail"
  }).section;
  return { guide, terrain, detail, section };
}

// Planning is a complete, stable description of the mutation. Callers never
// infer the heir from a conventional Group id or recreate the collision law.
{
  const { guide, terrain, detail, section } = buildGroups();
  const plan = groupDeletionPlan(guide, terrain.id);
  assert.deepEqual(plan, {
    allowed: true,
    reason: null,
    heirGroupId: DEFAULT_GROUP_ID,
    movedSectionIds: [section.id]
  });
  assert.deepEqual(deleteGroup(guide, terrain.id), plan,
    "Group mutation returns the exact plan it applied.");
  assert.equal(guide.sections.find(entry => entry.id === section.id).groupId, DEFAULT_GROUP_ID);
  assert.ok(guide.groups.some(entry => entry.id === detail.id));
}

// The conventional Map Group is ordinary. If it is removed, the plan reports
// the real surviving destination rather than claiming everything goes to Map.
{
  const { guide, detail } = buildGroups();
  const mapSection = createSectionFromTimes(guide, 40, 50, {
    groupId: DEFAULT_GROUP_ID,
    label: "Map section"
  }).section;
  const session = createSession({ duration: 100, guide });
  const plan = planGuideGroupDeletion(session, DEFAULT_GROUP_ID);
  assert.deepEqual(plan, {
    allowed: true,
    reason: null,
    heirGroupId: detail.id,
    movedSectionIds: [mapSection.id]
  });
  const removed = deleteGuideGroup(session, DEFAULT_GROUP_ID);
  assert.equal(removed.changed, true);
  assert.deepEqual(removed.value, plan,
    "Session returns the actual plan/result for status and confirmation copy.");
  assert.equal(
    removed.session.model.guide.sections.find(entry => entry.id === mapSection.id).groupId,
    detail.id
  );
  assert.equal(removed.session.history.length, 1);
  assert.equal(undo(removed.session).session.model.guide.groups.some(
    entry => entry.id === DEFAULT_GROUP_ID
  ), true, "Group removal remains one undoable semantic transaction.");
}

// Removing an unrelated Group cannot confiscate the deliberate "none drawn"
// presentation state.
{
  const { guide, terrain } = buildGroups();
  guide.shownGroupId = null;
  const removed = deleteGroup(guide, terrain.id);
  assert.equal(removed.allowed, true);
  assert.equal(guide.shownGroupId, null);
}

// The last Group and identity-collapsing removals are refused by the same plan
// consumed by mutation.
{
  const guide = createGuide("last-group");
  const last = groupDeletionPlan(guide, DEFAULT_GROUP_ID);
  assert.deepEqual(last, {
    allowed: false,
    reason: "last-group",
    heirGroupId: null,
    movedSectionIds: []
  });
  assert.deepEqual(deleteGroup(guide, DEFAULT_GROUP_ID), last);

  const layered = createGuide("collision");
  createSectionFromTimes(layered, 10, 20, {
    groupId: DEFAULT_GROUP_ID,
    label: "Same"
  });
  const other = createGroup(layered, "Other");
  const duplicate = createSectionFromTimes(layered, 10, 20, {
    groupId: other.id,
    label: "Same"
  }).section;
  const blocked = groupDeletionPlan(layered, other.id);
  assert.deepEqual(blocked, {
    allowed: false,
    reason: "duplicate-section",
    heirGroupId: DEFAULT_GROUP_ID,
    movedSectionIds: [duplicate.id]
  });
  assert.deepEqual(deleteGroup(layered, other.id), blocked);
}

function performStepSequence(directions, reach = 10) {
  let session = createSession({ duration: 100, current: 50 });
  const originModel = snapshotModel(session.model);
  const pending = {
    departure: 50,
    activeSpanDeparture: 50,
    originModel,
    started: false,
    lastDirection: null,
    visitedMinimum: 50,
    visitedMaximum: 50
  };
  for (const direction of directions) {
    const moved = step(session, direction, reach, {
      departure: pending.departure,
      activeSpanDeparture: pending.activeSpanDeparture,
      originActiveSpan: originModel.activeSpan,
      originNeighborhood: originModel.neighborhood,
      originNeighborhoodBasis: originModel.neighborhoodBasis,
      amend: pending.started
    });
    assert.equal(moved.changed, true);
    session = moved.session;
    pending.started = true;
    pending.lastDirection = direction;
    pending.visitedMinimum = Math.min(
      pending.visitedMinimum,
      session.model.neighborhood.C
    );
    pending.visitedMaximum = Math.max(
      pending.visitedMaximum,
      session.model.neighborhood.C
    );
  }
  return { session, pending };
}

// Departure/arrival equality no longer destroys the evidence that Step crossed
// a positive region. Settlement keeps one transaction and one contiguous
// Active Span, never a durable Path.
{
  const { session, pending } = performStepSequence(["forward", "backward"]);
  assert.equal(session.model.neighborhood.C, pending.departure);
  assert.equal(session.history.length, 1);
  const settled = settleStepSequence(session, pending);
  assert.equal(settled.direction, null);
  assert.equal(settled.label, "Step Reversal");
  assert.equal(settled.retainedEnvelope, true);
  assert.deepEqual(
    {
      start: settled.activeSpan.start,
      end: settled.activeSpan.end,
      departure: settled.activeSpan.departure,
      arrival: settled.activeSpan.arrival,
      activeEnd: settled.activeSpan.activeEnd
    },
    { start: 50, end: 60, departure: 60, arrival: 50, activeEnd: "start" }
  );
  assert.equal(settled.session.history.length, 1);
  assert.equal(settled.session.history[0].label, "Step Reversal");
  assert.equal("visitedMinimum" in settled.session.model, false);
  assert.equal("visitedMaximum" in settled.session.model, false);
  assert.equal("path" in settled.session.model, false);

  const switched = switchActiveEnd(settled.session);
  assert.equal(switched.changed, true);
  assert.equal(switched.session.model.neighborhood.C, 60,
    "The retained endpoint frame supports deterministic Switch End.");
  const restored = undo(settled.session);
  assert.equal(restored.changed, true);
  assert.equal(restored.session.model.neighborhood.C, 50);
  assert.equal(restored.session.model.activeSpan, null);
}

// A reversal may visit both sides of its departure. The sparse envelope keeps
// the complete contiguous residue and the final repeat chooses the active side.
{
  const { session, pending } = performStepSequence([
    "forward",
    "backward",
    "backward",
    "forward"
  ]);
  const settled = settleStepSequence(session, pending);
  assert.equal(settled.label, "Step Reversal");
  assert.deepEqual(
    {
      start: settled.activeSpan.start,
      end: settled.activeSpan.end,
      departure: settled.activeSpan.departure,
      arrival: settled.activeSpan.arrival,
      activeEnd: settled.activeSpan.activeEnd
    },
    { start: 40, end: 60, departure: 40, arrival: 50, activeEnd: "end" }
  );
  assert.equal(settled.session.history.length, 1);
}

// Net movement keeps its ordinary Step result; settlement only names the open
// transaction and does not synthesize an envelope for a non-reversal.
{
  const { session, pending } = performStepSequence(["forward", "forward"]);
  const intervalBefore = session.model.activeSpan;
  const settled = settleStepSequence(session, pending);
  assert.equal(settled.direction, "forward");
  assert.equal(settled.label, "Step Forward");
  assert.equal(settled.retainedEnvelope, false);
  assert.equal(settled.session.model.activeSpan, intervalBefore);
  assert.equal(settled.session.history.length, 1);
}

console.log("Guide/Session completion tests passed: one Group deletion plan and sparse Step Reversal settlement.");
