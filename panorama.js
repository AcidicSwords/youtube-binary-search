// Step Panorama execution controller. Tail and Lead are muted physical projections of Session state.
// Session owns semantic Current/Interval. This controller owns only physical Tail/Lead players,
// Panorama Frame placement, the slideshow transition lifecycle, the cycling runtime, boundary
// synchronization, Freeze, and stale-event rejection. It imports neither operator arithmetic nor
// Guide topology.
import { setProperty, setAttribute } from "./dom.js";
import { EPSILON, clamp } from "./range-geometry.js";
import { hasCenterDiscontinuity, playbackAllowsPanorama, resolveCycleStep } from "./transport.js";
import { YOUTUBE_STATE, createYouTubePlayer, isYouTubeApiReady } from "./youtube.js";
import {
  PANORAMA_FRAME_OWNER,
  FIELD_FRAME_DIRECTION,
  PANORAMA_FRAME_ACTIVATION,
  classifyDirection,
  frameIdentity,
  directFrame
} from "./panorama-frame.js";
import {
  PANORAMA_STATE,
  FIELD_REACH_TOLERANCE,
  PANORAMA_DIRECTION,
  PANORAMA_SIDE_RATE_STEPS,
  DEFAULT_PANORAMA_CYCLE,
  normalizePanoramaCycle,
  panoramaSideRates,
  effectiveCycleBounds,
  createPanoramaCycle,
  advanceCycle,
  freezeCycle,
  stretchCycle,
  rebasePanoramaCycle,
  restartPanoramaCycle,
  derivePanorama,
  normalizePanoramaReach,
  chooseNearestRate,
  resolvePanoramaPhase,
  deriveObservedPanorama
} from "./panorama-geometry.js";

export {
  PANORAMA_STATE,
  DEFAULT_PANORAMA_CYCLE,
  PANORAMA_DIRECTION,
  PANORAMA_SIDE_RATE_STEPS,
  normalizePanoramaCycle,
  panoramaSideRates,
  derivePanoramaBounds,
  derivePanorama,
  normalizePanoramaReach,
  chooseNearestRate,
  resolvePanoramaPhase,
  deriveObservedPanorama
} from "./panorama-geometry.js";

export const PANORAMA_SIDE_MODE = Object.freeze({
  FROZEN: "frozen",
  STRETCHING: "stretching"
});

const REACH_TOLERANCE = FIELD_REACH_TOLERANCE;
const PARK_TOLERANCE = 0.28;
// Give the first shared Play a chance to start all visible players, but
// never strand Center behind a side iframe which does not answer.
const SIDE_PREPARE_MS = 5000;
const COMMAND_RETRY_MS = 550;
const PLACE_RETRY_MS = 260;
const RECOVERY_SECONDS = 0.4;
const MAX_RECOVERY_DRIFT = 2;

// At Inner Offset a fixed allowance could span the entire gap. A side
// must hold at least half the requested separation before offering a
// Step or a Window boundary. Use the same tolerance as rate correction.
function offsetTolerance(offset) {
  return Math.min(PARK_TOLERANCE, Math.abs(offset) / 2);
}

function pictureState(state) {
  return state === YOUTUBE_STATE.PLAYING || state === YOUTUBE_STATE.PAUSED || state === YOUTUBE_STATE.ENDED;
}

// One directional slideshow transition. The semantic commit never waits for it.
export const PANORAMA_TRANSITION_MS = 180;

function defaultPreferences() {
  return {
    panoramaEnabled: true,
    tailVisible: true,
    leadVisible: true,
    reducedMotion: false,
    sideRateStep: DEFAULT_PANORAMA_CYCLE.rate
  };
}

function snapshotReach(snapshot) {
  return normalizePanoramaReach(snapshot?.stepDistance);
}

// The configured cycling relation. A snapshot without an explicit Panorama
// Cycle still describes one: its outer offset is the legacy configured Offset
// and its inner offset is a proportional fraction of it.
function snapshotCycle(snapshot) {
  if (snapshot?.panoramaCycle) return normalizePanoramaCycle(snapshot.panoramaCycle);
  const reach = snapshotReach(snapshot);
  const outer = Math.max(reach.backward, reach.forward);
  return normalizePanoramaCycle({
    inner: Math.max(EPSILON, outer / 4),
    outer,
    rate: DEFAULT_PANORAMA_CYCLE.rate
  });
}

// During voluntary playback an activation settles at the moving Center.
// Context and all previews still belong to their semantic anchor.
function stepCenter(snapshot) {
  const kind = snapshot?.transport?.kind ?? snapshot?.transportKind;
  return kind === "playback" && Number.isFinite(snapshot.center?.time)
    ? clamp(snapshot.center.time, snapshot.range.start, snapshot.range.end)
    : Number(snapshot?.current);
}

function snapshotCenterRate(snapshot) {
  const rate = Number(snapshot?.transport?.actualRate ?? snapshot?.center?.rate);
  return Number.isFinite(rate) && rate > 0 ? rate : 1;
}

function structuralKey(snapshot) {
  const range = snapshot.range || { start: 0, end: 0 };
  return [
    snapshot.videoId || "",
    Number(range.start || 0).toFixed(3),
    Number(range.end || 0).toFixed(3)
  ].join("|");
}

export function panoramaShouldSuspend(snapshot) {
  const transportKind = snapshot?.transport?.kind ?? snapshot?.transportKind;
  return Boolean(
    snapshot?.rangeDragging
    || snapshot?.dragging
    || snapshot?.pendingStep
    || transportKind === "context"
    // Tail and Lead freeze their relation to Center by sitting one playback-rate
    // rung either side of it, so the Panorama runs at any Center rate that has
    // both neighbours on the adapter's ladder -- not only at 1x. Where a
    // neighbour is missing, or Center is at an end of the ladder, there is no
    // symmetric triplet and Center plays alone. Stated here so it stays
    // suspended for as long as that holds rather than being paused once and
    // resuming on the next tick.
    || (transportKind === "playback"
      && (snapshot?.transport
        ? !playbackAllowsPanorama(snapshot.transport, {
          offeredRates: snapshot?.availableRates
        })
        : (snapshot?.transportRate ?? 1) !== 1 || snapshot?.transportDynamic === true))
  );
}

export function panoramaPreferenceRequiresEstablish(patch) {
  return patch?.panoramaEnabled === true
    || patch?.tailVisible === true
    || patch?.leadVisible === true;
}

export function createPanoramaController({
  document,
  getSnapshot,
  getPreferences = defaultPreferences,
  setPreferences = () => {},
  onChange = () => {},
  formatTime = value => String(value),
  formatClock = formatTime,
  createPlayer = createYouTubePlayer,
  // The cycle is measured against the wall clock, so the clock is a dependency
  // like every other. A suite that needs a deterministic cycle supplies its own.
  now = () => Date.now()
}) {
  const ids = [
    "panorama", "panorama-toggle", "panorama-meta",
    "tail-pane", "tail-meta", "tail-player-surface", "tail-collapse", "tail-restore",
    "lead-pane", "lead-meta", "lead-player-surface", "lead-collapse", "lead-restore",
    "center-meta", "tail-offset-state", "lead-offset-state", "tail-offset-label", "lead-offset-label",
    "tail-bounds", "lead-bounds",
    "panorama-both-toggle", "panorama-both-toggle-label", "panorama-transport-state", "panorama-rate-state",
    "panorama-span-label", "retain-panorama-window", "panorama-cycle-rate"
  ];
  const elements = Object.fromEntries(ids.map(id => [id, document?.getElementById?.(id) || null]));

  const sides = {
    tail: createSideState("tail", "player-tail"),
    lead: createSideState("lead", "player-lead")
  };

  const runtime = {
    phase: PANORAMA_STATE.OFF,
    structuralKey: null,
    semanticCurrent: null,
    lastCenterTime: null,
    centerWasRunning: false,
    forceEstablish: true,
    restoreRoles: new Set(),
    suspended: false,
    preview: null,
    panorama: null,
    panoramaKey: "",
    // Cycling runtime. Frozen until a genuine Center playback gesture begins.
    cycle: createPanoramaCycle(DEFAULT_PANORAMA_CYCLE),
    // Panorama Frame placement and its one directional transition. The generation
    // token discards player callbacks belonging to a superseded Frame.
    frame: null,
    frameIdentity: null,
    frameGeneration: 0,
    transition: { direction: FIELD_FRAME_DIRECTION.NONE, generation: 0, at: 0 },
    transitionTimer: null
  };

  function createSideState(role, elementId) {
    return {
      role,
      elementId,
      requestedRate: 1,
      desiredRate: 1,
      actualRate: 1,
      availableRates: [1],
      rateAskedAt: -Infinity,
      playAskedAt: -Infinity,
      playback: "idle",
      adapter: null,
      ready: false,
      activated: false,
      sourceReady: false,
      prepareUntil: 0,
      ratesKnown: false,
      pendingPlay: false,
      videoId: null,
      mode: PANORAMA_SIDE_MODE.FROZEN,
      offset: 0,
      progressOffset: 0,
      configuredOffset: 0,
      beforeStretchOffset: 0,
      desiredAddress: null,
      lastPlacedAddress: null,
      lastPlaceAt: 0,
      retriedTime: null,
      recovering: false,
      latePlacement: false,
      waiting: false,
      rateAvailable: true,
      blocked: false,
      error: false,
      retrySource: false
    };
  }

  function preferences() {
    return { ...defaultPreferences(), ...(getPreferences?.() || {}) };
  }

  function changePreferences(patch) {
    const before = preferences();
    setPreferences?.(patch);
    const after = preferences();
    if (before.panoramaEnabled && !after.panoramaEnabled) {
      pauseSides({ freeze: false });
      runtime.phase = PANORAMA_STATE.OFF;
      runtime.centerWasRunning = false;
    }
    for (const role of ["tail", "lead"]) {
      if (before[`${role}Visible`] && !after[`${role}Visible`]) pauseSide(sides[role]);
      if (panoramaPreferenceRequiresEstablish(patch)
        && sideIsVisible(role, after) && !sideIsVisible(role, before)) {
        runtime.restoreRoles.add(role);
        const side = sides[role];
        if (side.error || (!side.sourceReady && now() >= side.prepareUntil)) side.retrySource = true;
      }
    }
    tick();
  }

  function directionFor(role) {
    return role === "tail" ? "backward" : "forward";
  }

  function effectiveOffset(role, center, snapshot = getSnapshot?.()) {
    const configured = snapshotCycle(snapshot).outer;
    if (!snapshot?.range) return configured;
    const available = role === "tail"
      ? Math.max(0, center - snapshot.range.start)
      : Math.max(0, snapshot.range.end - center);
    return Math.min(configured, available);
  }

  function exactAddress(role, center, offset, range) {
    return role === "tail"
      ? clamp(center - offset, range.start, range.end)
      : clamp(center + offset, range.start, range.end);
  }

  function semanticAddress(snapshot, fallback) {
    const current = Number(snapshot?.current);
    return clamp(
      Number.isFinite(current) ? current : fallback,
      snapshot.range.start,
      snapshot.range.end
    );
  }

  function suspensionRequired(snapshot = getSnapshot?.()) {
    return panoramaShouldSuspend(snapshot) || Boolean(document?.hidden);
  }

  function offsetFromAddress(role, center, address, maximum) {
    const raw = role === "tail" ? center - address : address - center;
    return clamp(Math.max(0, raw), 0, Math.max(0, maximum));
  }

  // The application resolves the ambient Frame owner and hands this controller
  // finished source Addresses. Nothing here recomputes an operator target.
  function snapshotFrame(snapshot = getSnapshot?.()) {
    const value = snapshot?.panoramaFrame ?? snapshot?.panoramaPreview;
    if (!value || !snapshot?.range) return null;
    const center = clamp(
      Number(value.center),
      snapshot.range.start,
      snapshot.range.end
    );
    const tail = Number(value.tail ?? value.start);
    const lead = Number(value.lead ?? value.end);
    if (
      !Number.isFinite(center)
      || !Number.isFinite(tail)
      || !Number.isFinite(lead)
    ) return null;
    const owner = [
      PANORAMA_FRAME_OWNER.CONTEXT,
      PANORAMA_FRAME_OWNER.OPERATOR,
      PANORAMA_FRAME_OWNER.DIRECT
    ].includes(value.owner)
      ? value.owner
      : value.kind === "context"
        ? PANORAMA_FRAME_OWNER.CONTEXT
        : PANORAMA_FRAME_OWNER.OPERATOR;
    return {
      owner,
      kind: value.kind || "step",
      tail: clamp(Math.min(tail, center), snapshot.range.start, center),
      center,
      lead: clamp(Math.max(lead, center), center, snapshot.range.end),
      direction: value.direction || FIELD_FRAME_DIRECTION.NONE,
      revision: Number.isFinite(value.revision) ? value.revision : null,
      outgoing: Number.isFinite(value.outgoing) ? value.outgoing : null,
      activation: value.activation?.kind === PANORAMA_FRAME_ACTIVATION.STEP_TO_ADDRESS
        ? { kind: PANORAMA_FRAME_ACTIVATION.STEP_TO_ADDRESS }
        : null,
      backwardDistance: Number(value.backwardDistance),
      forwardDistance: Number(value.forwardDistance)
    };
  }

  function activeFrame(snapshot = getSnapshot?.()) {
    return runtime.preview || snapshotFrame(snapshot);
  }

  function panoramaIsEnabled(prefs = preferences()) {
    return Boolean(prefs.panoramaEnabled);
  }

  function sideIsVisible(role, prefs = preferences()) {
    return panoramaIsEnabled(prefs) && Boolean(prefs[`${role}Visible`]);
  }

  function sideIsTransitioning(role) {
    return runtime.forceEstablish || runtime.restoreRoles.has(role);
  }

  function sideIsOperational(
    role,
    snapshot = getSnapshot?.(),
    prefs = preferences()
  ) {
    const side = sides[role];
    const center = stepCenter(snapshot);
    return Boolean(
      snapshot?.videoLoaded
      && snapshot?.range
      && Number.isFinite(center)
      && sideIsVisible(role, prefs)
      && !sideIsTransitioning(role)
      && sideCanRun(side)
      && !side.blocked
      && side.sourceReady
      && effectiveOffset(role, center, snapshot) > EPSILON
    );
  }

  function controllableRoles(
    snapshot = getSnapshot?.(),
    prefs = preferences()
  ) {
    // A parked picture is still a Step destination, but cannot cycle.
    const center = stepCenter(snapshot);
    return ["tail", "lead"].filter(role =>
      sideIsOperational(role, snapshot, prefs) && sideCycleBounds(role, center, snapshot).operational
    );
  }

  function sidePlaybackAllowed(
    role,
    prefs = preferences(),
    snapshot = getSnapshot?.()
  ) {
    const side = sides[role];
    return sideIsVisible(role, prefs)
      && runtime.centerWasRunning
      && (snapshot?.center?.state !== YOUTUBE_STATE.BUFFERING || side.playback === YOUTUBE_STATE.BUFFERING)
      && side.desiredAddress !== snapshot?.range?.end
      && !runtime.suspended
      && !suspensionRequired(snapshot)
      && !sideIsTransitioning(role)
      && sideCanRun(side)
      && side.sourceReady
      && side.videoId === snapshot?.videoId;
  }

  function bind() {
    elements["panorama-toggle"]?.addEventListener?.("click", () => {
      const prefs = preferences();
      changePreferences({ panoramaEnabled: !prefs.panoramaEnabled });
    });
    elements["tail-collapse"]?.addEventListener?.("click", event => {
      event.stopPropagation?.();
      changePreferences({ tailVisible: false });
    });
    elements["lead-collapse"]?.addEventListener?.("click", event => {
      event.stopPropagation?.();
      changePreferences({ leadVisible: false });
    });
    elements["tail-restore"]?.addEventListener?.("click", () => {
      changePreferences({ tailVisible: true, panoramaEnabled: true });
    });
    elements["lead-restore"]?.addEventListener?.("click", () => {
      changePreferences({ leadVisible: true, panoramaEnabled: true });
    });
    // One cycling-rate pair, not two conceptually independent side rates.
    elements["panorama-cycle-rate"]?.addEventListener?.("change", event => {
      changePreferences({ sideRateStep: Number(event.target.value) });
    });
    elements["panorama-both-toggle"]?.addEventListener?.("click", toggleBoth);
  }

  // An iframe is reused across video changes. A delayed event from the
  // preceding video has no authority over the new source or its Frame.
  // Some adapters report no ID until metadata arrives.
  function ownsSideSource(side, observed = side.adapter?.read?.()) {
    if (!side.videoId) return false;
    const loaded = observed?.videoId;
    return !loaded || loaded === side.videoId;
  }

  function createSide(role) {
    const side = sides[role];
    if (side.adapter || !isYouTubeApiReady() || !document?.getElementById?.(side.elementId)) return;
    side.prepareUntil = now() + SIDE_PREPARE_MS;
    side.adapter = createPlayer(side.elementId, {
      accessible: false,
      mutedProjection: true,
      playerVars: { controls: 0, disablekb: 1, fs: 0, playsinline: 1 },
      events: {
        onReady: adapter => {
          side.ready = true;
          side.error = false;
          side.blocked = false;
          adapter.mute?.();
          refreshSideSnapshot(side);
          runtime.restoreRoles.add(role);
        },
        onStateChange: name => {
          if (!ownsSideSource(side)) {
            if (name === YOUTUBE_STATE.PLAYING) side.adapter?.pause?.();
            return;
          }
          if (name === YOUTUBE_STATE.CUED && side.sourceReady) return;
          side.playback = name;
          if (name === YOUTUBE_STATE.CUED) {
            side.sourceReady = true;
            // parkSide records the newest desired address before any early
            // return, so a late callback always decodes the current Frame and
            // never replays an obsolete one.
            const playing = side.pendingPlay && sidePlaybackAllowed(role);
            if (Number.isFinite(side.desiredAddress)) {
              side.adapter?.place?.(side.desiredAddress, { playing });
              side.lastPlacedAddress = side.desiredAddress;
              side.lastPlaceAt = now();
            }
            if (playing) {
              requestPlay(side);
            } else {
              side.pendingPlay = false;
              side.adapter?.pause?.();
            }
          }
          if ([YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(name)) {
            // A short stall can begin and end between two controller ticks.
            if (name === YOUTUBE_STATE.BUFFERING) side.recovering = true;
            side.sourceReady = true;
            side.ratesKnown = true;
            side.pendingPlay = false;
            side.activated = true;
            side.blocked = false;
            refreshSideSnapshot(side);
            populateCycleRateControl(preferences());
            // Delayed iframe events cannot revive a hidden, disabled, suspended,
            // or no-longer-playing projection after its owner has changed.
            const snapshot = getSnapshot?.();
            if (!sidePlaybackAllowed(role, preferences(), snapshot)) {
              side.pendingPlay = false;
              side.adapter?.pause?.();
              side.playback = YOUTUBE_STATE.PAUSED;
            } else if (snapshot.center?.state === YOUTUBE_STATE.PLAYING
              && (name === YOUTUBE_STATE.PLAYING) !== (runtime.panorama?.[role]?.stepAddress != null)) {
              // Recheck both pictures as soon as one leaves or rejoins the
              // Window. No seek or Cycle advancement belongs to this event.
              publish(snapshot);
            }
          }
        },
        onPlaybackRateChange: rate => {
          if (!ownsSideSource(side)) return;
          if (Number.isFinite(Number(rate))) side.actualRate = Number(rate);
        },
        onAutoplayBlocked: () => {
          if (!ownsSideSource(side)) return;
          side.pendingPlay = false;
          side.blocked = true;
          side.playback = "blocked";
          side.adapter?.pause?.();
        },
        onError: () => {
          if (!ownsSideSource(side)) return;
          side.pendingPlay = false;
          side.sourceReady = false;
          side.ratesKnown = false;
          side.error = true;
          // Keep the adapter available so restoring the pane or reloading
          // the source can recover from a media error.
          side.ready = Boolean(side.adapter);
          side.playback = "error";
        }
      }
    });
  }

  function ensurePlayers(snapshot, prefs) {
    if (!snapshot.videoLoaded || !prefs.panoramaEnabled) return;
    // A new YT.Player measures its host on construction. Once it exists
    // publish() alone paints the result of a tick, after advancing the Cycle.
    if ((prefs.tailVisible && !sides.tail.adapter) || (prefs.leadVisible && !sides.lead.adapter)) {
      render(snapshot);
    }
    if (prefs.tailVisible) createSide("tail");
    if (prefs.leadVisible) createSide("lead");
  }

  function readSide(side) {
    return side.adapter?.read?.() || {
      time: Number.isFinite(side.desiredAddress) ? side.desiredAddress : runtime.semanticCurrent || 0,
      rate: 1,
      state: YOUTUBE_STATE.UNSTARTED,
      availableRates: [1]
    };
  }

  function refreshSideSnapshot(side) {
    const snapshot = readSide(side);
    if (side.playback !== "loading" && !side.blocked) side.playback = snapshot.state;
    if (Number.isFinite(snapshot.rate)) side.actualRate = snapshot.rate;
    if (Array.isArray(snapshot.availableRates) && snapshot.availableRates.length) {
      side.availableRates = [...new Set(snapshot.availableRates)]
        .filter(rate => Number.isFinite(rate) && rate > 0)
        .sort((a, b) => a - b);
    }
    return snapshot;
  }

  function sideCanRun(side) {
    return side.ready && !side.error && Boolean(side.adapter);
  }

  function requestRate(side, rate, force = false) {
    if (!sideCanRun(side) || !side.sourceReady) return false;
    const at = now();
    const changed = Math.abs(side.desiredRate - rate) > 0.001;
    side.desiredRate = rate;
    // A queued command can still arrive after a reversal. Supersede it
    // even if the player is already reporting the newly requested rate.
    if (!force && !changed) {
      if (Math.abs(side.actualRate - rate) <= 0.001) return true;
      if (at - side.rateAskedAt < COMMAND_RETRY_MS) return false;
    }
    side.rateAskedAt = at;
    side.adapter?.setRate?.(rate);
    return true;
  }

  function pauseSide(side, { preserveRate = false } = {}) {
    side.pendingPlay = false;
    if (!sideCanRun(side) || !side.sourceReady) return;
    if (![YOUTUBE_STATE.PAUSED, YOUTUBE_STATE.ENDED].includes(side.playback)) {
      side.adapter?.pause?.();
      if (!side.blocked) side.playback = YOUTUBE_STATE.PAUSED;
    }
    if (!preserveRate) requestRate(side, 1);
  }

  // A side that is also buffering is already stationary. Let it finish
  // its seek. If it starts before Center, its Play callback or the next
  // sample holds the picture. A second Pause can interrupt the decoder.
  function waitForCenter(side, sample) {
    if ((sample ?? refreshSideSnapshot(side)).state !== YOUTUBE_STATE.BUFFERING) {
      pauseSide(side, { preserveRate: true });
    }
    side.recovering = true;
  }

  function frameTolerance(frame, role) {
    // Even at a wide Step Distance, a single Nudge distinguishes two
    // stills. Playback's drift budget would admit the previous picture.
    const separation = Math.abs(frame.center - frame[role]);
    return separation > EPSILON ? Math.min(EPSILON, separation / 2) : EPSILON;
  }

  function parkSide(side, address, { force = false, frame = null } = {}) {
    if (!sideCanRun(side) || !side.videoId || !Number.isFinite(address)) return null;
    side.recovering = side.latePlacement = false;
    const target = Math.max(0, address);
    const at = now();
    // Retry tolerance absorbs decoder drift only for the same request. A
    // Nudge to a new Address must reach both sides, even a frame away.
    const sameTarget = side.lastPlacedAddress === target;
    side.desiredAddress = target;
    // syncVideo is the only source loader. Until CUED, supersede the
    // pending destination in memory without restarting the iframe.
    if (!side.sourceReady) return null;
    requestRate(side, 1);
    const snapshot = readSide(side);
    const tolerance = frame ? frameTolerance(frame, side.role) : PARK_TOLERANCE;
    const alreadyThere = Math.abs(snapshot.time - target) <= (sameTarget ? tolerance : 1e-6)
      && (!frame || pictureState(snapshot.state));
    // Retry a missed still once per stalled clock. A stationary keyframe
    // must not send the decoder back into buffering on every poll.
    const settling = sameTarget && (at - side.lastPlaceAt < PLACE_RETRY_MS
      || (frame && (snapshot.state === YOUTUBE_STATE.BUFFERING || side.retriedTime === snapshot.time)));
    // A seek on an ended player starts it again, even at the same time.
    // Neither an explicit reframe nor settling Playback should restart End.
    const atEnd = snapshot.state === YOUTUBE_STATE.ENDED && Math.abs(snapshot.time - target) <= 1e-6;
    if (atEnd || (!force && (alreadyThere || settling))) {
      if (alreadyThere) side.retriedTime = null;
      pauseSide(side);
      return snapshot;
    }

    side.retriedTime = frame && sameTarget ? snapshot.time : null;
    side.adapter?.place?.(target);
    side.adapter?.pause?.();
    side.playback = YOUTUBE_STATE.PAUSED;
    side.lastPlacedAddress = target;
    side.lastPlaceAt = at;
    // Only a new placement needs a second read. Some players acknowledge
    // synchronously, others keep reporting the previous Frame for a while.
    return frame ? readSide(side) : null;
  }

  function parkAtRelation(side, center, snapshot, { force = false } = {}) {
    // A Frame already owns exact addresses. Pause here and let renderPreview
    // place each side once, without first seeking to a dormant Cycle offset.
    if (activeFrame(snapshot)) {
      pauseSide(side);
      return false;
    }
    const maximum = effectiveOffset(side.role, center, snapshot);
    side.offset = clamp(side.offset, 0, maximum);
    side.progressOffset = clamp(side.progressOffset, 0, maximum);
    return parkSide(
      side,
      exactAddress(
        side.role,
        center,
        side.offset,
        snapshot.range
      ),
      { force }
    );
  }

  function stabilizeParkedSide(side, center, snapshot) {
    if (!sideCanRun(side) || !side.activated || !Number.isFinite(side.desiredAddress)) return;
    const observed = refreshSideSnapshot(side);
    if ([YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(observed.state)) {
      side.adapter?.pause?.();
      return;
    }
    if (Math.abs(observed.time - side.desiredAddress) > PARK_TOLERANCE) {
      parkSide(side, side.desiredAddress, { force: true });
    }
    side.offset = offsetFromAddress(
      side.role,
      center,
      Number.isFinite(side.desiredAddress) ? side.desiredAddress : observed.time,
      effectiveOffset(side.role, center, snapshot)
    );
  }

  function pauseSides({ center = null, freeze = true } = {}) {
    const snapshot = getSnapshot?.();
    const prefs = preferences();
    if (!snapshot?.range) {
      for (const side of Object.values(sides)) {
        if (prefs[`${side.role}Visible`]) pauseSide(side);
      }
      return;
    }
    const resolvedCenter = clamp(
      Number.isFinite(center) ? center : Number(snapshot.center?.time ?? snapshot.current),
      snapshot.range.start,
      snapshot.range.end
    );
    for (const side of Object.values(sides)) {
      if (!prefs[`${side.role}Visible`]) continue;
      if (freeze) freezeSideForPause(side, resolvedCenter, snapshot);
      else {
        pauseSide(side);
        parkAtRelation(side, resolvedCenter, snapshot);
      }
    }
  }

  // Each pair names the outward rates at 1×. Contraction swaps the rates.
  function populateCycleRateControl(prefs) {
    const select = elements["panorama-cycle-rate"];
    if (!select) return;
    const current = normalizePanoramaCycle({ rate: prefs.sideRateStep }).rate;
    // A valid saved spread remains an available choice even when it predates or
    // falls between the provided presets. Otherwise assigning `select.value`
    // would leave a real HTML select with no selected option while the Panorama
    // continued to use the preserved value.
    const steps = PANORAMA_SIDE_RATE_STEPS.includes(current)
      ? [...PANORAMA_SIDE_RATE_STEPS]
      : [...PANORAMA_SIDE_RATE_STEPS, current].sort((first, second) => first - second);
    const key = steps.join("|");
    if (select.dataset.rates !== key) {
      select.replaceChildren();
      for (const step of steps) {
        const pair = panoramaSideRates(step);
        const option = document.createElement("option");
        option.value = String(step);
        option.textContent = `${pair.tailRate}\u00d7 / ${pair.leadRate}\u00d7`;
        select.appendChild(option);
      }
      select.dataset.rates = key;
    }
    setProperty(select, "value", String(current));
  }

  function establishSide(side, center, snapshot) {
    // A fresh Panorama is Frozen at its configured outer offset. Cycling begins at
    // the inner boundary only when Center playback resumes the cycle.
    const bounds = sideCycleBounds(side.role, center, snapshot);
    const offset = bounds.outer;
    side.mode = PANORAMA_SIDE_MODE.FROZEN;
    side.offset = offset;
    side.progressOffset = offset;
    side.waiting = false;
    side.configuredOffset = snapshotCycle(snapshot).outer;
    side.beforeStretchOffset = offset;
    runtime.cycle.sides[side.role].offset = offset;
    runtime.cycle.sides[side.role].waiting = false;
    if (sideIsVisible(side.role)) {
      pauseSide(side);
      parkAtRelation(side, center, snapshot, { force: true });
    } else {
      side.pendingPlay = false;
    }
  }

  function establish(snapshot, address = snapshot.current) {
    const center = clamp(address, snapshot.range.start, snapshot.range.end);
    runtime.cycle = rebasePanoramaCycle(
      freezeCycle(runtime.cycle, snapshotCycle(snapshot)),
      now(),
      attainedCycleOffset()
    );
    for (const side of Object.values(sides)) establishSide(side, center, snapshot);
    runtime.structuralKey = structuralKey(snapshot);
    runtime.semanticCurrent = center;
    runtime.lastCenterTime = center;
    runtime.centerWasRunning = false;
    runtime.forceEstablish = false;
    runtime.restoreRoles.clear();
    runtime.phase = PANORAMA_STATE.FROZEN;
  }

  function translateToCurrent(current, { preserve = true } = {}) {
    const snapshot = getSnapshot?.();
    if (!snapshot?.videoLoaded || !snapshot.range || !Number.isFinite(current)) return;
    const prefs = preferences();
    const preview = activeFrame(snapshot);
    const nextCenter = clamp(current, snapshot.range.start, snapshot.range.end);
    runtime.semanticCurrent = nextCenter;
    runtime.lastCenterTime = nextCenter;
    runtime.centerWasRunning = false;
    for (const side of Object.values(sides)) {
      if (!sideIsVisible(side.role, prefs)) {
        side.pendingPlay = false;
        continue;
      }
      const bounds = sideCycleBounds(side.role, nextCenter, snapshot);
      const retained = side.offset > REACH_TOLERANCE
        ? side.offset
        : side.configuredOffset;
      const offset = preserve ? clamp(retained, 0, bounds.outer) : bounds.outer;
      side.mode = PANORAMA_SIDE_MODE.FROZEN;
      side.offset = offset;
      side.progressOffset = offset;
      side.waiting = false;
      side.configuredOffset = snapshotCycle(snapshot).outer;
      runtime.cycle.sides[side.role].offset = offset;
      runtime.cycle.sides[side.role].waiting = false;
      pauseSide(side);
      if (!preview) {
        parkAtRelation(side, nextCenter, snapshot, { force: true });
      }
    }
    runtime.structuralKey = structuralKey(snapshot);
    runtime.forceEstablish = false;
    runtime.restoreRoles.clear();
    const panoramaActive = panoramaIsEnabled(prefs)
      && (prefs.tailVisible || prefs.leadVisible);
    runtime.suspended = panoramaActive && suspensionRequired(snapshot);
    runtime.phase = !panoramaActive
      ? PANORAMA_STATE.OFF
      : runtime.suspended
        ? PANORAMA_STATE.SUSPENDED
        : PANORAMA_STATE.FROZEN;
    if (preview) renderPreview(snapshot, preview);
    else publish(snapshot);
  }

  // Reconcile the live relation with a newly configured Inner/Outer Offset. A
  // side already following its configured bound follows the new one; a partial
  // relation is preserved and only clamped into the new [x, y] when necessary.
  // Editing configuration never becomes a Freeze and never rewrites Session state.
  function reconfigureOffset(role = "both") {
    const snapshot = getSnapshot?.();
    if (!snapshot?.videoLoaded || !snapshot.range) return false;
    const roles = role === "both" || !sides[role] ? ["tail", "lead"] : [role];
    const prefs = preferences();
    const preview = activeFrame(snapshot);
    const center = stepCenter(snapshot);
    if (!Number.isFinite(center)) return false;

    for (const name of roles) {
      const side = sides[name];
      const previousMaximum = Math.min(
        Math.max(0, side.configuredOffset),
        name === "tail"
          ? Math.max(0, center - snapshot.range.start)
          : Math.max(0, snapshot.range.end - center)
      );
      const followedConfiguredTarget = Math.abs(
        side.offset - previousMaximum
      ) <= REACH_TOLERANCE;
      const bounds = sideCycleBounds(name, center, snapshot);
      side.configuredOffset = snapshotCycle(snapshot).outer;
      const attained = followedConfiguredTarget
        ? bounds.outer
        : clamp(side.offset, Math.min(bounds.inner, bounds.outer), bounds.outer);
      side.offset = attained;
      side.progressOffset = attained;
      side.beforeStretchOffset = clamp(side.beforeStretchOffset, 0, bounds.outer);
      runtime.cycle.sides[name].offset = attained;
      if (side.mode === PANORAMA_SIDE_MODE.FROZEN && sideIsVisible(name, prefs) && !preview) {
        pauseSide(side);
        parkAtRelation(side, center, snapshot, { force: true });
      }
    }

    runtime.semanticCurrent = semanticAddress(snapshot, center);
    runtime.structuralKey = structuralKey(snapshot);
    if (preview) renderPreview(snapshot, preview);
    else publish(snapshot);
    return true;
  }

  // Direct manipulation temporarily supplies an exact Panorama Frame. It never
  // mutates the configured cycling relation or the ambient Frame.
  function previewExtent(config = {}, { place = true } = {}) {
    const snapshot = getSnapshot?.();
    if (!snapshot?.videoLoaded || !snapshot.range) return false;
    const frame = directFrame({
      kind: config.kind,
      start: config.start,
      center: config.center,
      end: config.end,
      range: snapshot.range
    });
    if (!frame) return false;
    runtime.preview = frame;
    renderPreview(snapshot, frame, place);
    return true;
  }

  // One visual event attached to one semantic movement. The commit has already
  // happened; this only classifies and marks the direction it should read as.
  function beginFrameTransition(frame) {
    const identity = frameIdentity(frame);
    if (identity === runtime.frameIdentity) {
      // Context transport moves Center inside a frame it already owns. That is
      // not a reframing and must not trigger another Tail/Lead reassignment.
      runtime.frame = frame;
      return false;
    }
    const previous = runtime.frame;
    const from = Number.isFinite(frame.outgoing) ? frame.outgoing : previous?.center;
    // A grip already moves continuously. Traversal cues belong to arrivals.
    const direction = frame.owner === PANORAMA_FRAME_OWNER.DIRECT
      ? FIELD_FRAME_DIRECTION.NONE
      : Number.isFinite(from) ? classifyDirection(from, frame.center) : frame.direction;
    runtime.frame = frame;
    runtime.frameIdentity = identity;
    // Repeated same-direction movements coalesce: the generation advances while
    // the visible transition simply continues from where it already is.
    runtime.frameGeneration += 1;
    runtime.transition = {
      direction: direction || FIELD_FRAME_DIRECTION.NONE,
      generation: runtime.frameGeneration,
      at: Date.now()
    };
    if (runtime.transitionTimer !== null) {
      clearTimeout(runtime.transitionTimer);
      runtime.transitionTimer = null;
    }
    if (
      runtime.transition.direction !== FIELD_FRAME_DIRECTION.NONE
      && typeof setTimeout === "function"
    ) {
      const generation = runtime.frameGeneration;
      runtime.transitionTimer = setTimeout(() => {
        runtime.transitionTimer = null;
        if (runtime.frameGeneration !== generation) return;
        runtime.transition = {
          direction: FIELD_FRAME_DIRECTION.NONE,
          generation,
          at: Date.now()
        };
        render(getSnapshot?.(), runtime.panorama);
      }, PANORAMA_TRANSITION_MS);
      runtime.transitionTimer?.unref?.();
    }
    return true;
  }

  function renderPreview(
    snapshot = getSnapshot?.(),
    frame = activeFrame(snapshot),
    place = true
  ) {
    if (!frame || !snapshot?.videoLoaded || !snapshot.range) return null;
    const prefs = preferences();
    ensurePlayers(snapshot, prefs);
    beginFrameTransition(frame);
    const hasVisiblePanorama = ["tail", "lead"].some(role =>
      sideIsVisible(role, prefs)
    );
    runtime.suspended = hasVisiblePanorama;
    runtime.phase = hasVisiblePanorama
      ? PANORAMA_STATE.SUSPENDED
      : PANORAMA_STATE.OFF;
    runtime.centerWasRunning = false;
    const reach = {
      backward: Math.max(0, frame.center - frame.tail),
      forward: Math.max(0, frame.lead - frame.center),
      linked: false
    };
    // A direct-manipulation preview may momentarily collapse onto either
    // endpoint. Step Distance is strictly positive, so keep its geometry contract
    // intact while sideStates below preserve the collapsed side truthfully.
    const targets = derivePanorama(
      frame.center,
      {
        backward: Math.max(reach.backward, EPSILON),
        forward: Math.max(reach.forward, EPSILON),
        linked: false
      },
      snapshot.range
    );
    const sideStates = {
      tail: {
        available: reach.backward > EPSILON,
        frozen: false,
        offset: reach.backward
      },
      lead: {
        available: reach.forward > EPSILON,
        frozen: false,
        offset: reach.forward
      }
    };
    for (const role of ["tail", "lead"]) {
      if (!sideIsVisible(role, prefs)) continue;
      const side = sides[role];
      pauseSide(side);
      if (place) sideStates[role].sample = parkSide(side, frame[role], { frame });
      else side.desiredAddress = frame[role];
    }
    return publish(snapshot, targets, sideStates);
  }

  function clearPreview({ restore = true } = {}) {
    if (!runtime.preview) return false;
    runtime.preview = null;
    if (restore) {
      const snapshot = getSnapshot?.();
      if (snapshot?.videoLoaded) {
        translateToCurrent(snapshot.current, { preserve: true });
      }
    }
    return true;
  }

  // Effective cycling bounds for one side, clipped by the room Range leaves it.
  function sideCycleBounds(role, center, snapshot = getSnapshot?.()) {
    return effectiveCycleBounds(
      snapshotCycle(snapshot),
      effectiveOffset(role, center, snapshot)
    );
  }

  // A deliberate Stretch resumes the offset on screen. Ignore hidden and
  // Range-parked sides, which can still hold an old, unrelated Address.
  function attainedCycleOffset() {
    const snapshot = getSnapshot?.();
    // The two decoders can stop a frame apart. Resume the shared clock
    // at half their separation without preferring Tail or moving either.
    const offsets = controllableRoles(snapshot)
      .map(role => sides[role].offset).filter(offset => offset > 0);
    return offsets.length ? offsets.reduce((sum, offset) => sum + offset, 0) / offsets.length : null;
  }

  // Reserve a fresh inner leg for Play and genuine discontinuities.
  function startCycle(center, snapshot = getSnapshot?.()) {
    const configured = snapshotCycle(snapshot);
    const fresh = restartPanoramaCycle(runtime.cycle, configured, now());
    runtime.cycle = {
      ...fresh,
      frozen: false,
      sides: Object.fromEntries(["tail", "lead"].map(role => {
        const bounds = sideCycleBounds(role, center, snapshot);
        return [role, { offset: Math.min(bounds.inner, bounds.outer), waiting: false }];
      }))
    };
    return configured;
  }

  // Cycling begins at the inner boundary and expands outward. Tail is always
  // behind Center and Lead always ahead; neither reaches Center.
  function beginStretch(side, center, snapshot, { play = false } = {}) {
    if (!sideCanRun(side)) return false;
    side.recovering = side.latePlacement = false;
    side.beforeStretchOffset = side.offset;
    side.mode = PANORAMA_SIDE_MODE.STRETCHING;
    const bounds = sideCycleBounds(side.role, center, snapshot);
    const offset = clamp(
      runtime.cycle.sides[side.role].offset > EPSILON
        ? runtime.cycle.sides[side.role].offset
        : bounds.inner,
      Math.min(bounds.inner, bounds.outer),
      bounds.outer
    );
    runtime.cycle.sides[side.role].offset = offset;
    runtime.cycle.sides[side.role].waiting = false;
    side.offset = offset;
    side.progressOffset = offset;
    side.configuredOffset = snapshotCycle(snapshot).outer;
    side.waiting = false;
    side.blocked = false;
    side.adapter?.mute?.();
    // Until the first cycling tick assigns the directional side rate, follow
    // Center exactly so acquiring the Panorama cannot alter the attained offset.
    requestSideRateStep(side, snapshotCenterRate(snapshot), true);

    // A new cue and play issued together race in the YouTube iframe.
    const address = exactAddress(side.role, center, offset, snapshot.range);
    if (address === snapshot.range.end) {
      parkSide(side, address);
      return false;
    }
    // A Frame can already be parked at the opening Address. Re-seeking
    // that picture can put a stationary decoder back into Buffering.
    const held = play && side.sourceReady && side.lastPlacedAddress === address ? readSide(side) : null;
    const aligned = held?.state === YOUTUBE_STATE.PAUSED && held.videoId === side.videoId
      && Number.isFinite(held.time) && Math.abs(held.time - address) <= 1e-6;
    side.desiredAddress = address;
    side.lastPlacedAddress = address;
    side.lastPlaceAt = now();
    side.pendingPlay = Boolean(play);
    if (!side.sourceReady) return false;
    if (!aligned) side.adapter?.place?.(address, { playing: play });
    if (play) requestPlay(side);
    else {
      side.adapter?.pause?.();
      side.playback = YOUTUBE_STATE.PAUSED;
    }
    return true;
  }

  function playFromGesture(options = {}) {
    const snapshot = getSnapshot?.();
    const prefs = preferences();
    const suspendedNow = suspensionRequired(snapshot);
    if (!snapshot?.videoLoaded || !prefs.panoramaEnabled || suspendedNow) {
      return { tail: false, lead: false };
    }
    // Context may have just been settled in the same click/Space stack. Do not
    // let a stale controller flag suppress the new trusted playback gesture.
    runtime.suspended = false;
    const center = clamp(
      Number.isFinite(options.center) ? options.center : Number(snapshot.center?.time ?? snapshot.current),
      snapshot.range.start,
      snapshot.range.end
    );
    const started = { tail: false, lead: false };
    // A synchronous PLAYING acknowledgement already belongs to this gesture.
    runtime.centerWasRunning = true;
    // Ordinary playback hands presentation to the Panorama Cycle. Preview and
    // Cycle are mutually exclusive presentation owners. A fresh play gesture
    // starts the cycle at the inner boundary and expands outward.
    runtime.preview = null;
    startCycle(center, snapshot);
    for (const role of ["tail", "lead"]) {
      const side = sides[role];
      if (!sideIsVisible(role, prefs) || !sideCanRun(side)) continue;
      if (!sideCycleBounds(role, center, snapshot).operational) {
        pauseSide(side);
        continue;
      }
      started[role] = beginStretch(side, center, snapshot, { play: true });
    }
    runtime.semanticCurrent = semanticAddress(snapshot, center);
    runtime.lastCenterTime = center;
    publish(snapshot);
    return started;
  }

  function activationState(snapshot = getSnapshot?.(), prefs = preferences()) {
    if (!prefs.panoramaEnabled) return { ready: true, pending: [], available: {} };
    const center = Number(snapshot?.current);
    const visible = ["tail", "lead"].filter(role =>
      sideIsVisible(role, prefs)
      && Number.isFinite(center)
      && effectiveOffset(role, center, snapshot) > EPSILON
    );
    const sourceId = snapshot?.videoId || null;
    const pending = visible.filter(role => {
      const side = sides[role];
      return !side.error && now() < side.prepareUntil
        && (!side.ready || side.videoId !== sourceId || !side.sourceReady);
    });
    return {
      ready: pending.length === 0,
      pending,
      available: Object.fromEntries(visible.map(role => {
        const side = sides[role];
        return [role, side.ready && side.videoId === sourceId && side.sourceReady && !side.error];
      }))
    };
  }

  // Cycling is one coordinated Panorama relation, so Stretch resumes the cycle on
  // every operational side at once. A dormant side is simply not an operand.
  function stretch(role = "both") {
    const snapshot = getSnapshot?.();
    const suspendedNow = suspensionRequired(snapshot);
    if (suspendedNow || !snapshot?.range) return;
    const roles = role === "both"
      ? controllableRoles(snapshot)
      : sideIsOperational(role, snapshot) ? [role] : [];
    if (!roles.length) return;
    const center = clamp(Number(snapshot.center?.time ?? snapshot.current), snapshot.range.start, snapshot.range.end);
    const centerRunning = [YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(snapshot.center?.state);
    if (centerRunning) runtime.centerWasRunning = true;
    // Stretch resumes from the attained relation and the preserved direction, so
    // the leg is rebased onto the offset actually on screen rather than onto
    // where an unheld cycle would have arrived while it was frozen.
    runtime.cycle = rebasePanoramaCycle(
      stretchCycle(runtime.cycle, snapshotCycle(snapshot)),
      now(),
      attainedCycleOffset()
    );
    // A moving, frozen picture is already in place. Resume its rates in
    // this tick. Seeking again would interrupt both decoders at once.
    if (centerRunning) return tick();
    for (const name of roles) beginStretch(sides[name], center, snapshot);
    publish(snapshot);
  }

  // A cued entry or an incomplete seek may still report the old clock.
  // Only a picture on this source can supply a live Step or a held offset.
  function hasPicture(side, observed, snapshot) {
    return snapshot.center?.state !== YOUTUBE_STATE.BUFFERING
      && (snapshot.transport?.phase !== "starting" || snapshot.center?.state === YOUTUBE_STATE.PLAYING)
      && !side.pendingPlay && !side.blocked && !side.error
      && pictureState(observed.state)
      && side.videoId === snapshot.videoId && ownsSideSource(side, observed)
      && Number.isFinite(observed.time)
      && observed.time >= snapshot.range.start && observed.time <= snapshot.range.end;
  }

  function measuredOffset(side, center, snapshot) {
    const maximum = effectiveOffset(side.role, center, snapshot);
    const observed = refreshSideSnapshot(side);
    if (!hasPicture(side, observed, snapshot)) return clamp(side.progressOffset, 0, maximum);
    const measured = offsetFromAddress(
      side.role,
      center,
      observed.time,
      maximum
    );
    const plausible = Math.abs(measured - side.progressOffset) <= PARK_TOLERANCE
      || observed.state === YOUTUBE_STATE.PLAYING;
    return plausible ? measured : clamp(side.progressOffset, 0, maximum);
  }

  // Freeze holds the Cycle. It preserves each attained offset
  // within [x, y], sets every frozen side to Center rate, and preserves the
  // cycling direction for later resumption. It writes no Session state.
  function freeze(role = "both") {
    const snapshot = getSnapshot?.();
    if (suspensionRequired(snapshot) || !snapshot?.range) return null;
    const roles = role === "both"
      ? controllableRoles(snapshot)
      : sideIsOperational(role, snapshot) ? [role] : [];
    if (!roles.length) return null;
    const center = clamp(Number(snapshot.center?.time ?? snapshot.current), snapshot.range.start, snapshot.range.end);
    const centerRate = snapshotCenterRate(snapshot);
    let attained = null;
    for (const name of roles) {
      const side = sides[name];
      const bounds = sideCycleBounds(name, center, snapshot);
      let offset = side.mode === PANORAMA_SIDE_MODE.STRETCHING
        ? measuredOffset(side, center, snapshot)
        : clamp(side.offset, 0, bounds.outer);
      // Holding an armed-but-not-yet-playing Panorama keeps its visible relation
      // instead of collapsing the Panorama onto Center.
      if (
        offset <= REACH_TOLERANCE
        && !runtime.centerWasRunning
        && side.beforeStretchOffset > REACH_TOLERANCE
      ) {
        offset = clamp(side.beforeStretchOffset, 0, bounds.outer);
      }
      offset = clamp(offset, Math.min(bounds.inner, bounds.outer), bounds.outer);
      runtime.cycle.sides[name].offset = offset;
      side.offset = offset;
      side.progressOffset = offset;
      side.configuredOffset = snapshotCycle(snapshot).outer;
      side.waiting = false;
      side.desiredAddress = exactAddress(name, center, offset, snapshot.range);
      if (snapshot.center?.state === YOUTUBE_STATE.BUFFERING) {
        waitForCenter(side);
      } else if (runtime.centerWasRunning) {
        followSide(side, center, centerRate, snapshot);
      } else {
        parkSide(side, side.desiredAddress, { force: true });
      }
      attained = attained === null ? offset : attained;
    }
    runtime.cycle = rebasePanoramaCycle(
      freezeCycle(runtime.cycle, snapshotCycle(snapshot)),
      now(),
      attainedCycleOffset()
    );
    for (const name of roles) sides[name].mode = PANORAMA_SIDE_MODE.FROZEN;
    publish(snapshot);
    return attained;
  }

  function freezeSideForPause(side, center, snapshot) {
    if (!sideCanRun(side)) return;
    const maximum = effectiveOffset(side.role, center, snapshot);
    const observed = refreshSideSnapshot(side);
    let offset = side.offset;
    if (hasPicture(side, observed, snapshot)) {
      const measured = offsetFromAddress(
        side.role,
        center,
        observed.time,
        maximum
      );
      if (measured > REACH_TOLERANCE || side.offset <= REACH_TOLERANCE) offset = measured;
    }
    offset = clamp(offset, 0, maximum);
    side.mode = PANORAMA_SIDE_MODE.FROZEN;
    side.offset = offset;
    side.progressOffset = offset;
    side.waiting = false;
    // Native pause freezes the attained cycling relation without changing the
    // configured pair or the direction the cycle would resume in.
    runtime.cycle.sides[side.role].offset = offset;
    runtime.cycle.sides[side.role].waiting = false;
    parkAtRelation(side, center, snapshot);
  }

  // One combined Stretch/Freeze control. Cycling is a coordinated Panorama
  // relation, so there is no independent per-side Stretch/Freeze gesture.
  function toggleBoth() {
    if (suspensionRequired()) return;
    const roles = controllableRoles(getSnapshot?.(), preferences());
    if (!roles.length) return;
    if (runtime.cycle.frozen) stretch("both");
    else freeze("both");
  }

  function requestPlay(side) {
    side.pendingPlay = true;
    side.playAskedAt = now();
    side.playback = "starting";
    side.adapter?.play?.();
  }

  function followSide(side, center, rate, snapshot, sample) {
    const { range } = snapshot;
    // At the closing edge Lead's address is stationary. A further Play
    // would go outside a focused Range or rewind an ended source to zero.
    if (side.desiredAddress === range.end) {
      parkSide(side, range.end);
      return;
    }
    if (!side.sourceReady) {
      side.pendingPlay = true;
      return;
    }
    let observed = sample ?? refreshSideSnapshot(side);
    // A decoder can arrive a frame or a poll before the Cycle. Hold that
    // final picture while the reference catches up, including after a stall.
    if (side.role === "lead" && observed.time >= range.end - EPSILON
      && observed.time <= range.end
      && (observed.state === YOUTUBE_STATE.ENDED || (observed.state === YOUTUBE_STATE.PAUSED
        && range.end - side.desiredAddress <= PARK_TOLERANCE))) {
      side.desiredAddress = range.end;
      pauseSide(side);
      return;
    }
    if ([YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(observed.state)) {
      side.pendingPlay = false;
    } else if (!side.pendingPlay || now() - side.playAskedAt >= COMMAND_RETRY_MS) {
      side.adapter.mute?.();
      if (observed.state === YOUTUBE_STATE.ENDED) {
        side.lastPlacedAddress = side.desiredAddress;
        side.lastPlaceAt = now();
        side.adapter.place(side.desiredAddress, { playing: true });
      }
      requestPlay(side);
      observed = refreshSideSnapshot(side);
    }
    if (observed.state === YOUTUBE_STATE.BUFFERING) {
      side.recovering = true;
      // The first placement still needs its directional rate. Once
      // moving, keep the current correction through a second wait.
      if (observed.time > side.lastPlacedAddress + EPSILON) return observed;
    }
    const requested = observed.state === YOUTUBE_STATE.PLAYING
      && Number.isFinite(observed.time) && ownsSideSource(side, observed)
      ? alignSide(side, center, observed, rate, snapshot)
      : rate;
    requestSideRateStep(side, requested ?? rate);
    // A correction seeks. Only then must publication read the player
    // again to learn whether a new picture is already in place.
    return requested === null ? null : observed;
  }

  // The Cycle is the reference clock. After buffering, a small rate trim
  // recovers the lost distance while the picture keeps playing. Re-seeking
  // every late frame can keep a decoder permanently behind a moving target.
  function alignSide(side, center, observed, rate, snapshot) {
    const separation = side.desiredAddress - center;
    const error = side.desiredAddress - observed.time;
    const crossed = (observed.time - center) * separation <= 0;
    const slack = offsetTolerance(separation);
    const at = now();
    const sincePlacement = Number.isFinite(side.lastPlacedAddress)
      ? Math.abs(observed.time - side.lastPlacedAddress) : Infinity;
    const atPlacement = sincePlacement <= EPSILON;
    const settling = at - side.lastPlaceAt < PLACE_RETRY_MS;
    // A delayed rate change can accumulate as much lag as a short stall.
    // Give a moving side the same recovery path. Limit a trim to two rungs.
    if (!settling && !atPlacement && !crossed && Math.abs(error) > slack) side.recovering = true;
    // If a fresh placement was already too far behind to trim, another
    // seek can cost the entire gain. Allow twice the drift on that retry.
    const limit = side.latePlacement && error > 0 ? 2 * MAX_RECOVERY_DRIFT : MAX_RECOVERY_DRIFT;
    if (side.recovering && !crossed && Math.abs(error) < limit
      && Math.abs(error) > EPSILON) {
      const trim = clamp(error / RECOVERY_SECONDS, -0.5, 0.5);
      const correction = chooseNearestRate(side.availableRates, rate + trim);
      if ((correction - rate) * error > 0) return correction;
    }

    if (Math.abs(error) <= slack) {
      side.recovering = side.latePlacement = false;
      return rate;
    }
    if (settling && !(crossed && atPlacement)) return rate;

    // Predict only from observed lag. Lead can fall behind Center while
    // a seek buffers. Tail can buy time up to Inner Offset, never past it.
    side.latePlacement = side.recovering && error >= MAX_RECOVERY_DRIFT
      && sincePlacement <= PARK_TOLERANCE;
    let advance = 0;
    if (side.recovering && crossed && separation > 0) advance = error;
    else if (side.latePlacement && separation < 0) {
      advance = Math.max(0, -separation - snapshotCycle(snapshot).inner);
    }
    const target = Math.min(snapshot.range.end, side.desiredAddress + Math.min(advance, limit));
    side.recovering = false;
    side.lastPlacedAddress = target;
    side.lastPlaceAt = at;
    side.adapter.place(target, { playing: true });
    return null;
  }

  // Cycling rates change with the phase, so the request is a nearest match to
  // the state machine's intent rather than a fixed per-side preference.
  function requestSideRateStep(side, desiredRate, force = false) {
    if (force) refreshSideSnapshot(side);
    const chosen = chooseNearestRate(side.availableRates, desiredRate);
    // getAvailablePlaybackRates commonly reports only 1× until the iframe has
    // actually entered playback. Unknown is not the same as unsupported.
    side.rateAvailable = !side.ratesKnown
      || Math.abs(chosen - desiredRate) <= 0.001;
    side.requestedRate = desiredRate;
    if (requestRate(side, chosen, force) && side.actualRate !== chosen) {
      // An adapter may apply the rate before its callback is delivered.
      refreshSideSnapshot(side);
    }
  }

  // The whole Panorama cycles as one relation, so the state machine advances once
  // per tick and both sides are placed from its authoritative offsets.
  function drivePanorama(center, snapshot, centerRunning) {
    const prefs = preferences();
    const configured = snapshotCycle(snapshot);
    const participation = Object.fromEntries(["tail", "lead"].map(role => {
      const available = effectiveOffset(role, center, snapshot);
      return [role, {
        operational: Boolean(
          prefs[`${role}Visible`]
          && sideCanRun(sides[role])
          && !sides[role].blocked
          && effectiveCycleBounds(configured, available).operational
        ),
        available
      }];
    }));
    const centerRate = snapshotCenterRate(snapshot);
    if (centerRunning && !runtime.cycle.frozen) {
      const ladders = [snapshot.availableRates ?? snapshot.center?.availableRates];
      for (const role of ["tail", "lead"]) {
        const participant = participation[role];
        if (!participant.operational) continue;
        participant.sample = refreshSideSnapshot(sides[role]);
        ladders.push(participant.sample.availableRates);
      }
      configured.rate = resolveCycleStep(centerRate, configured.rate, ladders) ?? configured.rate;
    }
    const buffering = centerRunning && snapshot.center?.state === YOUTUBE_STATE.BUFFERING;
    const at = now();
    // A Buffering notification can carry the last fraction of motion.
    // Resolve it once, then leave the leg without an origin until Center
    // actually resumes. There may be no polls at all during the stall.
    const advanced = advanceCycle(runtime.cycle, {
      cycle: configured,
      now: at,
      running: centerRunning && (!buffering || center > runtime.lastCenterTime),
      centerRate,
      sides: participation
    });
    // With Lead held at Range End, Tail = 2 × Center − End. Track the
    // moving mirror at the closest offered rate instead of seeking every tick.
    if (!advanced.frozen && participation.lead.operational && participation.tail.operational
      && center + advanced.sides.lead.offset >= snapshot.range.end) {
      advanced.sides.tail.rate = chooseNearestRate(sides.tail.availableRates, 2 * centerRate);
    }
    runtime.cycle = buffering ? rebasePanoramaCycle(advanced, null) : advanced;
    return Object.fromEntries(["tail", "lead"].map(role => [
      role,
      driveSide(role, center, snapshot, centerRunning, advanced.sides[role], participation[role])
    ]));
  }

  function driveSide(role, center, snapshot, centerRunning, cycleSide, participation) {
    const side = sides[role];
    const prefs = preferences();
    if (!prefs[`${role}Visible`] || !sideCanRun(side)) {
      pauseSide(side);
      return { available: false, frozen: false, offset: 0 };
    }
    if (side.blocked) return { available: false, frozen: false, offset: 0 };
    if (!participation.operational) {
      // The side cannot preserve the configured inner offset, so it does not
      // cycle and takes no part in the barrier. It still shows the frame the
      // remaining room allows rather than collapsing onto Center.
      const parked = Math.max(0, cycleSide.bounds.parked ?? 0);
      side.mode = PANORAMA_SIDE_MODE.FROZEN;
      side.offset = parked;
      side.progressOffset = parked;
      side.waiting = false;
      side.configuredOffset = snapshotCycle(snapshot).outer;
      runtime.cycle.sides[role].offset = parked;
      pauseSide(side);
      parkSide(side, exactAddress(role, center, parked, snapshot.range));
      return { available: false, frozen: true, offset: parked };
    }

    side.configuredOffset = snapshotCycle(snapshot).outer;
    side.waiting = Boolean(cycleSide.waiting);
    side.mode = runtime.cycle.frozen
      ? PANORAMA_SIDE_MODE.FROZEN
      : PANORAMA_SIDE_MODE.STRETCHING;

    if (!centerRunning) {
      stabilizeParkedSide(side, center, snapshot);
      return {
        available: true,
        frozen: side.mode === PANORAMA_SIDE_MODE.FROZEN,
        offset: side.offset
      };
    }

    // The pure state machine owns the offset; the physical side is corrected
    // toward it, so a missing directional rate degrades to placement instead of
    // leaving the relation stuck at a boundary.
    const offset = clamp(cycleSide.offset, 0, cycleSide.bounds.outer);
    side.offset = offset;
    side.progressOffset = offset;
    const desired = exactAddress(role, center, offset, snapshot.range);
    side.desiredAddress = desired;
    let sample;
    if (snapshot.center?.state === YOUTUBE_STATE.BUFFERING) {
      waitForCenter(side, participation.sample);
    } else {
      sample = followSide(side, center, cycleSide.rate, snapshot, participation.sample);
    }
    return {
      available: true,
      sample,
      frozen: runtime.cycle.frozen || Boolean(cycleSide.waiting),
      offset
    };
  }

  function framePending(side, frame, sample) {
    if (!frame || !side.sourceReady || side.error || side.blocked) return false;
    const picture = sample ?? readSide(side);
    return !ownsSideSource(side, picture)
      || !Number.isFinite(picture.time)
      || !pictureState(picture.state)
      || Math.abs(picture.time - frame[side.role]) > frameTolerance(frame, side.role);
  }

  function stepSelection(role, snapshot = getSnapshot?.(), sample = null, continuing = false) {
    const preview = activeFrame(snapshot);
    if (preview) {
      if (
        preview.activation?.kind !== PANORAMA_FRAME_ACTIVATION.STEP_TO_ADDRESS
        || !sideIsOperational(role, snapshot)
        || (!continuing && framePending(sides[role], preview, sample))
      ) return null;
      const address = preview[role];
      const sourceOffset = Math.abs(preview.center - address);
      if (!(sourceOffset > EPSILON)) return null;
      const declaredDistance = role === "tail"
        ? preview.backwardDistance
        : preview.forwardDistance;
      const distance = Number.isFinite(declaredDistance) && declaredDistance > 0
        ? declaredDistance
        : sourceOffset;
      return {
        role,
        direction: directionFor(role),
        mode: "step",
        distance,
        offset: sourceOffset,
        target: distance,
        address
      };
    }
    if (suspensionRequired(snapshot) || !sideIsOperational(role, snapshot)) {
      return null;
    }
    const side = sides[role];
    const center = stepCenter(snapshot);
    const availableDistance = effectiveOffset(role, center, snapshot);
    if (!(availableDistance > EPSILON)) return null;
    // During playback Step takes the picture the reader can actually see.
    // A stale side on the wrong side of Center cannot offer that direction.
    const live = (snapshot.transport?.kind ?? snapshot.transportKind) === "playback";
    const observed = live ? sample ?? readSide(side) : null;
    if (live && !hasPicture(side, observed, snapshot)) return null;
    const address = live ? observed.time : exactAddress(role, center, side.offset, snapshot.range);
    const visibleOffset = role === "tail" ? center - address : address - center;
    if (!(visibleOffset > EPSILON) || Math.abs(visibleOffset - side.offset) > offsetTolerance(side.offset)) {
      return null;
    }
    return {
      role,
      direction: directionFor(role),
      mode: "step",
      center,
      distance: visibleOffset,
      offset: visibleOffset,
      target: snapshotCycle(snapshot).outer,
      address
    };
  }

  function formatOffset(value) {
    if (!Number.isFinite(value)) return "—";
    return `${Number(value.toFixed(2))}s`;
  }

  // Retain can land between two ticks. Re-read both pictured endpoints
  // against one Center without seeking or advancing the Cycle.
  function frozenWindow(sample) {
    const span = runtime.panorama?.span;
    if (sample === null || !span?.frozen || !span.available) return null;
    const snapshot = getSnapshot?.(sample);
    if (!runtime.cycle.frozen || activeFrame(snapshot)
      || (snapshot.transport?.kind ?? snapshot.transportKind) !== "playback"
      || snapshot.center?.state !== YOUTUBE_STATE.PLAYING) return null;
    const start = stepSelection("tail", snapshot)?.address;
    const end = stepSelection("lead", snapshot)?.address;
    return end - start > EPSILON ? { start, center: stepCenter(snapshot), end } : null;
  }

  function sideMeta(role, preview, selection, clock) {
    const side = sides[role];
    if (side.error) return "Player unavailable";
    if (side.blocked) return "Playback blocked — retry Play";
    if (!side.sourceReady) return "Preparing video";
    if (preview) return clock(preview[role]);
    if (runtime.suspended) return "Panorama suspended";
    return selection ? clock(selection.address) : "Preparing frame";
  }

  function publish(snapshot = getSnapshot?.(), live = null, sideStates = null) {
    if (!snapshot?.range) return null;
    const prefs = preferences();
    const preview = activeFrame(snapshot);
    const center = clamp(
      Number(
        preview?.center
        ?? (runtime.suspended ? snapshot.current : snapshot.center?.time ?? snapshot.current ?? 0)
      ),
      snapshot.range.start,
      snapshot.range.end
    );
    const targets = live || derivePanorama(
      center,
      snapshotReach(snapshot),
      snapshot.range
    );
    const states = sideStates || {
      tail: { available: targets.tail.available, frozen: sides.tail.mode === PANORAMA_SIDE_MODE.FROZEN, offset: sides.tail.offset },
      lead: { available: targets.lead.available, frozen: sides.lead.mode === PANORAMA_SIDE_MODE.FROZEN, offset: sides.lead.offset }
    };
    // A moving Window is bounded by the two pictures that Step would take.
    // Keep targets for the Cycle, but never publish a pending seek as a
    // retainable Section or give it a different label from its side.
    const moving = (snapshot.transport?.kind ?? snapshot.transportKind) === "playback";
    const selections = {
      tail: stepSelection("tail", snapshot, states.tail.sample),
      lead: stepSelection("lead", snapshot, states.lead.sample)
    };
    const samples = moving && !preview ? selections : null;
    const observed = deriveObservedPanorama({
      targets,
      phase: runtime.phase,
      centerAddress: center,
      tailAddress: samples?.tail?.address ?? exactAddress(
        "tail",
        center,
        states.tail.offset,
        snapshot.range
      ),
      leadAddress: samples?.lead?.address ?? exactAddress(
        "lead",
        center,
        states.lead.offset,
        snapshot.range
      ),
      tailVisible: sideIsVisible("tail", prefs),
      leadVisible: sideIsVisible("lead", prefs),
      tailFrozen: states.tail.frozen,
      leadFrozen: states.lead.frozen
    });
    for (const role of ["tail", "lead"]) {
      const side = sides[role];
      observed[role].mode = side.mode;
      observed[role].requestedRate = side.requestedRate;
      observed[role].actualRate = side.actualRate;
      observed[role].playback = side.playback;
      observed[role].ready = side.ready && side.sourceReady && !side.error && !side.blocked;
      observed[role].activated = side.activated;
      observed[role].error = side.error;
      observed[role].rateAvailable = side.rateAvailable;
      observed[role].offset = samples?.[role]?.offset ?? states[role].offset;
      observed[role].targetDistance = targets[role].distance;
      observed[role].desiredAddress = side.desiredAddress;
      observed[role].stepAddress = selections[role]?.address ?? null;
    }
    observed.activation = activationState(snapshot, prefs);
    observed.span = {
      start: observed.tail.address,
      end: observed.lead.address,
      duration: Math.max(0, observed.lead.address - observed.tail.address),
      available: !preview && observed.tail.visible && observed.lead.visible
        && observed.tail.ready && observed.lead.ready
        && (!samples || Boolean(samples.tail && samples.lead))
        && observed.lead.address - observed.tail.address > EPSILON,
      frozen: moving && snapshot.center?.state === YOUTUBE_STATE.PLAYING && !runtime.suspended
        && runtime.cycle.frozen && observed.tail.frozen && observed.lead.frozen
    };
    const key = JSON.stringify({
      phase: observed.phase,
      center: Number(center.toFixed(2)),
      tail: Number(observed.tail.offset.toFixed(2)),
      lead: Number(observed.lead.offset.toFixed(2)),
      steps: [observed.tail.stepAddress, observed.lead.stepAddress],
      modes: [observed.tail.mode, observed.lead.mode],
      rates: [observed.tail.actualRate, observed.lead.actualRate],
      playback: [observed.tail.playback, observed.lead.playback],
      ready: [observed.tail.ready, observed.lead.ready],
      activated: [observed.tail.activated, observed.lead.activated],
      errors: [observed.tail.error, observed.lead.error],
      enabled: prefs.panoramaEnabled,
      visible: [observed.tail.visible, observed.lead.visible],
      available: [observed.tail.available, observed.lead.available],
      targets: [
        Number(observed.tail.targetDistance.toFixed(2)),
        Number(observed.lead.targetDistance.toFixed(2))
      ],
      constraint: observed.constraint,
      span: [observed.span.available, observed.span.frozen],
      activation: observed.activation,
      suspended: runtime.suspended,
      preview: preview?.kind || null
    });
    runtime.panorama = observed;
    if (key !== runtime.panoramaKey) {
      runtime.panoramaKey = key;
      onChange?.(observed, snapshot.sample);
    }
    render(snapshot, observed, selections, states);
    return observed;
  }

  function setText(element, value) {
    if (element && element.textContent !== value) element.textContent = value;
  }

  function setPaneClock(element, value, pending) {
    if (!element) return;
    setText(element, value);
    setAttribute(element, "aria-busy", pending);
    setProperty(element, "title", pending ? `Requested ${value} · picture unconfirmed` : "");
  }

  function render(snapshot = getSnapshot?.(), panoramaState = runtime.panorama, selections = null, states = null) {
    if (!snapshot || !elements["panorama"]) return;
    const prefs = preferences();
    const preview = activeFrame(snapshot);
    const loaded = Boolean(snapshot.videoLoaded);
    const root = elements["panorama"];
    const shown = loaded && prefs.panoramaEnabled;
    root.classList.toggle("panorama-off", !shown);
    root.classList.toggle("tail-collapsed", !prefs.tailVisible);
    root.classList.toggle("lead-collapsed", !prefs.leadVisible);
    root.classList.toggle("is-suspended", runtime.suspended);
    root.classList.toggle("is-preview", Boolean(preview));
    setProperty(root.dataset, "phase", runtime.phase);
    // The directional slideshow class is presentation only. Reduced motion
    // settles on the resulting Frame without the travelling transition.
    const transitionDirection = prefs.reducedMotion
      ? FIELD_FRAME_DIRECTION.NONE
      : runtime.transition.direction;
    setProperty(root.dataset, "transition", transitionDirection);
    setProperty(root.dataset, "frameOwner", preview?.owner || "operator");
    setProperty(root.dataset, "frameRevision", String(runtime.frameGeneration));
    root.classList.toggle(
      "is-traversing-forward",
      transitionDirection === FIELD_FRAME_DIRECTION.FORWARD
    );
    root.classList.toggle(
      "is-traversing-backward",
      transitionDirection === FIELD_FRAME_DIRECTION.BACKWARD
    );

    const toggle = elements["panorama-toggle"];
    if (toggle) {
      setProperty(toggle, "disabled", !loaded);
      setAttribute(toggle, "aria-pressed", shown);
      setAttribute(toggle, "aria-label", `${shown ? "Hide" : "Show"} Panorama`);
    }
    setText(elements["panorama-meta"], !loaded ? "Load video" : shown ? "On" : "Off");
    const moving = snapshot.transport?.kind === "playback" || preview?.owner === PANORAMA_FRAME_OWNER.DIRECT;
    const clock = moving ? formatClock : formatTime;
    const centerClock = snapshot.transport?.kind === "context" ? formatClock : clock;
    const centerTime = preview?.kind === "context"
      ? snapshot.center?.time ?? preview.center
      : preview?.center ?? snapshot.center?.time ?? snapshot.current;
    const centerPending = Boolean(loaded && preview && (
      !pictureState(snapshot.center?.state)
      || !Number.isFinite(snapshot.center?.time)
      || Math.abs(snapshot.center.time - centerTime) > EPSILON
    ));
    setPaneClock(elements["center-meta"], loaded ? centerClock(centerTime) : "—", centerPending);

    const configuredCycle = snapshotCycle(snapshot);
    const rates = {};
    for (const role of ["tail", "lead"]) {
      const visible = prefs[`${role}Visible`];
      const pane = elements[`${role}-pane`];
      pane?.classList?.toggle("is-collapsed", !visible);
      const restore = elements[`${role}-restore`];
      const collapse = elements[`${role}-collapse`];
      if (restore) setProperty(restore, "hidden", visible);
      if (collapse) setProperty(collapse, "hidden", !visible);
      const side = sides[role];
      const actual = panoramaState?.[role]?.offset ?? side.offset;
      const availableDistance = effectiveOffset(role, stepCenter(snapshot), snapshot);
      const selection = selections ? selections[role] : stepSelection(role, snapshot);
      const canStep = Boolean(selection);
      const direction = role === "tail" ? "earlier" : "later";
      const displacement = preview
        ? Math.abs(preview.center - preview[role])
        : selection?.offset ?? actual;
      const meta = sideMeta(role, preview, selection, clock);
      const pending = loaded && visible && framePending(side, preview, states?.[role].sample);
      // Show the shared clock along the existing seam. The picture and its
      // hit target stay put. A structural Frame has no cycling phase.
      const { inner, outer } = configuredCycle;
      const spread = !preview && canStep && outer > inner
        ? clamp((displacement - inner) / (outer - inner), 0, 1)
        : 0;
      pane?.style?.setProperty?.("--panorama-spread", spread.toFixed(4));
      // A Frame can be much wider than the cycling offsets. They describe
      // different observations and must never be shown as one constraint.
      // A paused decoder retains its last rate. Report motion only when
      // the visible side is actually playing.
      if (!preview && canStep && side.playback === YOUTUBE_STATE.PLAYING) {
        rates[role] = `${side.actualRate}×`;
      }
      setText(elements[`${role}-offset-label`], preview
        ? canStep ? "Step" : ""
        : runtime.suspended || !canStep ? "" : rates[role] ?? "Paused");
      const inCycle = !preview && canStep && displacement >= inner && displacement <= outer;
      setText(elements[`${role}-bounds`], inCycle ? `in ${formatOffset(inner)}–${formatOffset(outer)}` : "");
      setText(elements[`${role}-offset-state`], preview
        ? displacement <= EPSILON ? "At Center" : `${formatOffset(displacement)} ${direction}`
        : runtime.suspended ? "Paused"
        : !canStep ? availableDistance > EPSILON ? "" : "At Center"
        : `${displacement.toFixed(2)}s`);
      const surface = elements[`${role}-player-surface`];
      surface?.classList?.toggle("is-unavailable", side.error || side.blocked
        || (!preview && !runtime.suspended && availableDistance > EPSILON && !canStep));
      if (surface) {
        setAttribute(surface, "aria-disabled", !canStep);
        setProperty(surface, "tabIndex", canStep ? 0 : -1);
        const label = canStep
          ? `Step ${role === "tail" ? "Backward" : "Forward"} to ${formatTime(selection.address)}`
          : `${role === "tail" ? "Tail" : "Lead"} · ${pending ? "Preparing frame at " : ""}${meta}`;
        setAttribute(surface, "aria-label", label);
        setProperty(surface, "title", label);
      }
      setPaneClock(
        elements[`${role}-meta`],
        !loaded
          ? "—"
          : preview?.owner !== PANORAMA_FRAME_OWNER.DIRECT && availableDistance <= EPSILON
            ? role === "tail" ? "Range start" : "Range end"
            : meta,
        pending
      );
    }

    const visibleRoles = ["tail", "lead"].filter(role =>
      sideIsVisible(role, prefs)
    );
    const availableRoles = controllableRoles(snapshot, prefs);
    // Cycling is one Panorama relation, so the combined control reports one state.
    const frozen = runtime.cycle.frozen;
    const parked = !availableRoles.length && visibleRoles.length > 0
      && visibleRoles.every(role => !sideCycleBounds(role, stepCenter(snapshot), snapshot).operational);
    root.classList.toggle("is-cycling",
      shown && !frozen && !runtime.suspended && !preview && availableRoles.length > 0);
    const bothLabel = availableRoles.length === 2 ? "both"
      : availableRoles[0] === "tail" ? "Tail" : "Lead";
    const modeLabel = preview ? "Frame span"
      : runtime.suspended ? "Center only"
      : parked ? "Parked"
      : frozen ? "Stretch Panorama" : "Freeze Panorama";
    setText(elements["panorama-both-toggle-label"], modeLabel);
    const both = elements["panorama-both-toggle"];
    if (both) {
      setProperty(both.dataset, "shortLabel", modeLabel.split(" ")[0]);
      setAttribute(both, "aria-pressed", frozen);
      setProperty(both, "disabled", runtime.suspended || !shown || !availableRoles.length);
      setAttribute(both, "aria-label", preview || both.disabled
        ? modeLabel : `${modeLabel} · ${bothLabel}`);
    }
    const frameLabel = {
      step: "Step",
      refine: "Refine",
      reopen: "Reopen",
      neighborhood: "Current Neighborhood",
      go: "Go",
      context: "Context",
      current: "Current",
      range: "Range",
      pin: "Pin",
      section: "Section"
    }[preview?.kind] || "Step";
    setText(elements["panorama-transport-state"], !shown ? "Center only" : preview
      ? `${frameLabel} Frame`
      : runtime.suspended
      ? "Panorama suspended"
      : parked ? "Parked"
      : !availableRoles.length ? "Waiting"
      : frozen
        ? "Frozen"
        : runtime.cycle.phase === PANORAMA_DIRECTION.CONTRACTING
          ? "Cycling in"
          : "Cycling out");
    if (elements["panorama-transport-state"]) {
      setProperty(elements["panorama-transport-state"].dataset, "rate", `${snapshotCenterRate(snapshot)}×`);
    }
    setText(elements["panorama-rate-state"], [
      rates.tail && `Tail ${rates.tail}`,
      `Center ${snapshotCenterRate(snapshot)}×`,
      rates.lead && `Lead ${rates.lead}`
    ].filter(Boolean).join(" · "));
    const span = panoramaState?.span;
    const extent = preview ? { start: preview.tail, end: preview.lead } : span?.available ? span : null;
    const missingWindow = !extent && shown && moving && frozen && !runtime.suspended && visibleRoles.length === 2;
    const retain = elements["retain-panorama-window"];
    if (retain) {
      const canRetain = shown && !preview && span?.available && span.frozen;
      const label = canRetain ? "Retain Section · Panorama Window"
        : preview ? "Frame span" : extent || missingWindow ? "Panorama Window" : "Center";
      setProperty(retain, "disabled", !canRetain);
      setAttribute(retain, "aria-label", label);
      setProperty(retain, "title", canRetain ? label : "");
    }
    setText(elements["panorama-span-label"], extent
      ? `${clock(extent.start)}–${clock(extent.end)}`
      : missingWindow ? "Window unavailable"
      : `Center ${loaded ? clock(stepCenter(snapshot)) : "—"}`);
  }

  function tick(sample) {
    const prefs = preferences();
    const snapshot = getSnapshot?.(sample);
    if (!snapshot?.range) return;
    ensurePlayers(snapshot, prefs);
    syncVideo(snapshot);
    populateCycleRateControl(prefs);

    if (!snapshot.videoLoaded || !snapshot.videoId) {
      const idlePhase = panoramaIsEnabled(prefs)
        && (prefs.tailVisible || prefs.leadVisible)
        ? PANORAMA_STATE.COINCIDENT
        : PANORAMA_STATE.OFF;
      if (runtime.phase !== idlePhase || runtime.centerWasRunning) {
        pauseSides({ freeze: false });
      }
      runtime.phase = idlePhase;
      runtime.centerWasRunning = false;
      runtime.semanticCurrent = snapshot.current || 0;
      publish(snapshot);
      return;
    }

    if (!panoramaIsEnabled(prefs) || (!prefs.tailVisible && !prefs.leadVisible)) {
      if (runtime.phase !== PANORAMA_STATE.OFF || runtime.centerWasRunning) {
        pauseSides({ freeze: false });
      }
      runtime.phase = PANORAMA_STATE.OFF;
      runtime.structuralKey = structuralKey(snapshot);
      runtime.semanticCurrent = snapshot.current;
      runtime.lastCenterTime = snapshot.current;
      runtime.forceEstablish = false;
      runtime.restoreRoles.clear();
      runtime.suspended = false;
      runtime.centerWasRunning = false;
      publish(snapshot);
      return;
    }

    if (runtime.forceEstablish || runtime.structuralKey !== structuralKey(snapshot)) {
      establish(snapshot, snapshot.current);
    } else if (runtime.restoreRoles.size) {
      const center = stepCenter(snapshot);
      const running = !suspensionRequired(snapshot) && !activeFrame(snapshot)
        && [YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(snapshot.center?.state);
      // A restored pane joins the leg already in progress. Only a complete
      // return from Center alone begins a new leg at the inner boundary.
      if (running && !runtime.centerWasRunning) {
        startCycle(center, snapshot);
        runtime.centerWasRunning = true;
      }
      for (const role of [...runtime.restoreRoles]) {
        runtime.restoreRoles.delete(role);
        if (running && sideCycleBounds(role, center, snapshot).operational) {
          runtime.cycle.sides[role].offset = runtime.cycle.offset;
          beginStretch(sides[role], center, snapshot, { play: true });
        } else establishSide(sides[role], center, snapshot);
      }
      runtime.semanticCurrent = semanticAddress(snapshot, center);
      runtime.lastCenterTime = center;
    } else if (Math.abs((runtime.semanticCurrent ?? snapshot.current) - snapshot.current) > EPSILON) {
      translateToCurrent(snapshot.current, { preserve: true });
    }

    const preview = activeFrame(snapshot);
    if (preview) {
      renderPreview(snapshot, preview);
      return;
    }

    runtime.suspended = suspensionRequired(snapshot);
    const center = clamp(Number(snapshot.center?.time ?? snapshot.current), snapshot.range.start, snapshot.range.end);
    const centerRunning = !runtime.suspended
      && [YOUTUBE_STATE.PLAYING, YOUTUBE_STATE.BUFFERING].includes(snapshot.center?.state);
    const centerPlaying = !runtime.suspended && snapshot.center?.state === YOUTUBE_STATE.PLAYING;
    const discontinuity = centerPlaying
      && hasCenterDiscontinuity(runtime.lastCenterTime, center);
    const centerWasRunning = runtime.centerWasRunning;

    if (runtime.suspended) {
      // Context and semantic gestures are Center-only. Preserve the stored Panorama
      // relation around semantic Current; never remeasure offsets against the
      // transient Context cursor or an in-flight placement.
      pauseSides({ center: snapshot.current, freeze: false });
    } else if (discontinuity) {
      // A native scrub or clock jump starts a fresh cycling cycle at the new
      // Center without creating a semantic Interval here.
      startCycle(center, snapshot);
      for (const role of ["tail", "lead"]) {
        const side = sides[role];
        if (sideIsOperational(role, snapshot, prefs)) {
          beginStretch(side, center, snapshot, { play: true });
        }
      }
    } else if (!centerRunning && centerWasRunning && snapshot.transport?.phase === "starting") {
      // A rate change or a poll can precede Center's first Play confirmation.
      // Leave the original three requests in flight. Hold only a side that
      // has actually advanced beyond its allowance while Center waits.
      runtime.cycle = rebasePanoramaCycle(runtime.cycle, null);
      for (const side of Object.values(sides)) {
        if (!sidePlaybackAllowed(side.role, prefs, snapshot)) continue;
        const observed = refreshSideSnapshot(side);
        if (observed.state === YOUTUBE_STATE.PLAYING
          && observed.time - side.desiredAddress > offsetTolerance(side.offset)) {
          pauseSide(side, { preserveRate: true });
          side.recovering = true;
        }
      }
      publish(snapshot);
      return;
    } else if (!centerRunning && centerWasRunning) {
      // Native pause freezes the visible Panorama once. It does not write Session
      // Interval or Step Distance; the next Play refolds and stretches anew.
      pauseSides({ center, freeze: true });
    }
    runtime.centerWasRunning = centerRunning && !runtime.suspended;

    const relationalCenter = runtime.suspended ? snapshot.current : center;
    const live = derivePanorama(
      relationalCenter,
      snapshotReach(snapshot),
      snapshot.range
    );
    const sideStates = drivePanorama(relationalCenter, snapshot, centerRunning);
    runtime.phase = runtime.suspended
      ? PANORAMA_STATE.SUSPENDED
      : resolvePanoramaPhase({
        enabled: prefs.panoramaEnabled,
        suspended: false,
        sides: [
          { ...sideStates.tail, visible: sideIsVisible("tail", prefs) },
          { ...sideStates.lead, visible: sideIsVisible("lead", prefs) }
        ]
      });
    if (!runtime.suspended) runtime.lastCenterTime = center;
    publish(snapshot, live, sideStates);
  }

  function syncVideo(snapshot) {
    if (!snapshot.videoLoaded || !snapshot.videoId) return;
    const prefs = preferences();
    for (const side of Object.values(sides)) {
      if (!sideIsVisible(side.role, prefs)) continue;
      if (!side.ready || (side.videoId === snapshot.videoId && !side.retrySource)) continue;
      side.retrySource = false;
      side.videoId = snapshot.videoId;
      side.prepareUntil = now() + SIDE_PREPARE_MS;
      side.error = false;
      side.blocked = false;
      side.activated = false;
      side.sourceReady = false;
      side.ratesKnown = false;
      side.pendingPlay = false;
      side.playback = "loading";
      side.actualRate = 1;
      side.desiredRate = 1;
      side.availableRates = [1];
      side.mode = PANORAMA_SIDE_MODE.FROZEN;
      side.offset = 0;
      side.progressOffset = 0;
      side.configuredOffset = snapshotCycle(snapshot).outer;
      side.desiredAddress = stepCenter(snapshot);
      side.lastPlacedAddress = null;
      side.retriedTime = null;
      side.recovering = side.latePlacement = false;
      side.rateAskedAt = side.playAskedAt = -Infinity;
      side.adapter.mute?.();
      side.adapter.prepareVideo?.(snapshot.videoId, side.desiredAddress);
      runtime.restoreRoles.add(side.role);
    }
  }

  function resetSources() {
    elements.panorama?.classList.toggle("panorama-off", true);
    for (const side of Object.values(sides)) {
      pauseSide(side);
      side.videoId = null;
      side.sourceReady = false;
      side.ratesKnown = false;
      side.pendingPlay = false;
      side.blocked = false;
      side.error = false;
      side.retrySource = true;
      side.playback = side.adapter ? "idle" : YOUTUBE_STATE.UNSTARTED;
    }
    runtime.forceEstablish = true;
  }

  function invalidate(options = {}) {
    if (options.pause !== false) pauseSides({ freeze: false });
    runtime.structuralKey = null;
    runtime.semanticCurrent = null;
    runtime.lastCenterTime = null;
    runtime.centerWasRunning = false;
    runtime.forceEstablish = true;
    runtime.restoreRoles.clear();
    runtime.suspended = false;
    runtime.panorama = null;
    runtime.panoramaKey = "";
    runtime.frame = null;
    runtime.frameIdentity = null;
    runtime.transition = {
      direction: FIELD_FRAME_DIRECTION.NONE,
      generation: runtime.frameGeneration,
      at: 0
    };
    onChange?.(null);
  }

  function resetAtCurrent() {
    // Immediate re-establishment owns the one necessary pause/place operation.
    // Clearing runtime first without a separate pause avoids a duplicate Panorama
    // disposition during Range, Focus, and Leave transitions.
    invalidate({ pause: false });
    const snapshot = getSnapshot?.();
    if (!snapshot?.videoLoaded || !snapshot.range) {
      tick();
      return;
    }
    const prefs = preferences();
    ensurePlayers(snapshot, prefs);
    syncVideo(snapshot);
    populateCycleRateControl(prefs);
    establish(snapshot, snapshot.current);
    runtime.suspended = suspensionRequired(snapshot);
    runtime.phase = !prefs.panoramaEnabled || (!prefs.tailVisible && !prefs.leadVisible)
      ? PANORAMA_STATE.OFF
      : runtime.suspended
        ? PANORAMA_STATE.SUSPENDED
        : PANORAMA_STATE.FROZEN;
    const preview = activeFrame(snapshot);
    if (preview) renderPreview(snapshot, preview);
    else publish(snapshot);
  }

  bind();
  render(getSnapshot?.());

  return {
    tick,
    render(sample) { render(getSnapshot?.(sample)); },
    pause(options = {}) {
      pauseSides({ center: options.center, freeze: options.freeze !== false });
      const snapshot = getSnapshot?.();
      runtime.suspended = suspensionRequired(snapshot);
      if (runtime.suspended) runtime.phase = PANORAMA_STATE.SUSPENDED;
      runtime.centerWasRunning = false;
      const preview = activeFrame(snapshot);
      if (preview) renderPreview(snapshot, preview);
      else publish(snapshot);
    },
    playFromGesture,
    // Wrap, native start, and return from Center-only need the same fresh inner placement.
    resumeAt: playFromGesture,
    activationState,
    resetAtCurrent,
    resetSources,
    translateToCurrent,
    reconfigureOffset,
    previewExtent,
    clearPreview,
    getStepSelection(role, continuing = false) {
      return stepSelection(role, getSnapshot?.(), null, continuing);
    },
    frozenWindow,
    freeze,
    stretch,
    togglePanorama: toggleBoth,
    cycle() {
      return {
        phase: runtime.cycle.phase,
        frozen: runtime.cycle.frozen,
        configured: snapshotCycle(getSnapshot?.()),
        sides: {
          tail: { ...runtime.cycle.sides.tail },
          lead: { ...runtime.cycle.sides.lead }
        }
      };
    },
    frame() {
      return runtime.frame ? { ...runtime.frame } : null;
    },
    transition() {
      return { ...runtime.transition, generation: runtime.frameGeneration };
    },
    snapshot() {
      return {
        ...(runtime.panorama || {}),
        phase: runtime.phase,
        tailMode: sides.tail.mode,
        leadMode: sides.lead.mode,
        tailRuntime: { ...sides.tail, adapter: undefined },
        leadRuntime: { ...sides.lead, adapter: undefined },
        preferences: preferences()
      };
    }
  };
}
