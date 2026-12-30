// Application composition root. Semantic mutations pass through Session; player effects pass through adapters.
import {
  UNIT_KIND,
  createTraversalTrace,
  appendAtomicTraversal,
  appendSequenceTraversal,
  appendObservedPassages,
  beginGhostRead,
  moveGhostRead
} from "./traversal-trace.js";
import {
  appendRippleProspects,
  availableTraversalProspects,
  clearTraversalProspects,
  consumeTraversalProspect,
  createTraversalProspects
} from "./traversal-prospects.js";
import {
  EPSILON,
  clamp,
  contains,
  sameAddress,
  getTargets,
  refineBlockReason
} from "./range-geometry.js";
import {
  createGuide,
  getPin,
  sectionsForPin,
  sectionIsVisible,
  pinIsVisible,
  canLinkPins,
  resolveSection,
  selectedSectionForSpan,
  selectedPinExtent,
  orderedPins,
  previousPin,
  nextPin,
  normalizeGuide,
  migrateStructureV2,
  migrateSavedRegions,
  sanitizeGuide,
  validateGuideFile
} from "./guide.js";
import { copyKey, guideCopies, saveGuideSnapshot } from "./guide-storage.js";
import {
  MIN_RANGE_SECONDS,
  STEP_DISTANCE_MODE,
  focusOwnsRangeBoundaries,
  createSession,
  copy,
  snapshotModel,
  goTo,
  goToGuidePin as goToSessionGuidePin,
  goToGuideSection as goToSessionGuideSection,
  extendSpan,
  workFromExtent,
  setGuideGroupState,
  createGuideGroup,
  renameGuideGroup,
  planGuideGroupDeletion,
  deleteGuideGroup,
  replaceGuide,
  assignGuideSectionGroup,
  refine as refineSession,
  localRefine as localRefineSession,
  carryRetainedThrough,
  beginStepSequence,
  stepInSequence,
  stepToPin as stepToPinSession,
  setStepDistance as setSessionStepDistance,
  normalizeStepDistance,
  effectiveStepDistance,
  reopen as reopenSession,
  switchActiveEnd as switchSessionEndpoint,
  releaseActiveSpan as releaseSessionActiveSpan,
  setRange as setSessionRange,
  previewRange,
  checkpoint,
  ghostTraverse,
  settleGhostSequence,
  settleStepSequence,
  focusSection as focusSessionSection,
  focusActiveSpan as focusSessionActiveSpan,
  unfocus as unfocusSession,
  completePlayback,
  retainCurrentAsPin as pinSessionCurrent,
  retainActiveSpanAsSection as retainSessionActiveSpanAsSection,
  saveExtentAsSection,
  renameGuidePin,
  deleteGuidePin,
  renameGuideSection,
  deleteGuideSection,
  setGuideSectionWeighting,
  moveGuidePin,
  moveGuideSection,
  unlinkGuideSectionEndpoint,
  linkGuidePins,
  undo as undoSession,
  redo as redoSession
} from "./session.js";
import { projectionForModel } from "./timeline-projection.js";
import {
  TRANSPORT_KIND,
  OBSERVATION_POLICY,
  RATE_POLICY_KIND,
  idleTransport,
  isTransportActive,
  transportPanoramaRange,
  playbackPosition,
  observePlaybackPosition,
  deriveContextWindow,
  isProperRange,
  createContextTransport,
  createPlaybackTransport,
  fixedRatePolicy,
  texturedRatePolicy,
  resolveOfferedRate,
  resolvePlaybackRate,
  withPlaybackRequestedRate,
  withPlaybackActualRate,
  withDerivedPlaybackPolicy,
  retryPlaybackTransport,
  playbackAllowsPanorama,
  rebasePlaybackTransport,
  withTransportPhase
} from "./transport.js";
import {
  YOUTUBE_STATE,
  createYouTubePlayer,
  isYouTubeApiReady,
  parseYouTubeUrl
} from "./youtube.js";
import { createPanoramaController } from "./panorama.js";
import {
  DEFAULT_PANORAMA_CYCLE,
  normalizePanoramaCycle,
  sideRateStepFromResponse
} from "./panorama-geometry.js";
import {
  PANORAMA_FRAME_OWNER,
  PANORAMA_FRAME_ACTIVATION,
  createPanoramaFrameSequencer
} from "./panorama-frame.js";
import {
  DEFAULT_STEP_GESTURE_TIMING,
  beginPress,
  bindStepPress,
  createStepGestureController
} from "./step-gesture.js";
import { parseChapters, chapterTitle, chapterSpans } from "./chapters.js";
import { sectionDisplayName, formatClock, formatRate, parseAddress } from "./format.js";
import { carryText, createView, presentationModel, STEP_LIMIT_MESSAGE } from "./view.js";

const STORAGE_V9_PREFIX = "binary-youtube-reader:v9:";
// Where a stored Guide that could not be read is kept, so a save cannot be the
// thing that destroys it. Every failure receives a unique evidence record.
const STORAGE_UNREADABLE_PREFIX = "binary-youtube-reader:unreadable:";
const STORAGE_V8_PREFIX = "binary-youtube-reader:v8:";
const STORAGE_V7_PREFIX = "binary-youtube-reader:v7:";
const STORAGE_V6_PREFIX = "binary-youtube-reader:v6:";
const STORAGE_V5_PREFIX = "binary-youtube-reader:v5:";
const STORAGE_V4_PREFIX = "binary-youtube-reader:v4:";
const STORAGE_V3_PREFIX = "binary-youtube-reader:v3:";
const STORAGE_V2_PREFIX = "binary-youtube-reader:v2:";
const STORAGE_V1_PREFIX = "binary-youtube-reader:v1:";
const PREFERENCES_KEY = "binary-youtube-reader:preferences:v1";
const POLL_MS = 100;
const DRAG_FRAME_MS = 160;
const STEP_TAP_SETTLE_MS = DEFAULT_STEP_GESTURE_TIMING.tapSettleMs;
const STEP_PRESETS = [0.25, 0.5, 1, 2, 3, 5, 10, 15, 30, 60, 120, 300];
const STEP_FRACTIONS = [1 / 32, 1 / 16, 1 / 8];
const NATIVE_GO_SETTLE_MS = 220;
const TRANSPORT_START_GRACE_MS = 1600;
const METADATA_GRACE_MS = 4000;
const PROGRAMMATIC_PLACEMENT_GRACE_MS = 2000;
// YouTube describes a landing on the preceding keyframe, usually within
// about two seconds. This is an attribution bound, never a map tolerance.
const KEYFRAME_LEAD_SECONDS = 2;
const NATIVE_POSITION_TOLERANCE_SECONDS = 0.25;
const MAX_CONTEXT_DURATION = 300;
// Bounds for the stored Shift rate. They bound the wish, not the offer: what is
// actually played is always a rate the player reported.
const MIN_PLAYBACK_RATE = 0.25;
const MAX_PLAYBACK_RATE = 4;
const DEFAULT_PLAYBACK_RATE = 2;
const PIN_SNAP_DISTANCE_PX = 16;
const PIN_SNAP_ARM_MS = 450;
// Nudge is a configured source-time quantum. It is only ever called a frame
// step when the active media adapter supplies a verified frame duration.
//
// The quantum must stay strictly greater than the semantic equality tolerance
// the Session kernel uses, or a single Nudge would resolve to the Address it
// started from and move nothing. 1/24 s is the smallest frame-like increment
// that clears EPSILON.
const DEFAULT_NUDGE_DISTANCE = 1 / 24;
const MIN_NUDGE_DISTANCE = 0.041;
const MAX_NUDGE_DISTANCE = 10;
const NUDGE_WHEEL_THRESHOLD = 24;
const NUDGE_GESTURE_SETTLE_MS = 420;
const PRECISION_DRAG_GAIN = 0.2;

function normalizeNudgeDistance(value, fallback = DEFAULT_NUDGE_DISTANCE) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  // A configured quantum at or below EPSILON would silently disable Nudge.
  return clamp(numeric, MIN_NUDGE_DISTANCE, MAX_NUDGE_DISTANCE);
}

function legacyPanoramaCycle(value) {
  const legacy = value?.panoramaOffsets;
  const outer = Math.max(
    Number(legacy?.backward) || 0,
    Number(legacy?.forward) || 0
  ) || DEFAULT_PANORAMA_CYCLE.outer;
  return {
    inner: Math.max(MIN_NUDGE_DISTANCE, outer / 4),
    outer,
    rate: value?.panoramaResponse
      ? sideRateStepFromResponse(value.panoramaResponse)
      : DEFAULT_PANORAMA_CYCLE.rate
  };
}

function normalizeContextDuration(value, fallback = 5) {
  if (value === null || value === undefined || String(value).trim() === "") return fallback;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return clamp(numeric, 0.25, MAX_CONTEXT_DURATION);
}

// The rate Shift+Space plays Center at. Stored as a wish, not as a command: the
// player is the authority on what it can actually play, so the stored value is
// snapped to the nearest offered rate at the moment it is used. Nothing here
// hardcodes a ladder — a player that offers finer steps simply offers them.
function normalizePlaybackRate(value, fallback = DEFAULT_PLAYBACK_RATE) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return clamp(numeric, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE);
}

function offeredRates() {
  const rates = (state.availableRates || []).filter(rate => Number.isFinite(rate) && rate > 0);
  return rates.length ? [...rates].sort((a, b) => a - b) : [1];
}

function effectivePlaybackRate() {
  return resolveOfferedRate(state.playbackRate, offeredRates());
}

function savedPanoramaCycle(value) {
  if (value?.panoramaCycle) return value.panoramaCycle;
  if (value?.fieldBreath) return value.fieldBreath; // lexicon-allow: v8 preference back-compat
  if (value?.panoramaOffsets || value?.panoramaResponse) return legacyPanoramaCycle(value);
  return DEFAULT_PANORAMA_CYCLE;
}

function readPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || "null");
    const legacyStep = Number.isFinite(Number(value?.stepSeconds))
      ? Number(value.stepSeconds)
      : 10;
    // Older preferences used zero to disable observation. Keep a usable
    // Duration for deliberate Ripple even when navigation stays silent.
    const savedDuration = value?.contextDuration ?? value?.contextSeconds; // lexicon-allow: legacy preference back-compat
    return {
      automaticContext: typeof value?.automaticContext === "boolean"
        ? value.automaticContext
        : normalizeContextDuration(savedDuration, 0) > 0,
      contextDuration: normalizeContextDuration(savedDuration),
      stepDistance: normalizeStepDistance(value?.stepDistance ?? legacyStep),
      // One bounded cycling relation replaces the two independent side
      // Offsets. A legacy pair migrates once: its widest side becomes the outer
      // offset and its saved rates become the nearest symmetric cycling pair.
      panoramaCycle: normalizePanoramaCycle(savedPanoramaCycle(value)),
      // Canonical key first; the legacy seconds-named key remains read-only.
      nudgeDistance: normalizeNudgeDistance(
        value?.nudgeDistance
        ?? value?.nudgeSeconds // lexicon-allow: legacy preference back-compat
      ),
      playbackRate: normalizePlaybackRate(value?.playbackRate),
      texturedPlaybackEnabled: value?.texturedPlaybackEnabled === true || value?.dynamicPlaybackRate === true,
      panoramaEnabled: (value?.panoramaEnabled ?? value?.stepFieldEnabled ?? true) !== false, // lexicon-allow: v8 preference back-compat
      tailVisible: value?.tailVisible !== false,
      leadVisible: value?.leadVisible !== false
    };
  } catch {
    return {
      automaticContext: false,
      contextDuration: 5,
      stepDistance: normalizeStepDistance(10),
      panoramaCycle: { ...DEFAULT_PANORAMA_CYCLE },
      nudgeDistance: DEFAULT_NUDGE_DISTANCE,
      playbackRate: DEFAULT_PLAYBACK_RATE,
      texturedPlaybackEnabled: false,
      panoramaEnabled: true,
      tailVisible: true,
      leadVisible: true
    };
  }
}


const preferences = readPreferences();
const state = {
  session: createSession({ stepDistance: preferences.stepDistance }),
  playerReady: false,
  videoLoaded: false,
  metadataWait: null,
  videoId: null,
  guideRecovery: null,
  playerState: YOUTUBE_STATE.UNSTARTED,
  availableRates: [1],
  transport: idleTransport(),
  pendingStep: null,
  panoramaCycle: normalizePanoramaCycle(preferences.panoramaCycle),
  nudgeDistance: normalizeNudgeDistance(preferences.nudgeDistance),
  automaticContext: preferences.automaticContext,
  contextDuration: preferences.contextDuration,
  playbackRate: preferences.playbackRate,
  texturedPlaybackEnabled: preferences.texturedPlaybackEnabled,
  panoramaEnabled: preferences.panoramaEnabled,
  tailVisible: preferences.tailVisible,
  leadVisible: preferences.leadVisible,
  dragHandle: null,
  guideTab: "sections",
  // A Chapter can be drawn on the map. Only Retain gives it an identity.
  chapters: [],
  // Whether the offered Chapters are drawn on the map. A drawing only: it changes
  // what is visible and nothing about what any operator can reach.
  chaptersShownOnTimeline: false,
  railMode: "auto",
  initialRail: "guide",
  compactGuide: null,
  railReturnFocus: null,
  nativeGo: null,
  programmaticPlacement: null,
  guideDialog: null,
  // Timeline operand selection is spatial: only currently drawn retained
  // objects may occupy it. Guide Selection is independent so hidden structure can
  // remain inspectable and navigable without becoming a Timeline operand.
  timelineSelection: null,
  guideSelection: null,
  selectedPinIds: [],
  guideDrag: null,
  suppressDragClick: false,
  carryModifier: false,
  // One transient, source-scoped weight relaxation. It changes the effective
  // projection used by every spatial consumer without editing or persisting
  // Weight. A new source always clears it.
  weightRelaxation: null,
  // Each surface owns its own one-shot Shift layer. They may coexist and only
  // the owner whose latch supplied a modified action can consume its latch.
  shiftLayers: { matrix: false, guide: false },
  shiftKeyHeld: false,
  panorama: null,
  // Direct manipulation of Current on the Temporal Topography. It commits a
  // Step, not a Go and not a Pin move, and it owns the Panorama Frame while it runs.
  currentDrag: null,
  // True while a Step gesture is being held. Predictive chrome stands down for
  // the duration: a destination marker is an answer to "where would this go",
  // and while the gesture runs that question is being answered by the movement
  // itself, several times a second.
  stepGestureActive: false,
  // The exact Frame supplied by whichever direct manipulation is active.
  directFrame: null,
  // One wheel series or held-key repetition settles as one Undo transaction.
  nudgeGesture: null,
  // The fraction of one Nudge a gentle scroll has accumulated so far. Separate
  // from the gesture above because reaching a quantum and batching an Undo entry
  // are different jobs with different lifetimes.
  nudgeWheel: null,
  // The order in which this reader actually encountered source Addresses. It is
  // not history: history records what the world was, this records where the
  // reader was. Source-scoped and session-local.
  traversalTrace: createTraversalTrace(0),
  // Known future Addresses contributed by completed Ripple observations.
  // Transient, source-scoped, and deliberately outside Session/history/Trace.
  traversalProspects: createTraversalProspects(),
  // The loaded source identity exposed to presentation and prospect filtering.
  // This is lifecycle state, not semantic Session state.
  sourceGeneration: null,
  // Armed by holding G. Holding alone does nothing at all -- no Anchor, no
  // history, no interruption of playback -- because a tap must cost nothing.
  ghostKeyHeld: false,
  ghostGesture: null,
  ghostWheel: null
};

let player = null;
let apiScript = null;
let apiWaitTimer = null;
let panorama = null;
let pendingLoad = null;
let loadGeneration = 0;
let preparedGeneration = 0;
let rippleSequence = 0;
let pollTimer = null;
let framePending = false;
let stepGesture = null;
let centerPauseRequest = null;
let pendingPlayEvent = false;
let lastCenterSample = null;

function model() {
  return state.session.model;
}

function rangeBoundaryEditingLocked() {
  return focusOwnsRangeBoundaries(model());
}

function rejectFocusedRangeBoundaryEdit() {
  if (!rangeBoundaryEditingLocked()) return false;
  setStatus("Unfocus to adjust the Range boundaries.");
  return true;
}

function currentNeighborhood() {
  return model().neighborhood;
}

function activeRange() {
  return model().range;
}

function activePanoramaRange() {
  return transportPanoramaRange(state.transport, activeRange()) || activeRange();
}

function currentStepDistance() {
  const configured = normalizeStepDistance(
    model()?.stepDistance ?? preferences.stepDistance
  );
  if (!model()?.range) return configured;
  return effectiveStepDistance(configured, activeRange(), timelineProjection());
}

function configuredStepDistance() {
  return normalizeStepDistance(model()?.stepDistance ?? preferences.stepDistance);
}

function currentPanoramaCycle() {
  return normalizePanoramaCycle(state.panoramaCycle ?? preferences.panoramaCycle);
}

// Panorama Offsets remain physical observation settings that are independent from
// the semantic Step Distance. The outer offset is the Panorama's cycling bound.
function currentPanoramaOffsets() {
  const cycle = currentPanoramaCycle();
  return normalizeStepDistance({
    backward: cycle.outer,
    forward: cycle.outer,
    linked: true,
    mode: STEP_DISTANCE_MODE.FIXED
  });
}

function panoramaStepPreview(center, kind = "step") {
  const reach = currentStepDistance();
  const projection = timelineProjection();
  return {
    kind,
    start: projection.stepTarget(
      center,
      reach.backward,
      "backward",
      activeRange()
    ),
    center,
    end: projection.stepTarget(
      center,
      reach.forward,
      "forward",
      activeRange()
    ),
    backwardDistance: reach.backward,
    forwardDistance: reach.forward
  };
}

// Context takes priority over operator framing while enabled.
function operatorFrameRequest(presented) {
  const { neighborhood, range, activeSpan, lastOperator: operator } = presented;
  const center = neighborhood.C;
  const projection = timelineProjection();
  if ([
    "refineBackward",
    "refineForward",
    "localRefineBackward",
    "localRefineForward",
    "reopen"
  ].includes(operator)) {
    const targets = getTargets(neighborhood, projection.metric);
    return {
      kind: operator === "reopen" ? "reopen" : "refine",
      center,
      backward: targets.backward ?? center,
      forward: targets.forward ?? center,
      range
    };
  }
  if (operator === "section") {
    // A retained Section supplies its Start and End only while Current owns its
    // midpoint. Otherwise the Frame returns to the exact Step neighbourhood.
    const midpoint = activeSpan
      ? projection.timelineMidpoint(activeSpan.start, activeSpan.end)
      : NaN;
    if (sameAddress(center, midpoint)) {
      return {
        kind: "section",
        center,
        backward: activeSpan.start,
        forward: activeSpan.end,
        range
      };
    }
  }
  const step = panoramaStepPreview(center);
  return {
    kind: "step",
    center,
    backward: step.start,
    forward: step.end,
    backwardDistance: step.backwardDistance,
    forwardDistance: step.forwardDistance,
    activation: { kind: PANORAMA_FRAME_ACTIVATION.STEP_TO_ADDRESS },
    range
  };
}

function panoramaFrameRequest(center) {
  if (!state.videoLoaded || !currentNeighborhood() || !activeRange()) return null;
  // Direct manipulation temporarily supplies an exact Frame and has priority
  // over both Context and operator framing for the gesture's lifetime.
  if (state.directFrame) {
    return { ...state.directFrame, owner: PANORAMA_FRAME_OWNER.DIRECT, range: activeRange() };
  }
  const transport = state.transport;
  const contextRunning = transport.kind === TRANSPORT_KIND.CONTEXT;
  const presented = presentationModel(state);
  if (
    !contextRunning
    && (
      transport.kind !== TRANSPORT_KIND.IDLE
      || state.dragHandle
      || state.guideDrag?.moved
    )
  ) {
    // Transport owns the handoff. The decoder can still report PLAYING
    // while a completed Context is returning to Current.
    return null;
  }
  // Automatic Context keeps its boundaries before and after transport.
  // A deliberate Ripple borrows them only while it is observing.
  if (contextRunning || state.automaticContext) {
    const window = contextRunning
      ? { start: transport.start, end: transport.end }
      : deriveContextWindow(presented.neighborhood.C, presented.range, state.contextDuration);
    if (window) {
      return {
        owner: PANORAMA_FRAME_OWNER.CONTEXT,
        start: window.start,
        end: window.end,
        current: contextRunning ? transport.anchor : presented.neighborhood.C,
        cursor: contextRunning ? center.time : undefined,
        range: activeRange()
      };
    }
  }
  return operatorFrameRequest(presented);
}

// One sequencer owns stable Frame identity, so republishing the same state and
// Context transport inside a settled window create no new transition.
const panoramaFrames = createPanoramaFrameSequencer();

function panoramaOperatorPreview(center) {
  const request = panoramaFrameRequest(center);
  if (!request) {
    panoramaFrames.reset();
    return null;
  }
  const frame = panoramaFrames.resolve(request);
  if (!frame) return null;
  // Side Step distance is semantic Reach, not the clipped Frame geometry, so it
  // travels with the Frame rather than being re-derived from its addresses.
  return Number.isFinite(request.backwardDistance)
    ? {
      ...frame,
      backwardDistance: request.backwardDistance,
      forwardDistance: request.forwardDistance
    }
    : frame;
}

function reachFor(direction) {
  return currentStepDistance()[direction];
}

function guide() {
  return model().guide;
}

function retainedExists(selection) {
  if (!selection) return false;
  if (selection.kind === "pin") return Boolean(getPin(guide(), selection.id));
  if (selection.kind === "section") return Boolean(resolveSection(guide(), selection.id));
  return false;
}

function retainedIsOnTimeline(selection) {
  if (!selection) return false;
  const projection = timelineProjection();
  if (selection.kind === "pin") {
    const pin = getPin(guide(), selection.id);
    return Boolean(
      pin
      && pinIsVisible(guide(), pin)
      && contains(activeRange(), pin.t)
    );
  }
  if (selection.kind === "section") {
    const section = resolveSection(guide(), selection.id);
    if (!section || !sectionIsVisible(guide(), section)) return false;
    return projection.overlapsView(section);
  }
  return false;
}

function focusGuideRetained(selection) {
  state.guideSelection = selection ? { ...selection } : null;
}

function selectTimelineRetained(selection) {
  state.timelineSelection = selection ? { ...selection } : null;
  if (selection) focusGuideRetained(selection);
}

function currentSpan() {
  return model().activeSpan;
}

function reconcileSelections() {
  if (!retainedExists(state.guideSelection)) state.guideSelection = null;
  if (!retainedIsOnTimeline(state.timelineSelection)) state.timelineSelection = null;
  return syncActiveSpanPinSelection();
}

function syncActiveSpanPinSelection() {
  const before = state.selectedPinIds;
  const activeSpan = currentSpan();
  if (!activeSpan) {
    state.selectedPinIds = [];
    return Boolean(before.length);
  }
  const owner = activeSpan.sectionId ? { kind: "section", id: activeSpan.sectionId } : state.timelineSelection;
  const retainedSection = selectedSectionForSpan(guide(), owner, activeSpan);
  // Alignment is a geometric relation, and geometry may coincide without
  // identity collapsing. Every visible Pin standing at a boundary is indicated
  // as aligned; choosing one by array order named an identity the reader never
  // picked. An exact retained Section still supplies its own two endpoints,
  // because there the identities are known rather than inferred.
  const visible = retainedSection ? null : orderedPins(guide());
  const alignedAt = address => visible
    .filter(pin => contains(activeRange(), pin.t) && sameAddress(pin.t, address));
  const pins = retainedSection
    ? [retainedSection.startPin, retainedSection.endPin].filter(pin => pinIsVisible(guide(), pin))
    : [...alignedAt(activeSpan.start), ...alignedAt(activeSpan.end)];
  state.selectedPinIds = [...new Set(
    pins.filter(Boolean).map(pin => pin.id)
  )];
  return before.length !== state.selectedPinIds.length
    || before.some((id, index) => id !== state.selectedPinIds[index]);
}

// Session edits replace the Guide. Moving Current leaves it intact. Reuse one
// map for the player, controls and Timeline until a spatial input changes.
// A drag keeps its own captured projection as the draft changes beneath it.
let compiledMap = null;

function timelineProjection() {
  if (state.dragHandle) return state.dragHandle.projection;
  if (state.guideDrag?.moved) return state.guideDrag.projection;
  // Carry may move a weighted Section on each repeat. Keep the whole
  // gesture on its opening map, including adaptive Reach and presentation.
  if (state.pendingStep?.projection) return state.pendingStep.projection;
  const source = model();
  const viewport = source.focus ? source.range : null;
  if (
    !compiledMap
    || compiledMap.guide !== source.guide
    || compiledMap.duration !== source.duration
    || compiledMap.start !== viewport?.start
    || compiledMap.end !== viewport?.end
    || compiledMap.relaxation !== state.weightRelaxation
  ) {
    const projection = effectiveProjectionForModel(source);
    compiledMap = {
      projection,
      guide: source.guide,
      duration: source.duration,
      start: viewport?.start,
      end: viewport?.end,
      relaxation: state.weightRelaxation
    };
  }
  return compiledMap.projection;
}

function effectiveProjectionForModel(sourceModel) {
  return projectionForModel(sourceModel, {
    weightRelaxation: validWeightRelaxation()
  });
}

// A queued callback can outlive its source, even after the next cue was
// accepted. Reject a known foreign clock at the same point for every event
// and poll. Between readings, commands still have the last local Cursor.
function readCenter() {
  const sample = player?.read?.();
  const source = pendingLoad?.videoId ?? state.videoId;
  if (source && sample?.videoId && sample.videoId !== source) return null;
  if (state.videoLoaded) lastCenterSample = sample;
  return sample;
}

function playerSnapshot() {
  return readCenter() || lastCenterSample || {
    time: currentNeighborhood()?.C || 0,
    duration: model().duration || 0,
    videoId: null,
    rate: 1,
    state: state.playerState,
    availableRates: state.availableRates
  };
}

function safeCurrentTime() {
  const value = playerSnapshot().time;
  return Number.isFinite(value) ? value : currentNeighborhood()?.C || 0;
}

// Hold the new pass at its entry while the decoder still reports an old
// frame. The previous lap must not retune Textured Playback or the sides.
function observationSnapshot(center = playerSnapshot()) {
  return playbackPosition(state.transport, center.time) === null
    ? { ...center, time: state.transport.entry, state: YOUTUBE_STATE.BUFFERING }
    : center;
}

let mapPoint = null;
const view = createView({
  document,
  getState: () => state,
  getPlayerTime: safeCurrentTime,
  getProjection: timelineProjection,
  getWheelTarget: () => mapPoint && !pointerDrag() && !state.ghostKeyHeld
    ? timelineNudgeTarget(mapPoint) : undefined,
  minRangeSeconds: MIN_RANGE_SECONDS
});
const { elements, formatTime, formatRange, setStatus, timeFromPointer } = view;

// One definition, shared with the kernel's transaction labels, so the object an
// Undo names is the object the status named when it happened.
const sectionName = sectionDisplayName;

function storageKey(prefix = STORAGE_V9_PREFIX) {
  return `${prefix}${state.videoId}`;
}

// Sessions share immutable Guide snapshots. Keep only pending or failed saves
// across source switches. A settled, unchanged snapshot needs no write at all.
const guideDrafts = new Map();

function showGuideWarning(record, fileMessage = "") {
  const warning = elements["guide-save-warning"];
  warning.textContent = [record?.warning, fileMessage].filter(Boolean).join(" ");
  warning.hidden = !warning.textContent;
}

function persistGuide({ migrate = false } = {}) {
  const videoId = state.videoId;
  const record = state.guideRecovery;
  if (!videoId || !record) return false;
  const snapshot = guide();
  if (record.guide === snapshot && !migrate) return true;
  record.guide = snapshot;
  guideDrafts.set(videoId, record);
  if (record.safeToRewriteCurrent === false) {
    record.warning = "Saved data could not be preserved. Export this Guide from Files before closing this page.";
    showGuideWarning(record);
    setStatus(record.warning, true);
    return false;
  }
  return saveGuideSnapshot(record, error => {
    if (record.guide !== snapshot) return true;
    if (!error && guideDrafts.get(videoId) === record) guideDrafts.delete(videoId);
    record.warning = error || (record.copyKey
      ? "Another tab changed this Guide. Your edits are saved separately in Files."
      : "");
    if (record === state.guideRecovery) {
      showGuideWarning(record);
      if (record.warning) setStatus(record.warning, true);
      if (record.copyKey && !elements["guide-files"].hidden) renderGuideCopies();
    }
    return !record.warning;
  });
}

window.addEventListener("beforeunload", event => {
  // Reload can precede blur. Settle accepted Nudges and carried Steps
  // before checking for writes still waiting on a lock or a failed save.
  stopRepeatingMovement();
  if (!guideDrafts.size) return;
  event.preventDefault();
  event.returnValue = true;
});

function persistPreferences() {
  try {
    preferences.stepDistance = normalizeStepDistance(
      model()?.stepDistance ?? preferences.stepDistance,
      preferences.stepDistance
    );
    preferences.panoramaCycle = normalizePanoramaCycle(state.panoramaCycle);
    preferences.nudgeDistance = normalizeNudgeDistance(state.nudgeDistance);
    preferences.automaticContext = state.automaticContext;
    preferences.contextDuration = state.contextDuration;
    preferences.playbackRate = normalizePlaybackRate(state.playbackRate);
    preferences.texturedPlaybackEnabled = state.texturedPlaybackEnabled === true;
    preferences.panoramaEnabled = state.panoramaEnabled;
    preferences.tailVisible = state.tailVisible;
    preferences.leadVisible = state.leadVisible;

    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({
      automaticContext: preferences.automaticContext,
      contextDuration: preferences.contextDuration,
      stepDistance: preferences.stepDistance,
      panoramaCycle: preferences.panoramaCycle,
      nudgeDistance: preferences.nudgeDistance,
      playbackRate: preferences.playbackRate,
      texturedPlaybackEnabled: preferences.texturedPlaybackEnabled,
      panoramaEnabled: preferences.panoramaEnabled,
      tailVisible: preferences.tailVisible,
      leadVisible: preferences.leadVisible
    }));
  } catch (error) {
    console.warn("Could not save preferences:", error);
  }
}

function guideEntityCount(value) {
  return ["groups", "pins", "sections"].reduce(
    (total, key) => total + (Array.isArray(value?.[key]) ? value[key].length : 0),
    0
  );
}

function quarantineUnreadableGuides(records) {
  const evidence = records.filter(record => typeof record.stored === "string");
  if (!evidence.length) return false;
  try {
    const suffix = `${Date.now()}:${loadGeneration}:${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(
      `${storageKey(STORAGE_UNREADABLE_PREFIX)}:${suffix}`,
      JSON.stringify(evidence.map(record => ({
        sourcePrefix: record.prefix,
        stored: record.stored
      })))
    );
    return true;
  } catch (error) {
    console.warn("Could not set aside the unreadable Guide", error);
    return false;
  }
}

// A parseable but unrelated object must never become an empty Guide that
// masks a usable older record. Only known schemas may enter repair.
function recognizableGuide(raw, prefix) {
  if (!raw || (raw.videoId != null && raw.videoId !== state.videoId)) return false;
  if (raw.version != null && (!Number.isInteger(raw.version) || raw.version < 1 || raw.version > 10)) return false;
  if (prefix === STORAGE_V1_PREFIX) return Array.isArray(raw.regions);
  if (prefix === STORAGE_V2_PREFIX) return Array.isArray(raw.marks) && Array.isArray(raw.spans);
  const pins = raw.pins ?? raw.marks;
  return Array.isArray(pins) && Array.isArray(raw.sections)
    && (raw.version < 8 || raw.version == null || Array.isArray(raw.groups))
    && [pins, raw.sections].every(rows => rows.every(
      row => row?.videoId == null || row.videoId === state.videoId
    ));
}

function readStoredGuide(duration) {
  const empty = () => createGuide(state.videoId || null);
  const baseResult = {
    guide: empty(),
    key: storageKey(),
    revision: null,
    sourcePrefix: null,
    exact: false,
    sanitized: false,
    discardedCount: 0,
    unreadableHigherPriorityRecords: [],
    quarantineSucceeded: true,
    safeToRewriteCurrent: true
  };
  if (!state.videoId) return baseResult;
  const candidates = [
    // v9 names the visible Group once on the Guide; v8 flagged it on each
    // Group. normalizeGuide reads either, so an older Guide is migrated on
    // read and rewritten under the v9 key on the next save.
    [STORAGE_V9_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V8_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V7_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V6_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V5_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V4_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V3_PREFIX, raw => normalizeGuide(raw, state.videoId)],
    [STORAGE_V2_PREFIX, raw => migrateStructureV2(raw, state.videoId)],
    [STORAGE_V1_PREFIX, raw => migrateSavedRegions(raw, state.videoId)]
  ];

  const unreadable = [];
  for (const [prefix, convert] of candidates) {
    let stored;
    try {
      stored = localStorage.getItem(storageKey(prefix));
    } catch (error) {
      // Web Storage read failures are store-wide in practice. Continuing down
      // version keys only repeats the same failed operation and can never prove
      // that an older record is absent or valid.
      console.warn(`Could not read Guide storage at ${prefix}`, error);
      unreadable.push({ prefix, stored: null });
      break;
    }
    // `null` alone means no record. An empty string is still present evidence:
    // it is unreadable JSON and must pass through the same quarantine boundary
    // as every other damaged current-version value.
    if (stored === null) continue;
    if (prefix === STORAGE_V9_PREFIX) baseResult.revision = stored;
    try {
      const raw = JSON.parse(stored);
      if (!recognizableGuide(raw, prefix)) {
        unreadable.push({ prefix, stored });
        continue;
      }
      const valid = validateGuideFile(raw, state.videoId, duration);
      const recovered = valid ? raw : sanitizeGuide(convert(raw), state.videoId, duration);
      if (valid || validateGuideFile(recovered, state.videoId, duration)) {
        // Compare against the original. Normalization alone can drop a row.
        const discardedCount = Math.max(0, guideEntityCount(raw) - guideEntityCount(recovered));
        const sanitized = !valid && (raw.version === 10 || discardedCount > 0);
        const evidence = !valid && prefix === STORAGE_V9_PREFIX
          ? [...unreadable, { prefix, stored }] : unreadable;
        const quarantineSucceeded = !evidence.length || quarantineUnreadableGuides(evidence);
        return {
          ...baseResult,
          guide: recovered,
          sourcePrefix: prefix,
          exact: prefix === STORAGE_V9_PREFIX && valid,
          sanitized,
          discardedCount,
          unreadableHigherPriorityRecords: unreadable.map(record => ({
            sourcePrefix: record.prefix,
            readableEvidence: typeof record.stored === "string"
          })),
          quarantineSucceeded,
          safeToRewriteCurrent: quarantineSucceeded
        };
      }
      unreadable.push({ prefix, stored });
    } catch (error) {
      console.warn(`Could not read Guide from ${prefix}`, error);
      unreadable.push({ prefix, stored });
    }
  }
  const quarantineSucceeded = unreadable.length
    ? quarantineUnreadableGuides(unreadable)
    : true;
  return {
    ...baseResult,
    guide: empty(),
    unreadableHigherPriorityRecords: unreadable.map(record => ({
      sourcePrefix: record.prefix,
      readableEvidence: typeof record.stored === "string"
    })),
    quarantineSucceeded,
    safeToRewriteCurrent: unreadable.length === 0 || quarantineSucceeded
  };
}

function transportIs(kind) {
  return state.transport.kind === kind;
}

function pauseRequestOwns(transport) {
  const request = centerPauseRequest;
  if (!request || !transport) return false;
  if (request.transport === transport) return true;
  return Boolean(
    request.kind !== TRANSPORT_KIND.IDLE
    && request.kind === transport.kind
    && Number.isFinite(request.startedAt)
    && request.startedAt === transport.startedAt
  );
}

function clearNativeGo() {
  if (state.nativeGo?.timer) clearTimeout(state.nativeGo.timer);
  state.nativeGo = null;
}

function clearProgrammaticPlacement() {
  state.programmaticPlacement = null;
}

// A direct manipulation in progress owns where the player sits.
//
// Dragging Current, a Pin, a Section, or a Range handle places the player to
// preview the candidate frame. That placement is the application's own, never
// the reader reaching for YouTube's scrubber, so it must not be read back as a
// native seek. The only thing that said so was `programmaticPlacement`, a grace
// period measured in milliseconds from the last placement — so a drag that
// paused for longer than the grace stopped being recognised as a drag. Holding
// still for a moment let the poll schedule a Native Go and commit it underneath
// the gesture: Session Current moved, a traversal was retained, and the drag
// carried on measuring from an anchor that no longer meant anything. Releasing
// then drew an Active Span nobody had asked for.
//
// A gesture is a state, not a duration. Pointer drags last while the pointer is
// down; a Ghost scan lasts while its Candidate is provisional. Neither can be
// reinterpreted as a native seek however long the reader pauses to think.
function pointerDrag() {
  return state.dragHandle || state.guideDrag || state.currentDrag;
}

function directManipulationActive() {
  return Boolean(
    pointerDrag()
    || state.directFrame
    || state.ghostGesture
  );
}

function placePlayer(address, { playing = isTransportActive(state.transport) } = {}) {
  if (!player || !Number.isFinite(address)) return false;
  const bounded = clamp(address, 0, model().duration);
  state.programmaticPlacement = {
    address: bounded,
    expiresAt: Date.now() + PROGRAMMATIC_PLACEMENT_GRACE_MS
  };
  player.place(bounded, { playing });
  // Some adapters update their reported position synchronously. Acknowledging
  // that placement here prevents a subsequent genuine native scrub from being
  // hidden behind an already-completed programmatic-placement grace period.
  const observed = playerSnapshot().time;
  if (!playing && state.programmaticPlacement) state.programmaticPlacement.initialTime = observed;
  if (Number.isFinite(observed)) programmaticPlacementOwns(observed);
  return true;
}

function atPlacedKeyframe(position) {
  const frame = state.programmaticPlacement?.keyframe;
  return Number.isFinite(frame) && Math.abs(frame - position) <= EPSILON;
}

function programmaticPlacementOwns(position) {
  const pending = state.programmaticPlacement;
  if (!pending) return false;
  const lead = pending.address - position;
  if (Math.abs(lead) <= NATIVE_POSITION_TOLERANCE_SECONDS) {
    clearProgrammaticPlacement();
    return true;
  }
  // A paused decoder can stay on an earlier keyframe indefinitely. Waiting
  // there is not a second Go. A subsequent change still belongs to the reader.
  if (atPlacedKeyframe(position)) return true;
  const withinGrace = Date.now() <= pending.expiresAt;
  // After a stall the first reading near the destination can still be
  // its preceding keyframe. Attribute that landing once, even when late.
  const firstApproach = pending.keyframe === undefined
    && Math.abs(pending.address - pending.initialTime) > KEYFRAME_LEAD_SECONDS;
  if ((withinGrace || firstApproach) && !isTransportActive(state.transport)
    && lead > 0 && lead <= KEYFRAME_LEAD_SECONDS) {
    pending.keyframe = position;
    return true;
  }
  // A slow paused seek can still be showing the old picture after the
  // grace period. Only a changed clock is evidence of a native scrub.
  if (withinGrace || Math.abs(position - pending.initialTime) <= EPSILON) return true;
  clearProgrammaticPlacement();
  return false;
}

function commitNativeGo(candidate, immediate = false) {
  if (!candidate || state.nativeGo !== candidate) return;
  if (
    !state.videoLoaded
    || isTransportActive(state.transport)
    || directManipulationActive()
    || ![YOUTUBE_STATE.PAUSED, YOUTUBE_STATE.CUED].includes(state.playerState)
  ) {
    clearNativeGo();
    return;
  }

  clearNativeGo();
  const physical = safeCurrentTime();
  if (!immediate && Math.abs(physical - candidate.address) > NATIVE_POSITION_TOLERANCE_SECONDS) {
    scheduleNativeGo(physical);
    return;
  }
  acceptNativePosition(physical);
}

// A scrub is the same jump whether it settles while paused or is followed
// immediately by native Play. Never count its interior as watched material.
function acceptNativePosition(physical) {
  const destination = clamp(physical, activeRange().start, activeRange().end);
  if (Math.abs(destination - currentNeighborhood().C) <= EPSILON) {
    if (Math.abs(physical - destination) > EPSILON) placePlayer(destination);
    view.renderTransport();
    return;
  }

  if (state.pendingStep || state.nudgeGesture) settleBeforeAction({ transport: false });
  const result = goTo(state.session, destination, {
    operator: "nativeGo",
    label: "Native Go",
    projection: timelineProjection()
  });
  accept(result, {
    effect: false,
    status: Math.abs(destination - physical) > EPSILON
      ? `YouTube’s position was constrained to Range at ${formatTime(destination)}.`
      : `Current followed YouTube’s position to ${formatTime(destination)}.`
  });
  if (Math.abs(destination - physical) > EPSILON) placePlayer(destination);
}

function scheduleNativeGo(address) {
  if (!Number.isFinite(address)) return;
  const bounded = clamp(address, 0, model().duration);
  if (state.nativeGo && Math.abs(state.nativeGo.address - bounded) <= NATIVE_POSITION_TOLERANCE_SECONDS) return;
  clearNativeGo();
  const candidate = { address: bounded, timer: null };
  candidate.timer = window.setTimeout(() => commitNativeGo(candidate), NATIVE_GO_SETTLE_MS);
  state.nativeGo = candidate;
}

function locateAddress(address, {
  preservePanorama = false,
  resetPanorama = false,
  panoramaAligned = false,
  centerAligned = false
} = {}) {
  if (!player || !Number.isFinite(address)) return;
  clearNativeGo();
  if (!centerPauseRequest?.cancelOnPlaying) centerPauseRequest = null;
  state.transport = idleTransport();
  player.pause();
  player.setRate(1);
  if (!centerAligned) placePlayer(address);
  if (resetPanorama) {
    panorama?.resetAtCurrent?.();
  } else if (!panoramaAligned) {
    panorama?.translateToCurrent(address, { preserve: preservePanorama });
  }
}

// Focus, its inverse and Range edits change the map around Current. Keep
// an already decoded still only when the old and new Addresses and the
// paused source agree exactly. A cue or a pending seek is not a picture.
function locateAfterRangeChange(departure) {
  const address = currentNeighborhood().C;
  const still = departure === address && transportIs(TRANSPORT_KIND.IDLE)
    && !state.programmaticPlacement && !centerPauseRequest && readCenter();
  locateAddress(address, {
    resetPanorama: true,
    centerAligned: still?.state === YOUTUBE_STATE.PAUSED
      && still.videoId === state.videoId && still.time === address
  });
}

function insideContext(transport, time) {
  return time >= transport.start - EPSILON && time < transport.end;
}

function startContext(anchor, options = {}) {
  const transport = createContextTransport({
    anchor,
    range: activeRange(),
    seconds: state.contextDuration
  });

  if (transport.kind === TRANSPORT_KIND.IDLE || document.hidden) {
    locateAddress(options.ripple ? currentNeighborhood().C : anchor, { preservePanorama: true });
    return false;
  }

  // Ripple belongs to this exact window. Retargeting, including a Duration
  // change, replaces both in one operation. No identity can outlive Context.
  if (options.ripple) {
    transport.rippleObservation = {
      id: `ripple-${loadGeneration}-${++rippleSequence}`,
      generation: loadGeneration,
      observationAddress: transport.anchor,
      contextStart: transport.start,
      contextEnd: transport.end
    };
  }

  // A new Context owns the next PLAYING confirmation at its newly placed
  // address. Any cancellation claim from the transport it superseded is now
  // obsolete; retaining it would let rapid Step pause this replacement window.
  centerPauseRequest = null;
  state.transport = options.retarget && state.playerState === YOUTUBE_STATE.PLAYING
    ? withTransportPhase(transport, "playing")
    : transport;
  // Context playback belongs only to Center. Tail and Lead pause their stored
  // playback relation and temporarily preview the exact Context bounds.
  // Retargeting an active Context reuses that already-suspended Panorama.
  if (!options.retarget) panorama?.pause({ center: anchor, freeze: false });
  player.setRate(1);
  placePlayer(transport.start);
  const observed = safeCurrentTime();
  state.transport.enteredWindow = insideContext(transport, observed)
    && observed <= transport.start + NATIVE_POSITION_TOLERANCE_SECONDS;
  if (!options.retarget || state.playerState !== YOUTUBE_STATE.PLAYING) player.play();
  return true;
}

function rippleOwnsContext(transport = state.transport) {
  return transport.kind === TRANSPORT_KIND.CONTEXT
    && transport.rippleObservation?.generation === loadGeneration;
}

function beginRippleObservation(observationAddress) {
  if (
    !state.videoLoaded
    || !Number.isFinite(observationAddress)
    || !contains(activeRange(), observationAddress)
  ) return false;

  const window = deriveContextWindow(
    observationAddress,
    activeRange(),
    state.contextDuration
  );
  if (!window) {
    setStatus("Ripple needs a positive Context Duration.", true);
    view.render();
    return false;
  }

  if (document.hidden) {
    return false;
  }
  const retarget = rippleOwnsContext()
    && state.playerState === YOUTUBE_STATE.PLAYING;
  if (retarget) {
    // Settle every non-transport owner, but preserve the one running Context so
    // the next Ripple can retarget it without a stop/start seam.
    settleBeforeAction({ transport: false });
  } else {
    settleBeforeAction({ replacingContext: true });
  }

  if (!startContext(observationAddress, { retarget, ripple: true })) return false;
  setStatus(
    `Ripple observing ${formatTime(observationAddress)}. Current remains ${
      formatTime(currentNeighborhood().C)
    }.`
  );
  view.render();
  return true;
}

function applyPlayerEffect(result, options = {}) {
  if (!state.videoLoaded || !player) return;
  const observe = options.observe !== false;
  const destination = Number.isFinite(result?.place)
    ? result.place
    : result?.activeSpan?.arrival;
  if (!Number.isFinite(destination)) return;

  if (observe && state.automaticContext && result?.activeSpan) {
    if (!options.panoramaAligned) {
      panorama?.translateToCurrent(destination, { preserve: true });
    }
    startContext(destination);
    return;
  }
  locateAddress(destination, {
    preservePanorama: true,
    panoramaAligned: options.panoramaAligned === true,
    centerAligned: options.centerAligned === true
  });
}

// Every route that actually moves the reader writes one occurrence.
//
// The test is whether the reader now occupies a different Address, not whether
// the model changed: renaming a Section, changing a Weight or toggling a Group
// alters the world without moving anyone, and recording those would fill user
// time with positions nobody ever visited. Programmatic placement is excluded
// for the same reason -- the player being told where to sit is a consequence of
// a movement, never a movement of its own.
function recordTraversal(previousModel, options = {}) {
  if (options.recordTraversal === false) return false;
  const from = Number(previousModel?.neighborhood?.C);
  const to = Number(model()?.neighborhood?.C);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return false;
  const appended = appendAtomicTraversal(state.traversalTrace, {
    from,
    to,
    cause: options.cause || model()?.lastOperator || "move",
    createdAt: Date.now()
  });
  if (!appended.changed) return false;
  state.traversalTrace = appended.traversalTrace;
  return true;
}

// One gesture, many encounters. A held Step or a wheel of Nudges is one
// semantic decision and one Undo entry, but the reader met every intermediate
// Address in order -- including the ones they came back through. Collapsing
// that to its endpoints would erase the shape they remember.
function recordTraversalSequence(points, cause) {
  const appended = appendSequenceTraversal(state.traversalTrace, {
    points,
    cause,
    createdAt: Date.now()
  });
  if (!appended.changed) return false;
  state.traversalTrace = appended.traversalTrace;
  return true;
}

// Continuously observed source time. Any Address inside a watched span was
// genuinely seen, so Ghost may recall it; a jump's interior never was.
function recordTraversalSpans(spans, cause) {
  const appended = appendObservedPassages(state.traversalTrace, {
    spans,
    cause,
    createdAt: Date.now()
  });
  if (!appended.changed) return false;
  state.traversalTrace = appended.traversalTrace;
  return true;
}

function accept(result, options = {}) {
  if (!result?.changed) return false;
  const previousModel = model();
  state.session = result.session;
  recordTraversal(previousModel, options);
  const alignmentChanged = reconcileSelections();
  const guidePersisted = result.guideChanged ? persistGuide() : true;
  const rangeAligned = result.rangeChanged === true
    && options.effect !== false;
  if (rangeAligned) {
    panorama?.resetAtCurrent?.();
  }
  if (options.effect !== false) {
    applyPlayerEffect(result, {
      observe: options.observe,
      panoramaAligned: rangeAligned
    });
  }
  // Reopen and Release can change the Frame without moving Current.
  if (!rangeAligned && !result.guideChanged && !Number.isFinite(result.place)
    && previousModel.lastOperator !== model().lastOperator && transportIs(TRANSPORT_KIND.IDLE)) {
    panorama?.tick();
  }
  if (
    options.renderGuide
    || alignmentChanged
    || result.guideChanged
    || result.rangeChanged
    || previousModel.guide !== model().guide
  ) view.renderGuide();
  if (options.status && guidePersisted) setStatus(options.status);
  view.render();
  return true;
}

function retainedCarryStatus(result) {
  return result.carry ? ` ${carryText(result.carry, true)}.` : "";
}

// What the reader voluntarily watched in ordinary Playback, as directed spans.
//
// The span is built from the transport's own departure and cycles, not from the
// Active Span it happened to leave behind: an Interval describes an extent
// and a wrapped playback crosses its material repeatedly, so inferring one span
// from the final geometry would lose both the repetition and the direction.
//
// Automatic Context recognizes a Current already reached. Neither its window
// nor the programmatic return from Cursor to Current is another traversal.
function recordPlaybackSpans(transport, current) {
  if (transport?.kind !== TRANSPORT_KIND.PLAYBACK) return false;
  if (state.ghostGesture) return false;
  // A wrap rebases entry for the next lap. Only departure still identifies
  // the beginning of the first passage.
  const departure = Number(transport.departure);
  const end = Number(current);
  if (!Number.isFinite(departure) || !Number.isFinite(end)) return false;
  const range = activeRange();
  const cycles = Math.max(0, Number(transport.cycles) || 0);
  const spans = [];
  let index = 0;
  for (let lap = 0; lap <= cycles; lap++) {
    let from = lap === 0 ? departure : range.start;
    while (transport.jumps[index]?.lap === lap) {
      const jump = transport.jumps[index++];
      spans.push({ from, to: jump.from }, { kind: UNIT_KIND.JUMP, from: jump.from, to: jump.to });
      from = jump.to;
    }
    spans.push({ from, to: lap === cycles ? end : range.end });
  }
  return recordTraversalSpans(spans, "playback");
}

function restoreObservationCenter(address) {
  if (!Number.isFinite(address)) return;
  placePlayer(address);
  panorama?.translateToCurrent(address, { preserve: true });
}

function settleTransport(options = {}) {
  const active = state.transport;
  if (!isTransportActive(active)) return false;

  const restoreObservation = options.restoreObservation !== false;
  const issuePause = options.issuePause !== false;
  const handoffPanorama = options.handoffPanorama === true;
  const shouldRender = options.render !== false;
  // A pictured destination belongs to the Center that offered it. Even
  // the next clock read can close the gap under a near Lead.
  const observed = active.kind === TRANSPORT_KIND.PLAYBACK
    ? playbackPosition(active, options.center ?? safeCurrentTime())
    : null;
  const cancelPendingStart = issuePause && active.phase === "starting"
    && ![YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(state.playerState);
  if (cancelPendingStart) {
    centerPauseRequest = {
      transport: active,
      kind: active.kind,
      startedAt: active.startedAt,
      cancelOnPlaying: true
    };
  } else if (pauseRequestOwns(active)) {
    centerPauseRequest = null;
  }
  state.transport = idleTransport();

  if (issuePause) player.pause();

  if (active.kind === TRANSPORT_KIND.CONTEXT) {
    const ripple = rippleOwnsContext(active) ? active.rippleObservation : null;
    if (ripple && options.completeRipple === true) {
      const appended = appendRippleProspects(state.traversalProspects, {
        rippleId: ripple.id,
        generation: ripple.generation,
        start: ripple.contextStart,
        end: ripple.contextEnd
      });
      if (appended.changed) state.traversalProspects = appended.state;
    }
    const observationCenter = ripple
      ? currentNeighborhood()?.C
      : Number.isFinite(active.anchor)
      ? active.anchor
      : currentNeighborhood()?.C;
    if (restoreObservation && !handoffPanorama) restoreObservationCenter(observationCenter);
    if (shouldRender) view.render();
    if (ripple && options.completeRipple === true) {
      setStatus(
        `Ripple completed. Future endpoints are ${formatTime(ripple.contextStart)} and ${
          formatTime(ripple.contextEnd)
        }.`
      );
    }
    return true;
  }

  if (active.kind === TRANSPORT_KIND.PLAYBACK) {
    const current = clamp(observed ?? active.entry, activeRange().start, activeRange().end);
    // Voluntary watched source time enters the Trace. A wrapped Range crosses
    // its material more than once, and each crossing remains directed.
    observePlaybackPosition(active, current);
    recordPlaybackSpans(active, current);
    const result = completePlayback(state.session, {
      ...active,
      current,
      projection: timelineProjection()
    });
    if (result.changed) {
      state.session = result.session;
      syncActiveSpanPinSelection();
    }
    // Resolve the idle Frame from the arrival before parking either
    // side. A handoff establishes its own Panorama in the same gesture.
    if (!handoffPanorama) {
      if (observed === null) placePlayer(current);
      panorama?.pause({ center: current, freeze: true });
      if (result.changed) panorama?.translateToCurrent(current, { preserve: true });
    }
    if (result.changed) {
      persistPreferences();
      // A typed Address may just have taken over observation. Replacing its
      // field mid-input would dispatch a change and commit the draft.
      if (!document.activeElement?.dataset?.addressInput) view.renderGuide();
    }
    if (shouldRender) view.render();
    return true;
  }

  if (shouldRender) view.render();
  return true;
}

function settlePausedTransport(center) {
  const kind = state.transport.kind;
  if (!settleTransport({ issuePause: false, center })) return false;
  if (kind === TRANSPORT_KIND.PLAYBACK) setStatus("Playback paused.");
  else setStatus("Context stopped.");
  return true;
}

// A coalesced Step sequence commits one transaction whatever its net
// displacement. Undo is not withheld because this particular inverse happens to
// be cheap: it exists for the movements whose inverse is awkward, imprecise, or
// several operations long, and the rule that earns it has to be uniform. A
// sequence that returns to its origin still traversed a path and still leaves a
// Active Span behind it, so it is a state worth returning from.
function flushPendingStep(options = {}) {
  const pending = state.pendingStep;
  if (!pending) return { flushed: false, direction: null };
  clearTimeout(pending.timer);
  state.pendingStep = null;

  if (pending.started) {
    recordTraversalSequence(pending.traversalPoints, "step-sequence");
  }
  const direction = pending.direction ?? null;

  const guidePersisted = !pending.guideChanged || persistGuide();
  if (pending.started && reconcileSelections()) view.renderGuide();

  if (options.effect !== false) {
    applyPlayerEffect({
      place: currentNeighborhood().C,
      activeSpan: currentSpan()
    }, {
      observe: options.observe,
      panoramaAligned: true,
      centerAligned: true
    });
  }
  return {
    flushed: true,
    direction,
    guidePersisted,
    carry: pending.carry
  };
}

function completePendingStep(options = {}) {
  const outcome = flushPendingStep({
    observe: options.observe !== false,
    effect: options.effect !== false
  });
  if (!outcome.flushed) return outcome;
  if (outcome.guidePersisted !== false) setStepStatus(outcome);
  view.render();
  return outcome;
}

// A Step or Nudge is already visible and has taken effect. Stop at that
// position, including between taps, without starting Automatic Context.
function stopRepeatingMovement() {
  if (stepGesture.cancel({ observe: false })) return true;
  if (state.pendingStep) return completePendingStep({ observe: false }).flushed;
  if (!state.nudgeGesture) return false;
  settleNudgeGesture();
  return true;
}

function setStepStatus(outcome) {
  const activeSpan = currentSpan();
  const arrival = formatTime(currentNeighborhood().C);
  const movement = outcome.direction
    ? `Stepped ${outcome.direction === "backward" ? "Backward" : "Forward"} to ${arrival}`
    : `Step sequence returned to ${arrival}`;
  const extent = activeSpan ? formatRange(activeSpan) : `cleared at ${arrival}`;
  setStatus(`${movement}; Active Span ${extent}.${retainedCarryStatus(outcome)}`);
}

function deferPendingStepCompletion(options = {}) {
  if (!state.pendingStep) return false;
  clearTimeout(state.pendingStep.timer);
  state.pendingStep.waitForGestureEnd = false;
  state.pendingStep.timer = window.setTimeout(() => {
    completePendingStep({ observe: options.observe !== false });
  }, STEP_TAP_SETTLE_MS);
  return true;
}

function setStepGesturePresentation({ active, selection }) {
  const direction = active ? selection?.direction : null;
  state.stepGestureActive = Boolean(active);
  if (active) view.clearPreview();
  for (const [id, controlDirection] of [
    ["step-backward", "backward"],
    ["tail-player-surface", "backward"],
    ["step-forward", "forward"],
    ["lead-player-surface", "forward"]
  ]) {
    elements[id]?.classList?.toggle?.(
      "is-step-held",
      Boolean(active && direction === controlDirection)
    );
  }
}

// A click, a held press and its repeats all take the same selection.
// Pin traversal is discrete. Returning false prevents Step repeats.
function activateStep(selection, gesture) {
  if (selection.pinTraversal) {
    traverseToAdjacentPin(
      selection.direction,
      selection.carryRetained === true,
      selection.consumeShiftOwner || null
    );
    return false;
  }
  return performStep(selection.direction, selection.distance, {
    waitForGestureEnd: Boolean(gesture),
    repeated: gesture?.repeated,
    center: selection.center,
    address: selection.address,
    carryRetained: selection.carryRetained === true
  });
}

stepGesture = createStepGestureController({
  perform: activateStep,
  finish: detail => {
    if (detail.defer && (!detail.effect || detail.repeats === 0)) {
      deferPendingStepCompletion({ observe: detail.observe });
      return;
    }
    completePendingStep({
      observe: detail.observe,
      effect: detail.effect
    });
  },
  onActiveChange: setStepGesturePresentation
});

// Every deferred gesture settles here, before the next transaction begins.
//
// Step settled and Nudge did not, so a Nudge inside its 420 ms window could
// still be pending when the next operator committed -- and then checkpointed
// against an origin two transactions old. Undo stopped being monotonic: undoing
// the Nudge reverted the operator after it, and undoing that operator moved
// Current forward. A gesture that has changed the Session is a transaction that
// has not been written down yet; nothing else may commit in front of it.
function settleBeforeAction(options = {}) {
  if (state.nativeGo) commitNativeGo(state.nativeGo, true);
  // A held Ghost gesture is an uncommitted movement. Another operator acting on
  // top of it would act against an amended origin, so it settles first -- except
  // when the caller is Ghost itself, capturing its own Anchor.
  if (options.ghost !== false) settleGhostGesture();
  stepGesture?.cancel({ finalize: false });
  settleNudgeGesture();
  if (!options.preservePreview) {
    view.closePinClusterMenu();
    view.clearPreview();
  }
  const replacingContext = options.replacingContext === true;
  const handoffTransport = options.handoffTransport === true;
  // A following command supersedes the pending Step's automatic Context. The
  // coalesced semantic Step is retained, but no transient observation is started
  // only to be cancelled by the next command.
  flushPendingStep({ effect: false });
  if (
    transportIs(TRANSPORT_KIND.CONTEXT)
    && (replacingContext || handoffTransport)
  ) {
    settleTransport({
      restoreObservation: false,
      issuePause: !handoffTransport,
      handoffPanorama: handoffTransport
    });
  } else if (options.transport !== false) {
    settleTransport({
      center: options.center,
      issuePause: !handoffTransport,
      handoffPanorama: handoffTransport
    });
  }
}

// A second movement takes over a Context without seeking back to its
// anchor on the way through. If the command has no destination, that return
// is still owed. Otherwise the next idle poll reads the abandoned Cursor
// as a native seek, even for a Ripple many minutes away from Current.
function prepareMovement(center) {
  const interrupted = transportIs(TRANSPORT_KIND.CONTEXT);
  settleBeforeAction({ replacingContext: true, center });
  return function stay() {
    if (interrupted) restoreObservationCenter(currentNeighborhood().C);
    return false;
  };
}

function moveToAddress(destination, options = {}) {
  if (!state.videoLoaded || !Number.isFinite(destination)) return false;
  closeCompactGuideAfterSelection();
  const stay = prepareMovement();
  const carry = options.carryRetained === true || state.carryModifier;
  const originModel = model();
  const departure = currentNeighborhood().C;
  const operationProjection = options.projection || timelineProjection();
  let result = typeof options.transaction === "function"
    ? options.transaction(state.session, destination, operationProjection)
    : goTo(state.session, destination, {
      ...options,
      projection: operationProjection
    });
  if (!result.changed) {
    stay();
    setStatus(options.unchangedStatus || `Already at ${formatTime(departure)}.`);
    // Guide Selection is not Current and is not Timeline operand selection. A
    // Guide navigation whose Address is already Current still needs its Guide
    // render so the requested retained row remains inspectable.
    if (reconcileSelections() || options.renderGuide === true) view.renderGuide();
    view.render();
    return false;
  }
  result = carryRetainedThrough(
    result,
    originModel,
    carry ? state.timelineSelection : null,
    operationProjection
  );
  const resolvedDestination = result.destination;
  const baseStatus = options.status
    ? options.status(resolvedDestination, result)
    : `Moved to ${formatTime(resolvedDestination)}.`;
  const scopePrefix = result.leftFocus && result.openedFullVideo
    ? "Left the focused Section and opened Full Video. "
    : result.leftFocus
      ? "Left the focused Section. "
      : result.openedFullVideo
        ? "Opened Full Video. "
        : "";
  return accept(result, {
    renderGuide: result.rangeChanged || options.renderGuide === true,
    status: `${scopePrefix}${baseStatus}${retainedCarryStatus(result)}`
  });
}

function refine(direction, options = {}) {
  if (!state.videoLoaded) return;
  const stay = prepareMovement();
  const carry = options.carryRetained === true || state.carryModifier;
  const originModel = model();
  const local = options.local === true;
  const projection = timelineProjection();
  let result = local
    ? localRefineSession(state.session, direction, { projection })
    : refineSession(state.session, direction, { projection });
  if (!result.changed) {
    const reason = refineBlockReason(
      currentNeighborhood(),
      activeRange(),
      direction,
      timelineProjection().metric
    );
    const label = direction === "backward" ? "Backward" : "Forward";
    setStatus(
      reason === "refinement-limit"
        ? `Cannot Refine ${label}: this side has reached the refinement limit. Reopen or Step to restore scale.`
        : `Cannot Refine ${label}: Current is at the Range ${direction === "backward" ? "start" : "end"}.`
    );
    return stay();
  }
  result = carryRetainedThrough(result, originModel, carry ? state.timelineSelection : null, projection);
  const activeSpanDescription = result.activeSpan
    ? formatRange(result.activeSpan)
    : `cleared at ${formatTime(result.destination)}`;
  accept(result, {
    status: local
      ? `Local Refine ${direction === "backward" ? "Backward" : "Forward"} to ${formatTime(result.destination)}; drew a new Current-to-midpoint Active Span ${activeSpanDescription}.${retainedCarryStatus(result)}`
      : result.refineRelation === "full"
        ? `Refined ${direction === "backward" ? "Backward" : "Forward"} to ${formatTime(result.destination)}; recorded the full movement as ${activeSpanDescription}.${retainedCarryStatus(result)}`
        : `Refined ${direction === "backward" ? "Backward" : "Forward"} to ${formatTime(result.destination)}; retained Active Span ${activeSpanDescription}.${retainedCarryStatus(result)}`
  });
}

function reopenFully() {
  if (!state.videoLoaded) return;
  settleBeforeAction();
  const result = reopenSession(state.session);
  if (!result.changed) {
    setStatus("Neighborhood is already open to the full Range.");
    return;
  }
  accept(result, {
    status: `Reopened the Neighborhood to Range while keeping Current at ${formatTime(result.session.model.neighborhood.C)}.`
  });
}

function switchActiveEnd(options = {}) {
  if (!state.videoLoaded) return;
  const stay = prepareMovement();
  const carry = options.carryRetained === true || state.carryModifier;
  const originModel = model();
  const activeSpan = currentSpan();
  const projection = timelineProjection();
  let result = switchSessionEndpoint(state.session, { projection });
  if (!result.changed) {
    setStatus("There is no Active End to switch.");
    return stay();
  }
  result = carryRetainedThrough(result, originModel, carry ? state.timelineSelection : null, projection);
  accept(result, {
    status: `Switched to ${formatTime(result.session.model.neighborhood.C)}; Active Span remains ${formatRange(activeSpan)} in its restored refinement frame.${retainedCarryStatus(result)}`
  });
}

function releaseActiveSpan() {
  if (!state.videoLoaded) return false;
  settleBeforeAction();
  const hadTimelineOperand = Boolean(state.timelineSelection);
  const result = releaseSessionActiveSpan(state.session);
  if (!result.changed) {
    if (hadTimelineOperand) {
      state.timelineSelection = null;
      state.selectedPinIds = [];
      view.renderGuide();
      view.render();
      setStatus("Released the Timeline Selection; Current and Guide Selection are unchanged.");
      return true;
    }
    setStatus("There is no Active Span to release.");
    return false;
  }
  // Releasing the Active Span releases the retained operand with it.
  // Nothing else cleared it, so "nothing is selected" was reachable only on a
  // fresh load -- which made every scoped operator permanently scoped to
  // whatever you last touched.
  state.timelineSelection = null;
  state.selectedPinIds = [];
  return accept(result, {
    effect: false,
    status: `Released the Active Span; Current remains ${formatTime(currentNeighborhood().C)}.`
  });
}

function resolvedWeightRelaxationScope() {
  const selected = state.timelineSelection;
  return selected?.kind === "section" && resolveSection(guide(), selected.id)
    ? { kind: "section", sectionId: selected.id }
    : { kind: "all" };
}

function sameWeightRelaxation(first, second) {
  return first?.kind === second?.kind
    && (
      first?.kind !== "section"
      || first.sectionId === second.sectionId
    );
}

function validWeightRelaxation() {
  const relaxation = state.weightRelaxation;
  if (
    relaxation?.kind === "section"
    && !resolveSection(guide(), relaxation.sectionId)
  ) {
    state.weightRelaxation = null;
    return null;
  }
  return relaxation?.kind === "all" || relaxation?.kind === "section"
    ? relaxation
    : null;
}

function toggleWeightRelaxation() {
  if (!state.videoLoaded) return false;
  if (directManipulationActive()) {
    setStatus("Finish or cancel the active Timeline manipulation before relaxing Weights.");
    return false;
  }
  // Pending spatial gestures must become exact before their projection changes.
  // Playback deliberately continues; a Textured Shift transaction atomically
  // reads the new Effective Weight immediately.
  // The same hovered or focused operand can now be read on both maps.
  settleBeforeAction({ transport: false, preservePreview: true });
  const scope = resolvedWeightRelaxationScope();
  const restoring = sameWeightRelaxation(validWeightRelaxation(), scope);
  state.weightRelaxation = restoring ? null : scope;
  applyActiveShiftPlaybackPolicy({ reason: "weight-relaxation" });
  view.renderGuide();
  view.render();
  const section = scope.kind === "section"
    ? resolveSection(guide(), scope.sectionId)
    : null;
  setStatus(restoring
    ? (section
      ? `Restored Weights for ${sectionName(section)}.`
      : "Restored all Weights.")
    : (section
      ? `Relaxed Weights for ${sectionName(section)}.`
      : "Relaxed all Weights."));
  return true;
}



function focusOrUnfocus() {
  if (!state.videoLoaded) return false;
  if (model().focus) return unfocus();
  settleBeforeAction();
  const selected = selectedSectionForSpan(guide(), state.timelineSelection, currentSpan());
  return selected ? applySectionFocus(selected.id) : applyActiveSpanFocus();
}

function traverseHistory(transform, emptyMessage, completedVerb, cause) {
  const stay = prepareMovement();
  const previousModel = model();
  const departure = currentNeighborhood().C;
  const result = transform(state.session);
  if (!result.changed) {
    setStatus(emptyMessage);
    return stay();
  }
  state.session = result.session;
  // Semantic history and the Traversal Trace are different orders, and traversing one
  // moves through the other. An Undo that puts the reader somewhere else is a
  // route they took: they now occupy that Address, and the moment they came
  // from is the one they were just in. Leaving it unwritten made Ghost answer
  // "what led here" with whatever led here the first time, which is the past
  // rather than what just happened. Undoing a rename or a Weight moves nobody
  // and still writes nothing -- the test is the Address, as it is everywhere
  // else.
  recordTraversal(previousModel, { cause });
  reconcileSelections();
  persistPreferences();
  const guidePersisted = result.guideChanged ? persistGuide() : true;
  const destination = currentNeighborhood().C;
  const currentMoved = !sameAddress(destination, departure);
  const rangeChanged = !sameAddress(previousModel.range.start, activeRange().start)
    || !sameAddress(previousModel.range.end, activeRange().end);
  if (currentMoved && state.automaticContext) {
    if (rangeChanged) panorama?.resetAtCurrent?.();
    else panorama?.translateToCurrent(destination, { preserve: true });
    startContext(destination);
  } else if (rangeChanged) {
    locateAfterRangeChange(departure);
  } else if (currentMoved) {
    locateAddress(destination, { preservePanorama: true });
  } else {
    stay();
    if (!result.guideChanged) panorama?.tick();
  }
  view.renderGuide();
  if (guidePersisted) setStatus(`${completedVerb} ${result.label}.`);
  view.render();
  return true;
}

function undoLastAction() {
  return traverseHistory(
    undoSession,
    "There is no preceding state to Undo.",
    "Undid",
    "undo"
  );
}

function redoLastAction() {
  return traverseHistory(
    redoSession,
    "There is no subsequent state to Redo.",
    "Redid",
    "redo"
  );
}

// Project the consequence of stopping after each accepted move. A reversal
// already owns a switchable, retainable passage before the next tap arrives.
// The next repeat still works from the original frame and anchor.
function advanceStepSequence(session, gesture, direction) {
  const current = session.model.neighborhood.C;
  gesture.started = true;
  gesture.lastDirection = direction;
  gesture.traversalPoints.push(current);
  gesture.visitedMinimum = Math.min(gesture.visitedMinimum, current);
  gesture.visitedMaximum = Math.max(gesture.visitedMaximum, current);
  const settled = settleStepSequence(session, gesture);
  gesture.direction = settled.direction;
  if (gesture.target) {
    // Nudge defers its checkpoint. Keep the previous history untouched.
    gesture.label = settled.retainedEnvelope ? settled.label : "Nudge Current";
    return { ...session, model: settled.session.model };
  }
  return settled.session;
}

function performStep(direction, distance = reachFor(direction), options = {}) {
  if (!state.videoLoaded) return false;
  const carry = Boolean(state.timelineSelection && (options.carryRetained || state.carryModifier));
  // Rapid taps coalesce only while they mean the same operation. A held
  // press keeps its initial modifier even when the operator releases Alt.
  if (state.pendingStep && !options.repeated && state.pendingStep.carryRetained !== carry) {
    flushPendingStep({ effect: false });
  }
  const stay = state.pendingStep ? () => false : prepareMovement(options.center);
  if (options.address === undefined && !(Number.isFinite(distance) && distance > 0)) return stay();
  if (!state.pendingStep) {
    const originModel = model();
    state.pendingStep = {
      ...beginStepSequence(originModel, timelineProjection()),
      timer: null,
      waitForGestureEnd: options.waitForGestureEnd === true,
      carryRetained: carry,
      carrySelection: carry ? state.timelineSelection : null,
      guideChanged: false
    };
  } else {
    state.pendingStep.waitForGestureEnd ||= options.waitForGestureEnd === true;
  }

  const previousModel = model();
  const result = stepInSequence(state.session, direction, state.pendingStep, {
    seconds: distance, address: options.address
  });
  if (!result.changed) {
    if (!state.pendingStep.started) state.pendingStep = null;
    setStatus(result.reason === "step-limit" ? STEP_LIMIT_MESSAGE
      : `Step ${direction === "backward" ? "Backward" : "Forward"} is at the Range boundary.`);
    return stay();
  }
  const carried = carryRetainedThrough(
    result,
    state.pendingStep.originModel,
    state.pendingStep.carrySelection,
    state.pendingStep.projection
  );
  state.pendingStep.guideChanged ||= carried.guideChanged === true;
  state.pendingStep.carry = carried.carry;
  state.session = advanceStepSequence(carried.session, state.pendingStep, direction);
  const alignmentChanged = reconcileSelections();
  if (alignmentChanged || previousModel.guide !== model().guide || carried.rangeChanged) view.renderGuide();
  // A pending Step delays only automatic Context and history settlement. Its
  // semantic Current and all three physical panes move immediately, so a held
  // or rapidly tapped sequence remains a visible traversal rather than a marker
  // moving over a stale Center frame.
  placePlayer(currentNeighborhood().C);
  if (carried.rangeChanged) panorama?.resetAtCurrent?.();
  else panorama?.translateToCurrent(currentNeighborhood().C, { preserve: true });

  clearTimeout(state.pendingStep.timer);
  state.pendingStep.timer = null;
  if (!state.pendingStep.waitForGestureEnd) {
    state.pendingStep.timer = window.setTimeout(() => {
      completePendingStep({ observe: true });
    }, STEP_TAP_SETTLE_MS);
  }
  view.render();
  setStepStatus(state.pendingStep);
  return true;
}

function startNativePlaybackSession(snapshot) {
  if (!state.videoLoaded || transportIs(TRANSPORT_KIND.PLAYBACK)) return;
  if (pointerDrag() || state.directFrame) {
    player.pause();
    return;
  }
  clearNativeGo();
  settleBeforeAction({ transport: false });
  const physical = snapshot.time;
  const atKeyframe = atPlacedKeyframe(physical);
  clearProgrammaticPlacement();
  if (!atKeyframe && Math.abs(physical - currentNeighborhood().C) > NATIVE_POSITION_TOLERANCE_SECONDS) {
    acceptNativePosition(physical);
  }
  const current = currentNeighborhood().C;
  state.transport = createPlaybackTransport({
    departure: current,
    parentNeighborhood: copy(currentNeighborhood()),
    parentNeighborhoodBasis: model().neighborhoodBasis,
    returnModel: snapshotModel(model()),
    label: "Playback",
    operator: "playback",
    observationPolicy: OBSERVATION_POLICY.PANORAMA,
    ratePolicy: fixedRatePolicy(snapshot.rate),
    offeredRates: offeredRates(),
    actualRate: snapshot.rate
  });
  state.transport.enteredPath = !atKeyframe;
  observePlaybackPosition(state.transport, current);
  state.transport = withTransportPhase(state.transport, "playing");
  if (playbackAllowsPanorama(state.transport, { offeredRates: offeredRates() })) {
    panorama?.resumeAt?.({ center: current, reason: "native-playback" });
  } else {
    panorama?.pause({ center: current, freeze: false });
  }
  setStatus(`Playing through Range ${formatRange(activeRange())}.`);
  view.render();
}

function startPanoramaPlaybackFromGesture(options = {}) {
  if (!state.videoLoaded) return false;
  settleBeforeAction({ handoffTransport: true });
  clearNativeGo();
  clearProgrammaticPlacement();
  centerPauseRequest = null;
  const destination = currentNeighborhood().C;
  if (Math.abs(safeCurrentTime() - destination) > NATIVE_POSITION_TOLERANCE_SECONDS) {
    placePlayer(destination, { playing: true });
  }
  const shifted = options.shifted === true;
  const textured = shifted && state.texturedPlaybackEnabled === true;
  const ratePolicy = textured
    ? texturedRatePolicy()
    : fixedRatePolicy(shifted ? state.playbackRate : 1);
  const snapshot = playerSnapshot();
  state.transport = createPlaybackTransport({
    departure: destination,
    parentNeighborhood: copy(currentNeighborhood()),
    parentNeighborhoodBasis: model().neighborhoodBasis,
    returnModel: snapshotModel(model()),
    label: textured
      ? "Textured Playback"
      : shifted
        ? `Playback ${formatRate(resolveOfferedRate(state.playbackRate, offeredRates()))}`
        : "Playback",
    operator: "playback",
    // Textured Playback is a Panorama observation. The sides sit one rate rung
    // either side of Center, so they hold their relation at any Center the
    // ladder can surround -- which is the whole point of reading Weight as one
    // step per octave rather than as an inverse. Declaring Center-only here
    // suspended the Panorama before the triplet was ever consulted, so choosing to
    // Textured Playback still meant choosing to lose the Panorama.
    //
    // A fixed Shift rate stays Center-only: it is a deliberate request for one
    // speed, not a reading of the map, and it can name a rate at either end of
    // the ladder where no triplet exists.
    observationPolicy: shifted && !textured
      ? OBSERVATION_POLICY.CENTER_ONLY
      : OBSERVATION_POLICY.PANORAMA,
    ratePolicy,
    offeredRates: offeredRates(),
    weight: timelineProjection().effectiveWeightAtSource(destination),
    actualRate: snapshot.rate,
    shiftPlayback: shifted
  });
  // Tail and Lead hold their offset from Center by sitting one rate rung either
  // side of it, so the Panorama accompanies any Center rate the adapter can
  // surround. Where it cannot -- the ends of the ladder, or a ladder missing a
  // neighbour -- Center plays alone rather than drifting: ordinary playback is a
  // capability this system keeps, not one the Panorama is allowed to cost it.
  if (playbackAllowsPanorama(state.transport, { offeredRates: offeredRates() })) {
    // This function is called directly from a trusted parent-page click or Space
    // key event. Ask every muted side and Center to play in the same synchronous
    // activation stack; delayed Center state events are too late to transfer that
    // activation to sibling YouTube iframes reliably.
    panorama?.playFromGesture?.({ center: destination, reason: "playback" });
  } else {
    panorama?.pause({ center: destination, freeze: false });
  }
  player.setRate(state.transport.requestedRate);
  player.play();
  return true;
}

function requestCenterPause() {
  const transport = state.transport;
  if (!isTransportActive(transport)) return false;
  // A second Space may beat the first PLAYING event. Close the transaction
  // now and let the pending cancellation catch a late confirmation.
  if (transport.phase === "starting"
    && ![YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(state.playerState)) {
    return settleTransport();
  }
  centerPauseRequest = {
    transport,
    kind: transport.kind,
    startedAt: transport.startedAt
  };
  player.pause();
  return true;
}

// Plain and Textured Playback admit Panorama at supported rates. Fixed
// Shift plays Center alone. A second engagement pauses any of the three.
function toggleNativePlayback(options = {}) {
  if (!state.videoLoaded) return;
  if (transportIs(TRANSPORT_KIND.CONTEXT)) {
    // Context is transient observation around Current. The play command means
    // ordinary playback wherever it is issued, so Context yields to it rather
    // than reinterpreting the key as "commit what I was peeking at". Current is
    // placed exactly by dragging it, nudging it, or editing its Address.
    startPanoramaPlaybackFromGesture({ shifted: options.fast === true });
    return;
  }
  if (transportIs(TRANSPORT_KIND.PLAYBACK)) {
    requestCenterPause();
    return;
  }
  const snapshot = playerSnapshot();
  if ([YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(snapshot.state)) {
    // Native controls can start Center before the corresponding PLAYING event
    // reaches the parent. Materialize that playback transaction first so this
    // Pause has one explicit owner.
    startNativePlaybackSession(snapshot);
    requestCenterPause();
  } else {
    startPanoramaPlaybackFromGesture({ shifted: options.fast === true });
  }
}

function rangeLoops() {
  return isProperRange(activeRange(), model().duration);
}

function wrapPlaybackRange() {
  const transport = state.transport;
  if (
    transport?.kind !== TRANSPORT_KIND.PLAYBACK
    || !rangeLoops()
  ) return false;
  const range = activeRange();
  state.transport = rebasePlaybackTransport(transport, range.start);
  state.transport = withPlaybackRequestedRate(
    state.transport,
    resolvePlaybackRate(state.transport, {
      offeredRates: offeredRates(),
      weight: timelineProjection().effectiveWeightAtSource(range.start)
    })
  );
  placePlayer(range.start);
  player.setRate(state.transport.requestedRate);
  if (playbackAllowsPanorama(state.transport, { offeredRates: offeredRates() })) {
    panorama?.resumeAt?.({ center: range.start, reason: "range-wrap" });
  }
  else panorama?.pause({ center: range.start, freeze: false });
  player.play();
  view.renderTransport();
  return true;
}

function acceptRangeTransition(result, { status, closeGuide = false } = {}) {
  const departure = currentNeighborhood().C;
  const accepted = accept(result, {
    effect: false,
    renderGuide: true,
    status
  });
  if (!accepted) return false;
  locateAfterRangeChange(departure);
  if (closeGuide) closeCompactGuideAfterSelection();
  return true;
}

function setRange(start, end, label, status) {
  settleBeforeAction();
  const current = currentNeighborhood().C;
  const result = setSessionRange(state.session, start ?? current, end ?? current, current, label);
  if (!result.changed) {
    if (result.reason === "unchanged-range") setStatus("Range is already set to those boundaries.");
    else setStatus("Range must remain within the video and have positive duration.", true);
    return false;
  }
  return acceptRangeTransition(result, { status: status || `${label} to ${formatTime(current)}.` });
}

function applySectionFocus(sectionId) {
  const section = resolveSection(guide(), sectionId);
  if (!section) return;
  const result = focusSessionSection(state.session, sectionId, {
    projection: timelineProjection()
  });
  if (!result.changed) {
    setStatus(`“${sectionName(section)}” is already the active Range.`);
    return;
  }
  // Focus is requested through the Guide. Keep its row available without
  // manufacturing a Timeline operand, especially when the Section is hidden.
  focusGuideRetained({ kind: "section", id: sectionId });
  acceptRangeTransition(result, {
    status: `Focused “${sectionName(section)}” as Range.`,
    closeGuide: true
  });
}

function applyActiveSpanFocus() {
  const activeSpan = currentSpan();
  if (!activeSpan) {
    setStatus("Establish an Active Span before focusing it.", true);
    return;
  }
  const result = focusSessionActiveSpan(state.session);
  if (!result.changed) {
    setStatus("The Active Span already owns the active Range.");
    return;
  }
  acceptRangeTransition(result, {
    status: `Focused Active Span ${formatRange(activeSpan)}.`
  });
}

function unfocus() {
  settleBeforeAction();
  const result = unfocusSession(state.session);
  if (!result.changed) return;
  acceptRangeTransition(result, {
    status: `Restored Range ${formatRange(result.session.model.range)}.`
  });
}

function changeSectionWeighting(sectionId, weight) {
  settleBeforeAction({ transport: false });
  const section = resolveSection(guide(), sectionId);
  if (!section) return false;
  const name = sectionName(section);
  const result = setGuideSectionWeighting(
    state.session,
    sectionId,
    Number(weight)
  );
  if (!result.changed) {
    if (result.reason === "unchanged-section-weighting") {
      setStatus(`“${name}” already has ${section.weighting}× Weighting.`);
    } else {
      setStatus("Choose a valid Section Weighting.", true);
    }
    return false;
  }
  focusGuideRetained({ kind: "section", id: sectionId });
  const next = result.value;
  accept(result, {
    effect: false,
    renderGuide: true,
    status: `Set “${name}” Weighting to ${next.weighting}×.`
  });
  applyActiveShiftPlaybackPolicy({ reason: "section-weighting" });
  return true;
}

// A successful Enter finishes the title. Return the next key to the
// reader, or keep it inside the compact Guide while that sheet is open.
function finishRetainTitle(input) {
  input.value = "";
  if (document.activeElement !== input) return;
  if (compactGuideOpen()) elements[`guide-tab-${state.guideTab}`].focus({ preventScroll: true });
  else input.blur();
}

function retainCurrentAsPin(event = null, options = {}) {
  event?.preventDefault?.();
  const label = options.useFormLabel === false
    ? ""
    : elements["pin-label"]?.value?.trim?.() || "";
  settleBeforeAction();
  const selection = state.guideSelection?.kind === "pin" ? state.guideSelection : state.timelineSelection;
  const result = pinSessionCurrent(state.session, label, selection);
  if (result.reason === "ambiguous-pin") {
    selectGuideTab("pins");
    setStatus("Several Pins share this Address. Select one in Guide.");
    return;
  }
  if (!result.changed) {
    const pin = result.value?.pin;
    if (pin) {
      selectTimelineRetained({ kind: "pin", id: pin.id });
      syncActiveSpanPinSelection();
      selectGuideTab("pins");
      view.renderGuide();
      view.render();
    }
    setStatus(pin ? `Current is already pinned at ${formatTime(pin.t)}.` : "Current is already pinned.");
    return;
  }
  const { pin } = result.value;
  if (options.useFormLabel !== false) finishRetainTitle(elements["pin-label"]);
  selectTimelineRetained({ kind: "pin", id: pin.id });
  accept(result, {
    renderGuide: true,
    status: `Pinned Current at ${formatTime(pin.t)}.`
  });
  selectGuideTab("pins");
}

function retainSectionFromSource(event = null, options = {}) {
  event?.preventDefault?.();
  const label = options.useFormLabel === false
    ? ""
    : elements["section-label"].value.trim();
  // Only the Active Span needs the passage just watched. A frozen Window
  // already has two pictured endpoints. Retaining them leaves Playback live.
  const kind = options.source || elements["section-source"].value || "active-span";
  const captured = kind === "panorama-span"
    ? panorama?.frozenWindow(readCenter())
    : kind === "selected-pins" ? selectedPinExtent(guide(), state.selectedPinIds) : null;
  if (kind === "active-span" || (kind === "selected-pins" && captured)) settleBeforeAction();
  const extent = kind === "active-span" ? currentSpan() : captured;
  if (!extent && kind === "panorama-span") {
    return setStatus("No Section saved. Retain when both Window times are visible.", true);
  }
  if (!extent) return setStatus("Establish the selected Extent before saving a Section.", true);
  const result = kind === "active-span"
    ? retainSessionActiveSpanAsSection(state.session, label, state.timelineSelection)
    : saveExtentAsSection(
      state.session,
      extent,
      label,
      kind === "selected-pins" ? "selected-pins" : "panorama-span"
    );
  if (!result.changed) {
    const existing = result.value?.section;
    if (result.reason === "duplicate-section" && existing) {
      selectTimelineRetained({ kind: "section", id: existing.id });
      syncActiveSpanPinSelection();
      selectGuideTab("sections");
      view.renderGuide();
      view.render();
    }
    setStatus(
      result.reason === "duplicate-section"
        ? `${label ? `Section “${label}”` : "An untitled Section"} already exists for this Extent and is selected.`
        : "The Section could not be saved.",
      result.reason !== "duplicate-section"
    );
    return;
  }
  if (kind === "selected-pins") state.selectedPinIds = [];
  if (!options.source) elements["section-source"].value = "active-span";
  if (options.useFormLabel !== false) finishRetainTitle(elements["section-label"]);
  selectTimelineRetained({
    kind: "section",
    id: result.value.section.id
  });
  accept(result, {
    effect: kind !== "panorama-span",
    renderGuide: true,
    status: label
      ? `Saved Section “${label}”.`
      : `Saved untitled Section ${formatRange(extent)}.`
  });
  selectGuideTab("sections");
}

function guideDialogOpen() {
  const dialog = elements["guide-dialog"];
  return dialog.open === true || dialog.hidden === false && dialog.dataset.fallbackOpen === "true";
}

function closeGuideDialog({ restoreFocus = true } = {}) {
  const dialog = elements["guide-dialog"];
  const trigger = state.guideDialog?.trigger || null;
  state.guideDialog = null;
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  dialog.open = false;
  dialog.dataset.fallbackOpen = "false";
  dialog.hidden = true;
  if (restoreFocus && trigger?.isConnected !== false) trigger?.focus?.({ preventScroll: true });
}

function openGuideDialog(config) {
  const dialog = elements["guide-dialog"];
  const input = elements["guide-dialog-input"];
  state.guideDialog = { ...config, trigger: document.activeElement };
  elements["guide-dialog-title"].textContent = config.title;
  elements["guide-dialog-message"].textContent = config.message || "";
  elements["guide-dialog-message"].hidden = !config.message;
  elements["guide-dialog-label"].hidden = !config.showInput;
  input.hidden = !config.showInput;
  input.required = Boolean(config.showInput);
  input.value = config.value || "";
  const target = elements["guide-target"];
  target.hidden = elements["guide-target-label"].hidden = !config.targets;
  target.disabled = !config.targets?.length;
  target.replaceChildren();
  if (config.targets) {
    const option = (id, name) => {
      const item = document.createElement("option");
      item.value = id;
      item.textContent = name;
      target.appendChild(item);
    };
    option("", target.disabled ? "No compatible Pin in Range" : "Choose a Pin…");
    for (const pin of config.targets) option(pin.id, view.linkDescription(pin));
    // Offer the inverse of Unlink only if the Address identifies one target.
    const same = config.targets.filter(pin => sameAddress(pin.t, config.sourceTime));
    target.value = same.length === 1 ? same[0].id : "";
  }
  describeGuideTarget();
  elements["guide-dialog-confirm"].textContent = config.confirmLabel || "Save";
  elements["guide-dialog-confirm"].classList.toggle("danger-action", config.danger === true);
  elements["guide-dialog-confirm"].classList.toggle("primary", config.danger !== true);
  dialog.hidden = false;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else {
    dialog.open = true;
    dialog.dataset.fallbackOpen = "true";
  }
  const initial = config.targets
    ? target.disabled ? elements["guide-dialog-cancel"] : target
    : config.showInput ? input : elements["guide-dialog-confirm"];
  initial.focus?.();
}

// Native selects can truncate a long Section name. Show the complete identity
// before confirmation, including any Group that is hidden from the Timeline.
function describeGuideTarget() {
  const target = elements["guide-target"];
  const detail = elements["guide-target-detail"];
  detail.hidden = target.hidden || !target.value;
  detail.textContent = detail.hidden ? "" : target.selectedOptions[0].textContent;
  elements["guide-dialog-confirm"].disabled = !target.hidden && !target.value;
}

// On narrow screens Guide covers the reader's status line.
function guideFileMessage(message, error = true) {
  showGuideWarning(state.guideRecovery, message);
  setStatus(message, error);
}

function renderGuideCopies() {
  const list = elements["guide-copies"];
  list.replaceChildren();
  list.hidden = true;
  try {
    for (const copy of guideCopies(state.videoId)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "guide-action";
      const kind = copy.kind === "conflict" ? "Conflict" : "Previous";
      button.textContent = kind + " · " + new Date(copy.time).toLocaleString();
      button.addEventListener("click", () => {
        try {
          offerGuideImport(localStorage.getItem(copy.key));
        } catch {
          guideFileMessage("This copy could not be read.");
        }
      });
      list.append(button);
      list.hidden = false;
    }
  } catch {
    guideFileMessage("Saved copies could not be read. Export is still available.");
  }
}

function setGuideFilesOpen(open) {
  showGuideWarning(state.guideRecovery);
  elements["guide-files-toggle"].setAttribute("aria-expanded", String(open));
  elements["guide-files"].hidden = !open;
  if (open) renderGuideCopies();
}

function exportGuide() {
  if (!state.videoLoaded || directManipulationActive()) return;
  const blob = new Blob([JSON.stringify(guide(), null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "Guide-" + state.videoId + ".json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function offerGuideImport(text) {
  if (!state.videoLoaded || guideDialogOpen() || directManipulationActive()) return;
  let incoming;
  try {
    incoming = JSON.parse(text);
    if (!validateGuideFile(incoming, state.videoId, model().duration)) throw new Error();
  } catch {
    guideFileMessage(incoming?.videoId && incoming.videoId !== state.videoId
      ? "This Guide belongs to another video."
      : "Invalid Guide for this video. Check the file version, Pins and Sections.");
    return;
  }
  const record = state.guideRecovery;
  if (!record.copyKey && JSON.stringify(incoming) === JSON.stringify(guide())) {
    guideFileMessage("This Guide is already open.", false);
    return;
  }
  // A conflicting tab may explicitly promote a copy. Capture the revision
  // being confirmed, so a later edit in another tab is still protected.
  const revision = record.copyKey ? localStorage.getItem(record.key) : record.revision;
  const count = (rows, noun) => rows.length + " " + noun + (rows.length === 1 ? "" : "s");
  const summary = [count(incoming.pins, "Pin"), count(incoming.sections, "Section"),
    count(incoming.groups, "Group")].join(" · ");
  showGuideWarning(record);
  openGuideDialog({
    action: "import-guide",
    title: "Replace Guide?",
    message: summary + ". The previous saved Guide will remain in Files.",
    incoming,
    revision,
    confirmLabel: "Replace Guide",
    danger: true
  });
}

function importGuide(action) {
  const record = state.guideRecovery;
  closeGuideDialog();
  try {
    if (!record.safeToRewriteCurrent) throw new Error();
    const previous = record.copyKey ? action.revision : JSON.stringify(guide());
    if (previous && (record.revision !== null || guideDrafts.has(state.videoId))) {
      localStorage.setItem(copyKey(state.videoId, "previous"), previous);
    }
  } catch {
    guideFileMessage("Could not preserve the previous Guide. Import cancelled.");
    return;
  }
  if (record.copyKey) {
    state.guideRecovery = { ...record, revision: action.revision, copyKey: null, warning: "" };
  }
  state.guideSelection = state.timelineSelection = state.weightRelaxation = null;
  state.selectedPinIds = [];
  selectGuideTab(action.incoming.sections.length ? "sections" : "pins");
  accept(replaceGuide(state.session, action.incoming), {
    effect: false, renderGuide: true, status: "Imported Guide. Undo restores the previous Guide."
  });
  setGuideFilesOpen(false);
  elements["guide-files-toggle"].focus?.({ preventScroll: true });
}

function renamePinById(pinId) {
  const pin = getPin(guide(), pinId);
  if (!pin) return;
  openGuideDialog({
    action: "rename-pin",
    id: pinId,
    title: "Rename Pin",
    showInput: true,
    value: pin.label || "",
    confirmLabel: "Save"
  });
}

function deletePinById(pinId) {
  const pin = getPin(guide(), pinId);
  if (!pin) return;
  const references = sectionsForPin(guide(), pinId).length;
  openGuideDialog({
    action: "delete-pin",
    id: pinId,
    cascade: references > 0,
    title: "Delete Pin",
    // Named the way every other sentence names a Pin: a title in quotes, or
    // "the Pin at 0:10". Quoting a bare Address reads as a title the Pin does
    // not have.
    message: references
      ? `Delete ${pinNameFor(pinId)} and dissolve the ${references} Section${references === 1 ? " that references" : "s that reference"} it? This is one Undoable action.`
      : `Delete ${pinNameFor(pinId)}? This can be restored with Undo.`,
    showInput: false,
    confirmLabel: "Delete",
    danger: true
  });
}

function renameSectionById(sectionId) {
  const section = resolveSection(guide(), sectionId);
  if (!section) return;
  openGuideDialog({
    action: "rename-section",
    id: sectionId,
    title: "Rename Section",
    showInput: true,
    value: section.label,
    confirmLabel: "Save"
  });
}

function deleteSectionById(sectionId) {
  const section = resolveSection(guide(), sectionId);
  if (!section) return;
  openGuideDialog({
    action: "delete-section",
    id: sectionId,
    title: "Delete Section",
    message: `Delete “${sectionName(section)}”? Unshared endpoint Pins will also be removed.`,
    showInput: false,
    confirmLabel: "Delete",
    danger: true
  });
}

// A Group is a retained object carrying a name, so it is renamed and removed by
// the same dialog every other retained object uses. Removing one is
// non-destructive by construction: a Group organizes Sections, it does not own
// them, so its Sections return to the map.
function groupById(groupId) {
  return (guide().groups || []).find(group => group.id === groupId) || null;
}

function renameGroupById(groupId) {
  const group = groupById(groupId);
  if (!group) return;
  openGuideDialog({
    action: "rename-group",
    id: groupId,
    title: "Rename Group",
    showInput: true,
    value: group.label,
    confirmLabel: "Save"
  });
}

function deleteGroupById(groupId) {
  const group = groupById(groupId);
  if (!group) return;
  const plan = planGuideGroupDeletion(state.session, groupId);
  if (!plan.allowed) {
    setStatus(
      plan.reason === "last-group"
        ? "The last Group cannot be removed."
        : plan.reason === "duplicate-section"
          ? "Move or rename the colliding Section before removing this Group."
          : "This Group cannot be removed.",
      true
    );
    return;
  }
  const counted = plan.movedSectionIds.length;
  const heir = groupById(plan.heirGroupId);
  const heirName = heir?.label?.trim() || "the remaining Group";
  openGuideDialog({
    action: "delete-group",
    id: groupId,
    deletionPlan: plan,
    title: "Remove Group",
    message: counted
      ? `Remove “${group.label?.trim() || "Group"}”? Its ${counted} Section${counted === 1 ? " moves" : "s move"} to “${heirName}”; nothing is deleted.`
      : `Remove “${group.label?.trim() || "Group"}”?`,
    showInput: false,
    confirmLabel: "Remove",
    danger: true
  });
}

// Follow an endpoint in either direction without taking the destination.
// Guide selection opens the editor. Only activating the row moves Current.
function revealRetained(kind, id, keyboard) {
  const target = kind === "pin" ? getPin(guide(), id) : resolveSection(guide(), id);
  if (!target) return;
  const tab = `${kind}s`;
  focusGuideRetained({ kind, id });
  selectGuideTab(tab);
  view.renderGuide();
  view.render();
  if (keyboard) findGuideAction(elements[`${tab}-list`], `${kind}Go`, id)?.focus({ preventScroll: true });
  setStatus(kind === "pin" ? `Showing ${pinNameFor(id)} in Pins.`
    : `Showing ${target.label?.trim() || "Section"} · ${view.ownerDetail(target)} in Sections.`);
}

function confirmPinLink(pinId) {
  const source = getPin(guide(), pinId);
  const owners = sectionsForPin(guide(), pinId);
  if (!source || owners.length !== 1) return;
  const section = resolveSection(guide(), owners[0]);
  const role = section.startPinId === pinId ? "Start" : "End";
  const title = section.label?.trim() ? `“${section.label.trim()}”` : `Section ${formatRange(section)}`;
  const targets = guide().pins.filter(pin => contains(activeRange(), pin.t)
    && canLinkPins(guide(), pinId, pin.id).allowed);
  openGuideDialog({
    action: "link-pins",
    id: pinId,
    sourceTime: source.t,
    targets,
    title: `Link ${role} Pin`,
    message: targets.length
      ? `The ${role} of ${title} (${formatTime(source.t, 3)}) will take the chosen Pin’s Address and move with it.`
      : "Link needs another Pin in Range that preserves the Section and has no conflicting name.",
    confirmLabel: "Link"
  });
}

function confirmSectionEndpointUnlink(sectionId, role) {
  const section = resolveSection(guide(), sectionId);
  if (!section || !["start", "end"].includes(role)) return;
  openGuideDialog({
    action: "unlink-section-endpoint",
    id: sectionId,
    role,
    title: `Unlink ${role === "start" ? "Start" : "End"} Pin`,
    message: `Give “${section.label?.trim() || "Section"}” (${view.ownerDetail(section)}) an independent ${role} Pin at the same Address? Its Extent and weight stay unchanged. Choose Link on the new Pin to join it again.`,
    showInput: false,
    confirmLabel: "Unlink"
  });
}

function findGuideAction(container, datasetKey, id) {
  const stack = [...(container?.children || [])];
  while (stack.length) {
    const node = stack.shift();
    if (node?.dataset?.[datasetKey] === id) return node;
    stack.push(...(node?.children || []));
  }
  return null;
}

function restoreGuideMutationFocus(action) {
  if (!action) return;
  if (["unlink-section-endpoint", "link-pins"].includes(action.action) && state.guideSelection?.kind === "pin") {
    findGuideAction(elements["pins-list"], "pinGo", state.guideSelection.id)?.focus({ preventScroll: true });
    return;
  }
  const pinAction = action.action.endsWith("-pin");
  const container = elements[pinAction ? "pins-list" : "sections-list"];
  const renameKey = pinAction ? "renamePin" : "renameSection";
  if (action.action.startsWith("rename-")) {
    const target = findGuideAction(container, renameKey, action.id);
    if (target) {
      target.focus?.({ preventScroll: true });
      return;
    }
  }
  elements[pinAction ? "guide-tab-pins" : "guide-tab-sections"]
    ?.focus?.({ preventScroll: true });
}

// Dialog actions that change only a name. Everything else in the dialog can
// dissolve topology or move Focus, and those do settle observation.
const METADATA_ONLY_DIALOGS = new Set([
  "rename-pin",
  "rename-section",
  "rename-group"
]);

function submitGuideDialog(event) {
  event.preventDefault();
  const action = state.guideDialog;
  if (!action) return;
  const value = elements["guide-dialog-input"].value.trim();
  let result = null;
  let status = "";

  // A rename, a Group's name, a Group's layer or activity: none of these move
  // Current, change Range, or touch the source position. Settling transport for
  // them stopped playback for an edit that had nothing to do with it. Pending
  // gestures still settle -- those are unwritten transactions either way.
  settleBeforeAction({ transport: !METADATA_ONLY_DIALOGS.has(action.action) });
  if (action.action === "import-guide") return importGuide(action);
  if (action.action === "rename-pin") {
    result = renameGuidePin(state.session, action.id, value);
    status = result.changed ? "Renamed Pin." : "Pin title is unchanged.";
  } else if (action.action === "delete-pin") {
    result = deleteGuidePin(state.session, action.id, {
      cascade: action.cascade === true
    });
    const dissolved = result.value?.dissolvedSectionIds?.length || 0;
    status = result.changed
      ? dissolved
        ? `Deleted Pin and dissolved ${dissolved} Section${dissolved === 1 ? "" : "s"}.`
        : "Deleted Pin."
      : "Pin could not be deleted.";
  } else if (action.action === "rename-section") {
    result = renameGuideSection(state.session, action.id, value);
    status = result.changed
      ? value ? "Renamed Section." : "Removed the Section title."
      : result.reason === "duplicate-section"
        ? "A Section with this title and Extent already exists."
        : "Section title is unchanged.";
  } else if (action.action === "delete-section") {
    // Deleting the Section the map is focused on restores the containing Range,
    // which changes the scope of everything drawn. Every other exit from a Focus
    // says so; this one has to as well, or the map silently zooms out.
    const wasFocused = model().focus?.sectionId === action.id
      && model().focus?.kind !== "active-span";
    result = deleteGuideSection(state.session, action.id);
    if (
      result.changed
      && state.weightRelaxation?.kind === "section"
      && state.weightRelaxation.sectionId === action.id
    ) state.weightRelaxation = null;
    status = result.changed
      ? wasFocused
        ? "Deleted the focused Section and restored its containing Range."
        : "Deleted Section."
      : "Section could not be deleted.";
  } else if (action.action === "rename-group") {
    result = renameGuideGroup(state.session, action.id, value);
    status = result.changed
      ? "Renamed Group."
      : result.reason === "empty-group-label"
        ? "A Group needs a name: unlike a Section, it has no Address to be known by."
        : result.reason === "duplicate-group-label"
          ? `Another Group is already called “${value}”. A Group has no Address, so its name has to tell it apart.`
          : "Group title is unchanged.";
  } else if (action.action === "delete-group") {
    result = deleteGuideGroup(state.session, action.id);
    const moved = result.value?.movedSectionIds?.length || 0;
    const heir = groupById(result.value?.heirGroupId);
    const heirName = heir?.label?.trim() || "the remaining Group";
    status = result.changed
      ? moved
        ? `Removed the Group. ${moved} Section${moved === 1 ? " moved" : "s moved"} to “${heirName}”.`
        : "Removed the empty Group."
      : result.reason === "duplicate-section"
        ? "Move or rename the colliding Section before removing this Group."
        : result.reason === "last-group"
          ? "The last Group cannot be removed."
        : "Group could not be removed.";
  } else if (action.action === "link-pins") {
    const targetId = elements["guide-target"].value;
    result = linkGuidePins(state.session, action.id, targetId);
    if (result.changed) {
      const linked = { kind: "pin", id: targetId };
      if (state.timelineSelection?.kind === "pin" && state.timelineSelection.id === action.id) {
        selectTimelineRetained(linked);
      } else focusGuideRetained(linked);
    }
    status = result.changed
      ? `Linked at ${formatTime(result.value.pin.t, 3)}. The endpoint now follows this Pin.`
      : "Those Pins could not be linked. Both are unchanged.";
  } else if (action.action === "unlink-section-endpoint") {
    result = unlinkGuideSectionEndpoint(
      state.session,
      action.id,
      action.role
    );
    if (result.changed) {
      // The two Pins now coincide. Keep the new identity in sight so an
      // exact edit here affects just the Section the reader chose.
      focusGuideRetained({ kind: "pin", id: result.value.pin.id });
    }
    status = result.changed
      ? `Unlinked the ${action.role} endpoint. Choose Link or drag its Pin onto another Pin and pause to join them.`
      : result.reason === "unshared-pin"
        ? `This ${action.role} endpoint is already independent.`
        : `The ${action.role} endpoint could not be unlinked.`;
  }

  // A name change has no player consequence, so it issues none. Everything else
  // in this dialog can dissolve topology or move Focus and keeps the effect.
  if (result?.changed) accept(result, {
    renderGuide: true,
    status,
    effect: !METADATA_ONLY_DIALOGS.has(action.action)
  });
  else setStatus(status, !result);
  closeGuideDialog({ restoreFocus: false });
  restoreGuideMutationFocus(action);
}

function goToPin(pin, operator = "pin", options = {}) {
  if (!pin) return;
  const carry = options.carryRetained === true || state.carryModifier;
  const hasCarrySelection = carry && Boolean(state.timelineSelection);
  const spatial = options.surface !== "guide";
  const destinationSelection = options.selectionAfter
    || { kind: "pin", id: pin.id };
  focusGuideRetained(destinationSelection);
  if (!carry && spatial) selectTimelineRetained(destinationSelection);
  moveToAddress(pin.t, {
    operator,
    label: operator === "pin" ? "Go to Pin" : operator,
    transaction: (sourceSession, _destination, projection) => goToSessionGuidePin(sourceSession, pin.id, {
      operator,
      label: operator === "pin" ? "Go to Pin" : operator,
      projection
    }),
    status: destination => `Current is at Pin ${formatTime(destination)}.`,
    renderGuide: true,
    carryRetained: carry
  });
  if (!hasCarrySelection && carry && spatial) {
    selectTimelineRetained(destinationSelection);
    view.renderGuide();
    view.render();
  }
}

function goToAdjacentPin(direction, options = {}) {
  const stay = prepareMovement();
  const projection = timelineProjection();
  const pin = direction === "backward"
    ? previousPin(guide(), currentNeighborhood().C, activeRange(), projection)
    : nextPin(guide(), currentNeighborhood().C, activeRange(), projection);
  if (!pin) {
    setStatus(`There is no ${direction === "backward" ? "previous" : "next"} Pin within the active Range.`);
    return stay();
  }
  // At a tied stop the Address is known. Editing a particular Pin requires
  // the reader to acquire it in the cluster or Guide.
  const tied = pin.stopKind === "cluster";
  const destinationSelection = tied || pin.stopKind === "range-boundary"
    ? null
    : pin.stopKind === "section"
      ? { kind: "section", id: pin.sectionId }
      : { kind: "pin", id: pin.id };
  const carry = options.carryRetained === true || state.carryModifier;
  const hasCarrySelection = carry && Boolean(state.timelineSelection);
  if (tied && !hasCarrySelection) {
    selectTimelineRetained(null);
    focusGuideRetained(null);
  }
  if (!carry && destinationSelection) selectTimelineRetained(destinationSelection);
  const originModel = model();
  let result = stepToPinSession(state.session, pin.t, direction, {
    stepSeconds: reachFor(direction),
    projection
  });
  if (!result.changed) {
    setStatus(`Current is already at that Pin.`);
    return stay();
  }
  result = carryRetainedThrough(
    result,
    originModel,
    hasCarrySelection ? state.timelineSelection : null,
    projection
  );
  const boundary = pin.stopKind === "range-boundary";
  const name = boundary ? pin.label : direction === "backward" ? "Previous Pin" : "Next Pin";
  const edit = boundary && state.timelineSelection && !result.carry
    ? ` Nudge still targets ${view.editTarget(state.timelineSelection)}.`
    : retainedCarryStatus(result);
  const status = tied && !hasCarrySelection
    ? `Multiple Pins at ${formatTime(pin.t)}. Choose a Pin in the cluster or Guide to edit it.`
    : `${name} at ${formatTime(pin.t)}.${edit}`;
  const accepted = accept(result, { renderGuide: true, status });
  if (!hasCarrySelection && carry && destinationSelection) {
    selectTimelineRetained(destinationSelection);
    view.renderGuide();
    view.render();
  }
  return accepted;
}

// Pin traversal is reachable from a keyboard chord, a pressed matrix control,
// and a click. The Shift layer is a one-shot modifier that every operator
// honouring it consumes, so all three arrive here rather than each remembering
// to consume it themselves.
function traverseToAdjacentPin(direction, carryRetained = false, consumeOwner = null) {
  const changed = goToAdjacentPin(direction, { carryRetained });
  if (consumeOwner) consumeShiftLayer(consumeOwner);
  return changed;
}

// Composition in the Guide.
//
// A plain click replaces: the clicked object becomes the Active Span.
// Shift extends: the Active Span grows to include the clicked object,
// whatever kind it is. One rule covers Pins and Sections because the extent —
// not a set of objects — is what every operator already consumes, so a
// composition is immediately Focusable and retainable as one
// parent Section. Repeated extension grows the extent monotonically; a plain
// click starts over. The Shift layer is one-shot, so it is consumed here as
// every other operator honouring it consumes it.
function pinNameFor(pinId) {
  const pin = getPin(guide(), pinId);
  if (!pin) return "that Pin";
  return pin.label?.trim() ? `“${pin.label.trim()}”` : `the Pin at ${formatTime(pin.t)}`;
}

function retainedExtentOf(kind, id) {
  if (kind === "pin") {
    const pin = getPin(guide(), id);
    return pin ? { start: pin.t, end: pin.t } : null;
  }
  const section = resolveSection(guide(), id);
  return section ? { start: section.start, end: section.end } : null;
}

function composingGuideClick(event) {
  return event?.shiftKey === true || state.shiftLayers.guide;
}

function guideShiftLayerSupplied(event) {
  return event?.shiftKey !== true && state.shiftLayers.guide;
}

function consumeShiftLayer(owner) {
  if (!owner || state.shiftLayers?.[owner] !== true) return false;
  state.shiftLayers[owner] = false;
  view.renderGuide();
  view.render();
  return true;
}

function extendIntervalToRetained(kind, id, name, options = {}) {
  return extendIntervalToExtent(
    retainedExtentOf(kind, id),
    name,
    { kind, id },
    options
  );
}

// The same extension law, expressed over a bare extent so that a Chapter -- which
// is not in the Guide and owns no identity -- composes exactly as a Section
// does. Composition is a fact about extents, not about retained objects.
function extendIntervalToExtent(extent, name, selection = null, options = {}) {
  // Extend the passage that would settle now, including fresh playback.
  settleBeforeAction({ replacingContext: true });
  const span = extendSpan(currentSpan(), extent);
  if (!span) return false;
  const label = `Extend Span to ${name}`;
  if (selection) focusGuideRetained(selection);
  moveToAddress((span.start + span.end) / 2, {
    operator: "section",
    label,
    transaction: (sourceSession, _destination, projection) => workFromExtent(sourceSession, span, {
      operator: "section",
      label,
      projection
    }),
    renderGuide: true,
    unchangedStatus: `The Active Span already spans ${name}.`,
    status: destination =>
      `Active Span extends ${formatRange(span)}; Current is centered at ${formatTime(destination)}.`
  });
  if (options.consumeShiftOwner) {
    consumeShiftLayer(options.consumeShiftOwner);
  }
  return true;
}

function selectSectionAsActiveSpan(sectionId, options = {}) {
  const section = resolveSection(guide(), sectionId);
  if (!section) return;
  const carry = options.carryRetained === true || state.carryModifier;
  const hasCarrySelection = carry && Boolean(state.timelineSelection);
  const spatial = options.surface !== "guide";
  const destinationSelection = { kind: "section", id: sectionId };
  focusGuideRetained(destinationSelection);
  if (!carry && spatial) selectTimelineRetained(destinationSelection);
  moveToAddress(section.midpoint, {
    operator: "section",
    label: `Select Section “${sectionName(section)}”`,
    transaction: (sourceSession, _destination, projection) => goToSessionGuideSection(
      sourceSession,
      sectionId,
      {
        operator: "section",
        label: `Select Section “${sectionName(section)}”`,
        projection
      }
    ),
    renderGuide: true,
    carryRetained: carry,
    unchangedStatus: `“${sectionName(section)}” is already the Active Span.`,
    status: destination => `“${sectionName(section)}” is the Active Span; Current is centered at ${formatTime(destination)}.`
  });
  if (!hasCarrySelection && carry && spatial) {
    selectTimelineRetained(destinationSelection);
    view.renderGuide();
    view.render();
  }
}

// Chapters, selections, previews, and gesture accumulators have meaning only inside
// the source that produced them. Reset them as one boundary operation before a
// different video is cued so no route can carry an Address or retained identity
// across source identity.
function resetSourceScopedState() {
  elements["section-source"].value = "active-span";
  state.chapters = [];
  state.chaptersShownOnTimeline = false;
  clearChapterError();
  elements["chapter-entry"].open = true;
  for (const id of ["pin-label", "section-label", "chapter-source"]) elements[id].value = "";
  state.timelineSelection = null;
  state.guideSelection = null;
  state.selectedPinIds = [];
  state.shiftLayers = { matrix: false, guide: false };
  state.shiftKeyHeld = false;
  state.carryModifier = false;
  state.guideDrag = null;
  state.suppressDragClick = false;
  state.currentDrag = null;
  state.directFrame = null;
  state.weightRelaxation = null;
  state.guideRecovery = null;
  elements["guide-files-toggle"].disabled = true;
  setGuideFilesOpen(false);
  if (state.nudgeGesture?.timer) window.clearTimeout(state.nudgeGesture.timer);
  state.nudgeGesture = null;
  state.nudgeWheel = null;
  // Traversal Trace is the reader's path through one video. No Address, read cursor,
  // Anchor, provenance or watched span may cross source identity, so the old
  // gesture is cancelled against the world it belonged to before that world is
  // discarded, and the ledger starts empty.
  cancelGhostGesture({ restore: false });
  state.traversalTrace = createTraversalTrace(0);
  state.traversalProspects = clearTraversalProspects();
  state.sourceGeneration = null;
  state.ghostKeyHeld = false;
  state.ghostGesture = null;
  state.ghostWheel = null;
  state.panorama = null;
  timelineRelease = null;
  leaveMap();
  view.clearPreview();
}

function createLoadRequest(parsed) {
  loadGeneration += 1;
  return Object.freeze({
    generation: loadGeneration,
    videoId: parsed.videoId,
    startSeconds: Number(parsed.startSeconds) || 0,
    metadataStartedAt: 0
  });
}

function currentLoadRequest(request) {
  return Boolean(
    request
    && pendingLoad
    && request.generation === pendingLoad.generation
    && request.videoId === pendingLoad.videoId
  );
}

// Every source replacement resolves the owners of old-source state before the
// adapter receives the next identity. No timer, preview or transaction may be
// allowed to checkpoint against the next Session.
function transitionSourceBoundary() {
  pendingPlayEvent = false;
  state.metadataWait = null;
  stepGesture?.cancel({ finalize: false });
  if (state.currentDrag) {
    finishCurrentDrag({ pointerId: state.currentDrag.pointerId }, { cancel: true });
  }
  if (state.guideDrag) {
    finishGuideDrag({ pointerId: state.guideDrag.pointerId }, { cancel: true });
  }
  if (state.dragHandle) cancelRangeDrag();
  settleNudgeGesture();
  flushPendingStep({ effect: false });
  if (isTransportActive(state.transport)) {
    settleTransport({
      restoreObservation: false,
      issuePause: false,
      render: false
    });
  }
  if (state.videoLoaded && state.videoId) persistGuide();
  clearNativeGo();
  clearProgrammaticPlacement();
  if (guideDialogOpen()) closeGuideDialog({ restoreFocus: false });
  view.closePinClusterMenu();
  centerPauseRequest = null;
  resetSourceScopedState();
  state.pendingStep = null;
  state.dragHandle = null;
  state.transport = idleTransport();
  state.availableRates = [1];
  state.videoLoaded = false;
  lastCenterSample = null;
  state.videoId = null;
  state.playerState = YOUTUBE_STATE.UNKNOWN;
  panorama?.resetSources?.();
  state.session = createSession({ stepDistance: preferences.stepDistance });
  view.renderGuide();
  view.render();
}

function initializeVideo(request = pendingLoad) {
  if (!currentLoadRequest(request)) return;
  const snapshot = playerSnapshot();
  // CUED and duration events are not generation-tagged by YouTube. The loaded
  // adapter identity closes that gap: stale A can never initialize request B.
  const prepared = snapshot.state === YOUTUBE_STATE.CUED || state.playerState === YOUTUBE_STATE.CUED;
  const missingSource = !snapshot.videoId || snapshot.videoId !== request.videoId
    || (!prepared && state.metadataWait !== "duration");
  const duration = snapshot.duration;
  if (missingSource || !Number.isFinite(duration) || duration <= 0) {
    // The existing player poll retries the same immutable request. Some
    // videos publish metadata only after native playback begins. Expose
    // Center then, but never show an unconfirmed source or invent a Range.
    if (Date.now() - request.metadataStartedAt < METADATA_GRACE_MS) return;
    const waiting = missingSource ? "identity" : "duration";
    if (state.metadataWait !== waiting) {
      state.metadataWait = waiting;
      setStatus(missingSource
        ? "Waiting for YouTube to confirm the video. Check the link or try Load again."
        : "Waiting for the duration. Press Play in Center to load the video.");
      view.render();
    }
    return;
  }
  const nativeStart = state.metadataWait === "duration"
    && [YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(snapshot.state);
  state.metadataWait = null;

  const requestedStart = clamp(request.startSeconds || 0, 0, duration);
  state.videoId = request.videoId;
  const draft = guideDrafts.get(state.videoId);
  const recovery = draft || readStoredGuide(duration);
  state.guideRecovery = recovery;
  elements["guide-files-toggle"].disabled = false;
  showGuideWarning(recovery);
  state.session = createSession({
    duration,
    current: requestedStart,
    guide: recovery.guide,
    stepDistance: preferences.stepDistance
  });
  state.sourceGeneration = request.generation;
  state.videoLoaded = true;
  lastCenterSample = snapshot;
  centerPauseRequest = null;
  state.transport = idleTransport();
  state.pendingStep = null;
  state.dragHandle = null;
  state.timelineSelection = null;
  state.guideSelection = null;
  state.selectedPinIds = [];
  state.guideDrag = null;
  state.panorama = null;
  state.availableRates = snapshot.availableRates;
  renderPlaybackRateChoices();
  state.playerState = snapshot.state;
  // Resolve once at load. Saving the first Pin must not move the deck.
  if (state.railMode === "auto") {
    state.initialRail = guide().pins.length || guide().sections.length ? "guide" : "controls";
    applyGuideState();
  }
  if (currentLoadRequest(request)) pendingLoad = null;

  if (!nativeStart) locateAddress(requestedStart);
  else if (snapshot.state === YOUTUBE_STATE.PLAYING) startNativePlaybackSession(snapshot);
  // Prepare Tail and Lead before the Center transport surface becomes active.
  // This keeps the first parent-owned playback gesture synchronous across all
  // ready players instead of racing the polling interval.
  panorama?.tick();
  const shouldRewrite = !draft && Boolean(recovery.sourcePrefix)
    && (!recovery.exact || recovery.sanitized);
  const guidePersisted = !shouldRewrite || persistGuide({ migrate: true });
  view.renderGuide();
  const unreadableCount = recovery.unreadableHigherPriorityRecords.length;
  if (draft) {
    setStatus(draft.warning || "Reopened the Guide being saved.", Boolean(draft.warning));
  } else if (unreadableCount && recovery.sourcePrefix) {
    setStatus(
      recovery.quarantineSucceeded
        ? `Loaded ${formatTime(duration)} video and recovered its Guide from ${recovery.sourcePrefix} after preserving an unreadable newer record.`
        : `Loaded ${formatTime(duration)} video from an older Guide, but the unreadable newer record could not be preserved; this session will not overwrite it.`,
      !recovery.quarantineSucceeded
    );
  } else if (unreadableCount) {
    setStatus(
      recovery.quarantineSucceeded
        ? `Loaded ${formatTime(duration)} video with an empty Guide because saved data could not be read; the damaged evidence was preserved.`
        : `Loaded ${formatTime(duration)} video with an empty Guide because saved data could not be read or preserved; saving is disabled for this source.`,
      true
    );
  } else if (!recovery.sourcePrefix) {
    setStatus(`Loaded ${formatTime(duration)} video. No saved Guide existed for this source.`);
  } else if (recovery.sanitized && guidePersisted) {
    setStatus(
      `Loaded ${formatTime(duration)} video and repaired its Guide${
        recovery.discardedCount
          ? `; discarded ${recovery.discardedCount} invalid entr${recovery.discardedCount === 1 ? "y" : "ies"}`
          : ""
      }.`
    );
  } else if (guidePersisted) setStatus(`Loaded ${formatTime(duration)} video.`);
  view.render();
}

function preparePendingVideo() {
  if (!state.playerReady || !pendingLoad) return;
  if (pendingLoad.generation === preparedGeneration) return;
  const request = Object.freeze({
    ...pendingLoad,
    metadataStartedAt: Date.now()
  });
  pendingLoad = request;
  preparedGeneration = request.generation;
  transitionSourceBoundary();
  player.prepareVideo(request.videoId, request.startSeconds || 0);
  setStatus("Loading YouTube video metadata…");
}

function handlePlayerStateChange(name, _rawState, metadata = {}) {
  // An old PLAYING notification cannot accept a Ghost or flush a held
  // Step. If the event leads the clock, the poll can confirm it instead.
  const sample = metadata.sample ?? readCenter();
  if (!sample) return;
  pendingPlayEvent = name === YOUTUBE_STATE.PLAYING && sample.state !== name && state.videoLoaded;
  if (pendingPlayEvent) return;
  state.playerState = name;
  if ([
    YOUTUBE_STATE.PLAYING,
    YOUTUBE_STATE.BUFFERING,
    YOUTUBE_STATE.PAUSED,
    YOUTUBE_STATE.ENDED
  ].includes(name)) {
    reclaimCenterKeyboardFocus();
  }
  if (name === YOUTUBE_STATE.CUED && pendingLoad && !state.videoLoaded) {
    initializeVideo();
    return;
  }

  if (!state.videoLoaded) {
    view.render();
    return;
  }

  // End may describe an earlier lap. A stall or restart can precede
  // the poll by a full tick. Always check the clock of the current pass.
  const continuing = state.transport.phase === "playing" && !centerPauseRequest
    && (name === YOUTUBE_STATE.BUFFERING || name === YOUTUBE_STATE.PLAYING);
  if (transportIs(TRANSPORT_KIND.PLAYBACK) && (name === YOUTUBE_STATE.ENDED || continuing)) {
    return observeCenter(sample);
  }

  if (name === YOUTUBE_STATE.PLAYING) {
    if (centerPauseRequest?.cancelOnPlaying) {
      centerPauseRequest = null;
      player.pause();
      view.renderTransport();
      return;
    }
    if (isTransportActive(state.transport)) {
      if (transportIs(TRANSPORT_KIND.PLAYBACK) && state.transport.phase === "starting" && !centerPauseRequest) {
        setStatus(`Playing through Range ${formatRange(activeRange())}.`);
      }
      state.transport = withTransportPhase(state.transport, "playing");
      // Pause can beat the first Play confirmation. Reissue the owned
      // command once the iframe can consume it.
      if (pauseRequestOwns(state.transport)) {
        player.pause();
        view.render(sample);
        return;
      }
      return observeCenter(sample);
    }
    startNativePlaybackSession(sample);
    return;
  }

  if (
    name === YOUTUBE_STATE.PAUSED
    && centerPauseRequest
    && pauseRequestOwns(state.transport)
    && isTransportActive(state.transport)
  ) {
    settlePausedTransport(sample.time);
    return;
  }

  // Programmatic pauses normally arrive after their owner has already become
  // idle or handed Center to another transport. They must not settle that newer
  // transport. Only the explicit pause intent above may consume one.
  if (name === YOUTUBE_STATE.PAUSED && metadata.internal) {
    centerPauseRequest = null;
    view.renderTransport();
    return;
  }

  if (name === YOUTUBE_STATE.PAUSED && isTransportActive(state.transport)) {
    settlePausedTransport(sample.time);
    return;
  }

  view.render();
}

function handlePlaybackRateChange(rate) {
  const sample = readCenter();
  if (!sample) return;
  if (!transportIs(TRANSPORT_KIND.PLAYBACK)) {
    view.render();
    return;
  }
  const confirmed = withPlaybackActualRate(state.transport, rate);
  if (confirmed === state.transport) return;
  const panoramaWasAvailable = playbackAllowsPanorama(state.transport, { offeredRates: offeredRates() });
  state.transport = confirmed;
  if (state.transport.shiftPlayback) {
    applyActiveShiftPlaybackPolicy({
      issueRate: false,
      sample,
      panoramaWasAvailable,
      reason: "confirmed-playback-rate"
    });
  } else {
    reconcilePlaybackPanorama(panoramaWasAvailable, "confirmed-playback-rate", sample);
  }
  // Retune both sides as soon as Center confirms its new rate.
  tickObservation(sample);
}

function reconcilePlaybackPanorama(panoramaWasAvailable, reason, sample) {
  if (!transportIs(TRANSPORT_KIND.PLAYBACK)) return;
  const panoramaIsAvailable = playbackAllowsPanorama(
    state.transport,
    { offeredRates: offeredRates() }
  );
  if (panoramaIsAvailable === panoramaWasAvailable) return;
  const center = clamp(observationSnapshot(sample).time, activeRange().start, activeRange().end);
  if (panoramaIsAvailable) panorama?.resumeAt?.({ center, reason });
  else panorama?.pause({ center, freeze: false });
}

// Reconfigure one live Shift Playback without settling, rebasing, or replacing
// its transaction. Observation policy, rate policy, and requested rate are one
// atomic pure result; actual-rate evidence then owns the Panorama edge.
function applyActiveShiftPlaybackPolicy({
  issueRate = true,
  sample,
  panoramaWasAvailable = null,
  reason = "playback-policy"
} = {}) {
  if (
    !transportIs(TRANSPORT_KIND.PLAYBACK)
    || state.transport.shiftPlayback !== true
  ) return false;

  const previous = state.transport;
  const center = clamp(observationSnapshot(sample).time, activeRange().start, activeRange().end);
  const rates = offeredRates();
  state.transport = withDerivedPlaybackPolicy(previous, {
    shiftPlayback: true,
    texturedEnabled: state.texturedPlaybackEnabled === true,
    fixedRateWish: state.playbackRate,
    effectiveWeight: timelineProjection().effectiveWeightAtSource(center),
    offeredRates: rates,
    actualRate: previous.actualRate
  });
  // A new offer or rate confirmation can change eligibility on its own.
  // Between those events most samples stay on the same step of the ladder.
  if (previous === state.transport && panoramaWasAvailable === null) return true;
  if (issueRate && state.transport.requestedRate !== previous.requestedRate) {
    player.setRate(state.transport.requestedRate);
  }
  const prior = panoramaWasAvailable ?? playbackAllowsPanorama(previous, { offeredRates: rates });
  reconcilePlaybackPanorama(prior, reason, sample);
  return true;
}

function handleAutoplayBlocked() {
  const sample = readCenter();
  if (!sample) return;
  if (isTransportActive(state.transport)) settleTransport({ issuePause: false, center: sample.time });
  setStatus("The browser blocked scripted observation. Start the video once with YouTube’s native control, then retry.", true);
}

function handlePlayerError(code) {
  if (!readCenter()) return;
  transitionSourceBoundary();
  pendingLoad = null;
  view.render();
  const messages = {
    2: "Invalid YouTube video identifier.",
    5: "This video could not be opened in YouTube’s HTML5 embed.",
    100: "This video was removed or is private.",
    101: "This video does not allow embedding.",
    150: "This video does not allow embedding.",
    153: "YouTube did not receive the required client identity/referrer. Serve this project over HTTP or HTTPS."
  };
  setStatus(messages[code] || `YouTube embed error ${code}.`, true);
}

function missedEntry(transport, position) {
  const lead = transport.entry - position;
  // Allow the decoder to play through a preceding keyframe, including
  // at a slow Shift rate. An unreachable entry gets one retry per pass.
  const grace = lead > 0 && lead <= KEYFRAME_LEAD_SECONDS
    ? Math.max(TRANSPORT_START_GRACE_MS, KEYFRAME_LEAD_SECONDS * 1000 / (transport.actualRate || 1) + POLL_MS)
    : TRANSPORT_START_GRACE_MS;
  return Date.now() - transport.startedAt > grace;
}

// One observation drives all three panes and the map. Sample moving
// pictures before paint. The ordinary poll handles preparation, stills,
// stalls and environments where animation frames are unavailable.
function followPictures() {
  framePending = false;
  if (isTransportActive(state.transport) && state.playerState === YOUTUBE_STATE.PLAYING) {
    pollPlayer();
  }
}

function pollPlayer() {
  if (framePending && !document.hidden) return;
  if (!player || !state.playerReady) return;
  if (!state.videoLoaded) {
    if (pendingLoad?.generation === preparedGeneration) initializeVideo();
    return;
  }
  const sample = readCenter();
  if (!sample) return;
  // A drag supplies its own Frame and seeks. Keep Cursor honest if a
  // decoder arrives while the hand is still.
  if (state.directFrame && pointerDrag()) {
    panorama?.render(sample);
    return view.renderTransport(sample);
  }
  // A physical Play can precede (or outlive) its notification. Confirm
  // only an expected start. An unowned sample may be decoding a still.
  const awaitingPlay = pendingPlayEvent || state.transport.phase === "starting"
    || centerPauseRequest?.cancelOnPlaying;
  if (awaitingPlay && sample.state === YOUTUBE_STATE.PLAYING) {
    return handlePlayerStateChange(sample.state, sample.rawState, { sample });
  }
  observeCenter(sample);
}

// Rate choice, Panorama, Cursor and every projected action share one
// observation. A 1× offer can expand after the first Play.
function observeCenter(sample) {
  if (!framePending && sample.state === YOUTUBE_STATE.PLAYING && isTransportActive(state.transport)
    && !document.hidden && window.requestAnimationFrame) {
    framePending = true;
    window.requestAnimationFrame(followPictures);
  }
  if (transportIs(TRANSPORT_KIND.PLAYBACK)) state.playerState = sample.state;
  const offered = sample.availableRates;
  const changedOffer = offered.join(",") !== (state.availableRates || []).join(",");
  if (changedOffer) {
    const panoramaWasAvailable = transportIs(TRANSPORT_KIND.PLAYBACK)
      ? playbackAllowsPanorama(state.transport, { offeredRates: offeredRates() })
      : false;
    state.availableRates = offered;
    renderPlaybackRateChoices();
    if (transportIs(TRANSPORT_KIND.PLAYBACK)) {
      if (state.transport.shiftPlayback) {
        applyActiveShiftPlaybackPolicy({
          panoramaWasAvailable,
          sample,
          reason: "playback-rate-offer"
        });
      } else {
        reconcilePlaybackPanorama(panoramaWasAvailable, "playback-rate-offer", sample);
      }
    }
  }
  const now = sample.time;
  let transport = state.transport;
  const programmaticPlacementActive = programmaticPlacementOwns(now);

  // A Textured Shift Playback reads its rate off the map it is crossing. The
  // complete policy is re-derived even when only Effective Weight changed, so
  // no event path can partially update a running transaction.
  if (
    !changedOffer && transport.kind === TRANSPORT_KIND.PLAYBACK
    && transport.shiftPlayback === true
    && transport.ratePolicy?.kind === RATE_POLICY_KIND.TEXTURED
  ) {
    applyActiveShiftPlaybackPolicy({
      sample,
      reason: "effective-weight"
    });
    transport = state.transport;
  }

  if (
    isTransportActive(transport)
    && (transport.phase === "playing" || pauseRequestOwns(transport))
    && sample.state === YOUTUBE_STATE.PAUSED
  ) {
    // A genuine pause can become observable after the callback. Conversely,
    // a late acknowledgement alone cannot stop a newer playing pass.
    state.playerState = sample.state;
    settlePausedTransport(now);
    return;
  }

  if (transport.kind === TRANSPORT_KIND.CONTEXT) {
    const inside = insideContext(transport, now);
    if (!transport.enteredWindow) {
      if (inside) transport.enteredWindow = true;
      else if (missedEntry(transport, now)) {
        if (transport.retries || document.hidden) {
          settleTransport();
          setStatus("Context stopped before reaching the requested passage.");
          return;
        }
        transport.retries++;
        transport.startedAt = Date.now();
        placePlayer(transport.start);
        player.setRate(1);
        player.play();
        return tickObservation();
      }
    } else if (!inside) {
      // Leaving through the Start (e.g. a backward scrub) interrupted this
      // observation. Only a confirmed passage to the End contributes futures.
      settleTransport({
        completeRipple: transport.phase === "playing" && now >= transport.end
      });
      return;
    }
  } else if (transport.kind === TRANSPORT_KIND.PLAYBACK && sample.state === YOUTUBE_STATE.BUFFERING) {
    // A pending seek can already report its destination. Wait for the
    // confirmed picture and do not credit the stall as watched source time.
    transport.observedAt = null;
  } else if (transport.kind === TRANSPORT_KIND.PLAYBACK
    && (sample.state === YOUTUBE_STATE.PLAYING || sample.state === YOUTUBE_STATE.ENDED)) {
    if (!transport.enteredPath) {
      const entry = transport.entry;
      if (playbackPosition(transport, now) !== null) {
        transport.enteredPath = true;
        observePlaybackPosition(transport, now);
      } else if (missedEntry(transport, now)) {
        if (transport.retries) {
          settleTransport({ center: now });
          setStatus("Playback stopped before reaching the requested Address.", true);
          return;
        }
        state.transport = retryPlaybackTransport(state.transport);
        state.transport = withPlaybackRequestedRate(
          state.transport,
          resolvePlaybackRate(state.transport, {
            offeredRates: offeredRates(),
            weight: timelineProjection().effectiveWeightAtSource(entry)
          })
        );
        transport = state.transport;
        placePlayer(entry);
        player.setRate(transport.requestedRate);
        player.play();
        return tickObservation();
      }
      return tickObservation(sample);
    }
    observePlaybackPosition(transport, clamp(now, activeRange().start, activeRange().end));
    if (now < activeRange().start - EPSILON) {
      placePlayer(activeRange().start);
      return tickObservation();
    } else if (now >= activeRange().end || sample.state === YOUTUBE_STATE.ENDED) {
      // The final playing sample can beat the Pause acknowledgement.
      // Starting another lap here would replace the reader's command.
      if (!pauseRequestOwns(transport) && wrapPlaybackRange()) return;
      settleTransport({ center: now });
      setStatus("Playback reached Range End.");
      return;
    }
  } else if (
    !isTransportActive(transport)
    && [YOUTUBE_STATE.PAUSED, YOUTUBE_STATE.CUED].includes(state.playerState)
    && !programmaticPlacementActive
    && !directManipulationActive()
    && Math.abs(now - currentNeighborhood().C) > NATIVE_POSITION_TOLERANCE_SECONDS
  ) {
    scheduleNativeGo(now);
  } else if (Math.abs(now - currentNeighborhood().C) <= NATIVE_POSITION_TOLERANCE_SECONDS) {
    clearNativeGo();
  }

  // Transport owns discontinuities such as Range wrap. Resolve those first so
  // the Panorama observes the rebased Center once instead of reacting to the
  // out-of-window frame and then being placed again by the wrap.
  tickObservation(sample);
}

function tickObservation(sample = playerSnapshot()) {
  // A changed Panorama already renders the observation through onChange.
  const before = state.panorama;
  panorama?.tick(sample);
  if (state.panorama === before) view.renderTransport(sample);
}

// All direct manipulation measures displacement from the point picked up.
// The finger may be well inside a wire or off the centre of a wide target.
// A change of gain during a drag starts at the last candidate, so engaging
// or releasing Shift never rescales the distance already travelled.
function captureGrip(event, source) {
  // The first move can already cross into the Center iframe. Capture on
  // the hit control now so even a stationary press keeps its click target.
  capturePointer(event.target, event);
  return {
    pointerId: event.pointerId,
    surfaceWidth: elements.timeline.getBoundingClientRect().width,
    projection: timelineProjection(),
    originClientX: event.clientX,
    originSource: source,
    gripX: event.clientX,
    gripSource: source,
    precision: event.shiftKey === true
  };
}

function capturePointer(element, event) {
  try {
    element?.setPointerCapture?.(event.pointerId);
  } catch {
    // The document also tracks movement, release and cancellation.
  }
}

function dragSource(event, drag) {
  const { surfaceWidth, projection } = drag;
  if (!(surfaceWidth > 0)) return drag.originSource;
  const precision = event.shiftKey === true;
  if (precision !== drag.precision) {
    drag.gripX = drag.lastX ?? drag.originClientX;
    drag.gripSource = drag.lastSource ?? drag.gripSource;
    drag.precision = precision;
  }
  const fraction = (event.clientX - drag.gripX) / surfaceWidth;
  const { start, end } = projection.viewExtent;
  let candidate;
  if (precision) {
    // Precision is measured in source quanta, independent of Weight.
    const range = drag.originModel?.range || activeRange();
    const quantum = nudgeQuantum();
    const delta = fraction * (range.end - range.start) * PRECISION_DRAG_GAIN;
    candidate = drag.gripSource + Math.round(delta / quantum) * quantum;
  } else {
    candidate = projection.sourceAtOffset(drag.gripSource, projection.fractionToDistance(fraction));
  }
  drag.lastX = event.clientX;
  return clamp(candidate, start, end);
}

function pinSnapCandidate(drag, address) {
  if (drag.kind !== "pin" || !Number.isFinite(address)) return null;
  const sourceGuide = drag.originModel?.guide || model().guide;
  if (!sectionsForPin(sourceGuide, drag.id).length) return null;
  const width = Number(drag.surfaceWidth);
  if (!Number.isFinite(width) || width <= 0) return null;
  const distance = pin => drag.projection.timelineDistance(address, pin.t);
  const maximumDistance = drag.projection.fractionToDistance(
    PIN_SNAP_DISTANCE_PX / width
  );
  return orderedPins(sourceGuide)
    .filter(pin =>
      pin.id !== drag.id
      && contains(activeRange(), pin.t)
      && distance(pin) <= maximumDistance
      && canLinkPins(sourceGuide, drag.id, pin.id).allowed
    )
    .sort((first, second) =>
      distance(first) - distance(second)
      || sectionsForPin(sourceGuide, second.id).length
        - sectionsForPin(sourceGuide, first.id).length
      || first.createdAt - second.createdAt
    )[0] || null;
}

function clearPinSnapArm(drag) {
  if (!drag) return;
  window.clearTimeout(drag.snapArmTimer);
  drag.snapArmTimer = null;
  if (drag.snapArmed) {
    drag.snapArmed = false;
    setStatus(drag.previousStatus.text, drag.previousStatus.error);
  }
}

function updatePinSnapTarget(drag, target) {
  const targetId = target?.id || null;
  if (targetId === drag.snapTargetPinId) return;
  clearPinSnapArm(drag);
  drag.snapTargetPinId = targetId;
  if (!targetId) return;
  drag.snapArmTimer = window.setTimeout(() => {
    if (
      state.guideDrag !== drag
      || drag.snapTargetPinId !== targetId
    ) return;
    drag.snapArmTimer = null;
    drag.previousStatus = {
      text: elements.status.textContent, error: elements.status.classList.contains("error")
    };
    drag.snapArmed = true;
    const targetPin = getPin(guide(), targetId);
    view.renderGuide();
    view.render();
    setStatus(
      `Release to link with ${
        targetPin?.label?.trim() || `Pin ${formatTime(targetPin?.t)}`
      }.`
    );
  }, PIN_SNAP_ARM_MS);
}

// A focused extent is the world, and its own boundary cannot be moved from
// inside it. Dragging such a Pin could only ever pull the boundary inward,
// because the Range it defines is simultaneously the limit the drag clamps to,
// and every move re-normalizes the drawn map underneath the finger. Refusing
// the gesture is the honest answer: Unfocus first, or edit the Address in the
// Guide, where the same change is an exact edit rather than a spatial one.
function composesFocusedRange(pin, section) {
  if (!model().focus) return false;
  const range = activeRange();
  const onBoundary = address => sameAddress(address, range.start) || sameAddress(address, range.end);
  if (pin) return onBoundary(pin.t);
  if (section) return onBoundary(section.start) || onBoundary(section.end);
  return false;
}

function beginGuideDrag(kind, id, event, options = {}) {
  if (
    !state.videoLoaded
    || pointerDrag()
    || (Number.isFinite(event.button) && event.button !== 0)
  ) return;
  const pin = kind === "pin" ? getPin(guide(), id) : null;
  const section = kind === "section" ? resolveSection(guide(), id) : null;
  if (!pin && !section) return;
  if (composesFocusedRange(pin, section)) {
    setStatus(
      "Focus made this the world; Unfocus to move the boundary that defines it."
    );
    return;
  }
  const grip = pin?.t ?? clamp(timeFromPointer(event.clientX, false), section.start, section.end);
  state.guideDrag = {
    ...captureGrip(event, grip),
    kind,
    id,
    origin: options.origin || "timeline",
    sectionId: options.sectionId || null,
    originModel: null,
    originHistory: null,
    originFuture: null,
    threshold: Number(options.threshold) || 6,
    moved: false,
    changed: false,
    blockedReason: null,
    rangeChanged: false,
    snapTargetPinId: null,
    snapArmed: false,
    snapArmTimer: null
  };
}

// Keep the map and all three requested Addresses under the hand. Give
// the decoders time to finish a picture between seeks. A pause in motion
// always lands on the latest candidate, even a fraction of a second away.
function previewDragFrame(drag, frame) {
  state.directFrame = frame;
  const place = drag.previewTimer == null;
  if (place) {
    drag.previewTimer = window.setTimeout(() => {
      drag.previewTimer = null;
      if (pointerDrag() === drag && state.directFrame && state.directFrame !== frame) {
        previewDragFrame(drag, state.directFrame);
      }
    }, DRAG_FRAME_MS);
    if (frame.center !== drag.placedCenter) {
      placePlayer(frame.center);
      drag.placedCenter = frame.center;
    }
  }
  const before = state.panorama;
  panorama?.previewExtent?.(frame, { place });
  if (state.panorama === before) view.render();
}

function guideEditFrame(source, sectionId, pinId) {
  if (sectionId) {
    const section = resolveSection(source, sectionId);
    return section && {
      kind: "section",
      start: section.start,
      center: timelineProjection().timelineMidpoint(section.start, section.end),
      end: section.end
    };
  }
  const pin = getPin(source, pinId);
  return pin && panoramaStepPreview(pin.t, "pin");
}

function clearDirectFrame() {
  state.directFrame = null;
  panorama?.clearPreview?.({ restore: false });
}

function restoreCurrent() {
  locateAddress(currentNeighborhood().C, { preservePanorama: true });
}

function startTimelineDrag(drag, event) {
  drag.moved = true;
  // Capture transfers to the map so the grip may move or disappear. The
  // control that received the press will no longer receive the release.
  capturePointer(elements.timeline, event);
  releasePointerControlFocus(event);
  settleBeforeAction();
}

function updateGuideDrag(event) {
  const drag = state.guideDrag;
  const distance = Math.abs(event.clientX - drag.originClientX);
  if (!drag.moved && distance < drag.threshold) return;
  if (!drag.moved) {
    startTimelineDrag(drag, event);
    const pin = drag.kind === "pin" ? getPin(guide(), drag.id) : null;
    const section = drag.kind === "section"
      ? resolveSection(guide(), drag.id)
      : null;
    if (!pin && !section) {
      drag.blockedReason = "missing-retained-object";
      return;
    }
    drag.originModel = snapshotModel(model(), { cloneGuide: true });
    drag.timelineSelection = state.timelineSelection;
    drag.guideSelection = state.guideSelection;
    drag.originHistory = state.session.history;
    drag.originFuture = state.session.future || [];
    const selection = drag.sectionId
      ? { kind: "section", id: drag.sectionId }
      : { kind: drag.kind, id: drag.id };
    if (drag.origin === "timeline") selectTimelineRetained(selection);
    else focusGuideRetained(selection);
  }
  event.preventDefault?.();
  event.stopPropagation?.();

  const source = dragSource(event, drag);
  const baseSession = {
    model: drag.originModel,
    history: drag.originHistory,
    future: drag.originFuture
  };
  const snapTarget = pinSnapCandidate(drag, source);
  updatePinSnapTarget(drag, snapTarget);
  const result = drag.kind === "pin"
    ? moveGuidePin(baseSession, drag.id, source, { amend: true })
    : moveGuideSection(
        baseSession,
        drag.id,
        source - drag.originSource,
        { amend: true }
      );
  if (result.changed) {
    state.session = result.session;
    drag.changed = true;
    drag.blockedReason = null;
    drag.rangeChanged = Boolean(result.rangeChanged);
    drag.lastSource = drag.kind === "pin"
      ? result.value.destination
      : drag.originSource + result.value.delta;
  } else if (["unchanged-pin", "unchanged-section"].includes(result.reason)) {
    state.session = baseSession;
    drag.changed = false;
    drag.blockedReason = null;
    drag.rangeChanged = false;
    drag.lastSource = drag.originSource;
  } else {
    drag.blockedReason = result.reason || "unavailable";
  }
  syncActiveSpanPinSelection();
  if (event.type === "pointerup") return;
  view.renderGuide();
  const sectionId = drag.kind === "section" ? drag.id : drag.sectionId;
  const frame = guideEditFrame(guide(), sectionId, drag.id);
  if (frame) previewDragFrame(drag, frame);
}

function releaseDragPointer(drag, cancelled) {
  window.clearTimeout(drag.previewTimer);
  if (drag.moved) clearDirectFrame();
  state.suppressDragClick = drag.moved || cancelled === true;
  if (elements.timeline.hasPointerCapture?.(drag.pointerId)) {
    elements.timeline.releasePointerCapture(drag.pointerId);
  }
}

function finishGuideDrag(event, options = {}) {
  const drag = state.guideDrag;
  if (!drag || (event?.pointerId !== undefined && event.pointerId !== drag.pointerId)) {
    return false;
  }
  const willLink = drag.kind === "pin"
    && drag.snapArmed
    && Boolean(drag.snapTargetPinId);
  clearPinSnapArm(drag);
  state.guideDrag = null;
  releaseDragPointer(drag, options.cancel);
  if (!drag.moved || options.cancel === true) {
    if (options.cancel === true && drag.moved) {
      state.timelineSelection = drag.timelineSelection;
      state.guideSelection = drag.guideSelection;
      state.session = {
        model: drag.originModel,
        history: drag.originHistory,
        future: drag.originFuture
      };
      syncActiveSpanPinSelection();
      restoreCurrent();
      view.renderGuide();
      view.render();
    }
    return false;
  }

  if (!drag.changed && !willLink) {
    restoreCurrent();
    view.renderGuide();
    setStatus(
      drag.blockedReason === "invalid-guide-geometry"
        ? "That move would collapse or reverse one of the linked Sections."
        : "The retained object stayed at its original Address."
    );
    view.render();
    return false;
  }

  let linkedTargetPinId = null;
  if (willLink) {
    const baseSession = {
      model: drag.originModel,
      history: drag.originHistory,
      future: drag.originFuture
    };
    const linked = linkGuidePins(baseSession, drag.id, drag.snapTargetPinId, { amend: true });
    if (!linked.changed) {
      state.session = baseSession;
      restoreCurrent();
      syncActiveSpanPinSelection();
      view.renderGuide();
      view.render();
      setStatus("Those Pins cannot be linked without invalidating a Section.", true);
      return false;
    }
    state.session = linked.session;
    drag.rangeChanged = Boolean(linked.rangeChanged);
    linkedTargetPinId = drag.snapTargetPinId;
    if (!drag.sectionId) {
      const linkedSelection = { kind: "pin", id: linkedTargetPinId };
      focusGuideRetained(linkedSelection);
      if (drag.origin === "timeline") selectTimelineRetained(linkedSelection);
    }
  }

  const label = linkedTargetPinId
    ? "Link Pins"
    : drag.kind === "pin"
      ? "Move Pin"
      : "Move Section";
  const committed = checkpoint(state.session, label, drag.originModel);
  state.session = committed.session;
  recordTraversal(drag.originModel, { cause: label });
  reconcileSelections();
  const guidePersisted = persistGuide();
  if (drag.rangeChanged) locateAfterRangeChange(drag.originModel.neighborhood.C);
  else restoreCurrent();
  if (drag.origin === "cluster-menu") view.closePinClusterMenu();
  view.renderGuide();
  view.render();
  const value = drag.kind === "pin"
    ? getPin(guide(), linkedTargetPinId || drag.id)
    : resolveSection(guide(), drag.id);
  if (guidePersisted) {
    setStatus(
      linkedTargetPinId
        ? `Linked with ${value?.label?.trim() || `Pin ${formatTime(value?.t)}`}; shared Sections now move together.`
        : drag.kind === "pin"
        ? `Moved Pin to ${formatTime(value?.t)}.`
        : `Moved “${sectionName(value)}” to ${formatRange(value)}.`
    );
  }
  return true;
}

// Dragging Current is one Step. Pressing Current acquires the marker
// before the Timeline can interpret the gesture as generic Go; only crossing the
// movement threshold begins the candidate preview.
function beginCurrentDrag(event) {
  if (
    !state.videoLoaded
    || pointerDrag()
    || !currentNeighborhood()
    || (Number.isFinite(event.button) && event.button !== 0)
  ) return;
  event.stopPropagation?.();
  state.currentDrag = {
    ...captureGrip(event, currentNeighborhood().C),
    candidate: currentNeighborhood().C,
    threshold: 6,
    moved: false
  };
}

function updateCurrentDrag(event) {
  const drag = state.currentDrag;
  if (!drag.moved && Math.abs(event.clientX - drag.originClientX) < drag.threshold) {
    return;
  }
  if (!drag.moved) {
    startTimelineDrag(drag, event);
    drag.originSource = currentNeighborhood().C;
  }
  event.preventDefault?.();
  event.stopPropagation?.();
  const range = activeRange();
  drag.candidate = clamp(dragSource(event, drag), range.start, range.end);
  drag.lastSource = drag.candidate;
  if (event.type === "pointerup") return;
  const context = state.automaticContext
    ? deriveContextWindow(drag.candidate, range, state.contextDuration)
    : null;
  previewDragFrame(drag, context
    ? { ...context, kind: "current", center: drag.candidate }
    : panoramaStepPreview(drag.candidate, "current"));
}

function finishCurrentDrag(event, options = {}) {
  const drag = state.currentDrag;
  if (!drag || (event?.pointerId !== undefined && event.pointerId !== drag.pointerId)) {
    return false;
  }
  state.currentDrag = null;
  releaseDragPointer(drag, options.cancel);
  // A stationary press performs no movement.
  if (!drag.moved) return false;
  if (options.cancel || Math.abs(drag.candidate - drag.originSource) <= EPSILON) {
    // A return to the grip restores the original presentation, like Escape.
    restoreCurrent();
    view.render();
    return false;
  }
  // Releasing commits one Step, not one Go: dragging Current extends or shortens
  // the retained traversal exactly as a Step of that distance would.
  const committed = performStep(
    drag.candidate < drag.originSource ? "backward" : "forward",
    null,
    { address: drag.candidate }
  );
  if (committed) completePendingStep();
  else {
    locateAddress(currentNeighborhood().C);
    panorama?.translateToCurrent?.(currentNeighborhood().C, { preserve: true });
    view.render();
  }
  return Boolean(committed);
}

// Click coordinates can lose the fractional part of a CSS pixel. On a
// compressed Timeline that can cost seconds. Use this press's release
// coordinate when available, preserving ordinary click activation.
let timelineRelease = null;

function bareTimeline(event) {
  if (!state.videoLoaded || directManipulationActive()) return false;
  const { target } = event;
  return !target.closest(".range-handle")
    && !target.closest(".timeline-pin")
    && !target.closest(".pin-cluster-menu")
    && !target.closest("[data-section-go]")
    && !target.closest("#current-marker");
}

function handleTimelineClick(event) {
  if (!bareTimeline(event)) return;
  view.closePinClusterMenu();
  const x = event.detail && timelineRelease && timelineRelease.id === event.pointerId
    ? timelineRelease.x : event.clientX;
  timelineRelease = null;
  const time = timeFromPointer(x);
  if (!contains(activeRange(), time)) {
    setStatus("That Address is outside Range.", true);
    return;
  }
  if (event.shiftKey === true) {
    beginRippleObservation(time);
    return;
  }
  // Plain ground clears acquisition. With Alt the ground is a destination
  // for the already acquired operand, just as it is for a keyboard move.
  const carry = event.altKey === true || state.carryModifier;
  if (!carry) {
    state.timelineSelection = null;
    state.selectedPinIds = [];
  }
  moveToAddress(time, {
    operator: "timeline",
    label: "Timeline Click",
    carryRetained: carry,
    status: destination => `Clicked to ${formatTime(destination)}.`
  });
}

function beginRangeDrag(kind, event) {
  if (
    !state.videoLoaded || pointerDrag()
    || (Number.isFinite(event.button) && event.button !== 0)
  ) return;
  event.preventDefault();
  event.stopPropagation();
  if (rejectFocusedRangeBoundaryEdit()) return;
  settleBeforeAction();
  state.dragHandle = {
    ...captureGrip(event, activeRange()[kind]),
    kind,
    placedCenter: currentNeighborhood().C,
    originModel: snapshotModel(model())
  };
}

function updateRangeDrag(event) {
  const drag = state.dragHandle;
  drag.moved = true;
  const origin = drag.originModel;
  const time = dragSource(event, drag);
  const start = drag.kind === "start"
    ? clamp(time, 0, origin.range.end - MIN_RANGE_SECONDS)
    : origin.range.start;
  const end = drag.kind === "end"
    ? clamp(time, origin.range.start + MIN_RANGE_SECONDS, origin.duration)
    : origin.range.end;
  const current = clamp(origin.neighborhood.C, start, end);
  const base = { ...state.session, model: origin };
  state.session = previewRange(base, start, end, current).session;
  drag.lastSource = activeRange()[drag.kind];
  syncActiveSpanPinSelection();
  if (event.type === "pointerup") return;
  previewDragFrame(drag, { kind: "range", ...activeRange(), center: currentNeighborhood().C });
}

function finishRangeDrag(event, { cancel = false } = {}) {
  const drag = state.dragHandle;
  if (!drag || (event && event.pointerId !== drag.pointerId)) return false;
  const origin = drag.originModel;
  state.dragHandle = null;
  releaseDragPointer(drag, cancel);
  if (cancel || sameAddress(origin.range[drag.kind], activeRange()[drag.kind])) {
    state.session = { ...state.session, model: origin };
    syncActiveSpanPinSelection();
    if (drag.moved) restoreCurrent();
    if (cancel) setStatus("Range adjustment cancelled.");
  } else {
    state.session = checkpoint(state.session, "Adjust Range", origin).session;
    recordTraversal(origin, { cause: "range" });
    reconcileSelections();
    locateAfterRangeChange(drag.placedCenter);
    view.renderGuide();
    setStatus(`Range set to ${formatRange(activeRange())}.`);
  }
  view.render();
  return true;
}

function cancelRangeDrag(event) {
  return finishRangeDrag(event, { cancel: true });
}

function adjustRangeHandle(kind, event) {
  const backward = ["ArrowLeft", "ArrowDown"].includes(event.key);
  const forward = ["ArrowRight", "ArrowUp"].includes(event.key);
  if (!backward && !forward && !["Home", "End"].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  if (!state.videoLoaded || rejectFocusedRangeBoundaryEdit()) return;

  const range = activeRange();
  const amount = reachFor(forward ? "forward" : "backward") * (event.shiftKey ? 5 : 1);
  let value = kind === "start" ? range.start : range.end;
  if (event.key === "Home") value = kind === "start" ? 0 : range.start + MIN_RANGE_SECONDS;
  else if (event.key === "End") value = kind === "start" ? range.end - MIN_RANGE_SECONDS : model().duration;
  else {
    value = timelineProjection().stepSourceByTimeline(
      value,
      amount,
      forward ? "forward" : "backward",
      { start: 0, end: model().duration }
    );
  }

  if (kind === "start") {
    value = clamp(value, 0, range.end - MIN_RANGE_SECONDS);
    setRange(value, range.end, "Adjust Range Start", `Range Start is ${formatTime(value)}.`);
  } else {
    value = clamp(value, range.start + MIN_RANGE_SECONDS, model().duration);
    setRange(range.start, value, "Adjust Range End", `Range End is ${formatTime(value)}.`);
  }
}

function presetStep(value, delta) {
  const current = clamp(Number(value), 0.25, 300);
  if (delta < 0) {
    const candidates = STEP_PRESETS.filter(item => item < current);
    return candidates.at(-1) ?? STEP_PRESETS[0];
  }
  return STEP_PRESETS.find(item => item > current) ?? STEP_PRESETS.at(-1);
}

function commitStepDistance(nextReach, label, options = {}) {
  if (!state.videoLoaded) {
    preferences.stepDistance = normalizeStepDistance(nextReach);
    state.session = createSession({ stepDistance: preferences.stepDistance });
    persistPreferences();
    view.render();
    return false;
  }
  if (options.settle !== false) settleBeforeAction();
  const result = setSessionStepDistance(state.session, nextReach, label);
  if (!result.changed) {
    view.render();
    return false;
  }
  state.session = result.session;
  persistPreferences();
  if (transportIs(TRANSPORT_KIND.IDLE)) panorama?.tick();
  const effective = currentStepDistance();
  setStatus(
    result.stepDistance.mode === STEP_DISTANCE_MODE.ADAPTIVE
      ? `${label}: 1/${Math.round(1 / result.stepDistance.fraction)} of active Range (${Number(effective.forward.toPrecision(6))} Timeline units).`
      : `${label}: ${result.stepDistance.forward} Timeline units.`
  );
  view.render();
  return true;
}

function adjustStepPreset(direction) {
  const current = configuredStepDistance();
  if (current.mode === STEP_DISTANCE_MODE.ADAPTIVE) {
    const index = STEP_FRACTIONS.findIndex(value =>
      Math.abs(value - current.fraction) <= Number.EPSILON
    );
    const start = index >= 0 ? index : 1;
    const nextIndex = clamp(start + direction, 0, STEP_FRACTIONS.length - 1);
    commitStepDistance({
      ...current,
      fraction: STEP_FRACTIONS[nextIndex]
    }, direction < 0 ? "Decrease Adaptive Step" : "Increase Adaptive Step");
    return;
  }
  const amount = presetStep(current.forward, direction);
  commitStepDistance({
    ...current,
    backward: amount,
    forward: amount,
    linked: true
  }, direction < 0 ? "Decrease Step Distance" : "Increase Step Distance");
}

function changeStepSeconds(value) {
  if (!String(value).trim() || !Number.isFinite(Number(value)) || Number(value) <= 0) {
    setStatus("Step distance must be a positive number of Timeline units.", true);
    view.render();
    return;
  }
  const amount = clamp(Number(value), 0.25, 300);
  const current = configuredStepDistance();
  commitStepDistance({
    ...current,
    backward: amount,
    forward: amount,
    linked: true,
    mode: STEP_DISTANCE_MODE.FIXED
  }, "Set Step Distance");
}

function setStepMode(mode) {
  const current = configuredStepDistance();
  const nextMode = mode === STEP_DISTANCE_MODE.ADAPTIVE
    ? STEP_DISTANCE_MODE.ADAPTIVE
    : STEP_DISTANCE_MODE.FIXED;
  commitStepDistance(
    { ...current, mode: nextMode },
    nextMode === STEP_DISTANCE_MODE.ADAPTIVE
      ? "Use Range-relative Step"
      : "Use Manual Step"
  );
}

function setStepFraction(value) {
  const fraction = Number(value);
  if (!STEP_FRACTIONS.some(item => Math.abs(item - fraction) <= Number.EPSILON)) return;
  commitStepDistance({
    ...configuredStepDistance(),
    mode: STEP_DISTANCE_MODE.ADAPTIVE,
    fraction
  }, `Set Adaptive Step to 1/${Math.round(1 / fraction)}`);
}

const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)");

// Inner and Outer Offset are the bounds of one Panorama relation, not two
// independent side settings. 0 < x < y is enforced against the sibling bound.
function changePanoramaBoundary(boundary, value) {
  const parsed = Number(value);
  if (!String(value).trim() || !Number.isFinite(parsed) || parsed <= 0) {
    setStatus("Panorama offset must be a positive number.", true);
    view.render();
    return false;
  }
  const cycle = currentPanoramaCycle();
  const next = { ...cycle, [boundary]: parsed };
  if (parsed < 0.25 || parsed > 300 || next.inner >= next.outer) {
    setStatus("Use offsets from 0.25 to 300 s. Inner offset must be less than Outer offset.", true);
    view.render();
    return false;
  }
  state.panoramaCycle = normalizePanoramaCycle(next);
  persistPreferences();
  panorama?.reconfigureOffset?.();
  setStatus(
    `${boundary === "inner" ? "Inner" : "Outer"} Panorama offset set to ${
      boundary === "inner" ? state.panoramaCycle.inner : state.panoramaCycle.outer
    }s.`
  );
  view.render();
  return true;
}

// Nudge is a source-time operation. There is one implementation regardless of
// whether it is invoked from the Timeline, Guide, keyboard, or pointer.
function frameDuration() {
  const reported = Number(player?.frameDuration?.());
  return Number.isFinite(reported) && reported > 0 ? reported : null;
}

function nudgeQuantum() {
  return frameDuration() ?? normalizeNudgeDistance(state.nudgeDistance);
}

function formatQuantum(value) {
  return `${Number(Number(value).toFixed(3))}s`;
}

function beginNudgeGesture(target, press) {
  const key = nudgeTargetKey(target);
  if (state.nudgeGesture?.key !== key) {
    settleBeforeAction();
    state.nudgeGesture = {
      ...beginStepSequence(snapshotModel(model()), timelineProjection()),
      key,
      target: { kind: target.kind, id: target.id || null },
      offset: 0,
      history: state.session.history,
      future: state.session.future || [],

      changed: false,
      timer: null
    };
  }
  const gesture = state.nudgeGesture;
  if (press) {
    // The first OS repeat can take longer than the tap window.
    window.clearTimeout(gesture.timer);
    gesture.press = press;
  } else {
    deferNudgeSettlement(gesture);
  }
  return gesture;
}

function deferNudgeSettlement(gesture) {
  window.clearTimeout(gesture.timer);
  gesture.press = null;
  gesture.timer = window.setTimeout(settleNudgeGesture, NUDGE_GESTURE_SETTLE_MS);
}

// One continuous wheel series or held-key repetition settles as at most one
// Undo transaction; an exact retained-object round trip has no consequence to
// record.
function settleNudgeGesture() {
  const gesture = state.nudgeGesture;
  if (!gesture) return false;
  window.clearTimeout(gesture.timer);
  state.nudgeGesture = null;
  if (!gesture.changed) return false;
  if (gesture.target?.kind === "current") {
    recordTraversalSequence(gesture.traversalPoints, "nudge-sequence");
  } else {
    // A moving bound can pass Current in the Active Span or Focus.
    recordTraversal(gesture.originModel, { cause: "nudge" });
  }

  const committed = checkpoint(
    state.session,
    gesture.label || "Nudge",
    gesture.originModel
  );
  state.session = committed.session;
  syncActiveSpanPinSelection();
  // The final Nudge already drew the Guide. A checkpoint changes only
  // history. Replacing the controls here interrupts the next action.
  if (gesture.target?.kind !== "current") persistGuide();
  view.render();
  return true;
}

// Source Nudge uses the same Step anchor as a keyboard or pointer sequence.
function stepCurrentBySourceDelta(session, sourceDelta, gesture) {
  const { range, neighborhood } = session.model;
  const destination = clamp(neighborhood.C + sourceDelta, range.start, range.end);
  return stepInSequence(session, sourceDelta < 0 ? "backward" : "forward", gesture, {
    address: destination, amend: true
  });
}

function nudgeTargetKey(target) {
  return `${target.kind}:${target.id || "current"}`;
}

// The one Nudge operation. Timeline Shift-wheel, keyboard, and every Guide
// increment control route through here, so they always agree.
function nudgeTarget(target, direction, options = {}) {
  if (!state.videoLoaded || !currentNeighborhood()) return false;
  const steps = Number.isFinite(options.steps) ? Math.trunc(options.steps) : 1;
  if (!steps) return false;
  const delta = direction * steps * nudgeQuantum();
  const gesture = beginNudgeGesture(target, options.press);
  gesture.wheelPoint = options.wheelPoint;
  const base = {
    model: gesture.originModel,
    history: gesture.history,
    future: gesture.future
  };
  const previous = currentNeighborhood().C;
  let moved;
  if (target.kind === "current") {
    const result = stepCurrentBySourceDelta(state.session, delta, gesture);
    if (!result.changed) return false;
    state.session = advanceStepSequence(result.session, gesture, direction > 0 ? "forward" : "backward");
    gesture.changed = true;
    moved = currentNeighborhood().C - previous;
  } else {
    // Like a wire drag, amend the original geometry. An inward Nudge of
    // a focused boundary must not make the reverse Nudge impossible.
    // Accumulate only the distance actually moved, so a stop has no debt.
    const pin = target.kind === "pin" ? getPin(base.model.guide, target.id) : null;
    if (!pin && target.kind !== "section") return false;
    gesture.label = pin ? "Nudge Pin" : "Nudge Section";
    const requested = gesture.offset + delta;
    const result = pin
      ? moveGuidePin(base, target.id, pin.t + requested, { amend: true })
      : moveGuideSection(base, target.id, requested, { amend: true });
    if (!result.changed && !["unchanged-pin", "unchanged-section"].includes(result.reason)) return false;
    const next = !result.changed ? 0 : pin ? result.value.destination - pin.t : result.value.delta;
    if (sameAddress(next, gesture.offset)) return false;
    moved = next - gesture.offset;
    gesture.offset = next;
    gesture.changed = result.changed;
    state.session = result.session;
  }
  if (!sameAddress(previous, currentNeighborhood().C)) locateAddress(currentNeighborhood().C);
  else panorama?.tick();
  const alignmentChanged = reconcileSelections();
  if (target.kind !== "current" || alignmentChanged) view.renderGuide();
  view.render();
  const amount = frameDuration() && Math.abs(moved - delta) < 1e-9
    ? (steps === 1 ? "one frame" : `${steps} frames`)
    : formatQuantum(Math.abs(moved));
  setStatus(`${gesture.label} ${direction > 0 ? "forward" : "backward"} by ${amount}.`);
  return true;
}

// A Nudge owns one timer. While held it repeats, then waits for another
// tap. Neither a slow first repeat nor a rebuilt row can split its Undo.
const HOLD_REPEAT_DELAY_MS = 380;
const HOLD_REPEAT_INTERVAL_MS = 80;

function pressGuideNudge(control, event, held = false) {
  if (control.disabled || control.isConnected === false) return;
  const target = guideEditTarget(control.dataset.nudgeTarget, control.dataset.nudgeId);
  if (!target) return;
  const direction = Number(control.dataset.nudgeDirection) < 0 ? -1 : 1;
  const press = event.type === "keydown" ? event.code || event.key : event.pointerId;
  function advance(delay = HOLD_REPEAT_INTERVAL_MS) {
    // As for a held Step, the interval includes the work of this Nudge.
    const next = event.type === "click" ? null : window.setTimeout(advance, delay);
    if (!nudgeTarget(target, direction) || next === null) {
      window.clearTimeout(next);
      return;
    }
    const gesture = state.nudgeGesture;
    window.clearTimeout(gesture.timer);
    gesture.press = press;
    gesture.timer = next;
  }
  advance(held ? HOLD_REPEAT_INTERVAL_MS : HOLD_REPEAT_DELAY_MS);
}

function releaseNudge(event) {
  const gesture = state.nudgeGesture;
  if (gesture?.press == null) return;
  if (gesture.press !== (event.type === "keyup" ? event.code || event.key : event.pointerId)) return;
  deferNudgeSettlement(gesture);
}

// The exact manipulable object under the pointer owns the Nudge. An empty
// Timeline nudges Current.
function timelineNudgeTarget(event) {
  const node = event.target;
  // Once an object starts moving it can uncover another grip or bare
  // ground. Turning at the same point continues the same gesture.
  const { wheelPoint, target } = state.nudgeGesture || {};
  if (wheelPoint && wheelPoint.x === event.clientX && wheelPoint.y === event.clientY) return target;
  const pin = node?.closest?.("[data-pin-go]") || node?.closest?.("[data-pin-drag]");
  if (pin) {
    return { kind: "pin", id: pin.dataset.pinGo || pin.dataset.pinDrag };
  }
  const wire = node?.closest?.("[data-section-go]");
  if (wire) return sectionWireOperand(wire, event);
  // A cluster does not identify one Pin. Its menu does.
  if (node?.closest?.("[data-cluster-index]")) return null;
  return { kind: "current" };
}

function selectedNudgeTarget() {
  const selected = state.timelineSelection;
  if (selected?.kind === "pin" && getPin(guide(), selected.id)) {
    return { kind: "pin", id: selected.id };
  }
  if (selected?.kind === "section" && resolveSection(guide(), selected.id)) {
    return { kind: "section", id: selected.id };
  }
  return { kind: "current" };
}

// High-resolution trackpad deltas accumulate until one discrete quantum is
// crossed. The browser default is prevented only for an acquired target.
function withinTimeline(node) {
  // Pin/Section lanes are children of Timeline in the browser and independent
  // semantic surfaces in the DOM harness. Naming them here keeps the ownership
  // rule structural rather than inferring it from a retained object's dataset,
  // which would also match an off-map Guide row.
  return [
    elements.timeline,
    elements["pin-lane"],
    elements["section-lane"],
    elements["pin-cluster-menu"]
  ].some(surface => surface?.contains?.(node));
}

// Wheel deltas arrive in three units and only the first is pixels. Reading them
// all as pixels made a line-reporting device advance by a hundredth of what it
// asked for, which is indistinguishable from a Nudge that does not work.
const WHEEL_LINE_PIXELS = 16;
const WHEEL_PAGE_PIXELS = 400;

function wheelPixels(event) {
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
  const raw = horizontal ? event.deltaX : -event.deltaY;
  if (!Number.isFinite(raw) || raw === 0) return 0;
  if (event.deltaMode === 1) return raw * WHEEL_LINE_PIXELS;
  if (event.deltaMode === 2) return raw * WHEEL_PAGE_PIXELS;
  return raw;
}

function handleNudgeWheel(event) {
  if (!event.shiftKey || !state.videoLoaded || !currentNeighborhood()) return;
  const overTimeline = withinTimeline(event.target);
  if (
    !overTimeline
    && ["INPUT", "SELECT", "TEXTAREA"].includes(event.target?.tagName)
  ) return;
  // Only the Timeline is a spatial acquisition surface for wheel Nudge. Guide
  // rows under an off-map pointer do not silently replace the acquired Timeline
  // operand; without one, off-map space adjusts Current.
  const target = overTimeline ? timelineNudgeTarget(event) : selectedNudgeTarget();
  if (!target) return;
  const raw = wheelPixels(event);
  if (raw === 0) return;
  event.preventDefault?.();
  // A partial turn is progress, not noise.
  //
  // This accumulator used to live on the Nudge gesture, whose job is to batch
  // one continuous series into a single Undo entry and which is therefore
  // discarded 420 ms after the last event. So every scroll gentler than one
  // threshold per event — which is an ordinary trackpad — threw away everything
  // it had accumulated on each pause, and the map never moved however long the
  // reader kept scrolling. Nudge worked when hurried and was dead when not.
  //
  // Reaching a quantum and batching an Undo entry are different jobs, so they
  // no longer share a lifetime. What is carried is a fraction of one Nudge, and
  // it is dropped when the reader changes what they are nudging — not by a
  // clock.
  const key = nudgeTargetKey(target);
  if (state.nudgeWheel?.key !== key) state.nudgeWheel = { key, accumulator: 0 };
  state.nudgeWheel.accumulator += raw;
  const steps = Math.trunc(state.nudgeWheel.accumulator / NUDGE_WHEEL_THRESHOLD);
  if (!steps) return;
  state.nudgeWheel.accumulator -= steps * NUDGE_WHEEL_THRESHOLD;
  // Wheel-up and wheel-right are forward on either axis.
  nudgeTarget(target, steps > 0 ? 1 : -1, {
    steps: Math.abs(steps),
    wheelPoint: overTimeline && Number.isFinite(event.clientX)
      ? { x: event.clientX, y: event.clientY } : null
  });
}

function syncContextControl() {
  elements["automatic-context"].checked = state.automaticContext;
  elements["context-duration"].value = String(state.contextDuration);
  renderPlaybackRateChoices();
}

// Chapters: a creator's chapters offered as candidates.
//
// They are parsed from a pasted description, held only in interface state, and
// never enter the Guide, the projection, or traversal. Navigating one is an
// ordinary Go; composing two is the ordinary extension law; and retaining one
// is the ordinary save, carrying the creator's own title across.
function chapterAt(index) {
  return state.chapters[Number(index)] || null;
}

function chapterLabelFor(chapter) {
  return chapterTitle(chapter) || `Chapter at ${formatTime(chapter.time)}`;
}

function clearChapterError() {
  elements["chapter-source"].removeAttribute("aria-invalid");
  elements["chapter-error"].hidden = true;
  elements["chapter-error"].textContent = "";
}

function offerChapters(event = null) {
  event?.preventDefault?.();
  if (!state.videoLoaded) return;
  const chapters = parseChapters(elements["chapter-source"].value, {
    duration: model().duration
  });
  // A rejected draft leaves the last offer and its map marks intact.
  if (!chapters.length) {
    const message = elements["chapter-error"];
    message.textContent = `Use timestamps from 0:00 to ${formatTime(model().duration)}, one per line.`;
    message.hidden = false;
    elements["chapter-source"].setAttribute("aria-invalid", "true");
    elements["chapter-source"].focus();
    return;
  }
  const keyboard = event?.submitter && event.submitter === document.activeElement;
  clearChapterError();
  state.chapters = chapters;
  elements["chapter-entry"].open = false;
  elements["guide-chapters-panel"].scrollTop = 0;
  view.renderGuide();
  view.render();
  if (keyboard) {
    findGuideAction(elements["chapters-list"], "chapterGo", "0")?.focus({ preventScroll: true });
  }
  setStatus(`Offered ${chapters.length} Chapter${chapters.length === 1 ? "" : "s"}.`);
}

function clearChapters() {
  clearChapterError();
  state.chapters = [];
  state.chaptersShownOnTimeline = false;
  elements["chapter-source"].value = "";
  view.renderGuide();
  view.render();
  setStatus("Cleared the offered Chapters.");
}

// Drawing every Chapter at once answers the question the list cannot: where the
// creator's divisions fall relative to the structure already built. It is a
// drawing and stays one -- the marks are inert, so the only way a Chapter becomes
// something to act on is still to retain it.
function toggleChapterLane() {
  if (!(state.chapters || []).length) return;
  state.chaptersShownOnTimeline = !state.chaptersShownOnTimeline;
  view.renderGuide();
  view.render();
  setStatus(state.chaptersShownOnTimeline ? "Chapter marks shown on the Timeline." : "Chapter marks hidden.");
}

function goToChapter(index, { composing = false, consumeShiftOwner = null } = {}) {
  const chapter = chapterAt(index);
  if (!chapter) return;
  if (composing && extendIntervalToExtent(
    chapter,
    chapterLabelFor(chapter),
    null,
    { consumeShiftOwner }
  )) return;
  settleBeforeAction();
  if (!chapterSpans(chapter)) {
    return moveToAddress(chapter.time, {
      operator: "chapter",
      label: `Go to ${chapterLabelFor(chapter)}`,
      status: destination => `Current is at ${chapterLabelFor(chapter)}, ${formatTime(destination)}.`
    });
  }
  moveToAddress((chapter.start + chapter.end) / 2, {
    operator: "section",
    label: `Go to ${chapterLabelFor(chapter)}`,
    transaction: (sourceSession, _destination, projection) => workFromExtent(sourceSession, chapter, {
      operator: "section",
      label: `Go to ${chapterLabelFor(chapter)}`,
      projection
    }),
    status: destination =>
      `${chapterLabelFor(chapter)} is the Active Span; Current is centered at ${formatTime(destination)}.`
  });
}

// Retention is the moment a candidate becomes structure, and it is the ordinary
// save -- so a retained Chapter is indistinguishable afterwards from one the reader
// drew. The creator's title comes across because it is the thing worth keeping.
function retainChapter(index, keyboard) {
  const chapter = chapterAt(index);
  if (!chapter) return;
  settleBeforeAction();
  const label = chapterTitle(chapter) || "";
  const point = !chapterSpans(chapter);
  if (point) goToChapter(index);
  const kind = point ? "pin" : "section";
  const saved = point ? pinSessionCurrent(state.session, label, state.guideSelection)
    : saveExtentAsSection(state.session, chapter, label, "chapter");
  const target = saved.value?.[kind];
  if (saved.reason === "ambiguous-pin") {
    selectGuideTab("pins");
    return setStatus("Several Pins share this Address. Select one in Guide.");
  }
  if (!target) return setStatus("Could not retain this Chapter.", true);
  selectTimelineRetained({ kind, id: target.id });
  if (saved.changed) {
    accept(saved, {
      effect: false,
      status: `Retained ${chapterLabelFor(chapter)} as a ${point ? "Pin" : "Section"}.`
    });
  } else {
    reconcileSelections();
    view.renderGuide();
    view.render();
    setStatus(point ? "That Address already holds a Pin." : "That extent is already a retained Section.");
  }
  selectGuideTab(`${kind}s`);
  if (keyboard && guideIsOpen()) {
    findGuideAction(elements[`${kind}s-list`], `${kind}Go`, target.id)?.focus({ preventScroll: true });
  }
}

const GUIDE_TABS = ["sections", "pins", "chapters"];

function selectGuideTab(tab, { focus = false } = {}) {
  const names = GUIDE_TABS;
  const resolved = names.includes(tab) ? tab : "sections";
  if (resolved !== state.guideTab) view.clearPreview();
  state.guideTab = resolved;
  for (const name of names) {
    const active = name === resolved;
    const tabElement = elements[`guide-tab-${name}`];
    tabElement.classList.toggle("active", active);
    tabElement.setAttribute("aria-selected", String(active));
    tabElement.tabIndex = active ? 0 : -1;
    elements[`guide-${name}-panel`].hidden = !active;
  }
  if (focus) elements[`guide-tab-${resolved}`]?.focus?.({ preventScroll: true });
  view.revealGuideSelection();
}

function compactGuideLayout() {
  return window.matchMedia?.("(max-width: 900px)")?.matches === true;
}

function guideIsOpen() {
  return state.railMode === "guide"
    || (state.railMode === "auto" && state.initialRail === "guide" && !state.compactGuide);
}

function compactGuideOpen() {
  return state.compactGuide && state.railMode === "guide";
}

function applyGuideState({ focus = false } = {}) {
  const compact = state.compactGuide;
  const open = state.railMode !== null;
  const panel = elements["guide-panel"];
  const rail = elements["command-workspace"];
  const guideVisible = guideIsOpen();
  if (!guideVisible) view.clearPreview();
  const controlsVisible = compact || (open && !guideVisible);
  panel.classList.toggle("is-open", compact && guideVisible);
  panel.hidden = !compact && !guideVisible;
  panel.inert = !guideVisible;
  panel.setAttribute("aria-hidden", String(!guideVisible));
  for (const id of ["parameter-panel", "navigation-panel"]) {
    elements[id].hidden = !controlsVisible;
  }
  rail.classList.toggle("mode-guide", !compact && guideVisible);
  rail.classList.toggle("mode-controls", !compact && controlsVisible);
  rail.classList.toggle("is-collapsed", !compact && !open);
  rail.inert = !compact && !open;
  elements["reader-column"].classList.toggle("rail-collapsed", !compact && !open);
  elements["guide-toggle"].setAttribute("aria-expanded", String(guideVisible));
  elements["operator-toggle"].setAttribute(
    "aria-expanded",
    String(!compact && controlsVisible)
  );
  elements["guide-scrim"].hidden = !(compact && guideVisible);
  panel.setAttribute("role", compact ? "dialog" : "region");
  if (compact && guideVisible) panel.setAttribute("aria-modal", "true");
  else panel.removeAttribute("aria-modal");
  document.body?.classList?.toggle("guide-open", compact && guideVisible);
  // The compact Guide is a true modal surface: pointer, keyboard, and assistive
  // technology must not continue into the obscured reader or loading controls.
  for (const id of [
    "player-panel",
    "timeline-panel",
    "parameter-panel",
    "navigation-panel"
  ]) {
    elements[id].inert = compact && guideVisible;
  }
  elements["load-bar"].inert = compact && guideVisible;
  if (state.videoLoaded) view.resizeTimeline();
  if (guideVisible) view.revealGuideSelection();
  // Opening a rail locates its controls. It must not give Space to an
  // unchosen tab or Shift layer. Tab enters the controls from the heading.
  if (focus) {
    const start = guideVisible ? (compact ? "guide-close" : "guide-heading") : "navigation-heading";
    elements[start].focus({ preventScroll: true });
  }
}

// A default side rail must not become a modal sheet over the reader.
// Preserve an explicit choice or an edit already in progress.
function syncGuideLayout() {
  const compact = compactGuideLayout();
  const entering = compact && !state.compactGuide;
  const editingGuide = elements["guide-panel"].contains?.(document.activeElement) || guideDialogOpen();
  if (entering && editingGuide && state.railMode === "auto") state.railMode = "guide";
  const movingIntoModal = entering && !editingGuide;
  const losingCloseButton = !compact && state.compactGuide
    && document.activeElement === elements["guide-close"];
  state.compactGuide = compact;
  applyGuideState({
    focus: state.railMode === "guide" && (movingIntoModal || losingCloseButton)
  });
}

function openRail(mode) {
  state.railReturnFocus = document.activeElement;
  state.railMode = mode;
  if (mode === "guide") selectGuideTab(state.guideTab);
  applyGuideState({ focus: true });
  if (mode === "controls") revealOperators();
}

function revealOperators() {
  elements["command-workspace"].scrollTop = 0;
  if (!state.compactGuide) return;
  elements["navigation-panel"].scrollIntoView?.({ block: "start" });
  // On short phones scrollIntoView can move both the tools and the page.
  // Leave the tools where they are and keep the running pair within reach.
  const capture = elements["retain-panorama-window"];
  if (!capture.disabled && elements["reader-tools"].clientHeight > 0) {
    const top = capture.getBoundingClientRect().top;
    if (top < 4) window.scrollBy(0, top - 4);
  }
}

function closeRail() {
  const returnFocus = state.railReturnFocus
    || (document.activeElement === elements["guide-close"] ? elements["guide-toggle"] : null);
  state.railReturnFocus = null;
  state.railMode = null;
  applyGuideState();
  returnFocus?.focus?.({ preventScroll: true });
}

function closeCompactGuideAfterSelection() {
  if (compactGuideOpen()) closeRail();
}

function toggleGuide() {
  if (state.compactGuide !== compactGuideLayout()) syncGuideLayout();
  if (guideIsOpen()) closeRail();
  else openRail("guide");
}

function toggleControls() {
  if (state.compactGuide !== compactGuideLayout()) syncGuideLayout();
  if (!state.compactGuide && state.railMode !== null && !guideIsOpen()) closeRail();
  else openRail("controls");
}

function toggleRangeTools() {
  elements["range-tools"].open = !elements["range-tools"].open;
  elements["range-state"].setAttribute("aria-expanded", String(elements["range-tools"].open));
}

function cancelActiveRippleObservation() {
  settleTransport();
  setStatus(
    `Ripple cancelled. Current remains ${formatTime(currentNeighborhood().C)}.`
  );
  return true;
}

// Escape is the universal cancel. A live direct manipulation owns it first, so
// the same key that abandons a drag never also closes the surface behind it.
function cancelActiveManipulation() {
  // Pointer-owned direct manipulation is physically topmost while held.
  if (state.currentDrag) {
    finishCurrentDrag({ pointerId: state.currentDrag.pointerId }, { cancel: true });
    return true;
  }
  if (state.guideDrag) {
    finishGuideDrag({ pointerId: state.guideDrag.pointerId }, { cancel: true });
    return true;
  }
  if (state.dragHandle) {
    cancelRangeDrag();
    return true;
  }
  if (stopRepeatingMovement()) return true;
  // Ghost is next because its Candidate is still provisional. An active Ripple
  // follows it; ordinary observation belongs to the transport tier below.
  if (state.ghostGesture) {
    cancelGhostGesture({ restore: true });
    return true;
  }
  if (rippleOwnsContext()) return cancelActiveRippleObservation();
  return false;
}

function stopOrClose() {
  // Escape resolves only the topmost active layer. Repeated presses move outward
  // predictably instead of collapsing unrelated state in one action.
  if (isTransportActive(state.transport)) {
    settleTransport();
    setStatus("Observation stopped.");
    return true;
  }
  if (guideDialogOpen()) return closeGuideDialog();
  if (!elements["pin-cluster-menu"].hidden) {
    view.closePinClusterMenu({ restoreFocus: true });
    view.render();
    return true;
  }
  if (compactGuideOpen()) {
    closeRail();
    return true;
  }
  view.clearPreview();
  setStatus("Ready.");
  view.render();
  return false;
}

function reclaimCenterKeyboardFocus() {
  if (!player?.releaseKeyboardFocus?.(document.activeElement)) return false;
  window.focus?.();
  return true;
}

function releasePointerControlFocus(event) {
  for (let control = event.target; control && control !== document.body; control = control.parentElement) {
    if (!["BUTTON", "SUMMARY"].includes(control.tagName)
      && control.getAttribute?.("role") !== "button") continue;
    if (document.activeElement === control) control.blur?.();
    return;
  }
}

// Which keystrokes are the map's, decided by what a control does with a key
// rather than by which tag it happens to be.
//
// This was a tagName test — INPUT, SELECT or TEXTAREA owned the keyboard —
// which is not the same question. A checkbox swallowed every operator despite
// being unable to receive a character, and a <select> kept them for as long as
// it held focus, which is forever: it survives the rebuild its own edit causes.
// So setting a Section Weighting, or enabling Textured Playback,
// silently disarmed the whole map until the reader clicked the Timeline again,
// with nothing on screen to say why. The tag was enforcing a rule that belongs
// to the keystroke.
//
// Only text can be typed into. A <select> is not text: it is chosen from, and
// while its list is open the page receives no keys at all — the browser's popup
// takes them. So any key that reaches this document while a <select> is focused
// is a key that <select> already declined, and it belongs to the map. Keyboard
// reach is unharmed: Space still opens the list (below), the arrows inside it
// are the popup's, and Enter still commits. What is gone is only the closed
// select's silent arrow-and-type-ahead editing, which cost every hotkey on the
// map to keep. Operators preventDefault the keys they claim, so no press both
// acts on the map and moves a selection.
const TEXTLESS_INPUT_TYPES = new Set([
  "button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"
]);

// Textless is not the same as inert: these answer Space, so Space stays theirs.
const SPACE_ACTIVATED_INPUT_TYPES = new Set([
  "button", "checkbox", "file", "image", "radio", "reset", "submit"
]);

function inputType(element) {
  return String(element?.type || "text").toLowerCase();
}

function ownsKeyboard(element) {
  if (!element) return false;
  if (element.isContentEditable === true) return true;
  const tag = element.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  return !TEXTLESS_INPUT_TYPES.has(inputType(element));
}

function initializePlayerApi() {
  if (player || !isYouTubeApiReady()) return;
  player = createYouTubePlayer("player", {
    events: {
      onReady: () => {
        state.playerReady = true;
        clearTimeout(apiWaitTimer);
        setStatus("YouTube ready. Paste a link and press Enter. Guides are saved in this browser.");
        preparePendingVideo();
      },
      onStateChange: handlePlayerStateChange,
      onPlaybackRateChange: handlePlaybackRateChange,
      onAutoplayBlocked: handleAutoplayBlocked,
      onError: handlePlayerError
    }
  });
  panorama = createPanoramaController({
    document,
    getSnapshot: (sample = playerSnapshot()) => {
      const center = observationSnapshot(sample);
      return {
        videoLoaded: state.videoLoaded,
        videoId: state.videoId,
        current: presentationModel(state).neighborhood?.C ?? 0,
        range: activePanoramaRange(),
        // Step Panorama offsets are physical observation settings. They are
        // intentionally independent from the semantic Step Distance.
        stepDistance: currentPanoramaOffsets(),
        panoramaCycle: currentPanoramaCycle(),
        // The application resolves the ambient Frame owner and supplies exact
        // source Addresses. The Panorama controller never imports timeline
        // projection, operator arithmetic, or Context math.
        panoramaFrame: panoramaOperatorPreview(center),
        transport: state.transport,
        // The Panorama decides whether a complete Panorama triplet exists, so it
        // needs the ladder the adapter actually offers. Without it every Center
        // rate but 1x reads as uncertain and the Panorama suspends -- which is
        // exactly what Textured Playback was supposed to stop doing.
        availableRates: offeredRates(),
        pendingStep: Boolean(state.pendingStep),
        dragging: Boolean(
          state.dragHandle || state.guideDrag?.moved || state.currentDrag?.moved
        ),
        sample,
        center,
        playerState: state.playerState
      };
    },
    getPreferences: () => ({
      panoramaEnabled: state.panoramaEnabled,
      tailVisible: state.tailVisible,
      leadVisible: state.leadVisible,
      sideRateStep: currentPanoramaCycle().rate,
      reducedMotion: motionPreference?.matches === true
    }),
    setPreferences: patch => {
      if (Object.hasOwn(patch, "panoramaEnabled")) state.panoramaEnabled = Boolean(patch.panoramaEnabled);
      if (Object.hasOwn(patch, "tailVisible")) state.tailVisible = Boolean(patch.tailVisible);
      if (Object.hasOwn(patch, "leadVisible")) state.leadVisible = Boolean(patch.leadVisible);
      if (Object.hasOwn(patch, "sideRateStep")) {
        state.panoramaCycle = normalizePanoramaCycle({
          ...currentPanoramaCycle(),
          rate: patch.sideRateStep
        });
      }
      persistPreferences();
    },
    onChange: (panoramaState, sample) => {
      state.panorama = panoramaState;
      view.render(sample);
    },
    formatTime,
    formatClock
  });
  if (pollTimer === null) pollTimer = window.setInterval(pollPlayer, POLL_MS);
}

// The first request starts before Load. A failed request must leave the
// same button able to retry, and a slow one must receive only the last URL.
function requestPlayerApi() {
  if (isYouTubeApiReady()) return initializePlayerApi();
  if (apiScript) return;
  const script = document.createElement("script");
  apiScript = script;
  script.src = "https://www.youtube.com/iframe_api";
  script.addEventListener("error", () => {
    if (apiScript !== script || state.playerReady) return;
    clearTimeout(apiWaitTimer);
    script.remove?.();
    apiScript = null;
    setStatus("YouTube could not connect. Check your connection and choose Load to retry.", true);
  });
  document.head.appendChild(script);
}

window.onYouTubeIframeAPIReady = initializePlayerApi;
requestPlayerApi();

// Loading
elements["load-video"].addEventListener("click", () => {
  const parsed = parseYouTubeUrl(elements["youtube-url"].value);
  if (!parsed) {
    setStatus("Enter a valid YouTube watch, Shorts, live, embed, youtu.be link, or video ID.", true);
    return;
  }
  // Submitting with Enter otherwise leaves the URL field consuming every
  // following operator. An invalid link stays focused for correction.
  if (document.activeElement === elements["youtube-url"]) elements["youtube-url"].blur();
  pendingLoad = createLoadRequest(parsed);
  if (!state.playerReady) {
    setStatus("Waiting for the YouTube API…");
    clearTimeout(apiWaitTimer);
    apiWaitTimer = window.setTimeout(() => {
      if (!state.playerReady && pendingLoad) {
        setStatus("YouTube is slow to respond. Check your connection or reload the page.", true);
      }
    }, 10000);
    requestPlayerApi();
    return;
  }
  preparePendingVideo();
});
elements["youtube-url"].addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing || event.repeat) return;
  event.preventDefault();
  elements["load-video"].click();
});

// Timeline and Range. Escape can precede the physical release by seconds.
// A new pointer press, not a timer, distinguishes a new intent from the
// compatibility click following a drag. Keyboard activation has detail zero.
document.addEventListener("pointerdown", event => {
  if (pointerDrag()) {
    event.stopImmediatePropagation?.();
    return;
  }
  state.suppressDragClick = false;
  timelineRelease = null;
}, true);
document.addEventListener("click", event => {
  if (!event.detail || (!state.suppressDragClick && !pointerDrag())) return;
  event.preventDefault();
  event.stopImmediatePropagation?.();
}, true);
elements.timeline.addEventListener("click", handleTimelineClick);
elements.timeline.addEventListener("pointerup", event => {
  if (event.isPrimary && event.button === 0 && bareTimeline(event)) {
    timelineRelease = { id: event.pointerId, x: event.clientX };
  }
});
// Remember the hand, not a previous operand. Shift can arrive after the
// pointer stops. A moving grip is resolved by the same rule as a wheel turn.
function readMap(event) {
  if (event.pointerType === "touch" || event.buttons || !event.isPrimary) return;
  // The pointer can be retargeted when Current arrives. Only a fresh
  // motion asks the ruler a new question after a click, Ripple or drag.
  const bare = bareTimeline(event);
  if (bare && event.type !== "pointermove") return leaveMap();
  const { target, clientX, clientY } = event;
  mapPoint = { target, clientX, clientY };
  view.readRuler(bare ? clientX : null);
  if (state.shiftKeyHeld || state.carryModifier) view.readMapAction();
}
function leaveMap() {
  mapPoint = null;
  view.readRuler(null);
  if (state.shiftKeyHeld || state.carryModifier) view.readMapAction();
}
for (const type of ["pointerover", "pointermove", "pointerup"]) {
  elements.timeline.addEventListener(type, readMap);
}
for (const type of ["pointerdown", "pointerleave", "pointercancel"]) {
  elements.timeline.addEventListener(type, leaveMap);
}
function moveTimelineGrip(event) {
  const drag = pointerDrag();
  if (!drag || !Number.isFinite(event.clientX) || event.pointerId !== drag.pointerId) return;
  if (event.clientX === (drag.lastX ?? drag.originClientX)) return;
  if (state.dragHandle) updateRangeDrag(event);
  else if (state.guideDrag) updateGuideDrag(event);
  else if (state.currentDrag) updateCurrentDrag(event);
}
for (const surface of [elements.timeline, document]) {
  surface.addEventListener("pointermove", event => {
    if (surface === document && elements.timeline.contains?.(event.target)) return;
    moveTimelineGrip(event);
  });
  surface.addEventListener("pointerup", event => {
    // A quick release can overtake the last pointermove.
    moveTimelineGrip(event);
    finishRangeDrag(event);
    finishGuideDrag(event);
    finishCurrentDrag(event);
  });
  surface.addEventListener("pointercancel", event => {
    cancelRangeDrag(event);
    finishGuideDrag(event, { cancel: true });
    finishCurrentDrag(event, { cancel: true });
  });
}
// Current is its own gesture owner. Acquiring it on pointer-down keeps the
// Timeline from interpreting the same press as a generic Go.
elements["current-marker"].addEventListener("pointerdown", beginCurrentDrag);
// One wheel route owns Shift-wheel everywhere. Only target resolution differs:
// the object under the Timeline pointer, or the acquired operand/Current away
// from it. Accumulation, direction, quantum and Undo settlement are identical.
// Ghost Traversal. Holding G alone costs nothing. An arrow press or
// a whole wheel notch begins the read and captures one Anchor.
function beginGhostGesture() {
  if (!state.videoLoaded || !currentNeighborhood()) return false;
  // Anything still in flight becomes exact first, and is recorded, so the
  // gesture reads a stream that already contains the movement that led here.
  // This is why activation waits for a whole earned quantum: settling live
  // Playback because a trackpad twitched would be a real cost paid for an
  // intention the reader never expressed.
  settleBeforeAction({ ghost: false });
  const anchor = currentNeighborhood().C;
  const originModel = snapshotModel(model());
  const projection = timelineProjection();
  const stepDistance = effectiveStepDistance(model().stepDistance, activeRange(), projection);
  // Ghost always freezes one stream. Ripple endpoints are appended to its
  // forward side; they never select a separate reader or a different gesture.
  const futureEntries = availableTraversalProspects(state.traversalProspects, {
    generation: state.sourceGeneration,
    range: activeRange()
  });
  const read = beginGhostRead(state.traversalTrace, {
    current: anchor,
    frozenStreamEnd: state.traversalTrace.records.length,
    futureEntries,
    range: activeRange(),
    projection,
    stepDistance
  });
  state.ghostGesture = {
    anchor,
    candidate: anchor,
    frozenTraceRead: read,
    originModel,
    previewSession: state.session,
    projection,
    sourcePosition: null,
    visitedMinimum: anchor,
    visitedMaximum: anchor,
    lastSourceDirection: null,
    changed: false
  };
  return true;
}

function handleGhostWheel(event) {
  if (!state.ghostKeyHeld || !state.videoLoaded) return false;
  const raw = wheelPixels(event);
  if (!raw) return false;
  state.ghostWheel ??= { accumulator: 0 };
  state.ghostWheel.accumulator += raw;
  const earned = Math.trunc(state.ghostWheel.accumulator / NUDGE_WHEEL_THRESHOLD);
  event.preventDefault?.();
  // Below the threshold nothing at all has happened yet -- no Anchor, no settled
  // Playback, no frozen stream. Arming is free and staying armed is free; only a
  // whole quantum is a request.
  if (!earned) return true;
  // One turn of the wheel is one occurrence, and the surplus is dropped.
  //
  // Nudge carries its remainder because a Nudge is a quantum of source time and
  // four of them is simply four frames. An occurrence is not a quantum: it is a
  // place the reader has been, and the stop condition is recognising one. A
  // mouse detent reports about 100px against a 24px threshold, so sharing
  // Nudge's arithmetic would recall four moments per detent and make it
  // impossible to stop at the one that clicks.
  return moveGhost(earned > 0 ? "forward" : "backward");
}

function moveGhost(userDirection) {
  if (!state.ghostGesture && !beginGhostGesture()) return false;
  // Switching input devices must not inherit a partial wheel notch.
  state.ghostWheel = null;
  const gesture = state.ghostGesture;
  // Forward in encounter order can run either way through source time.
  const candidate = moveGhostRead(state.traversalTrace, gesture.frozenTraceRead, userDirection);
  if (!candidate.changed) {
    if (candidate.reason === "range-blocked") {
      setStatus("Ghost history continues outside the active Range. Unfocus or widen Range to continue.");
    } else {
      setStatus(userDirection === "backward"
        ? "Ghost is at the beginning of the Traversal Trace."
        : "Ghost is at the forward end of the Traversal Trace.");
    }
    return true;
  }
  const result = ghostTraverse(gesture.previewSession, candidate.address, {
    anchor: gesture.anchor,
    direction: userDirection,
    originNeighborhood: gesture.originModel.neighborhood,
    originNeighborhoodBasis: gesture.originModel.neighborhoodBasis,
    projection: gesture.projection,
    amend: true
  });
  if (!result.changed) return true;
  gesture.lastSourceDirection = candidate.address > gesture.candidate ? "forward" : "backward";
  gesture.previewSession = result.session;
  gesture.candidate = candidate.address;
  gesture.frozenTraceRead = candidate.read;
  gesture.sourcePosition = candidate.cursor;
  gesture.visitedMinimum = Math.min(gesture.visitedMinimum, candidate.address);
  gesture.visitedMaximum = Math.max(gesture.visitedMaximum, candidate.address);
  gesture.changed = true;

  // Recognition may need a second of motion and sound. Reuse the existing
  // window across notches. With Context off, scan silently frame by frame.
  if (state.automaticContext) {
    startContext(candidate.address, { retarget: transportIs(TRANSPORT_KIND.CONTEXT) });
  } else {
    locateAddress(candidate.address, { preservePanorama: true });
  }
  const { index, positions } = candidate.read;
  setStatus(
    `Ghost ${userDirection === "backward" ? "back" : "forward"} · ${
      formatTime(candidate.address)
    } · ${index + 1} of ${positions.length} · anchored at ${formatTime(gesture.anchor)}.`
  );
  view.render();
  return true;
}

// Release accepts one Candidate. A Ripple-contributed future settles through
// canonical Go and consumes its exact identity. A historical Candidate keeps
// the Ghost-built semantic relation, checkpoints once, and appends the ordinary
// Anchor-to-Candidate movement to the chronological Trace.
function settleGhostGesture() {
  const gesture = state.ghostGesture;
  state.ghostGesture = null;
  state.ghostWheel = null;
  if (!gesture?.changed) return false;
  const prospect = gesture.sourcePosition?.prospect;
  if (prospect) {
    const result = goTo(state.session, prospect?.address, {
      operator: "go",
      label: "Ghost Traverse",
      projection: gesture.projection
    });
    if (!result.changed) {
      locateAddress(gesture.anchor);
      view.render();
      return false;
    }
    const accepted = accept(result, {
      effect: false,
      status: `Ghost moved Current to ${formatTime(prospect.address)}.`
    });
    if (!accepted) {
      locateAddress(gesture.anchor);
      view.render();
      return false;
    }
    const consumed = consumeTraversalProspect(
      state.traversalProspects,
      prospect.id
    );
    if (consumed.changed) state.traversalProspects = consumed.state;
    view.render();
    return true;
  }
  // This is the first semantic assignment in the gesture. Each earlier
  // occurrence lived only in the Ghost Candidate preview above.
  state.session = gesture.previewSession;
  const settled = settleGhostSequence(state.session, gesture);
  if (settled.changed) state.session = settled.session;
  state.session = checkpoint(state.session, "Ghost Traverse", gesture.originModel).session;
  recordTraversal(gesture.originModel, { cause: "ghost-traverse" });
  syncActiveSpanPinSelection();
  view.renderGuide();
  view.render();
  return true;
}

// Escape during a gesture restores the world exactly as it was, including the
// history and future the gesture was amending against, and appends nothing.
function cancelGhostGesture({ restore = true } = {}) {
  const gesture = state.ghostGesture;
  state.ghostGesture = null;
  state.ghostWheel = null;
  state.ghostKeyHeld = false;
  if (!gesture) return false;
  if (restore && gesture.changed) {
    // Session never left the accepted Anchor; only physical candidate
    // presentation needs to be restored.
    locateAddress(gesture.anchor);
    syncActiveSpanPinSelection();
    view.renderGuide();
    view.render();
  }
  return true;
}

// One wheel, one Ghost stream. Ghost takes precedence whenever G is held; otherwise
// the wheel belongs to Nudge exactly as before.
function handleReaderWheel(event) {
  if (event.ctrlKey || event.metaKey || pointerDrag() || guideDialogOpen() || compactGuideOpen()) return;
  if (state.ghostKeyHeld && handleGhostWheel(event)) return;
  handleNudgeWheel(event);
}

document.addEventListener("wheel", handleReaderWheel, { passive: false });
elements["range-start-handle"].addEventListener("pointerdown", event => beginRangeDrag("start", event));
elements["range-end-handle"].addEventListener("pointerdown", event => beginRangeDrag("end", event));
elements["range-start-handle"].addEventListener("keydown", event => adjustRangeHandle("start", event));
elements["range-end-handle"].addEventListener("keydown", event => adjustRangeHandle("end", event));
elements["range-start-handle"].addEventListener("lostpointercapture", event => {
  if (state.dragHandle?.kind === "start" && event.buttons === 0) finishRangeDrag(event);
});
elements["range-end-handle"].addEventListener("lostpointercapture", event => {
  if (state.dragHandle?.kind === "end" && event.buttons === 0) finishRangeDrag(event);
});
elements["pin-lane"].addEventListener("click", event => {
  const pinButton = event.target.closest("[data-pin-go]");
  if (pinButton) {
    event.stopPropagation();
    goToPin(
      getPin(guide(), pinButton.dataset.pinGo),
      "pin",
      { carryRetained: event.altKey === true }
    );
    return;
  }
  const clusterButton = event.target.closest("[data-cluster-index]");
  if (clusterButton) {
    event.stopPropagation();
    const cluster = view.clusterAt(Number(clusterButton.dataset.clusterIndex));
    if (cluster) view.openPinClusterMenu(cluster, clusterButton);
  }
});
elements["pin-lane"].addEventListener("pointerdown", event => {
  const clusterButton = event.target.closest("[data-cluster-index]");
  if (clusterButton && !clusterButton.dataset.pinGo) {
    event.preventDefault();
    event.stopPropagation();
    const cluster = view.clusterAt(Number(clusterButton.dataset.clusterIndex));
    if (cluster) view.openPinClusterMenu(cluster, clusterButton);
    return;
  }
  const pinButton = event.target.closest("[data-pin-go]");
  if (!pinButton) return;
  event.stopPropagation();
  beginGuideDrag("pin", pinButton.dataset.pinGo, event, {
    origin: "timeline",
    threshold: 8
  });
});
elements["section-lane"].addEventListener("click", event => {
  const body = event.target.closest("[data-section-go]");
  if (body) {
    event.stopPropagation();
    selectSectionAsActiveSpan(
      body.dataset.sectionGo,
      { carryRetained: event.altKey === true }
    );
  }
});
// The end quarters move the endpoint Pins. Weight can bring the source
// midpoint dot into either quarter. Leave room to pick up the whole Section
// there, keeping a grip at each visible end even on a very short wire.
function sectionWireRole(body, event) {
  const { left, width } = body.getBoundingClientRect();
  if (!(width > 0)) return "midpoint";
  const x = event.clientX - left;
  const dot = body.querySelector(".timeline-section-midpoint")?.getBoundingClientRect();
  const middle = dot && dot.width < width ? dot.left + dot.width / 2 - left : width / 2;
  const clearance = Math.min(width / 4, dot?.width || 0);
  const grip = distance => clamp(distance - clearance, clearance, width / 4);
  if (x <= grip(middle) && !body.classList.contains("continues-before")) return "start";
  if (width - x <= grip(width - middle) && !body.classList.contains("continues-after")) return "end";
  return "midpoint";
}

function sectionWireOperand(body, event) {
  const section = resolveSection(guide(), body.dataset.sectionGo);
  if (!section) return null;
  const role = sectionWireRole(body, event);
  if (role === "midpoint") return { kind: "section", id: section.id };
  const id = role === "start" ? section.startPinId : section.endPinId;
  return { kind: "pin", id, sectionId: section.id };
}

function previewWireGrip(event) {
  if (pointerDrag() || event.pointerType === "touch") return;
  const body = event.target.closest("[data-section-go]");
  if (!body) return;
  const role = sectionWireRole(body, event);
  if (body.dataset.grip !== role) body.dataset.grip = role;
}
elements["section-lane"].addEventListener("pointerover", previewWireGrip);
elements["section-lane"].addEventListener("pointermove", previewWireGrip);

elements["section-lane"].addEventListener("pointerdown", event => {
  const body = event.target.closest("[data-section-go]");
  if (!body) return;
  const target = sectionWireOperand(body, event);
  if (!target) return;
  event.stopPropagation();
  beginGuideDrag(target.kind, target.id, event, { sectionId: target.sectionId });
});
function activatePinClusterChoice(button, event) {
  if (!button) return false;
  event.stopPropagation();
  const pinId = button.dataset.pinGo;
  view.closePinClusterMenu();
  goToPin(
    getPin(guide(), pinId),
    "pin",
    { carryRetained: event.altKey === true }
  );
  view.focusTimelinePin(pinId);
  return true;
}

elements["pin-cluster-menu"].addEventListener("pointerdown", event => {
  const button = event.target.closest("[data-pin-drag]");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  beginGuideDrag("pin", button.dataset.pinDrag, event, {
    origin: "cluster-menu",
    threshold: 8
  });
});

elements["pin-cluster-menu"].addEventListener("click", event => {
  const button = event.target.closest("[data-pin-go]");
  if (!button) return;
  activatePinClusterChoice(button, event);
});
elements["pin-cluster-menu"].addEventListener("keydown", event => {
  const buttons = [...elements["pin-cluster-menu"].querySelectorAll("[role=menuitem]")];
  if (!buttons.length) return;
  const index = Math.max(0, buttons.indexOf(document.activeElement));
  let next = null;
  if (event.key === "ArrowDown" || event.key === "ArrowRight") {
    next = (index + 1) % buttons.length;
  } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
    next = (index + buttons.length - 1) % buttons.length;
  }
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = buttons.length - 1;
  else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    view.closePinClusterMenu({ restoreFocus: true });
    return;
  }
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  buttons[next].focus();
});

document.addEventListener("pointerdown", event => {
  if (elements["pin-cluster-menu"].hidden) return;
  if (
    event.target.closest?.(".pin-cluster-menu")
    || event.target.closest?.("[data-cluster-index]")
  ) return;
  view.closePinClusterMenu();
});

elements["range-start-here"].addEventListener("click", () => {
  if (rejectFocusedRangeBoundaryEdit()) return;
  setRange(null, activeRange().end, "Set Range Start");
});
elements["range-end-here"].addEventListener("click", () => {
  if (rejectFocusedRangeBoundaryEdit()) return;
  setRange(activeRange().start, null, "Set Range End");
});
elements["go-range-start"].addEventListener("click", event => {
  moveToAddress(activeRange().start, {
    operator: "rangeStart",
    label: "Go to Range Start",
    carryRetained: event.altKey === true,
    status: destination => `Moved to Range Start at ${formatTime(destination)}.`
  });
});
elements["range-midpoint"].addEventListener("click", event => {
  const middle = timelineProjection().timelineMidpoint(
    activeRange().start,
    activeRange().end
  );
  moveToAddress(middle, {
    operator: "rangeMidpoint",
    label: "Go to Timeline Midpoint",
    carryRetained: event.altKey === true,
    status: destination => `Moved to Timeline midpoint at ${formatTime(destination)}.`
  });
});
elements["go-range-end"].addEventListener("click", event => {
  moveToAddress(activeRange().end, {
    operator: "rangeEnd",
    label: "Go to Range End",
    carryRetained: event.altKey === true,
    status: destination => `Moved to Range End at ${formatTime(destination)}.`
  });
});
elements["full-video-range"].addEventListener("click", () => {
  if (rejectFocusedRangeBoundaryEdit()) return;
  setRange(0, model().duration, "Full Video Range", "Restored Full Video Range.");
});

// Navigation and observation

elements["refine-backward"].addEventListener("click", event => {
  const latchedMatrix = event.shiftKey !== true && state.shiftLayers.matrix;
  const local = event.shiftKey === true || latchedMatrix;
  refine("backward", {
    local,
    carryRetained: event.altKey === true
  });
  if (latchedMatrix) consumeShiftLayer("matrix");
});
elements["refine-forward"].addEventListener("click", event => {
  const latchedMatrix = event.shiftKey !== true && state.shiftLayers.matrix;
  const local = event.shiftKey === true || latchedMatrix;
  refine("forward", {
    local,
    carryRetained: event.altKey === true
  });
  if (latchedMatrix) consumeShiftLayer("matrix");
});
elements.reopen.addEventListener("click", reopenFully);
elements["switch-end"].addEventListener("click", event => {
  switchActiveEnd({
    carryRetained: event.altKey === true
  });
});
elements.release.addEventListener("click", releaseActiveSpan);
// Retain resolves Current into a Pin or, when Shift actually supplies the matrix
// layer, resolves the positive Active Span into a Section.
elements.retain.addEventListener("click", event => {
  const latchedMatrix = event.shiftKey !== true && state.shiftLayers.matrix;
  if (event.shiftKey || latchedMatrix) {
    retainSectionFromSource(event, { source: "active-span", useFormLabel: false });
    if (latchedMatrix) consumeShiftLayer("matrix");
    return;
  }
  retainCurrentAsPin(event, { useFormLabel: false });
});
elements["weight-relaxation-toggle"].addEventListener("click", toggleWeightRelaxation);
elements["focus-toggle"].addEventListener("click", focusOrUnfocus);
elements["shift-layer-toggle"].addEventListener("click", () => {
  state.shiftLayers.matrix = !state.shiftLayers.matrix;
  view.renderGuide();
  view.render();
});
elements["return-action"].addEventListener("click", undoLastAction);
elements["redo-action"].addEventListener("click", redoLastAction);
elements["center-transport-surface"].addEventListener("click", event => {
  // Only the physical modifier reaches the play command. An armed Guide or
  // matrix layer is a claim about that surface's next click, not about transport.
  toggleNativePlayback({ fast: event.shiftKey === true });
});

const directionalStep = (direction, carry = false) => event => {
  const physicalShift = event?.shiftKey === true;
  // A latch modifies a press on its own surface. A letter or arrow uses
  // physical modifiers, just like the Refine and Retain hotkeys.
  const latchedMatrix = Boolean(event) && !physicalShift && state.shiftLayers.matrix;
  const pinTraversal = physicalShift || latchedMatrix;
  return {
    direction,
    pinTraversal,
    consumeShiftOwner: latchedMatrix ? "matrix" : null,
    distance: reachFor(direction),
    carryRetained: carry || event?.altKey === true || state.carryModifier
  };
};
const sideStep = role => event => {
  // A new press takes the picture. Repeats belong to the gesture that
  // already took it and keep the same cadence as the matching matrix key.
  const holding = stepGesture.isActive(`panorama-surface:${role}`);
  const selection = panorama?.getStepSelection?.(role, holding) || null;
  if (!selection || !Number.isFinite(selection.address) || !currentNeighborhood()) {
    return null;
  }
  return {
    ...selection,
    carryRetained: event?.altKey === true || state.carryModifier
  };
};

for (const binding of [
  [elements["step-backward"], "matrix:backward", directionalStep("backward"), true],
  [elements["step-forward"], "matrix:forward", directionalStep("forward"), true],
  [elements["tail-player-surface"], "panorama-surface:tail", sideStep("tail"), true],
  [elements["lead-player-surface"], "panorama-surface:lead", sideStep("lead"), true]
]) {
  const [control, id, resolveStep, keyboardActivation] = binding;
  bindStepPress(control, {
    id,
    controller: stepGesture,
    resolveStep,
    tap: activateStep,
    keyboardActivation
  });
}

// Pointer focus is no longer needed at release, and blurring does not cancel
// the ensuing click. Keyboard focus remains intact for Tab and Enter.
document.addEventListener("pointerup", releasePointerControlFocus);

elements["automatic-context"].addEventListener("change", event => {
  state.automaticContext = event.target.checked;
  persistPreferences();
  if (!state.automaticContext && transportIs(TRANSPORT_KIND.CONTEXT) && !rippleOwnsContext()) {
    settleTransport();
    setStatus("Automatic Context turned off.");
  } else if (transportIs(TRANSPORT_KIND.IDLE)) panorama?.tick();
  view.render();
});

elements["context-duration"].addEventListener("change", event => {
  const previous = state.contextDuration;
  state.contextDuration = normalizeContextDuration(event.target.value, previous);
  event.target.value = String(state.contextDuration);
  if (state.contextDuration === previous) return;
  persistPreferences();
  if (transportIs(TRANSPORT_KIND.CONTEXT)) {
    const ripple = rippleOwnsContext();
    startContext(state.transport.anchor, { retarget: true, ripple });
    setStatus(`${ripple ? "Ripple" : "Automatic Context"} updated to ${state.contextDuration}s.`);
  } else if (state.automaticContext && transportIs(TRANSPORT_KIND.IDLE)) panorama?.tick();
  view.render();
});

// The offer is the player's to make. Rebuild the list whenever the player tells
// us what it can play, and keep the operator's wish pointed at the nearest one.
function renderPlaybackRateChoices() {
  const select = elements["playback-rate"];
  if (!select) return;
  const rates = offeredRates();
  const choices = [...new Set([...rates, state.playbackRate])]
    .sort((first, second) => first - second);
  const signature = `${rates.join(",")}|${state.playbackRate}`;
  if (select.dataset.rates !== signature) {
    select.dataset.rates = signature;
    select.replaceChildren(...choices.map(rate => {
      const option = document.createElement("option");
      option.value = String(rate);
      option.textContent = rates.includes(rate)
        ? formatRate(rate)
        : `${formatRate(rate)} wish`;
      return option;
    }));
  }
  select.value = String(state.playbackRate);
  const textured = state.texturedPlaybackEnabled === true;
  const check = elements["textured-playback"];
  if (check) check.checked = textured;
  elements["playback-rate-value"].textContent = textured
    ? "Textured Playback"
    : effectivePlaybackRate() === state.playbackRate
      ? `${formatRate(state.playbackRate)} on Shift`
      : `${formatRate(state.playbackRate)} wish · ${formatRate(effectivePlaybackRate())} offered`;
}

elements["textured-playback"].addEventListener("change", event => {
  state.texturedPlaybackEnabled = event.target.checked === true;
  persistPreferences();
  renderPlaybackRateChoices();
  applyActiveShiftPlaybackPolicy({ reason: "textured-playback-toggle" });
  setStatus(state.texturedPlaybackEnabled
    ? "Textured Playback uses Effective Weight to select the requested Center rate."
    : `Fixed Shift Playback uses ${formatRate(effectivePlaybackRate())} at Center only.`);
  view.render();
});

elements["playback-rate"].addEventListener("change", event => {
  state.playbackRate = normalizePlaybackRate(event.target.value, state.playbackRate);
  persistPreferences();
  renderPlaybackRateChoices();
  applyActiveShiftPlaybackPolicy({ reason: "fixed-rate-wish" });
  setStatus(`Shift plays Center at ${formatRate(effectivePlaybackRate())}.`);
  view.render();
});

// Pointer and keyboard identify one preview at a time. Leaving a temporary
// hover restores the keyboard target, even on a different surface.
function previewTarget(node) {
  return node?.closest?.("[data-preview-action]")
    || node?.closest?.("[data-reveal-section]")
    || node?.closest?.("[data-reveal-pin]")
    || node?.closest?.("[data-chapter-go]")
    || node?.closest?.("[data-section-go]")
    || node?.closest?.("[data-pin-go]")
    || node?.closest?.("[data-pin-preview-id]")
    || node?.closest?.("[data-section-preview-id]")
    || node?.closest?.("[data-pin-drag]");
}

function showPreview(event) {
  const target = previewTarget(event.target);
  if (target && !target.contains?.(event.relatedTarget)) view.preview(target);
}

function leavePreview(event) {
  const target = previewTarget(event.target);
  if (!target || target.contains?.(event.relatedTarget)) return;
  const focused = document.activeElement;
  const restore = event.type.startsWith("pointer") && focused?.matches?.(":focus-visible");
  view.preview(restore ? previewTarget(focused) : null, target);
}

// A pointer releases its control. Tab focus stays for the next press.
// Native buttons activate on click. Step owns Space and Enter through keyup.
function previewNextAction(event) {
  if (event.currentTarget !== document.activeElement) return;
  if (event.type === "click" ? event.detail === 0 : event.key === " " || event.key === "Enter") {
    view.preview(event.currentTarget);
  }
}

for (const control of document.querySelectorAll("[data-preview-action]")) {
  control.addEventListener("pointerenter", showPreview);
  control.addEventListener("pointerleave", leavePreview);
  control.addEventListener("focus", showPreview);
  control.addEventListener("blur", leavePreview);
  control.addEventListener("click", previewNextAction);
  control.addEventListener("keyup", previewNextAction);
}

// Step Panorama geometry
elements["panorama-inner-offset"].addEventListener("change", event => {
  changePanoramaBoundary("inner", event.target.value);
});
elements["panorama-outer-offset"].addEventListener("change", event => {
  changePanoramaBoundary("outer", event.target.value);
});
elements["nudge-distance"].addEventListener("change", event => {
  const parsed = Number(event.target.value);
  if (!String(event.target.value).trim() || !Number.isFinite(parsed) || parsed <= 0) {
    setStatus("Nudge must be a positive number of seconds.", true);
    view.render();
    return;
  }
  state.nudgeDistance = normalizeNudgeDistance(parsed);
  persistPreferences();
  setStatus(`Nudge set to ${formatQuantum(state.nudgeDistance)}.`);
  view.render();
});
elements["step-distance"].addEventListener("change", event => {
  changeStepSeconds(event.target.value);
});
elements["step-mode-fixed"].addEventListener("click", () => {
  setStepMode(STEP_DISTANCE_MODE.FIXED);
});
elements["step-mode-adaptive"].addEventListener("click", () => {
  setStepMode(STEP_DISTANCE_MODE.ADAPTIVE);
});
for (const control of document.querySelectorAll("[data-step-fraction]")) {
  control.addEventListener("click", () => {
    setStepFraction(control.dataset.stepFraction);
  });
}

// Guide creation and Range affordances
elements["section-retain-form"].addEventListener("submit", retainSectionFromSource);
elements["retain-panorama-window"].addEventListener("click", event => {
  retainSectionFromSource(event, { source: "panorama-span", useFormLabel: false });
});
elements["section-label"].addEventListener("input", view.render);
elements["section-source"].addEventListener("change", view.render);
elements["focus-active-span"].addEventListener("click", () => {
  settleBeforeAction();
  applyActiveSpanFocus();
});
elements["pin-retain-form"].addEventListener("submit", retainCurrentAsPin);
elements["pin-label"].addEventListener("input", view.render);
elements["range-state"].addEventListener("click", toggleRangeTools);
elements["range-tools"].addEventListener("toggle", () => {
  elements["range-state"].setAttribute("aria-expanded", String(elements["range-tools"].open));
});
elements["unfocus"].addEventListener("click", unfocus);

// Guide
elements["guide-toggle"].addEventListener("click", () => toggleGuide());
elements["operator-toggle"].addEventListener("click", toggleControls);
elements["guide-close"].addEventListener("click", closeRail);
elements["guide-scrim"].addEventListener("click", closeRail);
elements["guide-tab-sections"].addEventListener("click", () => selectGuideTab("sections"));
elements["guide-tab-pins"].addEventListener("click", () => selectGuideTab("pins"));
elements["guide-tab-chapters"].addEventListener("click", () => selectGuideTab("chapters"));
elements["sections-list"].addEventListener("change", event => {
  const move = event.target.closest?.("[data-section-group]");
  if (move) {
    settleBeforeAction({ transport: false });
    const moved = assignGuideSectionGroup(
      state.session,
      move.dataset.sectionGroup,
      move.value
    );
    if (!moved.changed) {
      move.value = resolveSection(guide(), move.dataset.sectionGroup)?.groupId || "";
      if (moved.reason === "duplicate-section") {
        setStatus("That Group already contains the same Section.");
      }
      return;
    }
    return accept(moved, {
      effect: false,
      renderGuide: true,
      status: `${moved.session.history.at(-1)?.label || "Section moved"}.`
    });
  }
  const toggle = event.target.closest?.("[data-group-toggle]");
  if (!toggle) return;
  const key = toggle.dataset.groupState;
  if (key !== "visible" && key !== "weightsEnabled") return;
  settleBeforeAction({ transport: false });
  const result = setGuideGroupState(state.session, toggle.dataset.groupToggle, {
    [key]: toggle.checked === true
  });
  if (!result.changed) return view.renderGuide();
  accept(result, {
    effect: false,
    renderGuide: true,
    status: `${result.session.history.at(-1)?.label || "Group updated"}.`
  });
});

// The Shift layer lives in the operator matrix, which the compact layout makes
// inert while the Guide is open -- so on a phone the Guide had no route to
// composition at all. This is the same one-shot state reached from where the
// objects being composed actually are.
elements["sections-list"].addEventListener("click", event => {
  const renameGroup = event.target.closest?.("[data-rename-group]");
  if (renameGroup) {
    event.stopPropagation();
    return renameGroupById(renameGroup.dataset.renameGroup);
  }
  const removeGroup = event.target.closest?.("[data-delete-group]");
  if (removeGroup) {
    event.stopPropagation();
    return deleteGroupById(removeGroup.dataset.deleteGroup);
  }
  if (!event.target.closest?.("[data-group-add]")) return;
  event.stopPropagation();
  settleBeforeAction({ transport: false });
  // The Guide chooses the first free ordinal; passing a count could collide
  // after a removal.
  const created = createGuideGroup(state.session);
  if (!created.changed) return;
  accept(created, {
    effect: false,
    renderGuide: true,
    // A new Group is the layer being worked on, so it takes the Timeline the
    // moment it exists -- and it is empty, so the map goes blank. That reads as
    // a fault unless it is said, because the Sections it replaced are still
    // there and one radio brings them back.
    status: "Added a Group and put it on the Timeline. It is empty, so the map is blank until you move Sections into it."
  });
});

elements["extend-span-toggle"].addEventListener("click", () => {
  state.shiftLayers.guide = !state.shiftLayers.guide;
  view.renderGuide();
  view.render();
});

elements["chapter-source"].addEventListener("input", clearChapterError);
elements["chapter-capture"].addEventListener("submit", offerChapters);
elements["chapter-clear"].addEventListener("click", clearChapters);
elements["chapter-lane-toggle"].addEventListener("click", toggleChapterLane);
elements["chapters-list"].addEventListener("click", event => {
  const retain = event.target.closest("[data-chapter-retain]");
  if (retain) return retainChapter(retain.dataset.chapterRetain, event.detail === 0);
  const go = event.target.closest("[data-chapter-go]");
  if (go) return goToChapter(go.dataset.chapterGo, {
    composing: composingGuideClick(event),
    consumeShiftOwner: guideShiftLayerSupplied(event) ? "guide" : null
  });
});
for (const id of ["guide-tab-sections", "guide-tab-pins", "guide-tab-chapters"]) {
  elements[id].addEventListener("keydown", handleGuideTabKeydown);
}
elements["guide-files-toggle"].addEventListener("click", () => {
  setGuideFilesOpen(elements["guide-files"].hidden);
});
elements["guide-export"].addEventListener("click", exportGuide);
elements["guide-import"].addEventListener("click", () => elements["guide-file"].click());
elements["guide-file"].addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const generation = state.sourceGeneration;
  try {
    const text = await file.text();
    if (generation === state.sourceGeneration) offerGuideImport(text);
  } catch {
    if (generation === state.sourceGeneration) guideFileMessage("The Guide file could not be read.");
  }
});
elements["guide-dialog-form"].addEventListener("submit", submitGuideDialog);
elements["guide-target"].addEventListener("change", describeGuideTarget);
elements["guide-dialog-cancel"].addEventListener("click", () => closeGuideDialog());
elements["guide-dialog"].addEventListener("cancel", event => {
  event.preventDefault?.();
  closeGuideDialog();
});

function handleGuideTabKeydown(event) {
  const names = GUIDE_TABS;
  const currentIndex = names.indexOf(state.guideTab);
  let nextIndex = null;
  if (event.key === "ArrowLeft") nextIndex = (currentIndex + names.length - 1) % names.length;
  else if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % names.length;
  else if (event.key === "Home") nextIndex = 0;
  else if (event.key === "End") nextIndex = names.length - 1;
  if (nextIndex === null) return;
  event.preventDefault();
  event.stopPropagation();
  selectGuideTab(names[nextIndex], { focus: true });
}

function trapCompactGuideFocus(event) {
  if (event.key !== "Tab" || !compactGuideOpen() || guideDialogOpen()) return false;
  const focusables = elements["guide-panel"].querySelectorAll?.(
    "button, [href], input, select, textarea, summary, [tabindex]"
  );
  if (!focusables?.length) return false;
  const list = [...focusables].filter(element =>
    element.tabIndex >= 0 && !element.matches(":disabled") && element.getClientRects().length
  );
  if (!list.length) return false;
  const first = list[0];
  const last = list.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

// The exact field and its two Nudge buttons edit the same Pin, including
// when that Pin appears as a Start or End on a Section row.
function guideEditTarget(kind, id) {
  if (!id) return null;
  if (kind === "pin") return { kind: "pin", id };
  if (kind === "section-start" || kind === "section-end") {
    const section = resolveSection(guide(), id);
    if (!section) return null;
    return {
      kind: "pin",
      id: kind === "section-start" ? section.startPin.id : section.endPin.id,
      sectionId: section.id
    };
  }
  if (kind === "section" && resolveSection(guide(), id)) return { kind: "section", id };
  return null;
}

function editGuideAddress(target, address, { preview = false } = {}) {
  const options = {
    amend: preview,
    exact: true,
    label: target.kind === "pin" ? "Edit Pin Address" : "Edit Section Address"
  };
  if (target.kind === "pin") return moveGuidePin(state.session, target.id, address, options);
  const section = resolveSection(guide(), target.id);
  return moveGuideSection(state.session, target.id, address - section.start, options);
}

function applyGuideAddressInput(input) {
  if (!input || input.value === input.defaultValue) return false;
  clearGuideAddressPreview();
  const target = guideEditTarget(input.dataset.addressInput, input.dataset.addressId);
  if (!target) return false;
  const parsed = parseAddress(input.value);
  if (parsed === null || !Number.isFinite(parsed)) {
    setStatus("Enter an Address as seconds or timecode.", true);
    input.value = input.defaultValue;
    return false;
  }
  // Outside the active Range is refused, not folded to the boundary: the value
  // that comes back is the one still committed, so the field never disagrees
  // with the object it edits.
  const range = activeRange();
  if (!contains(range, parsed)) {
    setStatus(
      `${formatTime(parsed)} is outside the active Range ${formatRange(range)}.`,
      true
    );
    input.value = input.defaultValue;
    return false;
  }
  const address = parsed;
  settleBeforeAction();
  const result = editGuideAddress(target, address);
  if (!result.changed) {
    const error = result.reason === "outside-range"
      ? "Both ends of the Section must be inside the active Range."
      : result.reason === "invalid-guide-geometry"
        ? "That Address would collapse or reverse a Section."
        : null;
    setStatus(error || "That Address leaves the object unchanged.", Boolean(error));
    input.value = input.defaultValue;
    return false;
  }
  return accept(result, { observe: false, status: `Set Address to ${formatTime(address, 3)}.` });
}

// An Address input previews the candidate Panorama Frame before commit. Typing is
// presentation only: it seeks the players but writes no Session state.
function previewGuideAddressInput(input) {
  const target = guideEditTarget(input.dataset.addressInput, input.dataset.addressId);
  const parsed = parseAddress(input?.value);
  if (!target || parsed === null || !Number.isFinite(parsed) || !state.videoLoaded) {
    return false;
  }
  if (!contains(activeRange(), parsed) || input.value === input.defaultValue) return false;
  // Both the Pin and Section routes ask the same Guide transaction. An
  // impossible draft must not seek the player to a place we cannot commit.
  const candidate = editGuideAddress(target, parsed, { preview: true });
  if (!candidate.changed) return false;
  const sectionId = target.sectionId || (target.kind === "section" ? target.id : null);
  const frame = guideEditFrame(candidate.session.model.guide, sectionId, target.id);
  if (!frame) return false;
  // A valid draft takes over at the last watched Cursor. Its own preview
  // must never be recorded as watched material.
  if (!state.directFrame) settleBeforeAction({ replacingContext: true });
  // Center shows what the drag path shows for the same edit: the Section's
  // effective midpoint or the Pin's own Address. Tail and Lead carry the edges.
  state.directFrame = frame;
  placePlayer(frame.center);
  panorama?.previewExtent?.(frame);
  return true;
}

function clearGuideAddressPreview() {
  if (!state.directFrame) return false;
  clearDirectFrame();
  if (state.videoLoaded && currentNeighborhood()) restoreCurrent();
  view.render();
  return true;
}

function bindGuideNudgeControls(container) {
  const resolve = event => event.target.closest?.("[data-nudge-target]");
  container.addEventListener("pointerdown", event => {
    if (Number.isFinite(event.button) && event.button !== 0) return;
    const control = resolve(event);
    if (control) beginPress(event, held => pressGuideNudge(control, event, held));
  });
  container.addEventListener("keydown", event => {
    if (event.isComposing || (event.key !== "Enter" && event.key !== " ")) return;
    const control = resolve(event);
    if (!control) return;
    event.preventDefault();
    if (!event.repeat) pressGuideNudge(control, event);
  });
  for (const type of ["pointerup", "pointercancel", "keyup"]) {
    container.addEventListener(type, releaseNudge);
  }
}

for (const type of ["pointerup", "pointercancel", "keyup"]) {
  document.addEventListener(type, releaseNudge);
}

function handleGuideAddressKeydown(event) {
  if (event.isComposing) return;
  const input = event.target.closest?.("[data-address-input]");
  if (!input) return;
  if (event.key === "Enter") {
    event.preventDefault();
    applyGuideAddressInput(input);
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation?.();
    // Replacing a dirty text field can synchronously dispatch change.
    // Cancel the draft before blur, so Escape never commits it.
    input.value = input.defaultValue;
    input.blur?.();
    clearGuideAddressPreview();
    view.renderGuide();
  }
}

function handleGuideClick(event) {
  const composing = composingGuideClick(event);
  const consumeShiftOwner = guideShiftLayerSupplied(event) ? "guide" : null;
  const pinGo = event.target.closest("[data-pin-go]");
  if (pinGo) {
    const pinId = pinGo.dataset.pinGo;
    if (composing && extendIntervalToRetained(
      "pin",
      pinId,
      pinNameFor(pinId),
      { consumeShiftOwner }
    )) return;
    const sectionId = pinGo.dataset.dragSection || null;
    return goToPin(
      getPin(guide(), pinId),
      "pin",
      {
        carryRetained: event.altKey === true,
        surface: "guide",
        selectionAfter: sectionId
          ? { kind: "section", id: sectionId }
          : undefined
      }
    );
  }
  const sectionGo = event.target.closest("[data-section-go]");
  if (sectionGo) {
    const id = sectionGo.dataset.sectionGo;
    if (composing && extendIntervalToRetained(
      "section",
      id,
      `“${sectionName(resolveSection(guide(), id))}”`,
      { consumeShiftOwner }
    )) return;
    return selectSectionAsActiveSpan(
      id,
      { carryRetained: event.altKey === true, surface: "guide" }
    );
  }
  const nudge = event.target.closest("[data-nudge-target]");
  if (nudge) {
    if (event.detail === 0) pressGuideNudge(nudge, event);
    return;
  }
  const addressGo = event.target.closest("[data-address-go]");
  if (addressGo) {
    return goToPin(
      getPin(guide(), addressGo.dataset.addressGo),
      "pin",
      { carryRetained: event.altKey === true, surface: "guide" }
    );
  }
  const pin = event.target.closest("[data-reveal-pin]");
  if (pin) return revealRetained("pin", pin.dataset.revealPin, event.detail === 0);
  const section = event.target.closest("[data-reveal-section]");
  if (section) return revealRetained("section", section.dataset.revealSection, event.detail === 0);
  const focus = event.target.closest("[data-focus-section]");
  if (focus) {
    settleBeforeAction();
    return applySectionFocus(focus.dataset.focusSection);
  }
  const leave = event.target.closest("[data-unfocus]");
  if (leave) return unfocus();
  const renamePinButton = event.target.closest("[data-rename-pin]");
  if (renamePinButton) return renamePinById(renamePinButton.dataset.renamePin);
  const deletePinButton = event.target.closest("[data-delete-pin]");
  if (deletePinButton) return deletePinById(deletePinButton.dataset.deletePin);
  const linkPin = event.target.closest("[data-link-pin]");
  if (linkPin) return confirmPinLink(linkPin.dataset.linkPin);
  const unlinkEndpoint = event.target.closest("[data-unlink-section-endpoint]");
  if (unlinkEndpoint) {
    return confirmSectionEndpointUnlink(
      unlinkEndpoint.dataset.unlinkSectionEndpoint,
      unlinkEndpoint.dataset.sectionEndpoint
    );
  }
  const renameSectionButton = event.target.closest("[data-rename-section]");
  if (renameSectionButton) return renameSectionById(renameSectionButton.dataset.renameSection);
  const deleteSectionButton = event.target.closest("[data-delete-section]");
  if (deleteSectionButton) return deleteSectionById(deleteSectionButton.dataset.deleteSection);
}

for (const id of ["pins-list", "sections-list", "chapters-list", "pin-lane", "section-lane", "pin-cluster-menu"]) {
  const surface = elements[id];
  surface.addEventListener("pointerover", showPreview);
  surface.addEventListener("pointerout", leavePreview);
  surface.addEventListener("focusin", showPreview);
  surface.addEventListener("focusout", leavePreview);
}

for (const kind of ["pin", "section"]) {
  const list = elements[`${kind}s-list`];
  list.addEventListener("click", handleGuideClick);
  list.addEventListener("keydown", handleGuideAddressKeydown);
  bindGuideNudgeControls(list);
  list.addEventListener("change", event => {
    const weight = event.target.closest("[data-section-weighting]");
    if (weight) changeSectionWeighting(weight.dataset.sectionWeighting, weight.value);
    else applyGuideAddressInput(event.target.closest("[data-address-input]"));
  });
  list.addEventListener("input", event => {
    const input = event.target.closest("[data-address-input]");
    if (input && !previewGuideAddressInput(input)) clearGuideAddressPreview();
  });
  list.addEventListener("focusout", event => {
    if (event.target.closest?.("[data-address-input]")) clearGuideAddressPreview();
  });
}

// Resolve a letter once. On a non-QWERTY layout a physical A can
// produce "q". Checking both in separate branches made both keys Refine.
function readerKey(event) {
  return /^Key[A-Z]$/.test(event.code)
    ? event.code.slice(3).toLowerCase()
    : String(event.key || "").toLowerCase();
}

// Step release belongs to the same physical key even when Shift or Alt
// changes the character reported between keydown and keyup.
function stepKeyId(event) {
  return `keyboard:${event.code || event.key.toLowerCase()}`;
}

// Space is the reader's universal observation command, and it belongs to the
// reader only while nothing else owns it. A focused interactive element owns
// its own Space: pressing it on Release must Release, not start playback, or
// the keyboard says one thing and does another. Capturing Space unconditionally
// was aimed at a stale focus stealing it, but it took the key from the control
// the user had deliberately focused as well. Focus on the reader background --
// which is where it sits after any traversal -- still observes.
document.addEventListener("keydown", event => {
  if (event.key === "Alt" && !state.carryModifier) {
    state.carryModifier = true;
    view.render();
  }
  if (event.key === "Shift" && !state.shiftKeyHeld) {
    state.shiftKeyHeld = true;
    view.render();
  }
  const activeElement = document.activeElement;
  const editing = ownsKeyboard(activeElement);
  if (
    pointerDrag() && !event.ctrlKey && !event.metaKey && !event.isComposing
    && !["Shift", "Alt", "Tab"].includes(event.key)
  ) {
    // A draft belongs to the held pointer until release or cancellation.
    // No operator may build a second transaction on top of its preview.
    event.preventDefault();
    event.stopImmediatePropagation?.();
    if (event.key === "Escape") cancelActiveManipulation();
    if (readerKey(event) === "x" && !event.repeat) toggleWeightRelaxation();
    return;
  }
  // Anything that natively activates on Space, or that has been given keyboard
  // activation of its own, keeps it. A checkbox or radio is here rather than in
  // `editing` because Space is the one key it answers to and letters are not.
  const focusedControl = Boolean(activeElement)
    && activeElement !== document.body
    && (
      ["BUTTON", "SUMMARY", "A", "OPTION", "SELECT"].includes(activeElement.tagName)
      || (activeElement.tagName === "INPUT"
        && SPACE_ACTIVATED_INPUT_TYPES.has(inputType(activeElement)))
      || activeElement.getAttribute?.("role") === "button"
      || activeElement.getAttribute?.("role") === "slider"
      || activeElement.getAttribute?.("role") === "menuitem"
    );
  // Shift is the rate modifier on the play command, not a different command.
  const playSpace = (event.key === " " || event.code === "Space")
    && !event.ctrlKey
    && !event.metaKey
    && !event.altKey;
  if (
    !playSpace
    || event.isComposing
    || editing
    || focusedControl
    || guideDialogOpen()
    || compactGuideOpen()
    || !state.videoLoaded
  ) return;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
  if (!event.repeat) toggleNativePlayback({ fast: event.shiftKey === true });
}, true);

// The operator matrix, directional arrows, and observation keys.
document.addEventListener("keydown", event => {
  if (event.isComposing || event.defaultPrevented || trapCompactGuideFocus(event)) return;
  const activeElement = document.activeElement;
  const editing = ownsKeyboard(activeElement);
  if (editing) {
    if (event.key === "Escape") {
      if (guideDialogOpen()) closeGuideDialog();
      else {
        document.activeElement.blur();
      }
    }
    return;
  }

  // A modal edit owns the keyboard. Never allow spatial commands to mutate the
  // reader behind it when focus is on one of the dialog buttons.
  if (guideDialogOpen()) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeGuideDialog();
    }
    return;
  }

  const key = readerKey(event);
  const unmodified = !event.ctrlKey && !event.metaKey && !event.altKey;
  const plain = unmodified && !event.shiftKey;
  const carryChord = event.altKey === true && !event.ctrlKey && !event.metaKey;
  const spatialKey = expected => plain && key === expected;
  const carrySpatialKey = expected => carryChord && !event.shiftKey && key === expected;
  const commandUndo = plain && key === "z";
  const commandRedo = plain && key === "c";

  // The Guide is I, beside Operators on O, because G became the held Ghost
  // modifier. Tab was tried and rejected: it belongs to the browser, and a page
  // that captures it stops being navigable by keyboard at all.
  if (spatialKey("i")) {
    event.preventDefault();
    if (!event.repeat) toggleGuide();
    return;
  }
  // G is the held Ghost modifier. Arming costs nothing: no Anchor, no history,
  // no interrupted playback. An arrow or wheel notch begins the scan.
  if (plain && key === "g" && !compactGuideOpen()) {
    event.preventDefault();
    if (!event.repeat) state.ghostKeyHeld = true;
    return;
  }
  // The rail holds two surfaces: I opens Guide; O opens Operators together with
  // State & Settings. Both match the physical key as well as the character, so a
  // layout that does not produce "i" or "o" there still reaches them.
  if (spatialKey("o")) {
    event.preventDefault();
    if (!event.repeat) toggleControls();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    if (!event.repeat && !cancelActiveManipulation()) stopOrClose();
    return;
  }
  // On compact screens the Guide is modal. Its controls, not the hidden reader,
  // own all remaining keys until the sheet is closed.
  if (compactGuideOpen()) return;
  if (unmodified && (event.key === "?" || (event.shiftKey && event.key === "/"))) {
    event.preventDefault();
    if (event.repeat) return;
    const hidden = elements["parameter-panel"].hidden;
    if (hidden) openRail("controls");
    elements["shortcut-help"].open = hidden || !elements["shortcut-help"].open;
    if (elements["shortcut-help"].open) {
      elements["shortcut-help-summary"]?.focus?.({ preventScroll: true });
      elements["shortcut-help"]?.scrollIntoView?.({ block: "nearest" });
    } else {
      elements["shortcut-help-summary"]?.blur?.();
      revealOperators();
    }
    return;
  }
  if (!state.videoLoaded) return;

  // Conventional keyboard nudging. Repeated keydown events belong to one held
  // gesture and settle as one Undo checkpoint.
  if (plain && (event.key === "," || event.key === ".")) {
    event.preventDefault();
    const press = event.code || event.key;
    if (event.repeat && state.nudgeGesture?.press !== press) return;
    nudgeTarget(selectedNudgeTarget(), event.key === "." ? 1 : -1, { press });
    return;
  }

  // Step has its own cadence. An operating-system repeat after another
  // operator has settled a hold must not start a second gesture.
  if (event.repeat) {
    if ((plain || carryChord) && (key === "arrowleft" || key === "arrowright")) {
      event.preventDefault();
    }
    return;
  }

  // Each press reads one occurrence. Native repeat has already been
  // filtered. Only releasing G accepts the Candidate.
  if (state.ghostKeyHeld && plain && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    event.preventDefault();
    moveGhost(event.key === "ArrowLeft" ? "backward" : "forward");
    return;
  }

  const shiftedSpatialKey = expected =>
    event.shiftKey
    && !event.ctrlKey
    && !event.metaKey
    && key === expected;

  if (spatialKey("w") || carrySpatialKey("w") || shiftedSpatialKey("w")) { event.preventDefault(); reopenFully(); }
  else if (spatialKey("q") || carrySpatialKey("q")) {
    event.preventDefault();
    refine("backward", { carryRetained: carryChord });
  }
  else if (spatialKey("s") || carrySpatialKey("s") || shiftedSpatialKey("s")) {
    event.preventDefault();
    switchActiveEnd({ carryRetained: carryChord });
  }
  else if (spatialKey("e") || carrySpatialKey("e")) {
    event.preventDefault();
    refine("forward", { carryRetained: carryChord });
  }
  else if (shiftedSpatialKey("q")) {
    event.preventDefault();
    refine("backward", {
      local: true,
      carryRetained: carryChord
    });
  }
  else if (shiftedSpatialKey("e")) {
    event.preventDefault();
    refine("forward", {
      local: true,
      carryRetained: carryChord
    });
  }
  else if (unmodified && key === "r") {
    event.preventDefault();
    releaseActiveSpan();
  }
  // Retain is T. Plain retains Current as a Pin; Shift retains the positive
  // Active Span as a Section. Both routes converge on the same Guide
  // transactions used by their pointer controls.
  else if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && key === "t") {
    event.preventDefault();
    retainSectionFromSource(event, {
      source: "active-span",
      useFormLabel: false
    });
  }
  else if (plain && key === "t") {
    event.preventDefault();
    retainCurrentAsPin(event, { useFormLabel: false });
  }
  // X transiently relaxes Weights for the acquired Section, or for the complete
  // map when no Section is acquired. Section Weighting remains Guide state.
  else if (plain && key === "x") {
    event.preventDefault();
    toggleWeightRelaxation();
  }
  else if (unmodified && key === "f") {
    event.preventDefault();
    focusOrUnfocus();
  }
  else if (shiftedSpatialKey("a") || (
    event.shiftKey
    && !event.ctrlKey
    && !event.metaKey
    && event.key === "ArrowLeft"
  )) {
    event.preventDefault();
    traverseToAdjacentPin("backward", carryChord);
  }
  else if (shiftedSpatialKey("d") || (
    event.shiftKey
    && !event.ctrlKey
    && !event.metaKey
    && event.key === "ArrowRight"
  )) {
    event.preventDefault();
    traverseToAdjacentPin("forward", carryChord);
  }
  else if (
    (plain || carryChord)
    && (event.key === "ArrowLeft" || key === "a")
  ) {
    event.preventDefault();
    stepGesture.begin(stepKeyId(event), directionalStep("backward", carryChord));
  }
  else if (
    (plain || carryChord)
    && (event.key === "ArrowRight" || key === "d")
  ) {
    event.preventDefault();
    stepGesture.begin(stepKeyId(event), directionalStep("forward", carryChord));
  }
  else if (plain && event.key === "[") { event.preventDefault(); adjustStepPreset(-1); }
  else if (plain && event.key === "]") { event.preventDefault(); adjustStepPreset(1); }
  else if (commandUndo) { event.preventDefault(); undoLastAction(); }
  else if (commandRedo) { event.preventDefault(); redoLastAction(); }
});

document.addEventListener("keyup", event => {
  if (readerKey(event) === "g") {
    state.ghostKeyHeld = false;
    settleGhostGesture();
    return;
  }
  if (event.key === "Alt") {
    state.carryModifier = false;
    view.render();
    return;
  }
  if (event.key === "Shift") {
    state.shiftKeyHeld = false;
    view.render();
    return;
  }
  const gestureId = stepKeyId(event);
  if (!stepGesture.isActive(gestureId)) return;
  event.preventDefault();
  // Deferred like every other Step release. Without this a keyboard tap settled
  // on the spot, so three quick presses of `d` became three transactions while
  // the same three clicks — and a single held `d` — were one.
  stepGesture.end(gestureId, { observe: true, defer: true });
});

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  stopRepeatingMovement();
  if (isTransportActive(state.transport)) {
    settleTransport();
    setStatus("Playback paused because the document became hidden.");
  }
});

window.addEventListener("blur", () => {
  leaveMap();
  stopRepeatingMovement();
  if (state.carryModifier || state.shiftKeyHeld) {
    state.carryModifier = false;
    state.shiftKeyHeld = false;
    view.render();
  }
  // A keyup may never arrive once the window loses focus. A gesture that moved
  // settles at the last candidate the reader actually saw rather than being
  // silently abandoned mid-recall; one that was only armed disarms.
  state.ghostKeyHeld = false;
  settleGhostGesture();
  if (state.dragHandle) cancelRangeDrag();
  if (state.guideDrag) finishGuideDrag(null, { cancel: true });
  if (state.currentDrag) {
    finishCurrentDrag({ pointerId: state.currentDrag.pointerId }, { cancel: true });
  }
});

window.addEventListener("resize", syncGuideLayout);
// A rail transition also resizes the map, without a window resize. Repack
// once at the final width. With reduced motion the layout was already final.
elements["reader-column"].addEventListener("transitionend", event => {
  if (event.propertyName === "grid-template-columns") view.resizeTimeline();
});

syncGuideLayout();
syncContextControl();
view.renderGuide();
view.render();
