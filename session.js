// Immutable semantic kernel and Undo history. This module does not touch the DOM or media players.
import { sectionDisplayName } from "./format.js";
import {
  EPSILON,
  NEIGHBORHOOD_BASIS,
  clamp,
  contains,
  sameAddress,
  sourceRoundoff,
  containExtent,
  createRoot,
  getTargets,
  classifyRetainedRefineRelation,
  refineNeighborhood,
  seedNeighborhoodFromMovement,
  isRangeNeighborhood,
  reopenToRange,
  canReopen,
  stepBlockReason,
  stepNeighborhood,
  translateNeighborhood
} from "./range-geometry.js";
import {
  PIN_KIND,
  createGuide,
  getPin,
  pinsAt,
  selectedSectionForSpan,
  ensurePin,
  renamePin,
  deletePin,
  sectionsForPin,
  isSectionWeighting,
  normalizeSectionWeighting,
  setSectionWeighting,
  createGroup,
  setGroupState,
  groupIsShown,
  groupLabelTaken,
  nextGroupLabel,
  assignSectionGroup,
  deleteGroup,
  groupDeletionPlan,
  movePin,
  translateSection,
  createSection,
  createSectionFromTimes,
  findDuplicateSection,
  renameSection,
  deleteSection,
  resolveSection,
  unlinkSectionEndpoint,
  linkPins,
  validateGuide
} from "./guide.js";
import { projectionForModel } from "./timeline-projection.js";

const HISTORY_LIMIT = 100;
export const MIN_RANGE_SECONDS = 0.25;
export const MIN_STEP_DISTANCE = 0.25;
export const MAX_STEP_DISTANCE = 300;
export const STEP_DISTANCE_MODE = Object.freeze({
  FIXED: "fixed",
  ADAPTIVE: "adaptive"
});
export const DEFAULT_STEP_FRACTION = 1 / 16;
export const FOCUS_KIND = Object.freeze({
  SAVED: "saved-section",
  ACTIVE_SPAN: "active-span"
});

// Focus makes its extent the active world. Spatial Range boundary controls must
// therefore stand down until Focus is left; exact retained-object editing may
// still rebase that world through the Guide. One shared predicate keeps every
// surface from inventing its own exception.
export function focusOwnsRangeBoundaries(model) {
  return Boolean(model?.focus);
}

const DEFAULT_STEP_DISTANCE = Object.freeze({
  backward: 10,
  forward: 10,
  linked: true,
  mode: STEP_DISTANCE_MODE.FIXED,
  fraction: DEFAULT_STEP_FRACTION
});

function clampStepDistance(value, fallback) {
  const fallbackValue = Number.isFinite(Number(fallback)) ? Number(fallback) : 10;
  const candidate = Number(value);
  return clamp(
    Number.isFinite(candidate) && candidate > 0 ? candidate : fallbackValue,
    MIN_STEP_DISTANCE,
    MAX_STEP_DISTANCE
  );
}

export function normalizeStepDistance(value, fallback = DEFAULT_STEP_DISTANCE) {
  const fallbackSource = Number.isFinite(Number(fallback))
    ? { backward: Number(fallback), forward: Number(fallback), linked: true }
    : fallback && typeof fallback === "object"
      ? fallback
      : DEFAULT_STEP_DISTANCE;
  const fallbackBackward = clampStepDistance(fallbackSource.backward, 10);
  const fallbackForward = clampStepDistance(fallbackSource.forward, fallbackBackward);

  if (Number.isFinite(Number(value))) {
    const reach = clampStepDistance(value, fallbackForward);
    return {
      backward: reach,
      forward: reach,
      linked: true,
      mode: STEP_DISTANCE_MODE.FIXED,
      fraction: DEFAULT_STEP_FRACTION
    };
  }

  const source = value && typeof value === "object" ? value : fallbackSource;
  const linked = source.linked !== false;
  const mode = source.mode === STEP_DISTANCE_MODE.ADAPTIVE
    ? STEP_DISTANCE_MODE.ADAPTIVE
    : STEP_DISTANCE_MODE.FIXED;
  const candidateFraction = Number(source.fraction);
  const fallbackFraction = Number(fallbackSource.fraction);
  const fraction = clamp(
    Number.isFinite(candidateFraction) && candidateFraction > 0
      ? candidateFraction
      : Number.isFinite(fallbackFraction) && fallbackFraction > 0
        ? fallbackFraction
        : DEFAULT_STEP_FRACTION,
    1 / 128,
    1
  );
  let backward = clampStepDistance(source.backward, fallbackBackward);
  let forward = clampStepDistance(source.forward, fallbackForward);

  // Linked Reach has one value. Forward is used only to salvage malformed
  // persisted objects; normal UI linking supplies equal directional values.
  if (linked) {
    const reach = Number.isFinite(Number(source.forward))
      ? clampStepDistance(source.forward, fallbackForward)
      : clampStepDistance(source.backward, fallbackBackward);
    backward = reach;
    forward = reach;
  }

  return { backward, forward, linked, mode, fraction };
}

export function effectiveStepDistance(value, range, projection = null) {
  const configured = normalizeStepDistance(value);
  if (configured.mode !== STEP_DISTANCE_MODE.ADAPTIVE) return configured;
  const width = projection?.timelineDistance
    ? projection.timelineDistance(range.start, range.end)
    : Math.abs(range.end - range.start);
  const candidate = width * configured.fraction;
  // The bounds on a manual entry do not bound a fraction. A 1/16 Step
  // must still cross 1/16 of a small Focus or a very long Range.
  const amount = Number.isFinite(candidate) && candidate > 0 ? candidate : configured.forward;
  return {
    ...configured,
    backward: amount,
    forward: amount,
    linked: true
  };
}
export function copy(value) {
  if (value === null || value === undefined) return value;
  return globalThis.structuredClone ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

const clone = copy;

function createEndpointFrame(neighborhood, neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE) {
  if (
    !neighborhood
    || !Number.isFinite(neighborhood.L)
    || !Number.isFinite(neighborhood.C)
    || !Number.isFinite(neighborhood.R)
  ) return null;
  return {
    neighborhood: { ...neighborhood },
    neighborhoodBasis: neighborhoodBasis || NEIGHBORHOOD_BASIS.RANGE
  };
}

// Endpoint Frames contain one flat Neighborhood and its basis. Copy
// both records so neither end can edit the other or its history.
function copyFrame(frame) {
  return frame ? createEndpointFrame(frame.neighborhood, frame.neighborhoodBasis) : null;
}

function currentEndpointFrame(model) {
  return createEndpointFrame(model.neighborhood, model.neighborhoodBasis);
}

function usableEndpointFrame(frame, address, range) {
  const neighborhood = frame?.neighborhood;
  return Boolean(
    neighborhood
    && Number.isFinite(address)
    && Number.isFinite(neighborhood.L)
    && Number.isFinite(neighborhood.C)
    && Number.isFinite(neighborhood.R)
    && neighborhood.L >= range.start - EPSILON
    && neighborhood.R <= range.end + EPSILON
    && neighborhood.L <= neighborhood.C
    && neighborhood.C <= neighborhood.R
    && Math.abs(neighborhood.C - address) <= EPSILON
  );
}

function resolveEndpointFrame(frame, address, opposite, range, metric = null) {
  if (usableEndpointFrame(frame, address, range)) {
    const current = clamp(address, range.start, range.end);
    const neighborhood = {
      L: Math.min(current, clamp(frame.neighborhood.L, range.start, range.end)),
      C: current,
      R: Math.max(current, clamp(frame.neighborhood.R, range.start, range.end)),
      level: frame.neighborhood.level ?? 0
    };
    return createEndpointFrame(
      neighborhood,
      isRangeNeighborhood(neighborhood, range)
        ? NEIGHBORHOOD_BASIS.RANGE
        : frame.neighborhoodBasis
    );
  }
  const neighborhood = seedNeighborhoodFromMovement(opposite, address, range, metric);
  return createEndpointFrame(
    neighborhood,
    isRangeNeighborhood(neighborhood, range)
      ? NEIGHBORHOOD_BASIS.RANGE
      : NEIGHBORHOOD_BASIS.MOVEMENT
  );
}

function resolveActiveSpanEndpointFrame(frame, address, opposite, activeSpan, range, metric = null) {
  const resolved = resolveEndpointFrame(frame, address, opposite, range, metric);
  const neighborhood = containExtent(resolved.neighborhood, activeSpan, range);
  return createEndpointFrame(
    neighborhood,
    isRangeNeighborhood(neighborhood, range)
      ? NEIGHBORHOOD_BASIS.RANGE
      : resolved.neighborhoodBasis
  );
}

function syncActiveSpanEndpointFrames(model, suppliedMetric = null) {
  if (!model.activeSpan) return;
  const metric = suppliedMetric || projectionForModel(model).metric;
  const preserveRefinementLevel = [
    "refineBackward",
    "refineForward"
  ].includes(model.activeSpan.operator);
  const activeLevel = model.neighborhood.level;
  model.neighborhood = containExtent(model.neighborhood, model.activeSpan, model.range);
  if (preserveRefinementLevel) model.neighborhood.level = activeLevel;

  const activeSpan = model.activeSpan;
  const activeEnd = activeSpan.activeEnd === "start" || activeSpan.activeEnd === "end"
    ? activeSpan.activeEnd
    : Math.abs(activeSpan.arrival - activeSpan.start) <= EPSILON
      ? "start"
      : "end";
  const currentFrame = currentEndpointFrame(model);
  const currentAtStart = Math.abs(model.neighborhood.C - activeSpan.start) <= EPSILON;
  const currentAtEnd = Math.abs(model.neighborhood.C - activeSpan.end) <= EPSILON;
  const startFrame = resolveActiveSpanEndpointFrame(
    currentAtStart
      ? currentFrame
      : activeSpan.startFrame || (
        Math.abs(activeSpan.departure - activeSpan.start) <= EPSILON
          ? activeSpan.departureNeighborhood
          : Math.abs(activeSpan.arrival - activeSpan.start) <= EPSILON
            ? activeSpan.arrivalNeighborhood
            : null
      ),
    activeSpan.start,
    activeSpan.end,
    model.activeSpan,
    model.range,
    metric
  );
  const endFrame = resolveActiveSpanEndpointFrame(
    currentAtEnd
      ? currentFrame
      : activeSpan.endFrame || (
        Math.abs(activeSpan.departure - activeSpan.end) <= EPSILON
          ? activeSpan.departureNeighborhood
          : Math.abs(activeSpan.arrival - activeSpan.end) <= EPSILON
            ? activeSpan.arrivalNeighborhood
            : null
      ),
    activeSpan.end,
    activeSpan.start,
    model.activeSpan,
    model.range,
    metric
  );

  activeSpan.activeEnd = activeEnd;
  activeSpan.startFrame = startFrame;
  activeSpan.endFrame = endFrame;
  activeSpan.departure = activeEnd === "start" ? activeSpan.end : activeSpan.start;
  activeSpan.arrival = model.neighborhood.C;
  activeSpan.direction = activeSpan.arrival < activeSpan.departure
    ? "backward"
    : "forward";
  activeSpan.departureNeighborhood = copyFrame(activeEnd === "start" ? endFrame : startFrame);
  activeSpan.arrivalNeighborhood = currentEndpointFrame(model);
}

function createActiveSpan(departure, arrival, operator, medium = "direct", endpointFrames = {}) {
  if (!Number.isFinite(departure) || !Number.isFinite(arrival)) return null;

  const minimum = Math.min(departure, arrival);
  const maximum = Math.max(departure, arrival);
  const start = Number.isFinite(endpointFrames.extent?.start)
    ? Math.min(endpointFrames.extent.start, minimum)
    : minimum;
  const end = Number.isFinite(endpointFrames.extent?.end)
    ? Math.max(endpointFrames.extent.end, maximum)
    : maximum;
  // A Section can have a perfectly usable extent while its working
  // midpoint is within one movement tolerance of an endpoint.
  if (end - start <= EPSILON) return null;
  const activeEnd = endpointFrames.activeEnd === "start"
    || endpointFrames.activeEnd === "end"
    ? endpointFrames.activeEnd
    : Math.abs(arrival - start) <= EPSILON
      ? "start"
      : "end";
  const departureNeighborhood = copyFrame(endpointFrames.departureNeighborhood);
  const arrivalNeighborhood = copyFrame(endpointFrames.arrivalNeighborhood);
  const startFrame = copyFrame(endpointFrames.startFrame) || (
    departure <= arrival ? departureNeighborhood : arrivalNeighborhood
  );
  const endFrame = copyFrame(endpointFrames.endFrame) || (
    departure <= arrival ? arrivalNeighborhood : departureNeighborhood
  );

  return {
    start,
    end,
    departure,
    arrival,
    activeEnd,
    operator,
    medium,
    direction: arrival < departure ? "backward" : "forward",
    departureNeighborhood,
    arrivalNeighborhood,
    startFrame,
    endFrame,
    createdAt: Date.now()
  };
}

function stepActiveSpanAnchor(model, sourceActiveSpan = model.activeSpan) {
  const current = model.neighborhood.C;
  if (
    !sourceActiveSpan
    || !Number.isFinite(sourceActiveSpan.departure)
    || !Number.isFinite(sourceActiveSpan.arrival)
    || Math.abs(sourceActiveSpan.arrival - current) > EPSILON
  ) return current;
  return sourceActiveSpan.departure;
}

export function createSession({ duration = 0, current = 0, guide = createGuide(), stepDistance = DEFAULT_STEP_DISTANCE } = {}) {
  const end = Math.max(0, Number(duration) || 0);
  const C = clamp(Number(current) || 0, 0, end);
  return {
    model: {
      duration: end,
      range: { start: 0, end },
      neighborhood: createRoot(0, C, end),
      neighborhoodBasis: NEIGHBORHOOD_BASIS.RANGE,
      lastOperator: null,
      focus: null,
      activeSpan: null,
      stepDistance: normalizeStepDistance(stepDistance),
      guide
    },
    history: [],
    future: []
  };
}

// Guide edits can amend the same origin at pointer speed. Its three tables
// hold flat records. Preserve a deep copy of any imported provenance object.
function copyGuide(guide) {
  const record = item => item.provenance && typeof item.provenance === "object"
    ? clone(item) : { ...item };
  return {
    ...guide,
    pins: guide.pins.map(record),
    sections: guide.sections.map(record),
    groups: guide.groups.map(record)
  };
}

export function snapshotModel(model, options = {}) {
  return {
    duration: model.duration,
    range: { ...model.range },
    neighborhood: { ...model.neighborhood },
    neighborhoodBasis: model.neighborhoodBasis || NEIGHBORHOOD_BASIS.RANGE,
    lastOperator: model.lastOperator || null,
    focus: clone(model.focus),
    activeSpan: clone(model.activeSpan),
    stepDistance: normalizeStepDistance(model.stepDistance),
    guide: options.cloneGuide ? copyGuide(model.guide) : model.guide
  };
}

// Pure geometry retains its compact L/C/R keys internally. Every consumer that
// projects the Session outside that kernel crosses this named directional
// boundary instead of exporting those implementation keys as product language.
export function canonicalNeighborhoodDirections(neighborhood) {
  if (!neighborhood) return null;
  return Object.freeze({
    backward: neighborhood.L,
    current: neighborhood.C,
    forward: neighborhood.R,
    level: neighborhood.level
  });
}

function unchanged(session, reason = null, detail = {}) {
  return { session, changed: false, reason, ...detail };
}

function appendHistory(history, entry) {
  const next = [...(history || []), entry];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

function focusKind(focus) {
  if (!focus) return null;
  if (focus.kind === FOCUS_KIND.ACTIVE_SPAN) return FOCUS_KIND.ACTIVE_SPAN;
  if (focus.kind === FOCUS_KIND.SAVED || focus.sectionId) return FOCUS_KIND.SAVED;
  return null;
}

function reconcileFocusDraft(model) {
  if (
    !model.focus
    || focusKind(model.focus) === FOCUS_KIND.ACTIVE_SPAN
    || resolveSection(model.guide, model.focus.sectionId)
  ) {
    return { changed: false, moved: false, activeSpanCleared: false };
  }

  const returnRange = clone(model.focus.returnRange) || { start: 0, end: model.duration };
  const departure = model.neighborhood.C;
  const current = clamp(departure, returnRange.start, returnRange.end);
  model.range = returnRange;
  model.neighborhood = createRoot(returnRange.start, current, returnRange.end);
  model.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
  model.focus = null;
  return {
    changed: true,
    moved: !sameAddress(current, departure),
    activeSpanCleared: clearActiveSpanOutsideRange(model)
  };
}

// Commit is the same transition as a preview or a held repeat, with one
// checkpoint. A refused edit must leave the whole origin intact. Reconciliation
// may never turn a rejected, partially written Guide draft into a success.
function commit(session, label, transform, options = {}) {
  const result = amend(session, transform, options);
  if (!result.changed) return result;
  const returnModel = options.returnModel ? snapshotModel(options.returnModel) : session.model;
  const committedLabel = result.historyLabel || label;
  return {
    ...result,
    label: committedLabel,
    session: {
      model: result.session.model,
      history: appendHistory(session.history, {
        label: committedLabel,
        model: returnModel
      }),
      future: []
    }
  };
}

function amend(session, transform, options = {}) {
  const draft = snapshotModel(session.model, {
    cloneGuide: Boolean(options.guideEdit)
  });
  const detail = transform(draft) || {};
  if (detail.changed === false) return unchanged(session, detail.reason, detail);
  const reconciliation = options.guideEdit
    ? reconcileFocusDraft(draft)
    : { changed: false, moved: false };
  if (reconciliation.changed) {
    detail.changed = true;
    detail.rangeChanged = true;
    detail.focusReconciled = true;
    if (reconciliation.activeSpanCleared) detail.activeSpanCleared = true;
    if (reconciliation.moved) detail.place = draft.neighborhood.C;
  }
  syncActiveSpanEndpointFrames(draft, options.projection?.metric);
  return {
    ...detail,
    changed: true,
    session: {
      model: draft,
      history: session.history || [],
      future: session.future || []
    }
  };
}

function normalizedRange(model, start, end, current) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(current)) return null;
  const A = clamp(start, 0, model.duration);
  const B = clamp(end, 0, model.duration);
  if (!(B - A >= MIN_RANGE_SECONDS)) return null;
  return { start: A, end: B, current: clamp(current, A, B) };
}

function clearActiveSpanOutsideRange(model) {
  const activeSpan = model.activeSpan;
  if (!activeSpan) return false;
  const { start, end } = model.range;
  const boundedStart = Math.max(start, activeSpan.start);
  const boundedEnd = Math.min(end, activeSpan.end);
  if (!sameAddress(boundedStart, activeSpan.start)
    || !sameAddress(boundedEnd, activeSpan.end)
    || boundedEnd <= boundedStart + EPSILON) {
    model.activeSpan = null;
    return true;
  }
  activeSpan.start = boundedStart;
  activeSpan.end = boundedEnd;
  return false;
}

// Both ends must fit the same scope. Testing them in sequence can lose
// the first end when the second restores a different pre-Focus Range.
function openExtent(model, start, end = start) {
  const fits = () => contains(model.range, start) && contains(model.range, end);
  if (fits()) {
    return { changed: false, leftFocus: false, openedFullVideo: false };
  }

  const current = model.neighborhood.C;
  const leftFocus = Boolean(model.focus);
  if (model.focus) {
    model.range = clone(model.focus.returnRange);
    model.focus = null;
  }

  let openedFullVideo = false;
  if (!fits() || !contains(model.range, current)) {
    model.range = { start: 0, end: model.duration };
    openedFullVideo = true;
  }

  model.neighborhood = createRoot(
    model.range.start,
    clamp(current, model.range.start, model.range.end),
    model.range.end
  );
  model.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
  clearActiveSpanOutsideRange(model);
  return { changed: true, leftFocus, openedFullVideo };
}

function moveDraft(model, destination, options = {}) {
  if (!Number.isFinite(destination)) return { changed: false, reason: "invalid-destination" };

  const sourceActiveSpan = clone(
    options.originActiveSpan === undefined ? model.activeSpan : options.originActiveSpan
  );
  const movementDepartureFrame = currentEndpointFrame(model);
  const departure = Number.isFinite(options.departure)
    ? options.departure
    : model.neighborhood.C;
  const boundedDestination = clamp(destination, 0, model.duration);
  const opening = openExtent(model, boundedDestination);
  // Leaving Focus or opening Full Video can change the active Range. Derive the
  // movement frame only after that composite scope transition is complete.
  const metric = options.projection?.metric || projectionForModel(model).metric;
  const rangeChanged = opening.changed;
  const resolvedDestination = clamp(boundedDestination, model.range.start, model.range.end);
  let finalDestination = resolvedDestination;

  // Direct Go at Current is a true no-op. Reopen is the one explicit operation
  // that discards local scale while retaining Current and Interval.
  const same = options.mode
    ? Math.abs(resolvedDestination - model.neighborhood.C) <= EPSILON
    : sameAddress(resolvedDestination, model.neighborhood.C);
  if (same) {
    if (rangeChanged) model.lastOperator = options.operator || "go";
    return {
      changed: rangeChanged,
      reason: rangeChanged ? null : "same-address",
      departure,
      destination: resolvedDestination,
      current: model.neighborhood.C,
      rangeChanged,
      leftFocus: opening.leftFocus,
      openedFullVideo: opening.openedFullVideo
    };
  }

  if (options.mode === "refine") {
    model.neighborhood = refineNeighborhood(model.neighborhood, resolvedDestination, model.range);
  } else if (options.mode === "step") {
    const baseNeighborhood = clone(options.originNeighborhood || model.neighborhood);
    const baseBasis = options.originNeighborhoodBasis
      || model.neighborhoodBasis
      || NEIGHBORHOOD_BASIS.RANGE;

    model.neighborhood = stepNeighborhood(
      baseNeighborhood,
      resolvedDestination,
      model.range,
      options.stepSeconds,
      metric
    );
    finalDestination = model.neighborhood.C;
    model.neighborhoodBasis = isRangeNeighborhood(model.neighborhood, model.range)
      ? NEIGHBORHOOD_BASIS.RANGE
      : baseBasis;
  } else if (options.mode === "linear") {
    const baseNeighborhood = clone(options.originNeighborhood || model.neighborhood);
    const baseBasis = options.originNeighborhoodBasis
      || model.neighborhoodBasis
      || NEIGHBORHOOD_BASIS.RANGE;
    model.neighborhood = translateNeighborhood(
      baseNeighborhood,
      resolvedDestination,
      model.range,
      metric
    );
    finalDestination = model.neighborhood.C;
    model.neighborhoodBasis = isRangeNeighborhood(model.neighborhood, model.range)
      ? NEIGHBORHOOD_BASIS.RANGE
      : baseBasis;
  } else {
    // Direct Go abandons the preceding recursive path while retaining the scale
    // communicated by the actual movement. The crossed Interval forms one side
    // of the next Neighborhood; Reopen restores Range-level availability.
    model.neighborhood = seedNeighborhoodFromMovement(
      departure,
      resolvedDestination,
      model.range,
      metric
    );
    model.neighborhoodBasis = isRangeNeighborhood(model.neighborhood, model.range)
      ? NEIGHBORHOOD_BASIS.RANGE
      : NEIGHBORHOOD_BASIS.MOVEMENT;
  }

  const activeSpanDeparture = Number.isFinite(options.activeSpanDeparture)
    ? options.activeSpanDeparture
    : departure;
  const inheritedDepartureFrame = sourceActiveSpan
    && Math.abs(sourceActiveSpan.departure - activeSpanDeparture) <= EPSILON
    ? sourceActiveSpan.departureNeighborhood
    : null;
  const originDepartureFrame = createEndpointFrame(
    options.originNeighborhood,
    options.originNeighborhoodBasis
  );
  const activeSpanDepartureFrame = clone(options.activeSpanDepartureFrame)
    || clone(inheritedDepartureFrame)
    || (
      Math.abs((originDepartureFrame?.neighborhood.C ?? NaN) - activeSpanDeparture) <= EPSILON
        ? originDepartureFrame
        : null
    )
    || (
      Math.abs(activeSpanDeparture - departure) <= EPSILON
        ? movementDepartureFrame
        : resolveEndpointFrame(
          null,
          activeSpanDeparture,
          finalDestination,
          model.range,
          metric
        )
    );
  const activeSpanArrivalFrame = currentEndpointFrame(model);
  model.activeSpan = createActiveSpan(
    activeSpanDeparture,
    finalDestination,
    options.operator || "go",
    options.medium || "direct",
    {
      departureNeighborhood: activeSpanDepartureFrame,
      arrivalNeighborhood: activeSpanArrivalFrame
    }
  );
  model.lastOperator = options.operator || "go";

  const baseLabel = options.label || "Go";
  const historyLabel = opening.leftFocus && opening.openedFullVideo
    ? `Leave Section + Full Video + ${baseLabel}`
    : opening.leftFocus
      ? `Leave Section + ${baseLabel}`
      : opening.openedFullVideo
        ? `Full Video + ${baseLabel}`
        : null;

  return {
    changed: true,
    departure,
    destination: finalDestination,
    current: model.neighborhood.C,
    rangeChanged,
    leftFocus: opening.leftFocus,
    openedFullVideo: opening.openedFullVideo,
    ...(historyLabel ? { historyLabel } : {}),
    ...(options.refineRelation ? { refineRelation: options.refineRelation } : {}),
    activeSpan: model.activeSpan,
    place: model.neighborhood.C
  };
}

export function goTo(session, destination, options = {}) {
  const label = options.label || "Go";
  const perform = draft => moveDraft(draft, destination, options);
  return options.amend ? amend(session, perform, options) : commit(session, label, perform, options);
}

export function goToGuidePin(session, pinId, options = {}) {
  const pin = getPin(session.model.guide, pinId);
  if (!pin) return unchanged(session, "missing-pin");
  return goTo(session, pin.t, {
    ...options,
    operator: options.operator || "pin",
    label: options.label || "Go to Pin"
  });
}

export function extendSpan(activeSpan, extent) {
  if (!activeSpan || !extent) return null;
  const start = Math.min(activeSpan.start, extent.start);
  const end = Math.max(activeSpan.end, extent.end);
  return end - start > EPSILON ? { start, end } : null;
}

export function workFromExtent(session, extent, options = {}) {
  const start = Number(extent?.start);
  const end = Number(extent?.end);
  if (
    !Number.isFinite(start)
    || !Number.isFinite(end)
    || start < 0 || end > session.model.duration
    || end <= start + EPSILON
  ) return unchanged(session, "invalid-extent");
  const projection = options.projection || projectionForModel(session.model);
  const midpoint = projection.timelineMidpoint(start, end);
  const label = options.label || "Select Section";
  return commit(session, label, model => {
    const current = model.neighborhood.C;
    const operator = options.operator || "section";
    const alreadySelected = (
      sameAddress(model.neighborhood.L, start)
      && sameAddress(model.neighborhood.C, midpoint)
      && sameAddress(model.neighborhood.R, end)
      && sameAddress(model.activeSpan?.start, start)
      && sameAddress(model.activeSpan?.end, end)
      && model.activeSpan?.operator === operator
      && (!options.sectionId || model.activeSpan?.sectionId === options.sectionId)
    );
    if (alreadySelected) return { changed: false, reason: "selected-section" };

    const opening = openExtent(model, start, end);
    model.neighborhood = createRoot(start, midpoint, end);
    model.neighborhoodBasis = isRangeNeighborhood(model.neighborhood, model.range)
      ? NEIGHBORHOOD_BASIS.RANGE
      : NEIGHBORHOOD_BASIS.MOVEMENT;
    model.activeSpan = createActiveSpan(
      start,
      midpoint,
      operator,
      options.medium || "retained",
      {
        extent: { start, end },
        activeEnd: "end"
      }
    );
    if (options.sectionId) model.activeSpan.sectionId = options.sectionId;
    model.lastOperator = operator;

    return {
      changed: true,
      departure: current,
      destination: midpoint,
      current: midpoint,
      place: midpoint,
      activeSpan: model.activeSpan,
      rangeChanged: opening.changed,
      leftFocus: opening.leftFocus,
      openedFullVideo: opening.openedFullVideo
    };
  }, { ...options, projection });
}

export function goToGuideSection(session, sectionId, options = {}) {
  const section = resolveSection(session.model.guide, sectionId);
  if (!section) return unchanged(session, "missing-section");
  return workFromExtent(session, section, {
    ...options,
    sectionId,
    label: options.label || "Select Section",
    operator: options.operator || "section"
  });
}

// Refine's destination alone does not tell the reader what will remain.
// Both the command and its readout use this same endpoint decision.
export function refineActiveSpanRelation(model, target, local = false) {
  const current = model.neighborhood.C;
  if (local) return { departure: current, relation: "draw" };
  const relation = classifyRetainedRefineRelation(model.activeSpan, current, target);
  return relation === "retain"
    ? { departure: model.activeSpan.departure, relation }
    : { departure: current, relation };
}

function applyRefine(session, direction, options, local) {
  const projection = options.projection || projectionForModel(session.model);
  const target = getTargets(session.model.neighborhood, projection.metric)[direction];
  if (target === null) return unchanged(session, "no-destination");
  const side = direction === "backward" ? "Backward" : "Forward";
  const { departure, relation } = refineActiveSpanRelation(session.model, target, local);
  return goTo(session, target, {
    mode: "refine",
    operator: `${local ? "localRefine" : "refine"}${side}`,
    label: `${local ? "Local Refine" : "Refine"} ${side}`,
    activeSpanDeparture: departure,
    refineRelation: relation,
    projection
  });
}

export function localRefine(session, direction, options = {}) {
  return applyRefine(session, direction, options, true);
}

export function refine(session, direction, options = {}) {
  return applyRefine(session, direction, options, false);
}

// Step, Nudge and the next Step preview all keep the same anchor even if
// an intermediate move collapses or reverses the displayed Active Span.
export function beginStepSequence(originModel, projection) {
  const departure = originModel.neighborhood.C;
  return {
    originModel, projection, departure,
    activeSpanDeparture: stepActiveSpanAnchor(originModel),
    visitedMinimum: departure,
    visitedMaximum: departure,
    traversalPoints: [departure],
    lastDirection: null,
    started: false
  };
}

export function stepInSequence(session, direction, sequence, { seconds, address, amend = sequence.started } = {}) {
  return step(session, direction, seconds, {
    address,
    departure: sequence.departure,
    activeSpanDeparture: sequence.activeSpanDeparture,
    originActiveSpan: sequence.originModel.activeSpan,
    originNeighborhood: sequence.originModel.neighborhood,
    originNeighborhoodBasis: sequence.originModel.neighborhoodBasis,
    projection: sequence.projection,
    amend
  });
}

export function step(session, direction, seconds = null, options = {}) {
  const projection = options.projection || projectionForModel(session.model);
  const { neighborhood: { C }, range, stepDistance } = session.model;
  const backward = direction === "backward";
  let target = options.address;
  let reach = Number(seconds);
  if (target !== undefined) {
    // The picture, drag or Nudge already names the arrival. Measure its
    // displacement for the Neighborhood. Inverting that distance again can
    // lose the last part of a movement inside a compressed passage.
    if (!Number.isFinite(target) || !contains(range, target)
      || (backward ? target > C : target < C)) return unchanged(session, "no-destination");
    reach = projection.timelineDistance(C, target);
  } else {
    if (!Number.isFinite(reach) || reach <= 0) {
      reach = effectiveStepDistance(stepDistance, range, projection)[direction];
    }
    target = projection.stepTarget(C, reach, direction, range);
  }
  const blocked = stepBlockReason(C, target, direction, range);
  if (blocked) return unchanged(session, blocked);
  const activeSpanDeparture = Number.isFinite(options.activeSpanDeparture)
    ? options.activeSpanDeparture
    : stepActiveSpanAnchor(session.model, options.originActiveSpan ?? session.model.activeSpan);
  return goTo(session, target, {
    mode: "step",
    operator: backward ? "stepBackward" : "stepForward",
    label: backward ? "Step Backward" : "Step Forward",
    departure: options.departure,
    activeSpanDeparture,
    originActiveSpan: options.originActiveSpan,
    originNeighborhood: options.originNeighborhood,
    originNeighborhoodBasis: options.originNeighborhoodBasis,
    stepSeconds: reach,
    amend: options.amend,
    projection
  });
}

export function stepToPin(session, destination, direction, options = {}) {
  if (!Number.isFinite(destination)) return unchanged(session, "no-destination");
  const backward = direction === "backward";
  const projection = options.projection || projectionForModel(session.model);
  const configured = effectiveStepDistance(
    session.model.stepDistance,
    session.model.range,
    projection
  );
  const reach = Number.isFinite(Number(options.stepSeconds))
    && Number(options.stepSeconds) > 0
    ? Number(options.stepSeconds)
    : configured[direction];
  const activeSpanDeparture = Number.isFinite(options.activeSpanDeparture)
    ? options.activeSpanDeparture
    : stepActiveSpanAnchor(session.model, options.originActiveSpan ?? session.model.activeSpan);
  return goTo(session, destination, {
    mode: "step",
    operator: backward ? "pinBackward" : "pinForward",
    label: backward ? "Previous Pin" : "Next Pin",
    activeSpanDeparture,
    originActiveSpan: options.originActiveSpan,
    originNeighborhood: options.originNeighborhood,
    originNeighborhoodBasis: options.originNeighborhoodBasis,
    stepSeconds: reach,
    amend: options.amend,
    projection
  });
}

export function setStepDistance(session, nextReach, label = "Set Step Distance") {
  const current = normalizeStepDistance(session.model.stepDistance);
  const next = normalizeStepDistance(nextReach, current);
  const unchangedReach = current.backward === next.backward
    && current.forward === next.forward
    && current.linked === next.linked
    && current.mode === next.mode
    && Math.abs(current.fraction - next.fraction) <= Number.EPSILON;
  if (unchangedReach) return unchanged(session, "unchanged-step-distance", { stepDistance: current });

  return commit(session, label, draft => {
    draft.stepDistance = next;
    return { changed: true, stepDistance: next };
  });
}

export function reopen(session) {
  if (!canReopen(session.model.neighborhood, session.model.range)) {
    return unchanged(session, "already-open");
  }
  return commit(session, "Reopen", draft => {
    draft.neighborhood = reopenToRange(draft.neighborhood.C, draft.range);
    draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
    draft.lastOperator = "reopen";
    return { changed: true };
  });
}

export function switchActiveEnd(session, options = {}) {
  const activeSpan = session.model.activeSpan;
  if (!activeSpan) return unchanged(session, "no-active-span");

  return commit(session, "Switch End", draft => {
    const active = clone(draft.activeSpan);
    if (!active) return { changed: false, reason: "no-active-span" };
    const metric = options.projection?.metric || projectionForModel(draft).metric;
    const activeEnd = active.activeEnd === "start" || active.activeEnd === "end"
      ? active.activeEnd
      : Math.abs(active.arrival - active.start) <= EPSILON
        ? "start"
        : "end";
    const nextSide = activeEnd === "start" ? "end" : "start";
    const departure = nextSide === "start" ? active.start : active.end;
    const retainedDeparture = activeEnd === "start" ? active.start : active.end;
    const frameBeingLeft = resolveActiveSpanEndpointFrame(
      activeEnd === "start" ? active.startFrame : active.endFrame,
      retainedDeparture,
      departure,
      active,
      draft.range,
      metric
    );
    const frameBeingEntered = resolveActiveSpanEndpointFrame(
      nextSide === "start" ? active.startFrame : active.endFrame,
      departure,
      retainedDeparture,
      active,
      draft.range,
      metric
    );

    draft.neighborhood = clone(frameBeingEntered.neighborhood);
    draft.neighborhoodBasis = frameBeingEntered.neighborhoodBasis;
    draft.activeSpan = {
      ...active,
      departure: retainedDeparture,
      arrival: departure,
      activeEnd: nextSide,
      direction: departure < retainedDeparture ? "backward" : "forward",
      departureNeighborhood: frameBeingLeft,
      arrivalNeighborhood: frameBeingEntered
    };

    return {
      changed: true,
      place: draft.neighborhood.C,
      activeSpan: draft.activeSpan
    };
  }, options);
}

export function releaseActiveSpan(session) {
  if (!session.model.activeSpan) return unchanged(session, "no-active-span");
  return commit(session, "Release Active Span", draft => {
    draft.activeSpan = null;
    draft.lastOperator = "release";
    return { changed: true, activeSpan: null };
  });
}

export function setRange(session, start, end, current, label = "Set Range") {
  const next = normalizedRange(session.model, start, end, current);
  if (!next) return unchanged(session, "invalid-range");
  const sameRange = sameAddress(next.start, session.model.range.start)
    && sameAddress(next.end, session.model.range.end);
  const sameCurrent = sameAddress(next.current, session.model.neighborhood.C);
  if (sameRange && sameCurrent && !session.model.focus) return unchanged(session, "unchanged-range");

  return commit(session, label, draft => {
    draft.range = { start: next.start, end: next.end };
    draft.focus = null;
    draft.neighborhood = createRoot(next.start, next.current, next.end);
    draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
    draft.lastOperator = "range";
    const activeSpanCleared = clearActiveSpanOutsideRange(draft);
    return {
      changed: true,
      rangeChanged: true,
      activeSpanCleared,
      ...(sameCurrent ? {} : { place: draft.neighborhood.C })
    };
  });
}

export function focusSection(session, sectionId, options = {}) {
  const section = resolveSection(session.model.guide, sectionId);
  if (!section) return unchanged(session, "missing-section");
  if (
    focusKind(session.model.focus) === FOCUS_KIND.SAVED
    && session.model.focus?.sectionId === sectionId
    && sameAddress(session.model.range.start, section.start)
    && sameAddress(session.model.range.end, section.end)
  ) return unchanged(session, "already-focused");

  const projection = options.projection || projectionForModel(session.model);
  return commit(session, `Focus “${sectionDisplayName(section)}”`, draft => {
    const resolved = resolveSection(draft.guide, sectionId);
    const departure = draft.neighborhood.C;
    const returnRange = draft.focus?.returnRange || clone(draft.range);
    draft.focus = { kind: FOCUS_KIND.SAVED, sectionId, returnRange };
    draft.range = { start: resolved.start, end: resolved.end };
    const current = contains(draft.range, departure, sourceRoundoff(departure))
      ? clamp(departure, resolved.start, resolved.end)
      : projection.timelineMidpoint(resolved.start, resolved.end);
    draft.neighborhood = createRoot(resolved.start, current, resolved.end);
    draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
    draft.lastOperator = "focus";
    const moved = !sameAddress(current, departure);
    const activeSpanCleared = clearActiveSpanOutsideRange(draft);
    return {
      changed: true,
      section: resolved,
      rangeChanged: true,
      activeSpanCleared,
      ...(moved ? { place: current } : {})
    };
  }, { ...options, projection });
}

export function focusActiveSpan(session) {
  const activeSpan = session.model.activeSpan;
  if (!activeSpan) return unchanged(session, "no-active-span");
  if (
    focusKind(session.model.focus) === FOCUS_KIND.ACTIVE_SPAN
    && sameAddress(session.model.range.start, activeSpan.start)
    && sameAddress(session.model.range.end, activeSpan.end)
  ) return unchanged(session, "already-focused");

  return commit(session, "Focus Active Span", draft => {
    const working = clone(draft.activeSpan);
    if (!working) return { changed: false, reason: "no-active-span" };
    const departure = draft.neighborhood.C;
    const returnRange = draft.focus?.returnRange || clone(draft.range);
    draft.focus = {
      kind: FOCUS_KIND.ACTIVE_SPAN,
      extent: { start: working.start, end: working.end },
      returnRange
    };
    draft.range = { start: working.start, end: working.end };
    const current = clamp(departure, working.start, working.end);
    draft.neighborhood = createRoot(working.start, current, working.end);
    draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
    draft.lastOperator = "focus";
    return {
      changed: true,
      rangeChanged: true,
      ...(!sameAddress(current, departure) ? { place: current } : {})
    };
  });
}

export function unfocus(session) {
  if (!session.model.focus) return unchanged(session, "not-focused");
  return commit(session, "Leave Section", draft => {
    const returnRange = clone(draft.focus.returnRange) || { start: 0, end: draft.duration };
    const departure = draft.neighborhood.C;
    const current = clamp(departure, returnRange.start, returnRange.end);
    draft.range = returnRange;
    draft.neighborhood = createRoot(returnRange.start, current, returnRange.end);
    draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
    draft.lastOperator = "unfocus";
    draft.focus = null;
    const activeSpanCleared = clearActiveSpanOutsideRange(draft);
    return {
      changed: true,
      rangeChanged: true,
      activeSpanCleared,
      ...(!sameAddress(current, departure) ? { place: current } : {})
    };
  });
}

export function projectPlayback(model, options = {}) {
  const originModel = snapshotModel(options.returnModel || model);
  const metric = options.projection?.metric;
  if (originModel.activeSpan) syncActiveSpanEndpointFrames(originModel, metric);
  const departure = Number.isFinite(options.departure)
    ? options.departure
    : originModel.neighborhood.C;
  const requestedCurrent = Number(options.current);
  const current = clamp(
    Number.isFinite(requestedCurrent) ? requestedCurrent : departure,
    model.range.start,
    model.range.end
  );
  const projected = snapshotModel(model);
  const completedCycle = Number(options.cycles) > 0;
  if (Math.abs(current - departure) <= EPSILON && !completedCycle) {
    return {
      changed: false,
      current,
      model: projected
    };
  }

  const sourceActiveSpan = originModel.activeSpan;
  const parentNeighborhood = {
    ...(options.parentNeighborhood || originModel.neighborhood || projected.neighborhood)
  };
  const parentBasis = options.parentNeighborhoodBasis
    || originModel.neighborhoodBasis
    || projected.neighborhoodBasis
    || NEIGHBORHOOD_BASIS.RANGE;
  projected.neighborhood = translateNeighborhood(parentNeighborhood, current, projected.range);
  projected.neighborhoodBasis = isRangeNeighborhood(projected.neighborhood, projected.range)
    ? NEIGHBORHOOD_BASIS.RANGE
    : parentBasis;

  const parentFrame = createEndpointFrame(parentNeighborhood, parentBasis);
  const currentFrame = currentEndpointFrame(projected);
  const pathStart = Math.min(departure, current);
  const pathEnd = Math.max(departure, current);
  const extent = completedCycle
    ? { start: projected.range.start, end: projected.range.end }
    : {
        start: Math.min(sourceActiveSpan?.start ?? pathStart, pathStart),
        end: Math.max(sourceActiveSpan?.end ?? pathEnd, pathEnd)
      };
  const inheritedSide = sourceActiveSpan?.activeEnd === "start"
    || sourceActiveSpan?.activeEnd === "end"
    ? sourceActiveSpan.activeEnd
    : null;
  const activeEnd = current <= extent.start + EPSILON
    ? "start"
    : current >= extent.end - EPSILON
      ? "end"
      : completedCycle
        ? "start"
        : inheritedSide || (current < departure ? "start" : "end");
  const activeSpanDeparture = activeEnd === "start" ? extent.end : extent.start;

  // The origin snapshot already has both synchronized endpoint Frames.
  // createActiveSpan copies the two we keep for the new observation.
  let startFrame = sourceActiveSpan?.startFrame;
  let endFrame = sourceActiveSpan?.endFrame;
  if (Math.abs(extent.start - current) <= EPSILON) startFrame = currentFrame;
  else if (Math.abs(extent.start - departure) <= EPSILON) startFrame ||= parentFrame;
  if (Math.abs(extent.end - current) <= EPSILON) endFrame = currentFrame;
  else if (Math.abs(extent.end - departure) <= EPSILON) endFrame ||= parentFrame;

  projected.activeSpan = createActiveSpan(
    activeSpanDeparture,
    current,
    options.operator || "playback",
    "continuous",
    {
      extent,
      activeEnd,
      startFrame,
      endFrame,
      departureNeighborhood: activeEnd === "start" ? endFrame : startFrame,
      arrivalNeighborhood: currentFrame
    }
  );
  projected.lastOperator = options.operator || "playback";
  syncActiveSpanEndpointFrames(projected, metric);

  return {
    changed: true,
    current,
    activeSpanDeparture,
    model: projected
  };
}

export function completePlayback(session, options) {
  const projection = projectPlayback(session.model, options);
  if (!projection.changed) return unchanged(session, "no-movement");

  const playbackCheckpoint = snapshotModel(options.returnModel || session.model);
  // Playback owns the spatial path captured when it started. Semantic values
  // that may legitimately change while it runs (Step Distance and retained Guide
  // edits) must remain in the checkpoint immediately before
  // settlement so Undo does not skip those intervening transactions.
  playbackCheckpoint.stepDistance = normalizeStepDistance(session.model.stepDistance);
  playbackCheckpoint.guide = session.model.guide;
  return commit(session, options.label || "Playback", draft => {
    draft.neighborhood = clone(projection.model.neighborhood);
    draft.neighborhoodBasis = projection.model.neighborhoodBasis;
    draft.activeSpan = clone(projection.model.activeSpan);
    draft.lastOperator = projection.model.lastOperator;
    return {
      changed: true,
      place: projection.current,
      activeSpan: draft.activeSpan
    };
  }, { returnModel: playbackCheckpoint, projection: options.projection });
}

export function retainCurrentAsPin(session, label = "", selection = null) {
  const text = String(label || "").trim();
  const { guide, neighborhood: { C } } = session.model;
  const epsilon = sourceRoundoff(C);
  const matches = pinsAt(guide, C, epsilon);
  const acquired = selection?.kind === "pin" && matches.find(pin => pin.id === selection.id);
  const duplicates = matches.filter(pin =>
    pin.kind === PIN_KIND.EXPLICIT && (!text || text === pin.label)
  );
  // Unlink or an exact edit may leave independent Pins at one Address.
  // A known Pin keeps its identity. Array order is never a selection.
  if (!acquired && duplicates.length > 1) return unchanged(session, "ambiguous-pin");
  const existing = acquired ? duplicates.find(pin => pin.id === acquired.id) : duplicates[0];
  if (existing) {
    return unchanged(session, "already-pinned", {
      value: { pin: existing, created: false }
    });
  }

  return commit(session, "Pin Current", draft => {
    const value = ensurePin(draft.guide, C, {
      epsilon,
      preferPinId: acquired?.id,
      label: text,
      kind: PIN_KIND.EXPLICIT,
      provenance: "pin"
    });
    return { changed: true, guideChanged: true, value };
  }, { guideEdit: true });
}

export function saveExtentAsSection(session, extent, label, provenance = "extent", options = {}) {
  if (
    !extent
    || !Number.isFinite(extent.start)
    || !Number.isFinite(extent.end)
    || !(extent.end > extent.start + EPSILON)
  ) return unchanged(session, "no-extent");
  if (extent.start < 0 || extent.end > session.model.duration) {
    return unchanged(session, "extent-out-of-bounds");
  }
  const text = String(label || "").trim();

  const selectedStartPin = getPin(session.model.guide, extent.startPinId);
  const selectedEndPin = getPin(session.model.guide, extent.endPinId);
  if ((extent.startPinId || extent.endPinId)
    && (!sameAddress(selectedStartPin?.t, extent.start) || !sameAddress(selectedEndPin?.t, extent.end))) {
    return unchanged(session, "invalid-guide-geometry");
  }
  if (selectedStartPin && selectedEndPin && !(selectedEndPin.t > selectedStartPin.t + EPSILON)) {
    return unchanged(session, "invalid-guide-geometry");
  }
  // Let createSection check duplication after resolving the endpoint
  // identities. A first match by Address alone is ambiguous after Unlink.
  return commit(session, "Save Section", draft => {
    const value = selectedStartPin && selectedEndPin
      ? createSection(
          draft.guide,
          selectedStartPin.id,
          selectedEndPin.id,
          { label: text, provenance }
        )
      : createSectionFromTimes(
          draft.guide,
          extent.start,
          extent.end,
          { label: text, provenance }
        );
    if (!value.created) {
      return { changed: false, reason: "duplicate-section", value };
    }
    // Only Retain Active Span binds the working passage to the new
    // Section. A Window or pair of Pins can be saved during another task.
    if (options.retainActiveSpan) draft.activeSpan.sectionId = value.section.id;
    return { changed: true, guideChanged: true, value };
  }, { guideEdit: true });
}

export function retainActiveSpanAsSection(session, label, selection = null) {
  const { guide, activeSpan } = session.model;
  if (!activeSpan) return unchanged(session, "no-active-span");
  const owner = activeSpan.sectionId ? { kind: "section", id: activeSpan.sectionId } : selection;
  const acquired = selectedSectionForSpan(guide, owner, activeSpan);
  return saveExtentAsSection(
    session,
    acquired || activeSpan,
    label,
    `activeSpan:${session.model.activeSpan.operator}`,
    { retainActiveSpan: true }
  );
}

export function renameGuidePin(session, pinId, label) {
  const pin = getPin(session.model.guide, pinId);
  if (!pin) return unchanged(session, "missing-pin");
  const text = String(label || "").trim();
  if (text === pin.label) return unchanged(session, "unchanged-label", { value: pin });
  return commit(session, "Rename Pin", draft => ({
    changed: true,
    guideChanged: true,
    value: renamePin(draft.guide, pinId, text)
  }), { guideEdit: true });
}

export function deleteGuidePin(session, pinId, options = {}) {
  if (!getPin(session.model.guide, pinId)) return unchanged(session, "missing-pin");
  const references = sectionsForPin(session.model.guide, pinId).length;
  if (references && options.cascade !== true) {
    return unchanged(session, "pin-in-use", { references });
  }
  return commit(session, "Delete Pin", draft => {
    const sectionIds = sectionsForPin(draft.guide, pinId)
      .map(section => section.id);
    for (const sectionId of sectionIds) deleteSection(draft.guide, sectionId);
    if (sectionIds.includes(draft.activeSpan?.sectionId)) delete draft.activeSpan.sectionId;
    const pin = getPin(draft.guide, pinId);
    const value = pin
      ? deletePin(draft.guide, pinId)
      : { deleted: true, references: 0 };
    return {
      changed: value.deleted === true || sectionIds.length > 0,
      guideChanged: true,
      value: {
        ...value,
        dissolvedSectionIds: sectionIds
      }
    };
  }, { guideEdit: true });
}

export function renameGuideSection(session, sectionId, label) {
  const section = resolveSection(session.model.guide, sectionId);
  if (!section) return unchanged(session, "missing-section");
  const text = String(label || "").trim();
  if (text === section.label) return unchanged(session, "unchanged-label", { value: section });
  if (findDuplicateSection(
    session.model.guide,
    section.startPinId,
    section.endPinId,
    text,
    section.id,
    section.groupId
  )) return unchanged(session, "duplicate-section", { value: section });
  return commit(session, "Rename Section", draft => ({
    changed: true,
    guideChanged: true,
    value: renameSection(draft.guide, sectionId, text)
  }), { guideEdit: true });
}

function rebaseFocusedGuideSection(model) {
  if (focusKind(model.focus) !== FOCUS_KIND.SAVED) {
    return { rangeChanged: false, moved: false, activeSpanCleared: false };
  }
  const section = resolveSection(model.guide, model.focus.sectionId);
  if (!section) {
    return { rangeChanged: false, moved: false, activeSpanCleared: false };
  }
  const previous = model.neighborhood.C;
  const current = clamp(previous, section.start, section.end);
  const rangeChanged = model.range.start !== section.start || model.range.end !== section.end;
  if (!rangeChanged) {
    return { rangeChanged: false, moved: false, activeSpanCleared: false };
  }
  model.range = { start: section.start, end: section.end };
  model.neighborhood = createRoot(section.start, current, section.end);
  model.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
  return {
    rangeChanged: true,
    moved: current !== previous,
    activeSpanCleared: clearActiveSpanOutsideRange(model)
  };
}

function rebaseActiveSpanBounds(model, movements) {
  const activeSpan = model.activeSpan;
  if (!activeSpan) return { changed: false, cleared: false };
  // A selected Section follows its own Pins. Unlink can leave another
  // independent Pin at exactly the same Address.
  const owner = activeSpan.sectionId && resolveSection(model.guide, activeSpan.sectionId);
  const destinationFor = (bound, pinId) => movements.find(
    movement => (!owner || movement.pinId === pinId) && sameAddress(bound, movement.source)
  )?.destination;
  const movedStart = destinationFor(activeSpan.start, owner?.startPinId);
  const movedEnd = destinationFor(activeSpan.end, owner?.endPinId);
  if (!Number.isFinite(movedStart) && !Number.isFinite(movedEnd)) {
    return { changed: false, cleared: false };
  }

  let start = Number.isFinite(movedStart) ? movedStart : activeSpan.start;
  let end = Number.isFinite(movedEnd) ? movedEnd : activeSpan.end;
  if (Math.abs(end - start) <= EPSILON) {
    model.activeSpan = null;
    return { changed: true, cleared: true };
  }
  if (start > end) {
    [start, end] = [end, start];
    [activeSpan.startFrame, activeSpan.endFrame] = [
      activeSpan.endFrame,
      activeSpan.startFrame
    ];
    activeSpan.activeEnd = activeSpan.activeEnd === "start" ? "end" : "start";
  }
  activeSpan.start = start;
  activeSpan.end = end;
  // Keep Current still while the edited residue contains it. If an end
  // crosses it, that end is now occupied. Switch End must go to the other.
  const { L, C, R } = model.neighborhood;
  const current = clamp(C, start, end);
  if (current !== C) {
    model.neighborhood = createRoot(Math.min(L, start), current, Math.max(R, end));
  }
  if (sameAddress(current, start)) activeSpan.activeEnd = "start";
  else if (sameAddress(current, end)) activeSpan.activeEnd = "end";
  return { changed: true, cleared: false, moved: current !== C };
}

// Group edits are ordinary Guide transactions, so every toggle is one Undoable
// step and nothing about a Group needs its own history model.
export function setGuideGroupState(session, groupId, changes) {
  const group = session.model.guide.groups?.find(entry => entry.id === groupId);
  if (!group) return unchanged(session, "missing-group");
  // Visibility is read from the Guide's nullable visible-Group identity rather than
  // from a field on this Group, so there is nothing here that can disagree with
  // the model about which layer the Timeline is drawing.
  const wasVisible = groupIsShown(session.model.guide, group);
  const next = {
    visible: typeof changes?.visible === "boolean" ? changes.visible : wasVisible,
    weightsEnabled: typeof changes?.weightsEnabled === "boolean" ? changes.weightsEnabled : group.weightsEnabled
  };
  if (next.visible === wasVisible && next.weightsEnabled === group.weightsEnabled) {
    return unchanged(session, "unchanged-group");
  }
  const name = group.label?.trim() || "Group";
  const changed = next.visible !== wasVisible ? "visible" : "weightsEnabled";
  const label = changed === "visible"
    ? `${next.visible ? "Show" : "Hide"} “${name}”`
    : `${next.weightsEnabled ? "Activate" : "Deactivate"} “${name}”`;
  return commit(session, label, draft => {
    const applied = setGroupState(draft.guide, groupId, next);
    if (!applied) return { changed: false, reason: "missing-group" };
    return { changed: true, guideChanged: true, value: applied };
  }, { guideEdit: true });
}

export function createGuideGroup(session, label = "") {
  // The caller may propose a name; the Guide decides the one that is free, so
  // creating a Group can never produce a second row reading the same.
  const wanted = String(label || "").trim();
  const resolved = wanted && !groupLabelTaken(session.model.guide, wanted)
    ? wanted
    : nextGroupLabel(session.model.guide);
  return commit(session, `Add Group “${resolved}”`, draft => {
    const group = createGroup(draft.guide, resolved);
    return { changed: true, guideChanged: true, value: group };
  }, { guideEdit: true });
}

export function renameGuideGroup(session, groupId, label) {
  const group = session.model.guide.groups?.find(entry => entry.id === groupId);
  if (!group) return unchanged(session, "missing-group");
  const next = typeof label === "string" ? label.trim() : "";
  // A Section's title is optional because its Address identifies it. A Group has
  // no Address, so its name is the only thing that does -- an unnamed one would
  // fall back to a shared word and become indistinguishable from every other
  // unnamed Group in the header and in the Section's Group control alike.
  if (!next) return unchanged(session, "empty-group-label");
  if (next === (group.label?.trim() || "")) return unchanged(session, "unchanged-group");
  if (groupLabelTaken(session.model.guide, next, groupId)) {
    return unchanged(session, "duplicate-group-label");
  }
  return commit(session, `Rename Group “${next}”`, draft => {
    const target = setGroupState(draft.guide, groupId, { label: next });
    if (!target) return { changed: false, reason: "missing-group" };
    return { changed: true, guideChanged: true, value: target };
  }, { guideEdit: true });
}

export function assignGuideSectionGroup(session, sectionId, groupId) {
  const section = resolveSection(session.model.guide, sectionId);
  const group = session.model.guide.groups?.find(entry => entry.id === groupId);
  if (!section || !group) return unchanged(session, "missing-group");
  if (section.groupId === groupId) return unchanged(session, "unchanged-group");
  const name = group.label?.trim() || "Group";
  return commit(session, `Move “${sectionDisplayName(section)}” to “${name}”`, draft => {
    const moved = assignSectionGroup(draft.guide, sectionId, groupId);
    if (!moved.changed) return moved;
    return { changed: true, guideChanged: true, value: moved.section };
  }, { guideEdit: true });
}

// Confirmation and mutation ask the same kernel question, so the destination
// named before deletion is guaranteed to be the destination reported after it.
export function planGuideGroupDeletion(session, groupId) {
  return groupDeletionPlan(session?.model?.guide, groupId);
}

// Replacing the map is one undoable edit. Preserve Current and Range even if
// a formerly focused Section disappears or the file has moved its endpoints.
export function replaceGuide(session, guide) {
  return commit(session, "Replace Guide", draft => {
    const stillOwns = (id, extent) => {
      const section = resolveSection(guide, id);
      return section && sameAddress(section.start, extent.start) && sameAddress(section.end, extent.end);
    };
    if (draft.focus?.sectionId && !stillOwns(draft.focus.sectionId, draft.range)) {
      draft.focus = {
        kind: FOCUS_KIND.ACTIVE_SPAN,
        extent: { ...draft.range },
        returnRange: draft.focus.returnRange
      };
    }
    if (draft.activeSpan?.sectionId && !stillOwns(draft.activeSpan.sectionId, draft.activeSpan)) {
      delete draft.activeSpan.sectionId;
    }
    draft.guide = guide;
    return { changed: true, guideChanged: true };
  });
}

// A Group is an organizing choice, not an owner: deleting one rehomes its
// Sections in the actual heir named by the shared plan.
export function deleteGuideGroup(session, groupId) {
  const group = session.model.guide.groups?.find(entry => entry.id === groupId);
  const plan = planGuideGroupDeletion(session, groupId);
  if (!plan.allowed) {
    return unchanged(session, plan.reason, {
      ...plan,
      value: plan
    });
  }
  const name = group.label?.trim() || "Group";
  return commit(session, `Remove Group “${name}”`, draft => {
    const result = deleteGroup(draft.guide, groupId);
    if (!result.allowed) {
      return {
        changed: false,
        reason: result.reason,
        ...result,
        value: result
      };
    }
    return {
      changed: true,
      guideChanged: true,
      ...result,
      value: result
    };
  }, { guideEdit: true });
}

export function setGuideSectionWeighting(session, sectionId, weight) {
  const section = resolveSection(session.model.guide, sectionId);
  if (!section) return unchanged(session, "missing-section");
  if (!isSectionWeighting(weight)) {
    return unchanged(session, "invalid-section-weighting");
  }
  const nextWeight = normalizeSectionWeighting(weight);
  const label = `Set “${sectionDisplayName(section)}” to ${nextWeight}×`;
  return commit(session, label, draft => {
    const value = setSectionWeighting(draft.guide, sectionId, nextWeight);
    if (!value.changed) return value;
    return {
      changed: true,
      guideChanged: true,
      value: value.section
    };
  }, { guideEdit: true });
}

function finishGuideMovement(draft, value, movements, carry) {
  if (!validateGuide(draft.guide, draft.duration)) {
    return { changed: false, reason: "invalid-guide-geometry" };
  }
  // Carry follows a completed navigation. Its new Active Span records the
  // journey, even if the carried Pin stood exactly at the departure.
  if (carry) {
    if (rebaseFocusedGuideSection(draft).rangeChanged) {
      return { changed: false, reason: "focused-boundary" };
    }
    return { changed: true, guideChanged: true, value };
  }
  const activeSpan = rebaseActiveSpanBounds(draft, movements);
  const focus = rebaseFocusedGuideSection(draft);
  return {
    changed: true,
    guideChanged: true,
    value,
    rangeChanged: focus.rangeChanged,
    activeSpanChanged: activeSpan.changed,
    activeSpanCleared: activeSpan.cleared || focus.activeSpanCleared,
    ...(activeSpan.moved || focus.moved ? { place: draft.neighborhood.C } : {})
  };
}

export function moveGuidePin(session, pinId, address, options = {}) {
  const sourcePin = getPin(session.model.guide, pinId);
  if (!sourcePin) return unchanged(session, "missing-pin");
  const perform = draft => {
    const source = getPin(draft.guide, pinId)?.t;
    const value = movePin(draft.guide, pinId, address, draft.duration, {
      exact: options.exact,
      range: options.carry ? null : draft.range
    });
    if (!value.changed) return value;
    return finishGuideMovement(draft, value, [
      { pinId, source, destination: value.destination }
    ], options.carry);
  };
  return options.amend
    ? amend(session, perform, { guideEdit: true, projection: options.projection })
    : commit(session, options.label || "Move Pin", perform, { guideEdit: true });
}

export function moveGuideSection(session, sectionId, requestedDelta, options = {}) {
  const section = resolveSection(session.model.guide, sectionId);
  if (!section) return unchanged(session, "missing-section");
  const perform = draft => {
    const source = resolveSection(draft.guide, sectionId);
    const value = translateSection(
      draft.guide,
      sectionId,
      requestedDelta,
      draft.duration,
      { exact: options.exact, range: options.carry ? null : draft.range }
    );
    if (!value.changed) return value;
    return finishGuideMovement(draft, value, [
      { pinId: source.startPinId, source: source.start, destination: value.section.start },
      { pinId: source.endPinId, source: source.end, destination: value.section.end }
    ], options.carry);
  };
  return options.amend
    ? amend(session, perform, { guideEdit: true, projection: options.projection })
    : commit(
      session,
      options.label || `Move “${sectionDisplayName(section)}”`,
      perform,
      { guideEdit: true }
    );
}

// Navigation and Carry form one transition. A dry run amends only the
// proposed Session. Success keeps the navigation checkpoint, and a blocked
// edit leaves the ordinary move intact. Repeats use the opening projection
// and origin, even while the Guide changes the distribution of Weight.
export function carryRetainedThrough(result, originModel, selection, projection) {
  if (!selection || !result?.changed) return result;

  const { kind, id } = selection;
  const resolve = kind === "pin" ? getPin : resolveSection;
  const origin = resolve(originModel.guide, id);
  const source = resolve(result.session.model.guide, id);
  if (!origin || !source) return result;
  const delta = projection.displacement(originModel.neighborhood.C, result.session.model.neighborhood.C);
  const anchor = kind === "pin" ? origin.t : origin.start;
  const target = projection.sourceAtOffset(anchor, delta);
  const move = { amend: true, carry: true, projection };
  const carried = kind === "pin"
    ? moveGuidePin(result.session, id, target, move)
    : moveGuideSection(result.session, id, target - source.start, move);
  if (!carried.changed) {
    if (["unchanged-pin", "unchanged-section"].includes(carried.reason)
      && sameAddress(originModel.neighborhood.C, result.session.model.neighborhood.C)) return result;
    return { ...result, carry: { kind, source, reason: carried.reason } };
  }
  const destination = kind === "pin" ? carried.value.pin : carried.value.section;
  const actual = kind === "pin" ? destination.t : destination.start;
  const edge = delta < 0 ? 0 : projection.duration;
  const clamped = Math.abs(delta) > projection.timelineDistance(anchor, edge)
    || !sameAddress(actual, target);
  return {
    ...result,
    session: carried.session,
    guideChanged: true,
    carry: { kind, source, destination, clamped }
  };
}

export function unlinkGuideSectionEndpoint(session, sectionId, role) {
  const section = resolveSection(session.model.guide, sectionId);
  if (!section) return unchanged(session, "missing-section");
  return commit(session, `Unlink ${role === "start" ? "Start" : "End"} Pin`, draft => {
    const value = unlinkSectionEndpoint(draft.guide, sectionId, role);
    if (!value.changed) return value;
    const focus = rebaseFocusedGuideSection(draft);
    return {
      changed: true,
      guideChanged: true,
      value,
      rangeChanged: focus.rangeChanged,
      activeSpanCleared: focus.activeSpanCleared,
      ...(focus.moved ? { place: draft.neighborhood.C } : {})
    };
  }, { guideEdit: true });
}

export function linkGuidePins(session, sourcePinId, targetPinId, options = {}) {
  const perform = draft => {
    // Both Guide confirmation and armed release choose a Pin identity. Put
    // the endpoint exactly there and merge in the same disposable draft.
    const source = getPin(draft.guide, sourcePinId)?.t;
    const target = getPin(draft.guide, targetPinId);
    if (!target) return { changed: false, reason: "missing-target-pin" };
    const move = movePin(draft.guide, sourcePinId, target.t, draft.duration, {
      exact: true, range: draft.range
    });
    if (!move.changed && move.reason !== "unchanged-pin") return move;
    const value = linkPins(draft.guide, sourcePinId, targetPinId);
    if (!value.changed) return value;
    // The Section now refers to the surviving Pin. Its old bound is still
    // at source. A Section already using the target has no bound to move.
    return finishGuideMovement(draft, value, move.changed
      ? [{ pinId: target.id, source, destination: target.t }] : []);
  };
  return options.amend
    ? amend(session, perform, { guideEdit: true })
    : commit(session, options.label || "Link Pins", perform, { guideEdit: true });
}

export function deleteGuideSection(session, sectionId) {
  if (!resolveSection(session.model.guide, sectionId)) return unchanged(session, "missing-section");
  return commit(session, "Delete Section", draft => {
    const wasFocused = draft.focus?.sectionId === sectionId;
    const departure = draft.neighborhood.C;
    if (wasFocused) {
      const returnRange = clone(draft.focus.returnRange) || { start: 0, end: draft.duration };
      const current = clamp(departure, returnRange.start, returnRange.end);
      draft.range = returnRange;
      draft.neighborhood = createRoot(returnRange.start, current, returnRange.end);
      draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
      draft.focus = null;
      clearActiveSpanOutsideRange(draft);
    }
    const changed = deleteSection(draft.guide, sectionId);
    if (draft.activeSpan?.sectionId === sectionId) delete draft.activeSpan.sectionId;
    const moved = !sameAddress(draft.neighborhood.C, departure);
    return {
      changed,
      guideChanged: changed,
      ...(wasFocused ? { rangeChanged: true } : {}),
      ...(moved ? { place: draft.neighborhood.C } : {})
    };
  }, { guideEdit: true });
}

export function undo(session) {
  const history = session.history || [];
  const entry = history.at(-1);
  if (!entry) return unchanged(session, "empty-history");
  return {
    changed: true,
    label: entry.label,
    place: entry.model.neighborhood.C,
    guideChanged: entry.model.guide !== session.model.guide,
    session: {
      model: snapshotModel(entry.model),
      history: history.slice(0, -1),
      future: appendHistory(session.future, {
        label: entry.label,
        model: snapshotModel(session.model)
      })
    }
  };
}

export function redo(session) {
  const future = session.future || [];
  const entry = future.at(-1);
  if (!entry) return unchanged(session, "empty-future");
  return {
    changed: true,
    label: entry.label,
    place: entry.model.neighborhood.C,
    guideChanged: entry.model.guide !== session.model.guide,
    session: {
      model: snapshotModel(entry.model),
      history: appendHistory(session.history, {
        label: entry.label,
        model: snapshotModel(session.model)
      }),
      future: future.slice(0, -1)
    }
  };
}

/**
 * Dry-run one navigation transition through the exact semantic operator used
 * for commit. Presentation can therefore preview the resulting Current,
 * Current Neighborhood, and Active Span without maintaining a second rule set.
 */
export function previewTransition(session, action, options = {}) {
  const projected = { projection: options.projection };
  switch (action) {
    case "refineBackward":
      return refine(session, "backward", projected);
    case "refineForward":
      return refine(session, "forward", projected);
    case "localRefineBackward":
      return localRefine(session, "backward", projected);
    case "localRefineForward":
      return localRefine(session, "forward", projected);
    case "stepBackward":
    case "stepForward": {
      const direction = action === "stepBackward" ? "backward" : "forward";
      const sequence = options.pendingStep;
      if (!sequence?.started) {
        return step(session, direction, options.seconds, { ...projected, address: options.address });
      }
      const next = stepInSequence(session, direction, sequence, options);
      if (!next.changed) return next;
      // Settlement includes the proposed arrival in the visited envelope.
      // No point is appended to the live gesture by looking ahead.
      const settled = settleStepSequence(next.session, { ...sequence, lastDirection: direction });
      return { ...next, session: settled.session, activeSpan: settled.activeSpan };
    }
    case "pinBackward":
    case "pinForward": {
      const direction = action === "pinBackward" ? "backward" : "forward";
      return stepToPin(session, options.destination, direction, {
        ...projected,
        stepSeconds: options.seconds
      });
    }
    case "switchActiveEnd":
      return switchActiveEnd(session, projected);
    case "reopen":
      return reopen(session);
    case "release":
      return releaseActiveSpan(session);
    default:
      return unchanged(session, "unsupported-preview");
  }
}

export function previewRange(session, start, end, current) {
  const next = normalizedRange(session.model, start, end, current);
  if (!next) return unchanged(session, "invalid-range");
  const sameRange = sameAddress(next.start, session.model.range.start)
    && sameAddress(next.end, session.model.range.end);
  const sameCurrent = sameAddress(next.current, session.model.neighborhood.C);
  if (sameRange && sameCurrent && !session.model.focus) return unchanged(session, "unchanged-range");

  return amend(session, draft => {
    draft.range = { start: next.start, end: next.end };
    draft.focus = null;
    draft.neighborhood = createRoot(next.start, next.current, next.end);
    draft.neighborhoodBasis = NEIGHBORHOOD_BASIS.RANGE;
    draft.lastOperator = "range";
    const activeSpanCleared = clearActiveSpanOutsideRange(draft);
    return {
      changed: true,
      place: draft.neighborhood.C,
      rangeChanged: true,
      activeSpanCleared
    };
  });
}

export function checkpoint(session, label, returnModel) {
  return {
    changed: true,
    label,
    session: {
      model: session.model,
      history: appendHistory(session.history, {
        label,
        model: snapshotModel(returnModel)
      }),
      future: []
    }
  };
}

// A gesture that commits its first move and amends the rest cannot know what it
// was until it ends. Step names itself "Step Forward" on the first press, then
// the operator may reverse; only the settled sequence knows its net direction.
// Renaming the open transaction keeps one entry per gesture while letting that
// entry tell the truth about what it will restore.
export function relabelLastAction(session, label) {
  const history = session?.history || [];
  if (!history.length || !label) return session;
  const last = history[history.length - 1];
  if (last.label === label) return session;
  return {
    ...session,
    history: [...history.slice(0, -1), { ...last, label }]
  };
}

// Step commits on its first repeat so Current moves without latency, then
// amends that one transaction until the gesture settles. Net displacement can
// name an ordinary sequence, but it cannot prove a reversal: departure and
// arrival are identical there. The pending gesture therefore supplies only its
// transient visited envelope. Settlement turns that sparse evidence into the
// same positive contiguous Active Span every route understands, then
// discards it with the caller's pending object. No Path enters durable state.
// Ghost Traverse: move through the Traversal Trace while the semantic world stands still.
//
// Every other movement operator answers a question about source time or about
// the map. This one answers "where was I before this moment?", and the whole
// point is that it must disturb nothing to do it: the Pins, Sections, Weights,
// Groups and Focus established since then are exactly what makes returning
// worth doing. So this deliberately does not route through the ordinary Go,
// which may leave Focus or reopen Full Video.
//
// What it produces is an ordinary Active Span. The Address the reader was
// at when the gesture began is the fixed Anchor; the recalled Address is the
// active endpoint. Nothing downstream needs to know it came from the Traversal Trace --
// Switch End, Retain, Release and Focus all act on it as they would on any
// other Active Span -- which is why there is no second relation type.
export function ghostTraverse(session, destination, options = {}) {
  const perform = draft => {
    const anchor = Number(options.anchor);
    const target = Number(destination);
    if (!Number.isFinite(anchor) || !Number.isFinite(target)) {
      return { changed: false, reason: "invalid-ghost-address" };
    }
    // A recalled Address the active Range excludes belongs to a world this one
    // has narrowed away. Ghost preserves the environment, so it refuses rather
    // than clamping onto a different point.
    if (!contains(draft.range, target)) {
      return { changed: false, reason: "ghost-outside-range" };
    }
    if (Math.abs(target - draft.neighborhood.C) <= EPSILON) {
      return { changed: false, reason: "same-address" };
    }
    const metric = options.projection?.metric || projectionForModel(draft).metric;
    const backward = options.direction === "backward";
    const operator = backward ? "ghostBackward" : "ghostForward";
    draft.neighborhood = translateNeighborhood(
      clone(options.originNeighborhood) || draft.neighborhood,
      target,
      draft.range,
      metric
    );
    draft.neighborhoodBasis = options.originNeighborhoodBasis
      || draft.neighborhoodBasis
      || NEIGHBORHOOD_BASIS.RANGE;
    // Coming back to the Anchor is a legitimate destination: the reader went
    // out and returned. There is simply no extent to draw at that instant, so
    // the Active Span is cleared rather than the movement refused. Settlement then
    // decides whether the ground crossed on the way is worth retaining.
    if (Math.abs(target - anchor) <= EPSILON) {
      draft.activeSpan = null;
      draft.lastOperator = operator;
      return {
        changed: true,
        departure: anchor,
        destination: target,
        current: target,
        activeSpan: null,
        activeSpanCleared: true,
        place: target
      };
    }
    const activeEnd = target <= anchor ? "start" : "end";
    const extent = { start: Math.min(anchor, target), end: Math.max(anchor, target) };
    const currentFrame = currentEndpointFrame(draft);
    const startFrame = resolveActiveSpanEndpointFrame(
      activeEnd === "start" ? currentFrame : null,
      extent.start,
      extent.end,
      extent,
      draft.range,
      metric
    );
    const endFrame = resolveActiveSpanEndpointFrame(
      activeEnd === "end" ? currentFrame : null,
      extent.end,
      extent.start,
      extent,
      draft.range,
      metric
    );
    draft.activeSpan = createActiveSpan(anchor, target, operator, "ghost", {
      extent,
      activeEnd,
      startFrame,
      endFrame,
      departureNeighborhood: activeEnd === "start" ? endFrame : startFrame,
      arrivalNeighborhood: currentFrame
    });
    if (!draft.activeSpan) return { changed: false, reason: "invalid-ghost-active-span" };
    draft.lastOperator = operator;
    return {
      changed: true,
      departure: anchor,
      destination: target,
      current: target,
      activeSpan: clone(draft.activeSpan),
      place: target
    };
  };
  return options.amend
    ? amend(session, perform, { projection: options.projection })
    : commit(session, "Ghost Traverse", perform, { projection: options.projection });
}

// A Ghost gesture that wandered and came back still happened.
//
// The same principle Step Reversal already follows: the reader crossed a
// positive extent, and that extent is what they now have in view, even though
// their net displacement is nothing. The retained envelope is the source ground
// crossed -- it does not try to preserve the nonmonotonic traversal-trace path as
// geometry, because an Active Span describes an extent and not a route.
export function settleGhostSequence(session, gesture) {
  if (!gesture?.changed) return unchanged(session, "no-ghost-sequence");
  const arrival = Number(session?.model?.neighborhood?.C);
  const anchor = Number(gesture.anchor);
  if (!Number.isFinite(arrival) || !Number.isFinite(anchor)) {
    return unchanged(session, "invalid-ghost-sequence");
  }
  if (Math.abs(arrival - anchor) > EPSILON) {
    return unchanged(session, "ghost-displaced");
  }
  const visitedMinimum = Math.max(
    session.model.range.start,
    Math.min(anchor, Number.isFinite(Number(gesture.visitedMinimum))
      ? Number(gesture.visitedMinimum)
      : anchor)
  );
  const visitedMaximum = Math.min(
    session.model.range.end,
    Math.max(anchor, Number.isFinite(Number(gesture.visitedMaximum))
      ? Number(gesture.visitedMaximum)
      : anchor)
  );
  if (!(visitedMaximum - visitedMinimum > EPSILON)) {
    return unchanged(session, "ghost-round-trip");
  }
  // The last source-time movement supplies the viewpoint, exactly as the final
  // committed repeat does for a Step sequence.
  const activeEnd = gesture.lastSourceDirection === "backward" ? "start" : "end";
  const operator = gesture.lastSourceDirection === "backward"
    ? "ghostBackward"
    : "ghostForward";
  const activeSpanDeparture = activeEnd === "start" ? visitedMaximum : visitedMinimum;
  return amend(session, draft => {
    const extent = { start: visitedMinimum, end: visitedMaximum };
    const metric = gesture.projection?.metric || projectionForModel(draft).metric;
    const currentFrame = currentEndpointFrame(draft);
    const startFrame = resolveActiveSpanEndpointFrame(
      Math.abs(arrival - visitedMinimum) <= EPSILON ? currentFrame : null,
      visitedMinimum,
      visitedMaximum,
      extent,
      draft.range,
      metric
    );
    const endFrame = resolveActiveSpanEndpointFrame(
      Math.abs(arrival - visitedMaximum) <= EPSILON ? currentFrame : null,
      visitedMaximum,
      visitedMinimum,
      extent,
      draft.range,
      metric
    );
    draft.activeSpan = createActiveSpan(activeSpanDeparture, arrival, operator, "ghost", {
      extent,
      activeEnd,
      startFrame,
      endFrame,
      departureNeighborhood: activeEnd === "start" ? endFrame : startFrame,
      arrivalNeighborhood: currentFrame
    });
    if (!draft.activeSpan) return { changed: false, reason: "invalid-ghost-envelope" };
    draft.lastOperator = operator;
    return { changed: true, activeSpan: clone(draft.activeSpan) };
  }, { projection: gesture.projection });
}

export function settleStepSequence(session, pending) {
  if (!pending?.started) return unchanged(session, "no-step-sequence");

  const arrival = Number(session?.model?.neighborhood?.C);
  const departure = Number(pending.departure);
  if (!Number.isFinite(arrival) || !Number.isFinite(departure)) {
    return unchanged(session, "invalid-step-sequence");
  }

  const displacement = arrival - departure;
  const direction = Math.abs(displacement) <= EPSILON
    ? null
    : displacement > 0 ? "forward" : "backward";
  const label = direction === "forward"
    ? "Step Forward"
    : direction === "backward"
      ? "Step Backward"
      : "Step Reversal";
  const visitedMinimum = Math.max(
    session.model.range.start,
    Math.min(
      departure,
      arrival,
      Number.isFinite(Number(pending.visitedMinimum))
        ? Number(pending.visitedMinimum)
        : departure
    )
  );
  const visitedMaximum = Math.min(
    session.model.range.end,
    Math.max(
      departure,
      arrival,
      Number.isFinite(Number(pending.visitedMaximum))
        ? Number(pending.visitedMaximum)
        : departure
    )
  );

  let settledSession = session;
  let retainedEnvelope = false;
  if (
    direction === null
    && visitedMaximum - visitedMinimum > EPSILON
  ) {
    // The final committed repeat supplies the deterministic viewpoint. A
    // backward return leaves the lower side active; a forward return leaves the
    // upper side active. The opposite visited extreme is the retained endpoint
    // from which Switch End can reconstruct the complementary viewpoint.
    const activeEnd = pending.lastDirection === "backward" ? "start" : "end";
    const activeSpanDeparture = activeEnd === "start"
      ? visitedMaximum
      : visitedMinimum;
    const operator = pending.lastDirection === "backward"
      ? "stepBackward"
      : "stepForward";
    const amended = amend(session, draft => {
      const extent = { start: visitedMinimum, end: visitedMaximum };
      const metric = pending.projection?.metric || projectionForModel(draft).metric;
      const currentFrame = currentEndpointFrame(draft);
      const startFrame = resolveActiveSpanEndpointFrame(
        Math.abs(arrival - visitedMinimum) <= EPSILON ? currentFrame : null,
        visitedMinimum,
        visitedMaximum,
        extent,
        draft.range,
        metric
      );
      const endFrame = resolveActiveSpanEndpointFrame(
        Math.abs(arrival - visitedMaximum) <= EPSILON ? currentFrame : null,
        visitedMaximum,
        visitedMinimum,
        extent,
        draft.range,
        metric
      );
      draft.activeSpan = createActiveSpan(
        activeSpanDeparture,
        arrival,
        operator,
        "direct",
        {
          extent,
          activeEnd,
          startFrame,
          endFrame,
          departureNeighborhood: activeEnd === "start" ? endFrame : startFrame,
          arrivalNeighborhood: currentFrame
        }
      );
      if (!draft.activeSpan) {
        return { changed: false, reason: "invalid-step-envelope" };
      }
      draft.lastOperator = operator;
      return {
        changed: true,
        activeSpan: draft.activeSpan,
        retainedEnvelope: true
      };
    }, { projection: pending.projection });
    if (amended.changed) {
      settledSession = amended.session;
      retainedEnvelope = true;
    }
  }

  settledSession = relabelLastAction(settledSession, label);
  return {
    changed: settledSession !== session,
    session: settledSession,
    direction,
    label,
    retainedEnvelope,
    visitedMinimum,
    visitedMaximum,
    activeSpan: settledSession.model.activeSpan
  };
}
