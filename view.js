// DOM projection layer. It derives presentation from state and does not own semantic transactions.
import { setProperty, setAttribute } from "./dom.js";
import { chapterTitle, chapterSpans, chapterAtTime } from "./chapters.js";
import { formatTime, formatClock, formatRange, sectionDisplayName } from "./format.js";
// Re-exported so the presentation layer stays the single import site for text
// formatting, while the kernel takes them from the shared module directly.
export { formatTime, formatRange };
import {
  EPSILON,
  clamp,
  contains,
  sameAddress,
  getTargets,
  getActionRanges,
  refineBlockReason,
  NEIGHBORHOOD_BASIS
} from "./range-geometry.js";
import {
  PIN_KIND,
  SECTION_WEIGHTING_VALUES,
  DEFAULT_GROUP_ID,
  getPin,
  sectionsByPin,
  partitionGuidePins,
  groupIsShown,
  resolveGroup,
  sectionIsVisible,
  resolveSection,
  selectedSectionForSpan,
  selectedPinExtent,
  groupDeletionPlan,
  previousPin,
  nextPin,
  sortedSections,
  clusterPinsByPixels
} from "./guide.js";
import {
  timelineAllocationFactor
} from "./timeline-projection.js";
import {
  TRANSPORT_KIND,
  isTransportActive,
  playbackPosition
} from "./transport.js";
import {
  STEP_DISTANCE_MODE,
  canonicalNeighborhoodDirections,
  focusOwnsRangeBoundaries,
  effectiveStepDistance,
  projectPlayback,
  goTo,
  extendSpan,
  workFromExtent,
  refineActiveSpanRelation,
  carryRetainedThrough,
  previewTransition
} from "./session.js";
import { YOUTUBE_STATE } from "./youtube.js";
import { panoramaSideRates } from "./panorama-geometry.js";

const TIMELINE_SECTION_HIT_WIDTH = 28;
const TIMELINE_SECTION_LANE_HEIGHT = 24;
// The relationship band never grows past this many lanes; deeper structure
// scrolls inside it rather than displacing the rest of the workspace.
const TIMELINE_SECTION_MAX_LANES = 5;
const COARSE_TIMELINE_SECTION_LANE_HEIGHT = 48;
const TIMELINE_PIN_HIT_SIZE = 52;
const COARSE_TIMELINE_PIN_HIT_SIZE = 56;

// Spatial time is not a duration. It is how much map a source span is given,
// Timeline Allocation is meaningful only relative to the Source-Time extent it
// qualifies. Neutral allocation is omitted because map and source already
// correspond exactly at 1×.
const TIMELINE_ALLOCATION_TOLERANCE = 1e-6;

function formatTimelineAllocationFactor(projectedExtent, sourceExtent) {
  const factor = timelineAllocationFactor(projectedExtent, sourceExtent);
  if (factor === null || Math.abs(factor - 1) <= TIMELINE_ALLOCATION_TOLERANCE) {
    return null;
  }
  // Keep small allocations distinct and keep a near-neutral value off
  // 1×. Nine characters fit beside a long clock without moving the track on X.
  const rounded = Number(factor < 0.1 ? factor.toPrecision(3) : factor.toFixed(3));
  const text = String(rounded === 1 ? Number(factor.toPrecision(7)) : rounded);
  return `${text.length > 9 ? factor.toExponential(2) : text}×`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  // Round once, on the same scale as formatTime, before carrying minutes.
  const total = Math.max(0, Math.round(seconds * 100));
  const hours = Math.floor(total / 360_000);
  const minutes = Math.floor(total / 6_000) % 60;
  const remainder = (total % 6_000) / 100;
  const parts = [];
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (remainder || !parts.length) {
    parts.push(`${remainder < 1 ? remainder.toFixed(2) : remainder}s`);
  }
  return parts.join(" ");
}

export const STEP_LIMIT_MESSAGE =
  `Increase Step distance. This Step covers at most ${formatDuration(EPSILON)} of source time.`;

// `viewStart` is the coordinate the map is drawn from; it defaults to 0, so an
// unfocused timeline packs exactly as before. Under Focus the drawn window
// starts partway along the map and controls must stay inside that window.
export function packTimelineSectionLanes(entries, options = {}) {
  const timelineExtent = Number(options.timelineExtent);
  const viewStart = Number(options.viewStart) || 0;
  const requestedControlExtent = Math.max(
    0,
    Number(options.controlExtent) || 0
  );
  const drawnSpan = Number.isFinite(timelineExtent)
    ? Math.max(0, timelineExtent - viewStart)
    : Number.NaN;
  const controlExtent = Number.isFinite(drawnSpan)
    ? Math.min(requestedControlExtent, drawnSpan)
    : requestedControlExtent;
  const controlHalf = controlExtent / 2;
  for (const entry of entries) {
    const start = Math.max(viewStart, entry.projected.start);
    const end = Number.isFinite(timelineExtent)
      ? Math.min(timelineExtent, entry.projected.end)
      : entry.projected.end;
    const midpoint = (start + end) / 2;
    const controlCoordinate = Number.isFinite(timelineExtent)
      ? clamp(
          midpoint,
          viewStart + controlHalf,
          Math.max(viewStart + controlHalf, timelineExtent - controlHalf)
        )
      : midpoint;
    const visualStart = Math.min(start, controlCoordinate - controlHalf);
    const visualEnd = Math.max(end, controlCoordinate + controlHalf);
    entry.controlCoordinate = controlCoordinate;
    entry.control = { start: visualStart, end: visualEnd };
    entry.wire = { start, end };
  }
  // Keep the held control under the pointer while the other wires pack
  // around it. Unrelated controls may still share its lane at either end.
  const held = options.grip && entries.find(entry => entry.section.id === options.grip.id);
  const ends = Array(held ? options.grip.lanes : 0).fill(-Infinity);
  for (const entry of entries) {
    const { start, end } = entry.control;
    let lane = entry === held ? options.grip.lane : ends.findIndex((last, i) =>
      start > last && (!held || i !== options.grip.lane
        || end < held.control.start || start > held.control.end)
    );
    if (lane < 0) lane = ends.length;
    ends[lane] = end;
    entry.lane = lane;
  }
  return { entries, laneCount: ends.length };
}

export function projectedSectionMidpointFraction(section, projection) {
  if (!section || !projection) return 0.5;
  if (!projection.withinView(section.midpoint)) return null;
  const start = Math.max(projection.viewExtent.start, section.start);
  const end = Math.min(projection.viewExtent.end, section.end);
  const width = projection.timelineDistance(start, end);
  if (!(width > 0)) return 0.5;
  return clamp(projection.timelineDistance(start, section.midpoint) / width, 0, 1);
}

export function projectChapterExtent(chapter, projection) {
  if (!chapter || !(projection?.viewSpan > 0)) return null;
  const sourceStart = Number.isFinite(chapter.start) ? chapter.start : chapter.time;
  const sourceEnd = Number.isFinite(chapter.end) ? chapter.end : sourceStart;
  if (!Number.isFinite(sourceStart) || !Number.isFinite(sourceEnd)) return null;
  const start = Math.max(projection.viewExtent.start, Math.min(sourceStart, sourceEnd));
  const end = Math.min(projection.viewExtent.end, Math.max(sourceStart, sourceEnd));
  if (end < start || (end === start && sourceEnd !== sourceStart)) return null;
  return {
    start: projection.sourceToTimeline(start),
    end: projection.sourceToTimeline(end),
    left: projection.sourceToFraction(start),
    width: projection.timelineDistance(start, end) / projection.viewSpan
  };
}

export function partitionGuideSections(groups, sections) {
  const sourceGroups = Array.isArray(groups) && groups.length
    ? groups
    : [{ id: DEFAULT_GROUP_ID, label: "Group 1", weightsEnabled: true }];
  const blocks = sourceGroups.map(group => ({ group, sections: [] }));
  const byId = new Map(blocks.map(block => [block.group.id, block]));
  const fallback = byId.get(DEFAULT_GROUP_ID) || blocks[0];
  for (const section of sections || []) {
    (byId.get(section.groupId) || fallback).sections.push(section);
  }
  return blocks;
}

// The map and the three players follow the very same Ghost Candidate.
// A scan never substitutes its preview for the accepted Session.
export function presentationModel({ ghostGesture: ghost, session }) {
  return ghost?.changed ? ghost.previewSession.model : session.model;
}

function retainedName(kind, object) {
  const title = object.label?.trim();
  if (title) return `${kind === "pin" ? "Pin" : "Section"} “${title}”`;
  return kind === "pin" ? `Pin ${formatTime(object.t)}` : sectionDisplayName(object);
}

export function carryText({ kind, source, destination, clamped, reason }, completed = false) {
  const name = retainedName(kind, source);
  if (!destination) {
    const why = reason === "focused-boundary" ? "held by Focus" : "at its limit";
    return `${name} stays · ${why}`;
  }
  const to = kind === "pin" ? formatTime(destination.t) : formatRange(destination);
  return `${completed ? "Carried" : "Carry"} ${name} to ${to}${clamped ? " · at its limit" : ""}`;
}

export function createView({ document, getState, getPlayerTime, getProjection: timelineProjection, getWheelTarget, minRangeSeconds }) {
  const elements = Object.fromEntries(
    [...document.querySelectorAll("[id]")].map(node => [node.id, node])
  );

  let previewTarget = null;
  let describedTarget;
  function describeCarry(target, message) {
    if (describedTarget && (target !== describedTarget || !message)) {
      describedTarget.removeAttribute("aria-description");
      describedTarget = null;
    }
    if (target && message) {
      setAttribute(target, "aria-description", message);
      describedTarget = target;
    }
  }
  let reopenTargets = null;
  const shiftedKeys = [...document.querySelectorAll('.navigation-deck [aria-keyshortcuts*="Shift+"] kbd')]
    .map(key => ({ key, letter: key.textContent }));
  let previewRow;
  let previewWires = [];
  let renderedTimeline = null;
  let renderedClusters = [];
  let wireMarks = new Map();
  let markedSection;
  let markedPins;
  let markedSelection;
  let pinClusterTrigger = null;

  const state = () => getState();
  const model = () => state().session.model;
  const range = () => model().range;
  const guide = () => model().guide;
  const focusedSectionId = () => (
    model().focus?.kind === "active-span"
      ? null
      : model().focus?.sectionId || null
  );
  const focusedProjection = () => {
    const focus = model().focus;
    if (!focus) return null;
    if (focus.kind === "active-span") {
      return {
        label: "Active Span",
        start: focus.extent?.start ?? model().range.start,
        end: focus.extent?.end ?? model().range.end
      };
    }
    return resolveSection(guide(), focus.sectionId);
  };
  const transportIs = kind => state().transport.kind === kind;

  function sectionLabel(section) {
    return section?.label?.trim() || "Section";
  }

  function sectionScope(section) {
    const name = section.label?.trim();
    return `Section ${formatRange(section)}${name ? ` · ${name}` : ""}`;
  }

  // The open Guide row can differ from the Pin or Section in hand.
  // Only a Section scopes X. A Pin still owns Carry and Nudge.
  function editTarget(target) {
    if (!target || target.kind === "current") return "Current";
    const value = target.kind === "pin" ? getPin(guide(), target.id) : resolveSection(guide(), target.id);
    return value ? retainedName(target.kind, value) : "Current";
  }

  function endpointName(pinId, section) {
    const role = section.startPinId === pinId ? "Start" : "End";
    const named = section.label?.trim();
    return named ? `${role} of ${named}` : `Section ${role}`;
  }

  function pinLabel(pin) {
    if (pin?.stopKind === "range-boundary") return pin.label;
    if (pin.label?.trim()) return pin.label.trim();
    const references = ownersOf(pin);
    // A derived name says what this Pin is, never when it is. The Address is a
    // field of its own, and a title that carries the range repeats it and then
    // truncates -- the one thing a Pin exists to save you from remembering.
    // Say which ends these are, and of what. "Shared endpoint - 2 Sections"
    // named the arity of the relation instead of the relation: every such Pin
    // read identically, so the list could not be scanned. A Pin holding the end
    // of one Section and the start of the next is the ordinary case, and saying
    // so is what makes the seam legible.
    // The Address is a field of its own, so an unnamed Section contributes its
    // role alone rather than the range `sectionDisplayName` would fall back to.
    if (references.length === 1) return endpointName(pin.id, references[0]);
    if (references.length > 1) {
      const named = references.map(section => endpointName(pin.id, section));
      return named.length <= 2
        ? named.join(" · ")
        : `${named.slice(0, 2).join(" · ")} · +${named.length - 2} more`;
    }
    return pin.kind === PIN_KIND.ENDPOINT ? "Section endpoint" : "Pin";
  }

  function guideTitleActions(kind, id, label, options = {}) {
    const actions = document.createElement("span");
    actions.className = "guide-title-actions";
    const rename = document.createElement("button");
    rename.type = "button";
    rename.className = "guide-title-action guide-title-rename";
    rename.dataset[kind === "section" ? "renameSection" : "renamePin"] = id;
    rename.textContent = "✎";
    rename.setAttribute("aria-label", `Rename ${label}`);
    rename.title = `Rename ${label}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "guide-title-action guide-title-delete danger-text";
    remove.dataset[kind === "section" ? "deleteSection" : "deletePin"] = id;
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Delete ${label}`);
    remove.title = options.deleteTitle || `Delete ${label}`;
    actions.append(rename, remove);
    return actions;
  }

  // Each field retains its own unsubmitted draft while playback redraws
  // the controls. The next change event belongs to the settings handler.
  function numberField(id) {
    const field = elements[id];
    let editing = false;
    field.addEventListener("input", () => { editing = true; });
    field.addEventListener("change", () => { editing = false; });
    field.addEventListener("blur", () => { editing = false; });
    return value => {
      if (!editing && field.value !== String(value)) field.value = String(value);
    };
  }

  const stepFractions = document.querySelectorAll("[data-step-fraction]");
  const showInner = numberField("panorama-inner-offset");
  const showOuter = numberField("panorama-outer-offset");
  const showNudge = numberField("nudge-distance");
  const showStep = numberField("step-distance");

  let statusScrolled = false;
  elements.status.addEventListener("scroll", () => {
    statusScrolled = elements.status.scrollTop > 0;
  });

  function setStatus(message, isError = false) {
    setProperty(elements.status, "textContent", message);
    if (statusScrolled) elements.status.scrollTop = 0;
    elements.status.classList.toggle("error", isError);
    if (isError) showOperatorPreview();
  }

  // One reserved line, from the most specific consequence to the local
  // reading. Never overwrite the last result or announce pointer travel.
  let actionDetail = "";
  let mapDetail = "";
  function showOperatorPreview() {
    const message = mapDetail || actionDetail || weightDetail;
    const visible = Boolean(message) && !elements.status.classList.contains("error");
    setProperty(elements.status, "hidden", visible);
    setProperty(elements["operator-preview-text"], "hidden", !visible);
    if (visible) setText("operator-preview-text", message);
  }

  // One reused node: the label belongs to the marker and never accumulates.
  const currentMarkerTime = document.createElement("span");
  currentMarkerTime.className = "current-marker-time";
  currentMarkerTime.setAttribute("aria-hidden", "true");

  function percent(time) {
    const projection = timelineProjection();
    if (!(projection.viewSpan > 0)) return 0;
    const raw = clamp(projection.sourceToFraction(time) * 100, 0, 100);
    return Math.round(raw * 1_000_000) / 1_000_000;
  }

  function setMarkerPosition(element, time) {
    const position = percent(time);
    element.style.left = `${position}%`;
    if (element === elements["current-marker"]) {
      setStyleProperty(element, "--label-position", `${position}cqw`);
    }
  }

  function setSegment(element, start, end) {
    const left = percent(start);
    const right = percent(end);
    element.style.left = `${left}%`;
    element.style.width = `${Math.max(0, right - left)}%`;
  }

  function setStyleProperty(element, name, value) {
    if (typeof element.style?.setProperty === "function") {
      element.style.setProperty(name, value);
    } else if (element.style) {
      element.style[name] = value;
    }
  }

  const pointer = document.defaultView?.matchMedia?.("(pointer: coarse)");
  pointer?.addEventListener?.("change", renderTimelinePins);

  // The map scrolls away from the pictures on compact screens. Keep its
  // three moving marks at the seam, with no new input or independent clock.
  const compactMap = elements["compact-map"];
  if (typeof IntersectionObserver === "function") {
    const observer = new IntersectionObserver(([entry]) => {
      compactMap.hidden = entry.isIntersecting || !state().videoLoaded;
      if (!compactMap.hidden) syncCompactMap();
    });
    observer.observe(elements["topography-layer"]);
  }

  function syncCompactMap() {
    if (compactMap.hidden || !state().compactGuide) return;
    for (const [copy, original] of [
      ["compact-current", "current-marker"], ["compact-span", "active-span-fill"], ["compact-cursor", "cursor-marker"]
    ]) {
      const mark = elements[original];
      setProperty(elements[copy], "hidden", mark.hidden);
      if (mark.hidden) continue;
      setProperty(elements[copy].style, "left", mark.style.left);
      if (copy === "compact-span") setProperty(elements[copy].style, "width", mark.style.width);
    }
  }

  // One exact Address control: a compact field flanked by the shared Nudge
  // increments. Rows compose these; they do not each carry their own chrome.
  function nudgeButton(kind, id, direction, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "guide-nudge";
    button.dataset.nudgeTarget = kind;
    button.dataset.nudgeId = id;
    button.dataset.nudgeDirection = String(direction);
    button.textContent = direction < 0 ? "\u2212" : "+";
    const description = `Nudge ${label} ${direction < 0 ? "backward" : "forward"}; hold to repeat`;
    button.setAttribute("aria-label", description);
    button.title = description;
    return button;
  }

  // `revealPinId` names the Pin this Address actually belongs to. A Section's
  // endpoints are Pins -- editing one here edits that Pin -- so the label says
  // so and goes there, rather than leaving the reader to find it by Address in
  // a list ordered by Address.
  function addressControl(kind, id, label, { revealPinId = null } = {}) {
    const field = document.createElement("span");
    field.className = "guide-address";
    let name;
    if (revealPinId) {
      name = document.createElement("button");
      name.type = "button";
      name.className = "guide-address-reveal";
      name.dataset.revealPin = revealPinId;
      name.title = `Show ${label} Pin in Pins`;
      name.setAttribute("aria-label", name.title);
    } else {
      name = document.createElement("small");
    }
    name.textContent = label;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "guide-address-input";
    input.inputMode = "decimal";
    input.size = 7;
    input.dataset.addressInput = kind;
    input.dataset.addressId = id;
    input.setAttribute("aria-label", `${label === "Address" ? label : label + " Address"} in seconds or timecode`);
    field.append(
      name,
      nudgeButton(kind, id, -1, label),
      input,
      nudgeButton(kind, id, 1, label)
    );
    return field;
  }

  function closePinClusterMenu(options = {}) {
    const trigger = pinClusterTrigger;
    pinClusterTrigger = null;
    trigger?.setAttribute?.("aria-expanded", "false");
    const menu = elements["pin-cluster-menu"];
    setProperty(menu, "hidden", true);
    if (menu.children.length) menu.replaceChildren();
    if (options.restoreFocus && trigger?.isConnected !== false) {
      trigger?.focus?.({ preventScroll: true });
    }
  }

  function openPinClusterMenu(
    cluster,
    trigger = document.activeElement,
    options = {}
  ) {
    const menu = elements["pin-cluster-menu"];
    pinClusterTrigger = trigger || null;
    pinClusterTrigger?.setAttribute?.("aria-expanded", "true");
    menu.replaceChildren();
    let focusTarget;
    for (const pin of cluster.pins) {
      const row = document.createElement("div");
      row.className = "pin-cluster-row";
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "menuitem");
      if (!focusTarget || options.focusPinId === pin.id) focusTarget = button;
      button.dataset.pinGo = pin.id;
      const label = document.createElement("span");
      label.textContent = pinLabel(pin);
      const time = document.createElement("time");
      time.textContent = formatTime(pin.sourceT ?? pin.t);
      const selected = state().timelineSelection?.kind === "pin"
        && state().timelineSelection.id === pin.id;
      if (selected) {
        button.classList.add("retained-selected");
        button.setAttribute("aria-current", "true");
      }
      if (pin.id === state().guideDrag?.snapTargetPinId) {
        button.classList.add("snap-target");
        if (state().guideDrag?.snapArmed) button.classList.add("snap-armed");
      }
      // A Pin in the cluster menu is the same operand as a Pin on the map, so it
      // obeys the same rule: press and move drags it, release without moving
      // Goes to it. Splitting that into a choose button plus a separate drag
      // handle was a grammar this interface uses nowhere else.
      button.dataset.pinDrag = pin.id;
      button.title = ownersOf(pin).length === 1
        ? `${pinLabel(pin)} at ${formatTime(pin.sourceT ?? pin.t)}; click to go, drag to move — pause over another Pin, then release to link`
        : `${pinLabel(pin)} at ${formatTime(pin.sourceT ?? pin.t)}; click to go, drag to move`;
      button.append(label, time);
      row.append(button);
      menu.appendChild(row);
    }
    const width = elements.timeline.clientWidth || 1;
    const estimatedWidth = 276;
    menu.style.left = `${clamp(
      cluster.x - estimatedWidth / 2,
      6,
      Math.max(6, width - estimatedWidth - 6)
    )}px`;
    menu.hidden = false;
    focusTarget?.focus?.({ preventScroll: true });
    if (focusTarget && menu.clientHeight) {
      const top = focusTarget.offsetTop;
      const bottom = top + focusTarget.offsetHeight;
      if (top < menu.scrollTop) menu.scrollTop = top;
      else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
    }
  }

  const clusterAt = index => renderedClusters[index] || null;

  // X can merge Pins. Carry can reorder whole clusters. Neither changes
  // which Pin the reader chose, even if two now share an Address.
  function focusTimelinePin(id, member = true) {
    const index = renderedClusters.findIndex(group => group.pins.some(pin => pin.id === id));
    if (index < 0) return;
    const cluster = clusterAt(index);
    const trigger = elements["pin-lane"].children[index];
    if (member && cluster.pins.length > 1) {
      openPinClusterMenu(cluster, trigger, { focusPinId: id });
    } else trigger.focus?.({ preventScroll: true });
  }

  // Assign hues by creation order. Keep the assignment for the life of this
  // source, including a Section removed and then brought back with Undo.
  const GOLDEN_ANGLE_DEGREES = 137.507764;
  const UNKNOWN_SECTION_COLOR = "hsl(210 12% 72%)";
  const sectionHues = new Map();
  let indexedGuide = null;
  let sectionIndex;

  // The Timeline and Guide read the same ordered endpoint relations. Session
  // edits replace the Guide. Neither watching nor moving Current rebuilds it.
  function guideIndex() {
    const source = guide();
    if (source === indexedGuide) return sectionIndex;
    if (source.videoId !== indexedGuide?.videoId) sectionHues.clear();
    for (const { id } of source.sections) {
      if (!sectionHues.has(id)) {
        sectionHues.set(id, (25 + sectionHues.size * GOLDEN_ANGLE_DEGREES) % 360);
      }
    }
    const sections = sortedSections(source);
    const owners = sectionsByPin(source, sections);
    indexedGuide = source;
    sectionIndex = { sections, owners, pinPartition: partitionGuidePins(source, owners) };
    return sectionIndex;
  }

  const ownersOf = pin => guideIndex().owners.get(pin.id) || [];

  function sharedEnds(target) {
    if (!target || target.kind === "current") return "";
    const section = target.kind === "section" && resolveSection(guide(), target.id);
    const affected = section
      ? [...new Set([...ownersOf(section.startPin), ...ownersOf(section.endPin)])]
      : ownersOf(target);
    if (affected.length < 2) return "";
    const hidden = affected.filter(owner => !sectionIsVisible(guide(), owner)).length;
    return ` · ${affected.length} Sections${hidden ? ` (${hidden} hidden)` : ""}`;
  }

  // A Chapter and its Retain action agree about whether it supplies an
  // interval or a single Address. Both previews use that same distinction.
  function chapterPreview(data) {
    return data?.chapterGo === undefined ? null : state().chapters[data.chapterGo];
  }

  function mapAction(projectedModel) {
    const { shiftKeyHeld, carryModifier, timelineSelection, shiftLayers, directFrame,
      stepGestureActive, ghostGesture, videoLoaded, session } = state();
    if (!videoLoaded || directFrame || stepGestureActive || ghostGesture || state().currentDrag || state().guideDrag) return "";
    const target = shiftKeyHeld ? getWheelTarget() : undefined;
    if (target !== undefined && !carryModifier) {
      return target ? `Shift + wheel · Nudge ${editTarget(target)}${sharedEnds(target)}`
        : "Open the cluster to Nudge one Pin.";
    }
    if (!carryModifier || !timelineSelection) return "";

    // A bare pixel, a Guide row and a Timeline mark use the same destinations
    // as activation. A Guide extension uses the whole resulting passage.
    const data = rulerX === null && previewTarget?.dataset;
    const { pinGo, sectionGo } = data || {};
    const chapter = chapterPreview(data);
    const pin = pinGo && getPin(guide(), pinGo);
    const section = sectionGo && resolveSection(guide(), sectionGo);
    const extent = section || (chapter && chapterSpans(chapter) ? chapter : null);
    const address = pin?.t ?? chapter?.time;
    const source = rulerX !== null && !shiftKeyHeld ? timeFromPointer(rulerX) : null;
    if (!extent && address === undefined && !contains(range(), source)) return "";
    const origin = projectedModel || observeTransport().projectedModel;
    const projection = timelineProjection();
    const base = { ...session, model: origin };
    const composing = (shiftKeyHeld || shiftLayers.guide) && elements["guide-panel"].contains(previewTarget);
    const extended = composing && extendSpan(origin.activeSpan,
      section || chapter || { start: address, end: address });
    const move = extended || extent
      ? workFromExtent(base, extended || extent, { projection, sectionId: extended ? null : section?.id })
      : goTo(base, address ?? source, { projection, amend: true });
    if (!move.changed) return "";
    const { carry } = carryRetainedThrough(move, origin, timelineSelection, projection);
    return carry ? `${extended ? "Extend Span" : "Go"} to ${formatTime(move.destination)} · ${carryText(carry)}${sharedEnds(timelineSelection)}` : "";
  }

  function readMapAction(projectedModel) {
    mapDetail = mapAction(projectedModel);
    showOperatorPreview();
  }

  function sectionColor(sectionId) {
    const hue = sectionHues.get(sectionId);
    if (hue === undefined) return UNKNOWN_SECTION_COLOR;
    // Equal perceptual lightness keeps even the blue wires visible at rest.
    return `oklch(79% 0.14 ${hue.toFixed(1)})`;
  }

  // Weight is separate from the stable hue of a Section wire.
  const WEIGHT_COLORS = {
    compressed: [172, 112, 225],
    expanded: [65, 189, 174]
  };

  const rgba = ([red, green, blue], alpha) =>
    `rgba(${red}, ${green}, ${blue}, ${alpha})`;

  // The ruler and the next press invert the same position. A wire grip
  // may lie outside Range, so its translation reads the full map.
  function timeFromPointer(clientX, constrainToRange = true) {
    const { left, width } = elements.timeline.getBoundingClientRect();
    if (!(width > 0)) return model().neighborhood.C;
    const source = timelineProjection().fractionToSource((clientX - left) / width);
    const bounds = range();
    return constrainToRange && contains(bounds, source, EPSILON)
      ? clamp(source, bounds.start, bounds.end) : source;
  }

  const pointerTick = document.createElement("span");
  const pointerTime = document.createElement("time");
  pointerTick.className = "ruler-address";
  pointerTick.appendChild(pointerTime);
  pointerTick.hidden = true;
  let rulerX = null;
  let scaleLabels = [];

  // Allow seven pixels per monospace character and clamp either edge
  // as CSS does. Do this without a layout read on each pointer move.
  function rulerBounds(x, characters, padding = 0) {
    const width = characters * 7 + 2 * padding;
    const left = clamp(x - width / 2, 0, measuredWidth - width);
    return { left, right: left + width };
  }

  // Remember the pixel, never the Address. Relax, Restore and Focus can
  // all change which part of the source is under a stationary hand.
  function readRuler(clientX) {
    if (clientX === null && rulerX === null) return;
    rulerX = clientX;
    showRulerAddress(clientX === null ? null : timeFromPointer(clientX));
  }

  // A local reading occupies Duration's space while the hand is on the map.
  // The projection owns the interval, including which side of a cut is read.
  let measuredSegment;
  let weightDetail = "";
  function showWeight(source) {
    const projection = timelineProjection();
    const segment = Number.isFinite(source) && projection.weightContributors.length
      ? projection.segmentAtSource(source) : null;
    if (segment === measuredSegment) return;
    measuredSegment = segment;
    setProperty(elements["local-weight"], "hidden", !segment);
    setProperty(elements["duration-time"], "hidden", Boolean(segment));
    setText("measure-label", segment ? "Effective Weight" : "Duration");
    if (!segment) {
      weightDetail = "";
      setText("weight-contributors", "");
      showOperatorPreview();
      return;
    }
    const factors = [], names = [], hidden = new Set();
    const ids = new Set(segment.sectionIds);
    for (const section of projection.weightContributors) {
      if (!ids.has(section.id)) continue;
      const group = resolveGroup(guide(), section.groupId);
      const shown = groupIsShown(guide(), group);
      if (!shown) hidden.add(group.id);
      factors.push(section.weighting);
      names.push(`${sectionDisplayName(section)} · ${section.weighting}× · ${group.label}${shown ? "" : " (hidden)"}`);
    }
    const weight = segment.weight === 1 ? "1×" : formatTimelineAllocationFactor(segment.weight, 1)
      || (segment.weight < 1 ? "<1×" : ">1×");
    const formula = factors.length > 1 ? `${factors.join(" × ")} = ` : "";
    const prefix = formula.length <= 20 ? formula : `${factors.length} Sections · `;
    const suffix = hidden.size ? ` · ${hidden.size} hidden Group${hidden.size === 1 ? "" : "s"}` : "";
    setText("local-weight", `${prefix}${weight}${suffix}`);
    weightDetail = names.join("   /   ");
    setText("weight-contributors", weightDetail);
    showOperatorPreview();
  }

  function inspectCurrent() {
    const marker = elements["current-marker"];
    showWeight(document.activeElement === marker || marker.matches?.(":hover") || state().currentDrag?.moved
      ? Number(marker.getAttribute?.("aria-valuenow") ?? marker["aria-valuenow"]) : null);
  }
  for (const type of ["focus", "blur", "pointerenter", "pointerleave"]) {
    elements["current-marker"].addEventListener(type, inspectCurrent);
  }

  // A grip already owns an exact Address. Use it even if a limit stops
  // the object before the pointer, or Shift changes the gain.
  function showRulerAddress(source) {
    const visible = contains(range(), source);
    if (visible) showWeight(source);
    else inspectCurrent();
    setProperty(pointerTick, "hidden", !visible);
    let bounds;
    if (visible) {
      const position = percent(source);
      const text = formatClock(source);
      pointerTick.style.left = `${position}%`;
      setStyleProperty(pointerTick, "--label-position", `${position}cqw`);
      setProperty(pointerTime, "textContent", text);
      bounds = rulerBounds(position * measuredWidth / 100, text.length, 5);
    }
    for (const { label, left, right } of scaleLabels) {
      setProperty(label, "hidden", visible && left < bounds.right + 4 && right > bounds.left - 4);
    }
  }

  const rangeMarks = document.createElement("span");
  const rangeEdges = [["start", "Start"], ["end", "End"]].map(([key, name]) => {
    const mark = document.createElement("span");
    mark.className = "timeline-range-guide";
    const label = document.createElement("time");
    label.className = "timeline-range-label";
    return { key, name, mark, label };
  });

  function renderTimelineRuler(projection, width) {
    const ruler = elements["timeline-ruler"];
    if (!ruler) return;
    ruler.replaceChildren();
    scaleLabels = [];
    const divisions = clamp(Math.floor(width / 116), 2, 10);
    for (let index = 0; index <= divisions; index += 1) {
      const source = projection.fractionToSource(index / divisions);
      const tick = document.createElement("span");
      tick.className = "timeline-ruler-tick";
      if (index === 0 || index === divisions) tick.classList.add("edge");
      if (index === divisions) tick.classList.add("end");
      tick.style.left = `${index / divisions * 100}%`;
      const label = document.createElement("time");
      label.textContent = formatTime(source);
      scaleLabels.push({ label, ...rulerBounds(width * index / divisions, label.textContent.length) });
      tick.appendChild(label);
      ruler.appendChild(tick);
      if (index < divisions) {
        const minor = document.createElement("span");
        minor.className = "timeline-ruler-tick minor";
        minor.style.left = `${(index + 0.5) / divisions * 100}%`;
        ruler.appendChild(minor);
      }
    }

    ruler.append(rangeMarks, pointerTick);
  }

  // The scale stays still when a Range handle moves. Only interior
  // boundaries need marks. The edge ticks already name the others.
  function renderRangeMarks(projection, width) {
    const marks = [];
    const labels = [];
    for (const { key, name, mark, label } of rangeEdges) {
      const source = range()[key];
      if (source === projection.viewExtent[key]) continue;
      const position = percent(source);
      mark.style.left = `${position}%`;
      marks.push(mark);
      labels.push({ position, text: `${name} ${formatTime(source)}`, label });
    }
    const [first, last] = labels;
    if (last && (last.position - first.position) * width / 100
      < (first.text.length + last.text.length) * 6.5 + 12) {
      first.text += ` · ${last.text}`;
      first.position = (first.position + last.position) / 2;
      labels.pop();
    }
    for (const { position, text, label } of labels) {
      label.style.left = `${position}%`;
      setStyleProperty(label, "--label-position", `${position}cqw`);
      setProperty(label, "textContent", text);
      marks.push(label);
    }
    placeChildren(rangeMarks, marks);
    readRuler(state().videoLoaded ? rulerX : null);
  }

  function renderTemporalTopography(projection, width, previous) {
    const topographyLayer = elements["topography-layer"];
    if (!topographyLayer) return;
    let [weightGradient, sourceTimeGrid] = topographyLayer.children;
    if (!weightGradient) {
      weightGradient = document.createElement("span");
      sourceTimeGrid = document.createElement("span");
      sourceTimeGrid.className = "source-time-grid";
      topographyLayer.append(weightGradient, sourceTimeGrid);
    }
    // Paint the exact product on each projected interval. Feather *inside*
    // the interval so even a narrow cancellation never takes its neighbour's hue.
    const { start, end } = projection.viewExtent;
    const segments = projection.segments.filter(run => run.end > start && run.start < end);
    weightGradient.className = "weight-gradient";
    const stops = [];
    for (const [index, run] of segments.entries()) {
      const left = projection.sourceToFraction(Math.max(start, run.start)) * 100;
      const right = projection.sourceToFraction(Math.min(end, run.end)) * 100;
      const density = Math.log2(run.weight);
      if (!density) {
        stops.push(`transparent ${left}% ${right}%`);
        continue;
      }
      const compressed = density < 0;
      weightGradient.classList.add(compressed ? "has-compression" : "has-expansion");
      const hue = compressed ? WEIGHT_COLORS.compressed : WEIGHT_COLORS.expanded;
      const color = rgba(hue, 0.055 + 0.23 * Math.min(1, Math.abs(density) / 2));
      const inset = Math.min(1400 / width, (right - left) * 0.16);
      const edge = other => other && (other.weight - 1) * density <= 0;
      const fadeIn = edge(segments[index - 1]);
      const fadeOut = edge(segments[index + 1]);
      if (fadeIn) stops.push(`transparent ${left}%`);
      stops.push(`${color} ${fadeIn ? left + inset : left}% ${fadeOut ? right - inset : right}%`);
      if (fadeOut) stops.push(`transparent ${right}%`);
    }
    weightGradient.style.background = `linear-gradient(90deg, ${stops.join(", ") || "transparent, transparent"})`;

    // Every line travels from the previous position of the same source
    // instant. Entering lines begin just beyond the visible map.
    const count = clamp(Math.round(width / 65), 5, 22) * 5;
    const key = `${state().sourceGeneration}:${start}:${end}:${count}`;
    const rebuild = sourceTimeGrid.dataset.samples !== key;
    const from = rebuild && previous && previous.width === width
      && previous.generation === state().sourceGeneration && previous.projection.viewSpan > 0
      ? previous.projection : null;
    if (rebuild) {
      sourceTimeGrid.dataset.samples = key;
      sourceTimeGrid.replaceChildren(...Array.from({ length: count - 1 }, () => document.createElement("i")));
    }
    for (let index = 1; index < count; index += 1) {
      const source = start + (end - start) * index / count;
      const line = sourceTimeGrid.children[index - 1];
      if (from) setStyleProperty(line, "--origin", `${clamp(from.sourceToFraction(source), -0.04, 1.04) * 100}%`);
      setStyleProperty(line, "--position", `${projection.sourceToFraction(source) * 100}%`);
    }
  }

  // Chapters drawn on the map, and nothing more than drawn. A Chapter is a candidate
  // Address the creator wrote down; it is not in the Guide, not in the
  // projection's segments, and not traversable until it is retained. So this
  // lane holds spans, never buttons, and carries no data attribute any
  // pointer handler reads: hit-testing, drag acquisition and Pin clustering
  // all work from those, and inheriting one of them would make a Chapter
  // traversable by a rendering decision rather than by the user retaining it.
  function renderTimelineChapters(projection) {
    const lane = elements["chapter-lane"];
    if (!lane) return;
    lane.replaceChildren();
    const chapters = state().chaptersShownOnTimeline ? state().chapters || [] : [];
    if (!chapters.length) return;
    // A chapter title may only occupy the map up to where the next one begins.
    // Capping each at a fixed width let neighbours closer than that cap overlap
    // into one unreadable run of words, which is worse than showing fewer names.
    // The name is a child of the lane rather than of its own mark so that a
    // percentage width measures the timeline, which is what the room is in.
    const placed = chapters
      .map(chapter => ({ chapter, projected: projectChapterExtent(chapter, projection) }))
      .filter(entry => entry.projected)
      .sort((first, second) => first.projected.left - second.projected.left);
    for (const [index, { chapter, projected }] of placed.entries()) {
      const mark = document.createElement("span");
      mark.className = "timeline-chapter";
      mark.style.left = `${projected.left * 100}%`;
      mark.style.width = `${projected.width * 100}%`;
      lane.appendChild(mark);

      const room = (placed[index + 1]?.projected.left ?? 1) - projected.left;
      const name = document.createElement("span");
      name.className = "timeline-chapter-name";
      name.textContent = chapterTitle(chapter) || formatTime(chapter.time);
      name.style.left = `${projected.left * 100}%`;
      name.style.maxWidth = `${Math.max(0, room * 100)}%`;
      lane.appendChild(name);
    }
  }

  // A change of scale or Address moves a wire. Its controls and relations
  // belong to the Section and survive for as long as it stays on the map.
  function createWire(id) {
    const body = document.createElement("button");
    body.type = "button";
    body.className = "timeline-section-body";
    body.dataset.sectionGo = id;
    const color = sectionColor(id);
    setStyleProperty(body, "--section-color", color);
    const span = document.createElement("span");
    span.className = "timeline-section-span";
    span.setAttribute("aria-hidden", "true");
    body.appendChild(span);
    const midpoint = document.createElement("i");
    midpoint.className = "timeline-section-midpoint";
    const lines = {};
    for (const role of ["start", "midpoint", "end"]) {
      const line = document.createElement("span");
      line.className = `timeline-section-relation ${role}`;
      setStyleProperty(line, "--section-color", color);
      lines[role] = line;
    }
    return { body, span, midpoint, lines, marks: [body, span, ...Object.values(lines)] };
  }

  function placeChildren(parent, children, keepOrder = false) {
    if (parent.children.length !== children.length
      || children.some((node, index) =>
        keepOrder ? node.parentElement !== parent : parent.children[index] !== node)) {
      parent.replaceChildren(...children);
    }
  }

  let sectionScroll = 0;
  let wireGrip;
  function renderTimelineSections(projection, sectionLaneHeight, timelineWidth, drag) {
    const sectionLane = elements["section-lane"];
    if (!sectionLane) return;
    const connections = elements["section-relations"];
    const relations = [];
    const wires = new Map();
    const bodies = [];

    const entries = guideIndex().sections
      .filter(section => sectionIsVisible(guide(), section) && projection.overlapsView(section))
      .map(section => ({
        section,
        projected: {
          start: projection.sourceToFraction(section.start),
          end: projection.sourceToFraction(section.end)
        }
      }))
      .sort((first, second) =>
        first.projected.start - second.projected.start
        || first.projected.end - second.projected.end
      );

    const id = drag?.kind === "section" ? drag.id : drag?.sectionId;
    const held = id && wireMarks.get(id);
    if (!held) wireGrip = null;
    else if (!wireGrip) wireGrip = { id, lane: held.lane, lanes: held.lanes };
    const packedSections = packTimelineSectionLanes(entries, {
      grip: wireGrip,
      timelineExtent: 1,
      controlExtent: Math.max(TIMELINE_SECTION_HIT_WIDTH, sectionLaneHeight) / timelineWidth
    });
    // The relationship band is bounded. Overlap creates lanes without limit, and
    // an unbounded band moved the whole workspace down by a lane per overlap --
    // twenty overlapping Sections pushed the Timeline past a full screen, so
    // building structure gradually destroyed the instrument's stability.
    //
    // The band stops growing at MAX_LANES and the lane itself scrolls beyond
    // that. Nothing is overlapped and no Section loses its own control: the
    // depth is still there, it is reached by scrolling the band rather than by
    // moving everything else on the page.
    const laneCount = Math.max(1, packedSections.laneCount);
    const bandLanes = Math.min(laneCount, TIMELINE_SECTION_MAX_LANES);
    const sectionBandHeight = Math.max(30, 8 + bandLanes * sectionLaneHeight);
    const overflowing = laneCount > TIMELINE_SECTION_MAX_LANES;
    const opening = overflowing && !sectionLane.classList.contains("is-overflowing");
    const focusedWire = !state().guideDrag && document.activeElement;
    let restored = clamp(sectionScroll, 0, (laneCount - bandLanes) * sectionLaneHeight);
    sectionLane.classList.toggle("is-overflowing", overflowing);
    setStyleProperty(
      elements.timeline,
      "--section-content-height",
      `${8 + laneCount * sectionLaneHeight}px`
    );
    const pinTop = 17;
    const trackTop = 44;
    const rulerTop = trackTop + 58;
    const chapterBand = elements["chapter-lane"]?.children.length ? 20 : 0;
    const sectionTop = rulerTop + 42 + chapterBand;
    const timelineHeight = sectionTop + sectionBandHeight + 4;
    setStyleProperty(elements.timeline, "--track-top", `${trackTop}px`);
    setStyleProperty(elements.timeline, "--ruler-top", `${rulerTop}px`);
    setStyleProperty(elements.timeline, "--pin-top", `${pinTop}px`);
    setStyleProperty(elements.timeline, "--chapter-top", `${rulerTop + 38}px`);
    setStyleProperty(elements.timeline, "--section-top", `${sectionTop}px`);
    setStyleProperty(elements.timeline, "--timeline-height", `${timelineHeight}px`);

    for (const { section, wire, control, lane } of packedSections.entries) {
      const controlWidth = control.end - control.start;
      if (!(controlWidth > 0)) continue;
      const nodes = wireMarks.get(section.id) || createWire(section.id);
      const { body, span, midpoint, lines } = nodes;
      nodes.lane = lane;
      nodes.lanes = laneCount;
      body.classList.toggle("is-dragging", nodes === held);
      if (nodes === held) {
        setProperty(body.dataset, "grip", drag.kind === "section" ? "midpoint" : section.startPinId === drag.id ? "start" : "end");
      } else if (body.dataset.grip) delete body.dataset.grip;
      wires.set(section.id, nodes);
      bodies.push(body);
      // Repacking can move the focused wire to another lane without
      // moving DOM focus. Reveal just that lane, without scrolling the page.
      if (body === focusedWire && overflowing) {
        const y = lane * sectionLaneHeight;
        restored = clamp(restored, y - (bandLanes - 1) * sectionLaneHeight, y);
      }
      // The Timeline is the width reference even when the lane has a scrollbar.
      const unit = overflowing ? "cqw" : "%";
      body.style.left = `${control.start * 100}${unit}`;
      body.style.width = `${controlWidth * 100}${unit}`;
      body.style.top = `${4 + lane * sectionLaneHeight}px`;
      body.classList.toggle("continues-before", section.start < projection.viewExtent.start);
      body.classList.toggle("continues-after", section.end > projection.viewExtent.end);

      // The control remains easy to hit even when its true footprint is tiny.
      span.style.left = `${(wire.start - control.start) / controlWidth * 100}%`;
      span.style.width = `${(wire.end - wire.start) / controlWidth * 100}%`;
      const fraction = projectedSectionMidpointFraction(section, projection);
      if (fraction !== null) {
        setStyleProperty(midpoint, "--section-midpoint", `${fraction * 100}%`);
        if (!span.children.length) span.appendChild(midpoint);
      } else if (span.children.length) {
        span.replaceChildren();
      }
      const name = sectionLabel(section);
      if (nodes.name !== name || nodes.start !== section.start || nodes.end !== section.end) {
        nodes.name = name;
        nodes.start = section.start;
        nodes.end = section.end;
        body.setAttribute("aria-label",
          `${name}, ${formatRange(section)}; click to work from this extent, drag its ends to move an endpoint Pin or its middle to translate it`);
        setProperty(body, "title", `${name} · click to work from this extent · drag the ends or the middle`);
      }
      const offset = 4 + (lane + 0.5) * sectionLaneHeight;
      for (const [role, address, top] of [
        ["start", section.start, pinTop + 7],
        ["midpoint", section.midpoint, trackTop + 30],
        ["end", section.end, pinTop + 7]
      ]) {
        if (!projection.withinView(address)) continue;
        const relation = lines[role];
        relation.style.left = `${percent(address)}%`;
        relation.style.top = `${top}px`;
        relations.push({ relation, offset, top });
      }
    }

    wireMarks = wires;
    // Keep the controls mounted as wires cross. Restore source order
    // for keyboard navigation as soon as the gesture settles.
    placeChildren(sectionLane, bodies, drag);
    placeChildren(connections, relations.map(item => item.relation), drag);

    // Only the controls scroll. Their connections reach up into the fixed map.
    function alignConnections(scroll) {
      sectionScroll = scroll;
      for (const { relation, offset, top } of relations) {
        const y = offset - scroll;
        setProperty(relation, "hidden", y < 0 || y > sectionBandHeight);
        if (!relation.hidden) relation.style.height = `${sectionTop + y - top}px`;
      }
    }
    sectionLane.onscroll = overflowing ? () => alignConnections(sectionLane.scrollTop) : null;
    // A browser can restore the previous scroll position when overflow
    // returns. Set even zero on that first layout, including a new source.
    if (opening || sectionScroll !== restored) sectionLane.scrollTop = restored;
    alignConnections(restored);
  }

  // Acquisition and alignment change the emphasis, never the geometry.
  // Keep the wire, its hit area and its connecting lines together.
  function markTimelineSelection() {
    const { timelineSelection, selectedPinIds } = state();
    if (markedSelection === timelineSelection && markedPins === selectedPinIds) return;
    markedSelection = timelineSelection;
    markedPins = selectedPinIds;
    const section = timelineSelection?.kind === "section"
      ? wireMarks.get(timelineSelection.id) : null;
    if (markedSection !== section) {
      for (const node of markedSection?.marks || []) node.classList.remove("retained-selected");
      for (const node of section?.marks || []) node.classList.add("retained-selected");
      markedSection = section;
    }
    renderedClusters.forEach(({ pins }, index) => {
      const button = elements["pin-lane"].children[index];
      button.classList.toggle("extent-selected", pins.some(pin => selectedPinIds.includes(pin.id)));
      button.classList.toggle("retained-selected", timelineSelection?.kind === "pin"
        && pins.some(pin => pin.id === timelineSelection.id));
    });
  }

  // The four layers use the same width. Ask layout once after a resize,
  // never between writes to the ruler, grid, Pins and wires.
  let measuredWidth;
  function renderTimelinePins() {
    measuredWidth ||= elements.timeline.clientWidth;
    const width = Math.max(1, measuredWidth || 1);
    const coarse = pointer?.matches;
    const sectionLaneHeight = coarse ? COARSE_TIMELINE_SECTION_LANE_HEIGHT : TIMELINE_SECTION_LANE_HEIGHT;
    const pinClusterGap = coarse ? COARSE_TIMELINE_PIN_HIT_SIZE : TIMELINE_PIN_HIT_SIZE;
    const activeRange = range();
    const projection = timelineProjection();
    const { guideDrag, chaptersShownOnTimeline, chapters, sourceGeneration } = state();
    const previous = renderedTimeline;
    const next = {
      projection, width, sectionLaneHeight, pinClusterGap, source: guide(), generation: sourceGeneration,
      start: activeRange.start, end: activeRange.end,
      drag: guideDrag?.moved ? guideDrag : null,
      snap: guideDrag?.snapTargetPinId, armed: guideDrag?.snapArmed,
      chapters: chaptersShownOnTimeline ? chapters : null
    };
    if (previous && Object.keys(next).every(key => previous[key] === next[key])) {
      markTimelineSelection();
      return;
    }
    renderedTimeline = next;
    // A retained drag keeps the opening projection. Move the objects
    // against that fixed grid until release commits the new Weight field.
    const reproject = previous?.projection !== projection || previous.width !== width;
    const chaptersChanged = previous?.chapters !== next.chapters;
    if (reproject) {
      renderTemporalTopography(projection, width, previous);
      renderTimelineRuler(projection, width);
    }
    if (reproject || previous.start !== next.start || previous.end !== next.end) {
      renderRangeMarks(projection, width);
    }
    if (reproject || chaptersChanged) renderTimelineChapters(projection);
    markedPins = markedSelection = null;
    const restore = rememberControl(elements.timeline);
    setStyleProperty(elements.timeline, "--pin-hit-size", `${pinClusterGap}px`);
    const pins = guideIndex().pinPartition.visible
      .filter(pin => contains(activeRange, pin.t))
      .map(pin => ({
        ...pin,
        sourceT: pin.t,
        t: projection.sourceToFraction(pin.t)
      }));
    const clusterDrag = state().guideDrag?.origin === "cluster-menu";
    if (!clusterDrag) closePinClusterMenu();
    const lane = elements["pin-lane"];
    const before = renderedClusters;
    if (reproject || chaptersChanged || previous.source !== next.source
      || previous.drag !== next.drag || previous.sectionLaneHeight !== sectionLaneHeight) {
      renderTimelineSections(projection, sectionLaneHeight, width, next.drag);
    }
    // During capture the moving Pin stays visible at its own Address,
    // including the instant it meets another Pin. Regroup on release.
    const held = next.drag?.kind === "pin" && pins.find(pin => pin.id === next.drag.id);
    renderedClusters = clusterPinsByPixels(held ? pins.filter(pin => pin !== held) : pins, 1, width, pinClusterGap);
    if (held) {
      renderedClusters.push({ pins: [held], x: held.t * width });
      renderedClusters.sort((a, b) => a.x - b.x);
    }

    // Moving an Address need not replace its control. Reuse only while
    // the exact same Pins still share this position in the ordered lane.
    const buttons = renderedClusters.map(({ pins, x }, index) => {
      const previous = before[index]?.pins;
      const stable = previous?.length === pins.length
        && pins.every((pin, i) => pin.id === previous[i].id);
      const button = stable ? lane.children[index] : document.createElement("button");
      const shared = pins.length > 1;
      if (!stable) {
        button.type = "button";
        button.className = "timeline-pin";
        if (shared) {
          button.classList.add("cluster");
          button.dataset.clusterIndex = String(index);
          button.setAttribute("aria-haspopup", "menu");
          button.setAttribute("aria-expanded", "false");
          const count = document.createElement("span");
          count.className = "timeline-pin-count";
          count.textContent = String(pins.length);
          button.appendChild(count);
          button.setAttribute("aria-label", `Choose among ${pins.length} nearby Pins`);
        } else {
          button.dataset.pinGo = pins[0].id;
        }
      }
      button.style.left = `${(x / width) * 100}%`;
      const snap = pins.some(pin => pin.id === next.snap);
      button.classList.toggle("is-dragging", pins[0] === held);
      button.classList.toggle("snap-target", snap);
      button.classList.toggle("snap-armed", snap && next.armed);
      const references = pins.reduce((n, pin) => n + ownersOf(pin).length, 0);
      setStyleProperty(button, "--pin-weight", String(Math.min(3, references)));
      if (shared) {
        setProperty(button, "title", pins.map(pin => `${pinLabel(pin)} — ${formatTime(pin.sourceT)}`).join("\n"));
      } else {
        const pin = pins[0];
        // Shared endpoints take the earliest Section in Guide order.
        button.classList.toggle("section-endpoint-pin", references > 0);
        if (references) setStyleProperty(button, "--endpoint-color", sectionColor(ownersOf(pin)[0].id));
        const description = `${pinLabel(pin)} at ${formatTime(pin.sourceT)}; click to move Current here, drag to move the Pin${references === 1 ? ", pause over another Pin and release to link" : ""}`;
        setAttribute(button, "aria-label", description);
        setProperty(button, "title", description);
      }
      return button;
    });
    placeChildren(lane, buttons);
    if (clusterDrag) {
      const moved = getPin(guide(), state().guideDrag.id);
      const menuButton = elements["pin-cluster-menu"].querySelector?.(
        `[data-pin-go="${state().guideDrag.id}"]`
      );
      const time = menuButton
        ? [...menuButton.children].find(node => node.tagName === "TIME")
        : null;
      if (moved && time) time.textContent = formatTime(moved.t);
    }
    markTimelineSelection();
    restore?.();
  }

  // Guide and Timeline can both name the same Pin or Section. Restore the
  // same control on the same surface, even if its position changed.
  function rememberControl(surface) {
    const held = document.activeElement;
    if (!held?.dataset || !surface.contains?.(held) || held.id) return null;
    const data = held.dataset;
    // A cluster is a consequence of scale. A focused Pin still owns
    // Enter and Space if a change of scale moves it into or out of one.
    if (surface === elements.timeline && (data.pinGo || data.clusterIndex !== undefined)) {
      const id = data.pinGo ?? clusterAt(data.clusterIndex)?.pins[0]?.id;
      return () => {
        if (document.activeElement === held || state().guideDrag) return;
        focusTimelinePin(id, Boolean(data.pinGo));
      };
    }
    const key = [
      "nudgeTarget", "addressInput", "revealPin", "revealSection", "sectionWeighting",
      "sectionGroup", "sectionGo", "pinGo", "chapterGo", "groupToggle",
      "renameGroup", "deleteGroup", "focusControl", "renameSection", "deleteSection",
      "renamePin", "deletePin", "unlinkSectionEndpoint", "linkPin"
    ].find(name => data[name] !== undefined);
    if (!key) return null;
    const attribute = key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
    return () => {
      // replaceChildren can reattach the same node after blurring it.
      if (held === document.activeElement) return;
      const controls = surface.querySelectorAll?.(`[data-${attribute}]`) || [];
      for (const control of controls) {
        if ([key, "nudgeId", "addressId", "nudgeDirection", "groupState"].every(
          name => control.dataset[name] === data[name]
        )) {
          control.focus?.({ preventScroll: true });
          return;
        }
      }
    };
  }

  function renderGuide() {
    const restore = rememberControl(elements["guide-panel"]);
    renderGuideLists();
    restore?.();
  }

  // Reveal the expanded row once, within its own scroll surface. Playback
  // ticks and later repaints must not pull the list away from the reader.
  let revealedSelection;
  function revealGuideSelection() {
    const { guideSelection, guideDrag, guideTab } = state();
    if (!guideSelection || guideDrag || guideSelection === revealedSelection
      || elements["guide-panel"].inert || guideTab !== `${guideSelection.kind}s`) return;
    const panel = elements[`guide-${guideTab}-panel`];
    const row = panel?.querySelector?.(".guide-item.retained-selected");
    if (!row || !panel.clientHeight) return;
    // An observation can repaint before the newly selected row has mounted.
    if (row.dataset[`${guideSelection.kind}PreviewId`] !== guideSelection.id) return;
    revealedSelection = guideSelection;
    const bounds = panel.getBoundingClientRect();
    // A short viewport may fit only part of the editor. Keep the field
    // being operated on in sight in that case.
    let item = row.getBoundingClientRect();
    if (item.height + 12 > bounds.height && row.contains(document.activeElement)) {
      item = document.activeElement.getBoundingClientRect();
    }
    const top = item.top - bounds.top - 6;
    const bottom = item.bottom - bounds.bottom + 6;
    panel.scrollTop += top < 0 || item.height + 12 > bounds.height ? top : Math.max(0, bottom);
  }

  // A render may not re-enter itself.
  //
  // Rebuilding this list replaces the node that currently has focus, and the
  // browser fires `focusout` synchronously in the middle of that replacement.
  // A listener answering it with another render left the outer pass holding
  // children that the inner pass had already discarded, so leaving a Guide
  // Address field with Escape threw `NotFoundError` out of `replaceChildren`
  // and abandoned the rebuild half-done. The nested request is not dropped —
  // it is recorded and satisfied by another pass once this one has finished,
  // so the list still settles on current state.
  let rebuildingGuideLists = false;
  let guideListsDirty = false;

  function renderGuideLists() {
    if (rebuildingGuideLists) {
      guideListsDirty = true;
      return;
    }
    rebuildingGuideLists = true;
    try {
      do {
        guideListsDirty = false;
        rebuildGuideLists();
      } while (guideListsDirty);
    } finally {
      rebuildingGuideLists = false;
    }
  }

  function sectionTime(section) {
    return [formatRange(section), formatDuration(section.end - section.start),
      `${section.weighting}×`].join(" · ");
  }

  function pinTime(pin, references) {
    const suffix = references ? ` · anchors ${references} Section${references === 1 ? "" : "s"}` : "";
    return formatTime(pin.t) + suffix;
  }

  // Guide identity owns the rows. Navigation only changes their marks
  // and the one open editor. Relax Weights changes the profile geometry.
  let rows;
  function sameGuideOrder({ sections, pinPartition: { visible, hidden } }) {
    const pins = visible.concat(hidden);
    return rows.sections.length === sections.length && rows.pins.length === pins.length
      && rows.sections.every((row, i) => row.section.id === sections[i].id)
      && rows.pins.every((row, i) => row.pin.id === pins[i].id);
  }

  function rebuildGuideLists() {
    const { videoLoaded, guideSelection, selectedPinIds, guideDrag, nudgeGesture, chapters, chaptersShownOnTimeline } = state();
    // A drag holds the list still until release. Nudge can keep the same
    // rows and buttons even after settlement, unless it changes their order.
    const nudging = nudgeGesture && nudgeGesture.target.kind !== "current";
    let moving = guideDrag?.moved;
    if (!moving && nudging && rows && rows.source !== guide() && sameGuideOrder(guideIndex())) {
      rows.source = guide();
      moving = true;
    }
    if (!rows || rows.loaded !== videoLoaded || (!moving && rows.source !== guide())) {
      rows = buildGuideRows();
    }
    const sections = moving && new Map(guideIndex().sections.map(section => [section.id, section]));
    const pins = moving && new Map(guide().pins.map(pin => [pin.id, pin]));
    const focusedId = focusedSectionId();
    const projection = timelineProjection();
    const aligned = new Set(selectedPinIds);
    let editor = null;
    for (const row of rows.sections) {
      const { item, fill } = row;
      const section = (moving && sections.get(row.section.id)) || row.section;
      const moved = section.start !== row.section.start || section.end !== row.section.end;
      const selected = guideSelection?.kind === "section" && guideSelection.id === section.id;
      if (moved) {
        row.section = section;
        row.time.textContent = sectionTime(section);
      }
      const endpoint = aligned.has(section.startPinId) || aligned.has(section.endPinId);
      item.classList.toggle("focused", section.id === focusedId);
      item.classList.toggle("extent-selected", endpoint && !selected);
      item.classList.toggle("retained-selected", selected);
      if (selected) editor = row;
      if (moved || projection !== rows.projection) {
        // Profiles locate Sections on the full map, including during Focus.
        const start = projection.sourceToTimeline(section.start);
        const width = projection.timelineDistance(section.start, section.end);
        fill.style.left = `${100 * start / projection.timelineExtent}%`;
        fill.style.width = `${100 * width / projection.timelineExtent}%`;
      }
    }
    for (const row of rows.pins) {
      const { item } = row;
      const pin = (moving && pins.get(row.pin.id)) || row.pin;
      const selected = guideSelection?.kind === "pin" && guideSelection.id === pin.id;
      if (pin.t !== row.pin.t) {
        row.pin = pin;
        row.time.textContent = pinTime(pin, ownersOf(pin).length);
      }
      const target = guideDrag?.snapTargetPinId;
      item.classList.toggle("extent-selected", aligned.has(pin.id));
      item.classList.toggle("retained-selected", selected);
      item.classList.toggle("snap-target", pin.id === target);
      item.classList.toggle("snap-armed", pin.id === target && guideDrag.snapArmed === true);
      item.classList.toggle("snap-source", Boolean(target) && pin.id === guideDrag.id);
      if (selected) editor = row;
    }
    const openEditor = editor !== rows.editor || focusedId !== rows.focusedId;
    if (openEditor) {
      if (rows.editor) rows.editor.item.replaceChildren(rows.editor.header);
      if (editor?.section) appendSectionEditor(editor, focusedId);
      if (editor?.pin) appendPinEditor(editor);
      rows.editor = editor;
      rows.focusedId = focusedId;
    }
    if (editor && (openEditor || moving)) updateEditorAddresses(editor);
    rows.projection = projection;
    // Only a new offer or source replaces Chapter buttons. Drawing the lane
    // and editing retained objects must preserve focus and scroll position.
    setProperty(elements["chapter-empty"], "hidden", videoLoaded);
    setProperty(elements["chapter-entry"], "hidden", !videoLoaded);
    const toggle = elements["chapter-lane-toggle"];
    setAttribute(toggle, "aria-pressed", chaptersShownOnTimeline);
    setText("chapter-lane-toggle", chaptersShownOnTimeline ? "Hide on timeline" : "Show on timeline");
    if (offeredChapters !== chapters) renderChapters(chapters);
    const composing = state().shiftLayers?.guide === true;
    setAttribute(elements["extend-span-toggle"], "aria-pressed", composing);
    elements["extend-span-toggle"].classList.toggle("active", composing);
    renderTimelinePins();
  }

  const returnDetail = () => `restore Range ${formatRange(model().focus.returnRange)}`;

  function describeUnfocus(button) {
    const description = model().focus ? `Unfocus · ${returnDetail()}` : "Unfocus";
    setProperty(button, "title", description);
    setAttribute(button, "aria-label", description);
  }

  function appendSectionEditor({ item, section }, focusedId) {
    const actions = document.createElement("div");
    actions.className = "guide-item-actions";
    const focus = document.createElement("button");
    focus.type = "button";
    focus.className = "guide-action guide-action-focus";
    focus.dataset.focusControl = section.id;
    if (section.id === focusedId) {
      focus.dataset.unfocus = "true";
      focus.dataset.previewAction = "focus";
      focus.textContent = "Unfocus";
      describeUnfocus(focus);
    } else {
      focus.dataset.focusSection = section.id;
      focus.textContent = "Focus";
    }
    const weightControl = document.createElement("label");
    weightControl.className = "guide-section-weighting";
    const weightLabel = document.createElement("span");
    weightLabel.textContent = "Weighting";
    const weightSelect = document.createElement("select");
    weightSelect.dataset.sectionWeighting = section.id;
    weightSelect.setAttribute(
      "aria-label",
      `Weighting for ${sectionLabel(section)}`
    );
    for (const optionWeight of SECTION_WEIGHTING_VALUES) {
      const option = document.createElement("option");
      option.value = String(optionWeight);
      option.textContent = `${optionWeight}×`;
      weightSelect.appendChild(option);
    }
    weightSelect.value = String(section.weighting);
    weightControl.append(weightLabel, weightSelect);
    // A Section's Group sits with its Weighting: both say how this Section
    // takes part in the map, and both are chosen from a fixed set.
    actions.append(focus, weightControl);
    if (guide().groups.length > 1) {
      const groupControl = document.createElement("label");
      groupControl.className = "guide-section-group";
      const groupLabel = document.createElement("span");
      groupLabel.textContent = "Group";
      const groupSelect = document.createElement("select");
      groupSelect.dataset.sectionGroup = section.id;
      for (const group of guide().groups) {
        const option = document.createElement("option");
        option.value = group.id;
        option.textContent = groupDisplayName(group);
        groupSelect.appendChild(option);
      }
      groupSelect.value = section.groupId || DEFAULT_GROUP_ID;
      groupControl.append(groupLabel, groupSelect);
      actions.appendChild(groupControl);
    }

    const addresses = document.createElement("div");
    addresses.className = "guide-addresses";
    addresses.append(
      addressControl("section-start", section.id, "Start", {
        revealPinId: section.startPin?.id
      }),
      addressControl("section-end", section.id, "End", {
        revealPinId: section.endPin?.id
      })
    );
    item.append(actions, addresses);
  }

  function appendPinEditor({ item, pin }) {
    const addresses = document.createElement("div");
    addresses.className = "guide-addresses";
    addresses.append(addressControl("pin", pin.id, "Address"));
    item.append(addresses);
    const owners = ownersOf(pin);
    for (const section of owners) {
      const row = document.createElement("div");
      row.className = "guide-item-actions pin-owner";
      const reveal = document.createElement("button");
      reveal.type = "button";
      reveal.dataset.revealSection = section.id;
      reveal.textContent = endpointName(pin.id, section);
      reveal.appendChild(document.createElement("small"));
      row.appendChild(reveal);
      if (owners.length > 1) {
        const unlink = document.createElement("button");
        unlink.type = "button";
        unlink.textContent = "Unlink";
        unlink.dataset.sectionEndpoint = section.startPinId === pin.id ? "start" : "end";
        unlink.dataset.unlinkSectionEndpoint = section.id;
        row.appendChild(unlink);
      } else if (guide().pins.length > 2) {
        const link = document.createElement("button");
        link.type = "button";
        link.dataset.linkPin = pin.id;
        link.textContent = "Link";
        link.title = `Link ${endpointName(pin.id, section)} to another Pin`;
        link.setAttribute("aria-label", link.title);
        row.appendChild(link);
      }
      item.appendChild(row);
    }
  }

  // The same title can occur in different Groups or at different extents.
  // Resolve from the Pin identity, even for coincident independent Pins.
  function ownerDetail(section) {
    const group = resolveGroup(guide(), section.groupId);
    const hidden = !groupIsShown(guide(), group);
    const where = guide().groups.length > 1 || hidden
      ? `${groupDisplayName(group)}${hidden ? " (hidden)" : ""} · ` : "";
    return where + formatRange(section);
  }

  function linkDescription(pin) {
    const owners = ownersOf(pin);
    const name = pin.label?.trim() || (owners.length ? "" : "Pin");
    return [formatTime(pin.t, 3), name, ...owners.map(section =>
      `${endpointName(pin.id, section)} · ${ownerDetail(section)}`
    )].filter(Boolean).join(" · ");
  }

  // Keep held controls in place while their Addresses change.
  function updateEditorAddresses({ item, pin, section }) {
    for (const input of item.querySelectorAll("[data-address-input]")) {
      const address = pin ? pin.t
        : input.dataset.addressInput === "section-start" ? section.start : section.end;
      const title = `${address} seconds`;
      if (input.title === title) continue;
      input.title = title;
      input.value = input.defaultValue = formatTime(address, 3);
    }
    if (section) {
      setAttribute(item.querySelector("[data-section-group]"), "aria-label", `Group for ${sectionDisplayName(section)}`);
    } else {
      const owners = new Map(ownersOf(pin).map(owner => [owner.id, owner]));
      for (const reveal of item.querySelectorAll("[data-reveal-section]")) {
        const owner = owners.get(reveal.dataset.revealSection);
        const detail = ownerDetail(owner);
        const name = `${endpointName(pin.id, owner)} · ${detail}`;
        setProperty(reveal.querySelector("small"), "textContent", detail);
        setProperty(reveal, "title", `Show ${name} in Sections`);
        setAttribute(reveal, "aria-label", reveal.title);
        const unlink = reveal.parentElement.querySelector("[data-unlink-section-endpoint]");
        if (unlink) {
          setProperty(unlink, "title", `Unlink ${name}`);
          setAttribute(unlink, "aria-label", unlink.title);
        }
      }
    }
  }

  function buildGuideRows() {
    const result = { source: guide(), loaded: state().videoLoaded, sections: [], pins: [] };
    const { sections, owners, pinPartition } = guideIndex();
    const pins = guide().pins;
    const counts = {
      pins: String(pins.length),
      sections: String(sections.length)
    };

    for (const id of ["pins-list-count", "header-pin-count"]) {
      elements[id].textContent = counts.pins;
    }
    for (const id of ["sections-list-count", "header-section-count"]) {
      elements[id].textContent = counts.sections;
    }
    elements["guide-toggle"].setAttribute(
      "aria-label",
      `Guide: ${sections.length} Section${sections.length === 1 ? "" : "s"}, ${pins.length} Pin${pins.length === 1 ? "" : "s"}`
    );

    elements["sections-list"].replaceChildren();
    if (!state().videoLoaded) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = "A Section keeps a passage between two Pins. Load a video to open its Guide.";
      elements["sections-list"].appendChild(empty);
    } else {
      const groupContainers = renderGroupBlocks(sections);
      for (const section of sections) {
        const startReferences = owners.get(section.startPinId).length;
        const endReferences = owners.get(section.endPinId).length;
        const item = document.createElement("article");
        item.className = "guide-item section-item";
        item.dataset.sectionPreviewId = section.id;
        if (section.weighting < 1 - EPSILON) item.classList.add("compressed");
        else if (section.weighting > 1 + EPSILON) item.classList.add("expanded");
        setStyleProperty(item, "--section-color", sectionColor(section.id));

        const main = document.createElement("button");
        main.type = "button";
        main.className = "guide-item-main";
        main.dataset.sectionGo = section.id;
        const title = document.createElement("span");
        title.className = "guide-item-title";
        title.textContent = sectionLabel(section);
        title.title = title.textContent;
        const time = document.createElement("span");
        time.className = "guide-item-time";
        time.textContent = sectionTime(section);
        const profile = document.createElement("span");
        profile.className = "guide-section-profile";
        profile.title = `${sectionLabel(section)} on the full weighted Timeline`;
        profile.setAttribute("aria-hidden", "true");
        setStyleProperty(profile, "--start-weight", String(Math.min(3, startReferences)));
        setStyleProperty(profile, "--end-weight", String(Math.min(3, endReferences)));
        const fill = document.createElement("span");
        fill.className = "guide-section-profile-fill";
        profile.appendChild(fill);
        main.append(title, time, profile);
        const header = document.createElement("div");
        header.className = "guide-item-header";
        header.append(
          main,
          guideTitleActions("section", section.id, sectionLabel(section))
        );

        item.append(header);
        result.sections.push({ section, item, header, fill, time });
        const destination = groupContainers.get(section.groupId)
          || groupContainers.get(DEFAULT_GROUP_ID)
          || elements["sections-list"];
        destination.appendChild(item);
      }
    }

    elements["pins-list"].replaceChildren();
    if (!pins.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state";
      empty.textContent = state().videoLoaded
        ? "Press T to retain Current as a Pin."
        : "A Pin keeps one moment. Load a video to see its Pins.";
      elements["pins-list"].appendChild(empty);
    } else {
      const appendPin = pin => {
        const shared = owners.get(pin.id);
        const references = shared.length;
        const item = document.createElement("article");
        item.className = "guide-item pin-item";
        // Hovering a Pin row shows where it is, exactly as hovering a Section
        // row shows where that is. A Guide entry you cannot locate on the map
        // without clicking it is a list, not a guide.
        item.dataset.pinPreviewId = pin.id;
        setStyleProperty(item, "--reference-weight", String(Math.min(3, references)));
        const main = document.createElement("button");
        main.type = "button";
        main.className = "guide-item-main";
        main.dataset.pinGo = pin.id;
        const title = document.createElement("span");
        title.className = "guide-item-title";
        title.textContent = pinLabel(pin);
        title.title = title.textContent;
        title.classList.toggle("derived-endpoint", references > 0 && !pin.label?.trim());
        const time = document.createElement("span");
        time.className = "guide-item-time";
        time.textContent = pinTime(pin, references);
        main.append(title, time);
        const header = document.createElement("div");
        header.className = "guide-item-header";
        header.append(
          main,
          guideTitleActions(
            "pin",
            pin.id,
            title.textContent,
            references
              ? {
                  deleteTitle: `Delete ${title.textContent} and dissolve ${references} referencing Section${references === 1 ? "" : "s"} after confirmation`
                }
              : {}
          )
        );

        item.append(header);
        result.pins.push({ pin, item, header, time });
        elements["pins-list"].appendChild(item);
      };
      const partitions = [
        {
          title: "On Timeline",
          pins: pinPartition.visible,
          detail: "available to Timeline actions and traversal"
        },
        {
          title: "Hidden",
          pins: pinPartition.hidden,
          detail: "retained in Guide but absent from Timeline actions"
        }
      ];
      for (const partition of partitions) {
        if (!partition.pins.length) continue;
        elements["pins-list"].appendChild(pinDivider(
          partition.title,
          `${partition.pins.length} Pin${partition.pins.length === 1 ? "" : "s"} ${partition.detail}`
        ));
        for (const pin of partition.pins) appendPin(pin);
      }
    }

    return result;
  }

  function pinDivider(title, meta) {
    const row = document.createElement("div");
    row.className = "guide-divider";
    const name = document.createElement("span");
    name.className = "guide-divider-name";
    name.textContent = title;
    const detail = document.createElement("span");
    detail.className = "guide-divider-meta";
    detail.textContent = meta;
    row.append(name, detail);
    return row;
  }

  // Persisted Group labels are shown exactly, including an older user label of
  // "Map". The fallback applies only to malformed structure with no label.
  function groupDisplayName(group) {
    if (group.id === DEFAULT_GROUP_ID) return group.label?.trim() || "Group 1";
    return group.label?.trim() || "Group";
  }

  // Groups are a flat partition, so the Guide draws flat blocks rather than a
  // detached legend. Membership is visible because each Section row is inside
  // exactly one block; empty Groups remain reachable because the block exists
  // independently of whether it currently contains a Section.
  function renderGroupBlocks(sections) {
    const blocks = partitionGuideSections(guide().groups || [], sections);
    const containers = new Map();
    for (const { group, sections: members } of blocks) {
      const block = document.createElement("section");
      block.className = "guide-group-block";
      block.dataset.groupId = group.id;
      const visible = groupIsShown(guide(), group);
      block.classList.toggle("is-hidden", !visible);
      block.classList.toggle("weights-disabled", !group.weightsEnabled);

      const row = document.createElement("div");
      row.className = "guide-group-row";
      const name = document.createElement("span");
      name.className = "guide-group-name";
      name.textContent = groupDisplayName(group);
      name.title = name.textContent;
      const meta = document.createElement("span");
      meta.className = "guide-group-meta";
      meta.textContent = `${members.length} Section${members.length === 1 ? "" : "s"}`;
      const toggles = document.createElement("div");
      toggles.className = "guide-group-toggles";
      for (const [key, text, title] of [
        ["visible", "Show on Timeline", "Make this the one Group whose Sections and endpoint Pins are on the Timeline"],
        ["weightsEnabled", "Use Weights", "Use this Group's Section Weightings in Temporal Topography and Textured Playback"]
      ]) {
        const label = document.createElement("label");
        label.className = "guide-group-toggle";
        const box = document.createElement("input");
        // Both are checkboxes: a radio cannot be cleared, so "draw nothing"
        // had no gesture. Exactly-one is kept by the transaction, not by the
        // widget refusing to let go.
        box.type = "checkbox";
        box.checked = key === "visible" ? visible : group[key] !== false;
        box.dataset.groupToggle = group.id;
        box.dataset.groupState = key;
        box.title = title;
        box.setAttribute("aria-label", `${text} · ${name.textContent}`);
        const caption = document.createElement("span");
        caption.textContent = text;
        label.append(box, caption);
        toggles.appendChild(label);
      }

      // Every Group offers rename and remove, the default included. Only the
      // last one refuses removal, and the Guide says so at the moment of asking
      // rather than by hiding the control.
      {
        const titleActions = document.createElement("span");
        titleActions.className = "guide-title-actions";
        const rename = document.createElement("button");
        rename.type = "button";
        rename.className = "guide-title-action guide-title-rename";
        rename.dataset.renameGroup = group.id;
        rename.textContent = "✎";
        rename.setAttribute("aria-label", `Rename ${group.label || "Group"}`);
        rename.title = `Rename ${group.label || "Group"}`;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "guide-title-action guide-title-delete danger-text";
        remove.dataset.deleteGroup = group.id;
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Remove ${group.label || "Group"}`);
        const deletion = groupDeletionPlan(guide(), group.id);
        const heir = (guide().groups || [])
          .find(entry => entry.id === deletion.heirGroupId);
        const moved = deletion.movedSectionIds.length;
        remove.disabled = !deletion.allowed;
        remove.title = !deletion.allowed
          ? deletion.reason === "last-group"
            ? "The last Group cannot be removed: Sections have to belong somewhere"
            : "This Group cannot be removed"
          : moved
            ? `Remove this Group; its ${moved} Section${moved === 1 ? " moves" : "s move"} to ${groupDisplayName(heir)}`
            : "Remove this Group";
        titleActions.append(rename, remove);
        row.append(name, meta, toggles, titleActions);
      }

      const container = document.createElement("div");
      container.className = "guide-group-sections";
      container.dataset.groupSections = group.id;
      if (!members.length) {
        const empty = document.createElement("p");
        empty.className = "guide-group-empty";
        empty.textContent = visible && !sections.length
          ? "Move between two moments, then press Shift + T to retain the Active Span as a Section."
          : "No Sections";
        container.appendChild(empty);
      }
      block.append(row, container);
      elements["sections-list"].appendChild(block);
      containers.set(group.id, container);
    }

    const add = document.createElement("button");
    add.type = "button";
    add.className = "guide-action guide-group-add";
    add.dataset.groupAdd = "new";
    add.textContent = "New Group";
    add.title = "Create a Group for Sections that should be shown or weighted together";
    elements["sections-list"].appendChild(add);
    return containers;
  }

  let offeredChapters;
  let currentChapter;
  const chapterButtons = [];

  // Follow the same observed Address as Center. Crossing a cut never scrolls
  // the list, moves the keyboard or acquires a Timeline Selection.
  function markChapter(time) {
    if (!chapterButtons.length) return;
    if (currentChapter && time >= currentChapter.start && time < currentChapter.end) return;
    const chapter = chapterAtTime(offeredChapters, time);
    if (chapter === currentChapter) return;
    if (currentChapter) chapterButtons[currentChapter.index].removeAttribute("aria-current");
    if (chapter) chapterButtons[chapter.index].setAttribute("aria-current", "time");
    currentChapter = chapter;
  }

  function renderChapters(chapters) {
    offeredChapters = chapters;
    currentChapter = null;
    chapterButtons.length = 0;
    elements["chapters-list-count"].textContent = String(chapters.length);
    elements["chapter-lane-actions"].hidden = !chapters.length;
    elements["chapter-lane-toggle"].disabled = !chapters.length;
    elements["chapters-list"].replaceChildren();
    for (const chapter of chapters) {
      const item = document.createElement("article");
      item.className = "guide-item chapter-item";
      const main = document.createElement("button");
      main.type = "button";
      main.className = "guide-item-main";
      main.dataset.chapterGo = String(chapter.index);
      chapterButtons.push(main);
      const title = document.createElement("span");
      title.className = "guide-item-title";
      title.textContent = chapterTitle(chapter) || "Chapter";
      const meta = document.createElement("span");
      meta.className = "guide-item-time";
      const spans = chapterSpans(chapter);
      meta.textContent = spans
        ? `${formatRange(chapter)} · ${formatDuration(chapter.end - chapter.start)}`
        : formatTime(chapter.time);
      main.title = spans
        ? `${chapterTitle(chapter) || "Chapter"} at ${formatTime(chapter.time)}; click to go and take its extent, Shift+click to extend the Active Span`
        : `${chapterTitle(chapter) || "Chapter"} at ${formatTime(chapter.time)}; click to go`;
      main.append(title, meta);
      const actions = document.createElement("div");
      actions.className = "guide-item-actions chapter-item-actions";
      const retain = document.createElement("button");
      retain.type = "button";
      retain.className = "guide-action";
      retain.dataset.chapterRetain = String(chapter.index);
      retain.textContent = spans ? "Retain Section" : "Retain Pin";
      retain.title = spans
        ? "Save this Chapter's extent as a Section, keeping the creator's title"
        : "Save this Chapter's Address as a Pin, keeping the creator's title";
      retain.setAttribute("aria-label", `${retain.textContent} · ${chapterTitle(chapter) || formatTime(chapter.time)}`);
      actions.append(retain);
      const header = document.createElement("div");
      header.className = "guide-item-header";
      header.append(main, actions);
      item.append(header);
      elements["chapters-list"].appendChild(item);
    }
  }

  function renderActionPreview(previewResult, structural, kind) {
    const predicted = previewResult?.changed
      ? previewResult.session.model
      : null;
    const previewNeighborhood = predicted?.neighborhood || null;
    const removedActiveSpan = kind === "release" ? structural?.release : null;
    const structuralExtent = structural?.[kind] || null;
    // A Step back to the fixed departure can legitimately leave no span.
    // Only non-navigation operators preview a separate, structural operand.
    const previewActiveSpan = predicted ? predicted.activeSpan || removedActiveSpan : structuralExtent;
    const structuralPoint = structuralExtent
      && structuralExtent.end === structuralExtent.start
      ? structuralExtent.start
      : null;
    const previewExtent = structuralPoint === null ? previewActiveSpan : null;

    setProperty(elements["action-preview-fill"], "hidden", !previewExtent);
    if (previewExtent) {
      setProperty(elements["action-preview-fill"].dataset, "kind", kind);
      if (removedActiveSpan) setProperty(elements["action-preview-fill"].dataset, "effect", "remove");
      else elements["action-preview-fill"].removeAttribute("data-effect");
      setSegment(
        elements["action-preview-fill"],
        previewExtent.start,
        previewExtent.end
      );
    } else {
      elements["action-preview-fill"].removeAttribute("data-kind");
      elements["action-preview-fill"].removeAttribute("data-effect");
    }

    // Navigation shows its arrival and span. Reopen changes neither.
    // It previews the resulting midpoint choices on the existing target ticks.
    const previewCurrent = previewNeighborhood?.C ?? structuralPoint;
    setProperty(elements["preview-current-marker"], "hidden", previewCurrent === null);
    if (previewCurrent === null) return;
    setMarkerPosition(elements["preview-current-marker"], previewCurrent);
  }

  // Pointing at the Guide or at the map identifies one object on both.
  // This emphasis never acquires an operand or moves either scroll position.
  function renderRetainedPreview() {
    const fill = elements["section-preview-fill"];
    const marker = elements["pin-preview-marker"];
    const { guideDrag, videoLoaded } = state();
    const held = guideDrag?.moved ? guideDrag : null;
    if (held || !videoLoaded || previewTarget?.isConnected === false
      || previewTarget?.closest?.("[hidden]")) previewTarget = null;
    const data = previewTarget?.dataset;
    const pinId = held?.kind === "pin" ? held.id : data?.pinPreviewId || data?.pinGo || data?.pinDrag || data?.revealPin;
    // Capture transfers to the Timeline. Keep the grabbed wire and its
    // extent in sight even after the pointer leaves the original control.
    const sectionId = (held?.kind === "section" ? held.id : held?.sectionId)
      || data?.sectionPreviewId || data?.sectionGo || data?.revealSection;
    const section = sectionId && resolveSection(guide(), sectionId);
    const pin = pinId && getPin(guide(), pinId);
    const chapter = chapterPreview(data);
    const extent = section || (chapter && chapterSpans(chapter) ? chapter : null);
    const address = chapter && !extent ? chapter.time : pin?.t;
    setProperty(fill, "hidden", !extent || !timelineProjection().overlapsView(extent));
    if (!fill.hidden) setSegment(fill, extent.start, extent.end);
    setProperty(marker, "hidden", !Number.isFinite(address) || !timelineProjection().withinView(address));
    if (!marker.hidden) setMarkerPosition(marker, address);

    const row = section ? rows?.sections.find(entry => entry.section.id === sectionId)?.item
      : pin ? rows?.pins.find(entry => entry.pin.id === pinId)?.item : null;
    if (row !== previewRow) {
      previewRow?.classList.remove("linked-preview");
      row?.classList.add("linked-preview");
      previewRow = row;
    }
    // Follow incidence, even when several Sections share exactly one Pin.
    const wires = (pin ? ownersOf(pin) : section ? [section] : [])
      .map(owner => wireMarks.get(owner.id)).filter(Boolean);
    if (wires.length !== previewWires.length || wires.some((wire, i) => wire !== previewWires[i])) {
      for (const wire of previewWires) for (const node of wire.marks) node.classList.remove("linked-preview");
      for (const wire of wires) for (const node of wire.marks) node.classList.add("linked-preview");
      previewWires = wires;
    }
  }

  function setDisabled(id, disabled) {
    setProperty(elements[id], "disabled", Boolean(disabled));
  }

  function setText(id, value) {
    const element = elements[id];
    if (element.textContent !== value) element.textContent = value;
  }

  // One destination per line. Long names and the full consequence remain
  // available to a keyboard or screen-reader user and in the pointer tip.
  function setActionMeta(buttonId, metaId, label, meta, detail = meta) {
    setText(metaId, meta);
    const button = elements[buttonId];
    const description = `${label} · ${detail.replaceAll("\n", " ")}`;
    if (button.title === description) return;
    button.title = description;
    button.setAttribute("aria-label", description);
  }

  let lastPlayback = null;
  function samePlaybackPass(transport) {
    return lastPlayback && transport.kind === TRANSPORT_KIND.PLAYBACK
      && lastPlayback.startedAt === transport.startedAt
      && lastPlayback.cycles === transport.cycles;
  }

  // Read the player once. Only voluntary Playback can become a new Current
  // and Active Span. Its projection answers "what if I acted now?" without
  // advancing Session, history, the Trace, or the solid Current marker.
  function observeTransport(sample) {
    const presented = presentationModel(state());
    const activeRange = range();
    const semanticCurrent = presented.neighborhood?.C ?? 0;
    const transport = state().transport;
    // A redraw between ticks (e.g. Relax Weights or a hover) reprojects
    // the same observation. An independent read would put Cursor ahead
    // of both pictures. Activation still samples the players afresh.
    const time = sample?.time ?? (samePlaybackPass(transport) ? lastPlayback.cursor : getPlayerTime());
    const physical = playbackPosition(transport, time);
    const moving = isTransportActive(transport)
      || state().playerState === YOUTUBE_STATE.PLAYING;
    const physicallyDisplaced = state().videoLoaded
      && Number.isFinite(physical)
      && Math.abs(physical - semanticCurrent) > 0.05;
    // A Current drag already shows the same candidate at the marker.
    const showCursor = (moving || physicallyDisplaced)
      && physical !== null && state().videoLoaded && !state().currentDrag?.moved;
    const cursor = showCursor
      ? clamp(physical, activeRange.start, activeRange.end)
      : semanticCurrent;

    const playing = showCursor && state().playerState === YOUTUBE_STATE.PLAYING
      && transport.kind === TRANSPORT_KIND.PLAYBACK;
    lastPlayback = playing
      ? { cursor, startedAt: transport.startedAt, cycles: transport.cycles }
      : null;
    const playback = transport.kind === TRANSPORT_KIND.PLAYBACK
      ? projectPlayback(model(), {
          ...transport, current: physical ?? transport.entry, projection: timelineProjection()
        })
      : null;
    return {
      cursor,
      showCursor,
      presented,
      livePlayback: Boolean(playback?.changed),
      projectedModel: playback?.changed ? playback.model : presented
    };
  }

  function renderTransport(sample) {
    if (transportIs(TRANSPORT_KIND.PLAYBACK)) return render(sample);
    drawTransport(observeTransport(sample));
  }

  function drawTransport(observation, targets) {
    const { cursor, showCursor, livePlayback, projectedModel } = observation;
    setText("cursor-time", showCursor ? formatClock(cursor) : "—");
    markChapter(cursor);
    const projectedNeighborhood = canonicalNeighborhoodDirections(
      projectedModel?.neighborhood
    );
    setProperty(elements["timeline-key-active-span"].dataset, "active", String(Boolean(projectedModel?.activeSpan)));
    setProperty(elements["active-span-fill"].dataset, "pending", String(Boolean(state().pendingStep?.started)));
    for (const id of [
      "neighborhood-fill",
      "active-span-fill",
      "neighborhood-backward-bound",
      "neighborhood-forward-bound"
    ]) {
      setProperty(elements[id].dataset, "live", String(livePlayback));
    }
    if (state().videoLoaded && projectedNeighborhood) {
      setSegment(
        elements["neighborhood-fill"],
        projectedNeighborhood.backward,
        projectedNeighborhood.forward
      );
      setMarkerPosition(elements["neighborhood-backward-bound"], projectedNeighborhood.backward);
      setMarkerPosition(elements["neighborhood-forward-bound"], projectedNeighborhood.forward);
      setProperty(elements["active-span-fill"], "hidden", !projectedModel.activeSpan);
      if (projectedModel.activeSpan) {
        setProperty(elements["active-span-fill"].dataset, "direction", projectedModel.activeSpan.direction);
        // A recalled relation is faint: it is real geometry and an ordinary
        // Active Span, but it belongs to a gesture still being held.
        setProperty(elements["active-span-fill"].dataset, "medium", projectedModel.activeSpan.medium || "direct");
        setSegment(
          elements["active-span-fill"],
          projectedModel.activeSpan.start,
          projectedModel.activeSpan.end
        );
      }
      // Show the next Refine targets at rest. During a held Step, a drag
      // or live traversal, the moving relation occupies this space.
      const { stepGestureActive, directFrame, currentDrag } = state();
      for (const id of ["backward-target-marker", "forward-target-marker"]) {
        setProperty(elements[id].dataset, "preview", String(Boolean(reopenTargets)));
      }
      if ((livePlayback && !reopenTargets) || stepGestureActive || directFrame || currentDrag?.moved) {
        setProperty(elements["backward-target-marker"], "hidden", true);
        setProperty(elements["forward-target-marker"], "hidden", true);
      } else {
        const projectedTargets = reopenTargets || targets || getTargets(
          projectedModel.neighborhood,
          timelineProjection().metric
        );
        setProperty(elements["backward-target-marker"], "hidden", projectedTargets.backward === null);
        setProperty(elements["forward-target-marker"], "hidden", projectedTargets.forward === null);
        if (projectedTargets.backward !== null) {
          setMarkerPosition(elements["backward-target-marker"], projectedTargets.backward);
        }
        if (projectedTargets.forward !== null) {
          setMarkerPosition(elements["forward-target-marker"], projectedTargets.forward);
        }
      }
    }
    const surface = elements["center-transport-surface"];
    if (surface) {
      const currentState = state();
      const transportKind = currentState.transport.kind;
      const contextObservation = transportKind === TRANSPORT_KIND.CONTEXT;
      const ordinaryPlayback = transportKind === TRANSPORT_KIND.PLAYBACK;
      const preparing = !ordinaryPlayback && currentState.panorama?.activation?.ready === false;
      const label = preparing ? "Preparing Panorama"
        : contextObservation ? "Stop Context and Play from Current"
        : ordinaryPlayback ? "Pause"
        : currentState.panoramaEnabled ? "Play Panorama" : "Play";
      // One centered target acquires all three phases on the same gesture.
      // After confirmation the picture itself belongs to ordinary playback.
      const running = currentState.playerState === YOUTUBE_STATE.PLAYING
        || currentState.playerState === YOUTUBE_STATE.BUFFERING;
      setProperty(surface, "hidden", !currentState.videoLoaded || (ordinaryPlayback && running));
      setProperty(surface, "disabled", !currentState.videoLoaded || preparing);
      setAttribute(surface, "aria-label", label);
      setAttribute(surface, "aria-pressed", ordinaryPlayback);
      setProperty(surface, "title", `${label} · Space`);
      setText("center-transport-label", label);
      elements["center-transport-icon"].classList.toggle("stop", contextObservation || ordinaryPlayback);
    }

    setProperty(elements["cursor-marker"], "hidden", !showCursor);
    if (showCursor) setMarkerPosition(elements["cursor-marker"], cursor);
    syncCompactMap();
  }

  function render(sample) {
    const currentState = state();
    // Update the visible arrival on each repeat. Announce the sequence once.
    setAttribute(elements.status, "aria-busy", Boolean(currentState.pendingStep));
    const loaded = currentState.videoLoaded;
    if (currentState.ghostGesture || currentState.stepGestureActive || currentState.directFrame) {
      readRuler(null);
    }
    elements["reader-column"].classList.toggle("awaiting-video", !loaded);
    elements["reader-column"].classList.toggle("awaiting-duration", currentState.metadataWait === "duration");
    // The matrix shows its own armed layer, and the physical modifier, which
    // is global by nature. A layer armed in the Guide is the Guide's.
    const shiftLayer = currentState.shiftLayers?.matrix === true
      || currentState.shiftKeyHeld;
    const activeRange = range();
    const observation = observeTransport(sample);
    const { projectedModel, presented, livePlayback } = observation;
    const currentNeighborhood = projectedModel.neighborhood;
    const currentSpan = projectedModel.activeSpan;
    const projection = timelineProjection();
    const span = currentState.panorama?.span;
    const panoramaWindow = span?.available && (span.frozen
      || transportIs(TRANSPORT_KIND.PLAYBACK) && observation.showCursor) ? span : null;
    // The open Window shows the moving comparison. Only Freeze gives
    // Retain a stable relation.
    const frozenWindow = panoramaWindow?.frozen ? panoramaWindow : null;
    const semanticCurrent = presented.neighborhood?.C ?? 0;
    const actionCurrent = currentNeighborhood?.C ?? 0;
    // Reserve both decimals on moving clocks. Fixed endpoints keep their
    // short spelling, even while the other end is following Cursor.
    const running = transportIs(TRANSPORT_KIND.PLAYBACK) && observation.showCursor;
    const movingTime = running ? formatClock : formatTime;
    const endTime = time => running && sameAddress(time, actionCurrent) ? formatClock(time) : formatTime(time);
    const spanTime = currentSpan && `${endTime(currentSpan.start)}–${endTime(currentSpan.end)}`;
    const acceptedCurrent = model().neighborhood?.C ?? 0;
    const ghostCandidateActive = currentState.ghostGesture?.changed === true;
    const configuredReach = model().stepDistance;
    const effectiveReach = effectiveStepDistance(
      configuredReach,
      activeRange,
      projection
    );
    const actionModel = currentNeighborhood
      ? getActionRanges(
          currentNeighborhood,
          activeRange,
          currentSpan,
          actionCurrent,
          effectiveReach,
          projection.metric
        )
      : null;
    const targets = actionModel?.targets || { backward: null, forward: null };
    const previous = currentNeighborhood && shiftLayer
      ? previousPin(guide(), actionCurrent, activeRange, projection)
      : null;
    const next = currentNeighborhood && shiftLayer
      ? nextPin(guide(), actionCurrent, activeRange, projection)
      : null;
    const selectedSection = selectedSectionForSpan(guide(), currentState.timelineSelection, currentSpan);
    const positiveActiveSpan = currentSpan
      && currentSpan.end - currentSpan.start > EPSILON
      ? currentSpan
      : null;
    const weightRelaxationTarget = selectedSectionForSpan(guide(), currentState.timelineSelection);
    const structuralPresentation = currentNeighborhood ? {
      weights: weightRelaxationTarget || { start: 0, end: model().duration },
      release: currentSpan,
      retain: shiftLayer
        ? positiveActiveSpan
        : { start: actionCurrent, end: actionCurrent },
      focus: model().focus?.returnRange || selectedSection || currentSpan
    } : null;
    // The side and its label offer one Address. Shift belongs to the
    // matrix, so it cannot turn the pictured destination into a Pin.
    const previewSide = previewTarget?.dataset?.previewSide;
    const sideAddress = previewSide && currentState.panorama?.[previewSide]?.stepAddress;
    const previewAction = previewSide && !Number.isFinite(sideAddress)
      ? null : previewTarget?.dataset?.previewAction;
    let resolvedPreviewAction = previewAction;
    if (shiftLayer && previewAction === "refineBackward") {
      resolvedPreviewAction = "localRefineBackward";
    } else if (shiftLayer && previewAction === "refineForward") {
      resolvedPreviewAction = "localRefineForward";
    } else if (!previewSide && shiftLayer && previewAction === "stepBackward") {
      resolvedPreviewAction = "pinBackward";
    } else if (!previewSide && shiftLayer && previewAction === "stepForward") {
      resolvedPreviewAction = "pinForward";
    }
    const previewDirection = resolvedPreviewAction?.endsWith("Backward")
      ? "backward"
      : "forward";
    const previewPin = previewDirection === "backward" ? previous : next;
    // Dragging Current commits a Step, so the drag must show the Step it will
    // commit. Without this the Active Span and the neighbourhood stand
    // still under a moving marker and then jump on release, which reads as the
    // gesture doing something other than what it does.
    const activeCurrentDrag = currentState.currentDrag?.moved
      ? currentState.currentDrag
      : null;
    const dragProjection = activeCurrentDrag?.projection || projection;
    const dragAction = activeCurrentDrag
      && Math.abs(activeCurrentDrag.candidate - activeCurrentDrag.originSource) > EPSILON
      ? (
          activeCurrentDrag.candidate < activeCurrentDrag.originSource
            ? "stepBackward"
            : "stepForward"
        )
      : null;
    // Pressing a Step control focuses it, and focus legitimately arms the
    // operator preview — so a held Step would otherwise draw the whole
    // predictive apparatus, five markers and two extents, and recompute all of
    // it on every repeat. An operator preview answers "what would this do";
    // while the operator is running, the movement is answering that several
    // times a second. It stands down for the gesture, exactly as the Step
    // targets and Cursor do.
    const performingStepGesture = currentState.stepGestureActive === true;
    const armedPreviewAction = performingStepGesture ? null : resolvedPreviewAction;
    const carrying = currentState.carryModifier && currentState.timelineSelection;
    const continuing = currentState.pendingStep?.carryRetained === Boolean(carrying)
      ? currentState.pendingStep : null;
    const previewResult = dragAction
      ? previewTransition(currentState.session, dragAction, {
          address: activeCurrentDrag.candidate,
          projection: dragProjection
        })
      : armedPreviewAction
        ? previewTransition({ ...currentState.session, model: projectedModel }, armedPreviewAction, {
            seconds: effectiveReach[previewDirection],
            address: sideAddress,
            destination: previewPin?.t,
            pendingStep: continuing,
            projection
          })
        : null;
    const previewKind = dragAction
      || (performingStepGesture ? null : previewAction);
    reopenTargets = previewKind === "reopen" && previewResult?.changed
      ? getTargets(previewResult.session.model.neighborhood, projection.metric)
      : null;
    const focused = focusedProjection();
    const focusOwnsBoundaries = focusOwnsRangeBoundaries(model());

    setProperty(elements["timeline-key-sections"].dataset, "active", String(Boolean(guide().sections.length)));
    setProperty(elements["timeline-key-range"].dataset, "active", String(loaded));
    setProperty(elements["timeline-key-neighborhood"].dataset, "active", String(Boolean(currentNeighborhood)));
    setProperty(elements["timeline-key-panorama"].dataset, "active", String(Boolean(panoramaWindow)));
    setProperty(elements["timeline-key-pins"].dataset, "active", String(Boolean(guideIndex().pinPartition.visible.length)));
    const overallTimelineAllocationFactor = formatTimelineAllocationFactor(
      projection.timelineExtent,
      model().duration
    );
    setText("duration-time", overallTimelineAllocationFactor
      ? `${formatTime(model().duration)} · ${overallTimelineAllocationFactor} Timeline allocation`
      : formatTime(model().duration));
    setText("range-label", loaded ? formatRange(activeRange) : "—");
    const neighborhoodTimelineExtent = currentNeighborhood
      ? projection.timelineDistance(currentNeighborhood.L, currentNeighborhood.R)
      : null;
    const neighborhoodSourceDuration = currentNeighborhood
      ? currentNeighborhood.R - currentNeighborhood.L
      : null;
    const neighborhoodTimelineAllocationFactor = formatTimelineAllocationFactor(
      neighborhoodTimelineExtent,
      neighborhoodSourceDuration
    );
    setText("neighborhood-label", currentNeighborhood
      ? `${
          formatDuration(neighborhoodSourceDuration)
        }${
          neighborhoodTimelineAllocationFactor
            ? ` · ${neighborhoodTimelineAllocationFactor} Timeline allocation`
            : ""
        } · ${
          projectedModel.neighborhoodBasis === NEIGHBORHOOD_BASIS.MOVEMENT
            ? "Movement scale"
            : "Range scale"
        }`
      : "—");
    setText("pin-current-position", currentNeighborhood
      ? `${ghostCandidateActive ? "Ghost Candidate" : "Current"} ${formatTime(semanticCurrent)}`
      : "Current —");
    setText("context-setting-value", currentState.automaticContext
      ? `${currentState.contextDuration} s centered on Current`
      : `Off · Ripple ${currentState.contextDuration} s`);

    // One bounded cycling relation: 0 < inner < outer.
    const panoramaCycle = currentState.panoramaCycle || { inner: 0.25, outer: 2.5, rate: 0.25 };
    showInner(panoramaCycle.inner);
    showOuter(panoramaCycle.outer);
    setProperty(elements["panorama-inner-offset"], "max", String(panoramaCycle.outer));
    setProperty(elements["panorama-outer-offset"], "min", String(panoramaCycle.inner));
    if (elements["panorama-setting-value"]) {
      const configuredPair = panoramaSideRates(panoramaCycle.rate);
      const pair = elements["panorama-cycle-rate"]?.selectedOptions?.[0]?.textContent
        || `${configuredPair.tailRate}× / ${configuredPair.leadRate}×`;
      setText("panorama-setting-value", `${panoramaCycle.inner}–${panoramaCycle.outer} s · ${pair}`);
    }
    // The stored quantum stays exact; only its presentation is rounded.
    showNudge(Number((currentState.nudgeDistance ?? 1 / 24).toFixed(3)));
    showStep(configuredReach.forward);
    const adaptiveStep = configuredReach.mode === STEP_DISTANCE_MODE.ADAPTIVE;
    // Adaptive Reach derives a live map distance from the weighted Range, so it
    // is reported as the source time the next forward Step would actually
    // cross rather than as its raw map size.
    const adaptiveSourceSpan = adaptiveStep && loaded && currentNeighborhood
      ? Math.abs(
          projection.stepTarget(
            actionCurrent,
            effectiveReach.forward,
            "forward",
            activeRange
          ) - actionCurrent
        )
      : null;
    setText("step-size-summary", adaptiveStep
      ? `1/${Math.round(1 / configuredReach.fraction)} Range${
          adaptiveSourceSpan === null ? "" : ` · ${formatDuration(adaptiveSourceSpan)}`
        }`
      : `${Number(Number(configuredReach.forward).toFixed(3))} units · manual`);
    setAttribute(elements["step-mode-fixed"], "aria-pressed", !adaptiveStep);
    setAttribute(elements["step-mode-adaptive"], "aria-pressed", adaptiveStep);
    setDisabled("step-distance", adaptiveStep || !loaded);
    for (const control of stepFractions) {
      const selected = Math.abs(
        Number(control.dataset.stepFraction) - configuredReach.fraction
      ) <= Number.EPSILON;
      setAttribute(control, "aria-pressed", selected);
    }

    // Release can change the next X target while leaving the map relaxed.
    // The Timeline reports what is in force, the control what happens next.
    const relaxation = projection.weightRelaxation;
    const relaxedSection = relaxation?.kind === "section"
      && resolveSection(guide(), relaxation.sectionId);
    setText("timeline-scope", relaxation ? "Relaxed Weights" : "Range");
    const scope = relaxedSection ? `Relaxed Weights for ${sectionDisplayName(relaxedSection)}`
      : relaxation ? "Relaxed Weights for the complete map" : "";
    if (elements["timeline-scope"].title !== scope) elements["timeline-scope"].title = scope;
    const weightRelaxationScopeKind = weightRelaxationTarget ? "section" : "all";
    const weightRelaxationScopeActive = weightRelaxationTarget
      ? relaxation?.kind === "section" && relaxation.sectionId === weightRelaxationTarget.id
      : relaxation?.kind === "all";
    const weightRelaxationLabel = weightRelaxationScopeActive
      ? "Restore Weights"
      : "Relax Weights";
    const weightRelaxationMeta = weightRelaxationTarget
      ? sectionDisplayName(weightRelaxationTarget)
      : "Complete map";
    // The Guide occupies the same rail as the X control.
    const targetName = currentState.timelineSelection && editTarget(currentState.timelineSelection);
    const operand = targetName || (currentState.guideSelection ? "None" : "");
    setText("guide-context-label", operand ? "Timeline Selection" : "Structure and Chapters");
    setText("guide-timeline-selection", operand);
    setProperty(elements["guide-context"], "title", operand
      ? `Timeline Selection · ${operand}\nX · ${weightRelaxationLabel} · ${weightRelaxationMeta}`
      : "");
    if (elements["weight-relaxation-toggle"]) {
      setAttribute(elements["weight-relaxation-toggle"], "aria-pressed", weightRelaxationScopeActive);
      const scopeRange = formatRange(structuralPresentation?.weights);
      const weightsDetail = weightRelaxationTarget
        ? sectionScope(weightRelaxationTarget) : `Complete map ${scopeRange}`;
      setActionMeta("weight-relaxation-toggle", "weight-relaxation-toggle-meta",
        weightRelaxationLabel, weightRelaxationMeta, weightsDetail);
      setProperty(elements["weight-relaxation-toggle"].dataset, "scope", weightRelaxationScopeKind);
      setProperty(elements["weight-relaxation-toggle"].dataset, "activeScope", relaxation?.kind || "none");
      setText("weight-relaxation-toggle-label", weightRelaxationLabel);
    }
    setAttribute(elements["shift-layer-toggle"], "aria-pressed", shiftLayer);
    setText("shift-layer-state", shiftLayer ? "On" : "Off");
    const hint = currentState.shiftLayers?.matrix ? "Buttons only. Hold Shift for keys."
      : targetName ? `${currentState.carryModifier ? "Carry" : "Nudge"} · ${targetName}`
      : "Hover or focus to preview.";
    setText("matrix-hint", hint);
    setProperty(elements["matrix-hint"], "title", hint);
    setProperty(elements["matrix-hint"].dataset, "active", String(Boolean(currentState.shiftLayers?.matrix || targetName)));
    for (const { key, letter } of shiftedKeys) {
      setProperty(key, "textContent", shiftLayer ? `⇧${letter}` : letter);
    }
    setText("refine-backward-label", shiftLayer
      ? "Local Refine Backward"
      : "Refine Backward");
    setText("refine-forward-label", shiftLayer
      ? "Local Refine Forward"
      : "Refine Forward");
    setText("step-backward-label", shiftLayer
      ? "Previous Pin"
      : "Step Backward");
    setText("step-forward-label", shiftLayer
      ? "Next Pin"
      : "Step Forward");
    elements["refine-backward"].classList.toggle("shifted-action", shiftLayer);
    elements["refine-forward"].classList.toggle("shifted-action", shiftLayer);
    elements["step-backward"].classList.toggle("shifted-action", shiftLayer);
    elements["step-forward"].classList.toggle("shifted-action", shiftLayer);

    // An explicit operand survives a temporary loss of its Window or Pins.
    // Disable Retain while unavailable. Substitution would save a different passage.
    const sectionKind = elements["section-source"].value || "active-span";
    const pair = selectedPinExtent(guide(), currentState.selectedPinIds);
    // T and Shift+T never submit a draft or use a different source.
    setProperty(elements["section-shortcut"], "hidden",
      sectionKind !== "active-span" || Boolean(elements["section-label"].value.trim()));
    setProperty(elements["pin-shortcut"], "hidden", Boolean(elements["pin-label"].value.trim()));
    const sectionExtent = sectionKind === "panorama-span"
      ? frozenWindow
      : sectionKind === "selected-pins"
        ? pair
        : currentSpan;
    const sourceOptions = [...elements["section-source"].options];
    const panoramaOption = sourceOptions.find(option => option.value === "panorama-span");
    if (panoramaOption) setProperty(panoramaOption, "disabled", !frozenWindow);
    const selectedPinsOption = sourceOptions.find(option => option.value === "selected-pins");
    if (selectedPinsOption) setProperty(selectedPinsOption, "disabled", !pair);
    // Guide forms name the operand an immediate Retain would save. Keep
    // the accepted readout separate so a tick cannot masquerade as a commit.
    const pinPosition = !livePlayback ? "Current" : observation.showCursor ? "Cursor" : "Range Start";
    const previewSpan = livePlayback && sectionKind === "active-span";
    setProperty(elements["pin-current-position"], "hidden", livePlayback);
    setProperty(elements["pin-at-cursor"], "hidden", !livePlayback);
    setProperty(elements["section-window"], "hidden", previewSpan);
    setProperty(elements["section-at-cursor"], "hidden", !previewSpan);
    if (livePlayback) setText("pin-at-cursor", `${pinPosition} ${movingTime(actionCurrent)}`);
    if (previewSpan) setText("section-at-cursor", `Live Active Span ${spanTime || "—"}`);
    if (sectionKind === "panorama-span") {
      setText("section-window", frozenWindow
        ? `Panorama ${movingTime(frozenWindow.start)}–${movingTime(frozenWindow.end)}`
        : "No Panorama Window");
    } else if (sectionKind === "selected-pins") {
      setText("section-window", pair ? `Selected Pins ${formatRange(pair)}` : "No two selected Pins");
    } else {
      setText("section-window", presented.activeSpan ? `Active Span ${formatRange(presented.activeSpan)}` : "No Active Span");
    }

    const hideFocus = !focused;
    if (elements["focused-section"].hidden !== hideFocus) revealedSelection = null;
    setProperty(elements["focused-section"], "hidden", hideFocus);
    const focusTitle = focused
      ? focused.label?.trim() || (focusedSectionId() ? sectionLabel(focused) : "Active Span")
      : "";
    setText("focused-section-title", focusTitle || "—");
    setProperty(elements["focused-section-title"], "title", focusTitle);
    setText("focused-section-range", focused ? formatRange(focused) : "—");
    describeUnfocus(elements.unfocus);

    const interactionLocked = !loaded || ghostCandidateActive;
    for (const id of [
      "panorama-inner-offset", "panorama-outer-offset", "panorama-cycle-rate",
      "nudge-distance", "automatic-context", "context-duration", "textured-playback",
      "weight-relaxation-toggle",
      "section-source", "section-label", "pin-label",
      "chapter-source", "chapter-parse", "chapter-clear"
    ]) {
      if (elements[id]) setDisabled(id, interactionLocked);
    }
    // The fixed Shift rate is not what Shift uses while the rate follows
    // weight. Saying so by disabling it is more honest than leaving a live
    // control nothing reads; the stored choice is untouched underneath and
    // returns as soon as the box is cleared.
    if (elements["playback-rate"]) {
      setDisabled("playback-rate", interactionLocked
        || state().texturedPlaybackEnabled === true);
    }

    setDisabled("save-section", interactionLocked || !sectionExtent);
    const workingFocus = model().focus?.kind === "active-span";
    const workingAlreadyOwnsRange = workingFocus
      && currentSpan
      && sameAddress(activeRange.start, currentSpan.start)
      && sameAddress(activeRange.end, currentSpan.end);
    setText("focus-active-span", workingFocus
      ? "Refocus Active Span"
      : "Focus Active Span");
    setDisabled("focus-active-span", interactionLocked
      || sectionKind !== "active-span"
      || !currentSpan
      || workingAlreadyOwnsRange);
    setDisabled("unfocus", interactionLocked || !focused);
    setDisabled("refine-backward", interactionLocked || targets.backward === null);
    setDisabled("refine-forward", interactionLocked || targets.forward === null);
    setDisabled("reopen", interactionLocked || !actionModel?.reopen);
    const pendingUndo = livePlayback
      ? currentState.transport.label || "Playback"
      : currentState.nudgeGesture?.changed ? currentState.nudgeGesture.label : null;
    setDisabled("return-action", !loaded || !(pendingUndo || currentState.session.history.length));
    setDisabled("redo-action", !loaded || Boolean(pendingUndo) || !currentState.session.future.length);
    setDisabled("switch-end", interactionLocked || !currentSpan);
    setDisabled("step-backward", interactionLocked
      || (shiftLayer ? !previous : !actionModel?.stepBackward));
    setDisabled("step-forward", interactionLocked
      || (shiftLayer ? !next : !actionModel?.stepForward));
    setDisabled("release", interactionLocked || !(currentSpan || currentState.timelineSelection));
    // Plain Retain always has Current. Shifted Retain requires the positive
    // Active Span it preserves; label and availability follow Shift, not the
    // incidental existence of another structural extent.
    setDisabled("retain", interactionLocked
      || (shiftLayer && !positiveActiveSpan));
    setDisabled("focus-toggle", interactionLocked || !(
      focused
      || currentSpan
      || selectedSection
    ));
    setDisabled("shift-layer-toggle", interactionLocked);

    // Retain on a duplicate acquires the existing Pin on every route.
    setDisabled("pin-current", interactionLocked);
    setText("focus-toggle-label", focused ? "Unfocus" : "Focus");

    const atFullVideo = loaded
      && sameAddress(activeRange.start, 0)
      && sameAddress(activeRange.end, model().duration)
      && !focused;
    setDisabled("full-video-range", interactionLocked
      || focusOwnsBoundaries
      || atFullVideo);
    setDisabled("range-start-here", interactionLocked
      || focusOwnsBoundaries
      || !currentNeighborhood
      || sameAddress(actionCurrent, activeRange.start)
      || actionCurrent > activeRange.end - minRangeSeconds);
    setDisabled("range-end-here", interactionLocked
      || focusOwnsBoundaries
      || !currentNeighborhood
      || sameAddress(actionCurrent, activeRange.end)
      || actionCurrent < activeRange.start + minRangeSeconds);
    setDisabled("range-midpoint", interactionLocked
      || !currentNeighborhood
      || sameAddress(actionCurrent, projection.timelineMidpoint(activeRange.start, activeRange.end)));
    setDisabled("go-range-start", interactionLocked
      || sameAddress(actionCurrent, activeRange.start));
    setDisabled("go-range-end", interactionLocked
      || sameAddress(actionCurrent, activeRange.end));

    // The next Undo may first settle a gesture. Keep the actual stack depth
    // inspectable independently of the operation the button predicts.
    setProperty(elements["return-action"].dataset, "depth", String(currentState.session.history.length));
    setText("return-meta", pendingUndo
      || currentState.session.history.at(-1)?.label || "Nothing to undo");
    setText("redo-meta", !pendingUndo && currentState.session.future.length
      ? currentState.session.future.at(-1).label
      : "Nothing to redo");
    for (const id of ["return", "redo"]) {
      setProperty(elements[`${id}-action`], "title", elements[`${id}-meta`].textContent);
    }
    const destinationFrame = previewKind === "switchActiveEnd" && previewResult?.changed
      ? previewResult.session.model : currentSpan?.departureNeighborhood;
    const destinationNeighborhood = canonicalNeighborhoodDirections(destinationFrame?.neighborhood);
    const destinationExtent = destinationNeighborhood
      ? destinationNeighborhood.forward - destinationNeighborhood.backward
      : null;
    const scale = destinationExtent === null ? null : formatDuration(destinationExtent);
    const shortScale = scale?.length > 9 ? formatTime(destinationExtent) : scale;
    const switchTarget = currentSpan ? `to ${endTime(currentSpan.departure)}` : "No Active Span";
    setActionMeta(
      "switch-end", "switch-end-meta", "Switch End",
      scale ? `${switchTarget}\n${shortScale.length > 9 ? shortScale : shortScale + " scale"}` : switchTarget,
      scale ? `${switchTarget} · ${scale} ${destinationFrame.neighborhoodBasis === NEIGHBORHOOD_BASIS.RANGE ? "Range" : "movement"} scale` : switchTarget
    );

    for (const direction of ["backward", "forward"]) {
      const backward = direction === "backward";
      const target = targets[direction];
      const boundary = backward ? "Range start" : "Range end";
      const refineId = `refine-${direction}`;
      const label = elements[`${refineId}-label`].textContent;
      if (target === null) {
        const blocked = currentNeighborhood
          && refineBlockReason(currentNeighborhood, activeRange, direction, projection.metric);
        setActionMeta(refineId, `${direction}-meta`, label,
          !loaded ? "—" : blocked === "refinement-limit" ? "Refinement limit" : boundary);
      } else {
        const { departure, relation } = refineActiveSpanRelation(projectedModel, target, shiftLayer);
        const to = `to ${movingTime(target)}`;
        const from = endTime(departure);
        const consequence = relation === "retain"
          ? `keep the other end at ${from}`
          : `start a new Active Span at ${from}`;
        setActionMeta(refineId, `${direction}-meta`, label,
          `${to}\n${relation === "retain" ? "keep" : "from"} ${from}`, `${to} · ${consequence}`);
      }

      const stepId = `step-${direction}`;
      const stepLabel = elements[`${stepId}-label`].textContent;
      const pin = backward ? previous : next;
      const step = backward ? actionModel?.stepBackward : actionModel?.stepForward;
      // Step size is measured on the map. Here the second line says exactly
      // how much source time this particular movement crosses.
      const destination = shiftLayer ? pin?.t : step?.destination;
      const limited = !shiftLayer && actionModel?.stepBlocked[direction] === "step-limit";
      const stepMeta = !loaded ? "—" : limited ? `≤ ${formatDuration(EPSILON)}` : destination == null ? boundary
        : `to ${shiftLayer ? formatTime(destination) : movingTime(destination)}\n${shiftLayer
          ? pinLabel(pin) : formatDuration(Math.abs(destination - actionCurrent))}`;
      const stepDetail = limited ? STEP_LIMIT_MESSAGE
        : pin?.stopKind === "range-boundary" && targetName && !currentState.carryModifier
          ? `${stepMeta} · Nudge still targets ${targetName}` : stepMeta;
      setActionMeta(stepId, `${stepId}-meta`, stepLabel, stepMeta, stepDetail);
    }
    const rangeDuration = formatDuration(activeRange.end - activeRange.start);
    const reopenMeta = !loaded ? "—" : actionModel?.reopen ? `Full Range\n${rangeDuration}` : "Already open";
    setActionMeta("reopen", "reopen-meta", "Reopen", reopenMeta, reopenTargets
      ? `Refine Backward ${formatTime(reopenTargets.backward)} · Refine Forward ${formatTime(reopenTargets.forward)}`
      : reopenMeta);
    const releaseMeta = currentSpan ? "Active Span"
      : currentState.timelineSelection ? "Selection" : "No Active Span";
    setActionMeta("release", "release-meta", "Release", releaseMeta,
      currentSpan && currentState.timelineSelection ? "Active Span and Timeline Selection" : releaseMeta);

    const retainLabel = shiftLayer ? "Retain Section" : "Retain Pin";
    const retainMeta = shiftLayer
      ? positiveActiveSpan
        ? `${spanTime} → Section`
        : "No Active Span"
      : `${pinPosition} ${movingTime(actionCurrent)} → Pin`;
    setText("retain-label", retainLabel);
    const twoEnds = (extent, time = formatTime) => `${time(extent.start)}–\n${time(extent.end)}`;
    setActionMeta("retain", "retain-meta", retainLabel,
      !loaded ? "—" : shiftLayer
        ? positiveActiveSpan ? twoEnds(positiveActiveSpan, endTime) : "No Active Span"
        : `${movingTime(actionCurrent)}\n${pinPosition}`,
      retainMeta);
    const focusMeta = focused ? twoEnds(model().focus.returnRange)
      : selectedSection ? "Selected Section"
      : currentSpan ? "Active Span" : "No target";
    setActionMeta("focus-toggle", "focus-toggle-meta", focused ? "Unfocus" : "Focus",
      focusMeta, focused ? returnDetail()
        : selectedSection ? sectionScope(selectedSection)
        : currentSpan ? `Active Span ${spanTime}` : focusMeta);

    const predicting = loaded && !currentState.directFrame && !ghostCandidateActive;
    let consequence = "";
    if (predicting && carrying && previewResult?.changed && (dragAction
      || !["release", "reopen"].includes(armedPreviewAction))) {
      const sequence = armedPreviewAction?.startsWith("step") && !dragAction && continuing;
      const { carry } = carryRetainedThrough(previewResult,
        sequence?.originModel || projectedModel, sequence?.carrySelection || carrying, projection);
      if (carry) consequence = carryText(carry) + sharedEnds(carrying);
    }
    describeCarry(dragAction ? null : previewTarget, consequence);
    const action = predicting && armedPreviewAction && !dragAction && (!previewSide || consequence)
      ? previewTarget.title : "";
    actionDetail = consequence && action ? `${action} · ${consequence}` : action || consequence;
    readMapAction(projectedModel);
    if (!loaded || !currentNeighborhood) {
      for (const id of [
        "range-start-handle", "range-end-handle", "neighborhood-backward-bound",
        "neighborhood-forward-bound", "backward-target-marker", "forward-target-marker", "current-marker", "cursor-marker",
        "current-departure-marker"
      ]) setProperty(elements[id], "hidden", true);
      setProperty(elements["active-span-fill"], "hidden", true);
      setProperty(elements["panorama-window-fill"], "hidden", true);
      setProperty(elements["section-preview-fill"], "hidden", true);
      setProperty(elements["action-preview-fill"], "hidden", true);
      setProperty(elements["preview-current-marker"], "hidden", true);
      renderTimelinePins();
      drawTransport(observation, targets);
      return;
    }

    for (const id of [
      "neighborhood-backward-bound", "neighborhood-forward-bound", "current-marker"
    ]) setProperty(elements[id], "hidden", false);
    for (const id of ["range-start-handle", "range-end-handle"]) {
      setProperty(elements[id], "hidden", focusOwnsBoundaries);
      setDisabled(id, focusOwnsBoundaries);
    }
    setSegment(elements["range-fill"], activeRange.start, activeRange.end);
    setMarkerPosition(elements["range-start-handle"], activeRange.start);
    setMarkerPosition(elements["range-end-handle"], activeRange.end);

    // Dragging Current commits a Step. The marker follows the candidate
    // Address, the departure it extends or shortens from stays as a faint
    // marker, the previewed Interval and neighbourhood show the Step that
    // will land, and Session Current remains unchanged until release.
    const currentDrag = state().currentDrag;
    const dragging = Boolean(currentDrag?.moved);
    const held = currentState.guideDrag?.moved && currentState.guideDrag;
    elements.timeline.classList.toggle("is-grabbing", Boolean(held && !held.sectionId));
    elements.timeline.classList.toggle("is-resizing", Boolean(dragging || held?.sectionId));
    const candidate = dragging ? currentDrag.candidate : semanticCurrent;
    setProperty(elements["current-marker"].dataset, "acceptedAddress", String(acceptedCurrent));
    setProperty(elements["current-marker"].dataset, "ghostCandidate", ghostCandidateActive
      ? String(candidate)
      : "");
    setMarkerPosition(elements["current-marker"], candidate);
    elements["current-marker"].classList.toggle("is-dragging", dragging);
    elements["current-marker"].classList.toggle(
      "is-precision",
      dragging && currentDrag.precision === true
    );
    setAttribute(elements["current-marker"], "aria-valuenow", candidate);
    setAttribute(elements["current-marker"], "aria-valuetext",
      `${formatTime(candidate)}; ${
        ghostCandidateActive ? "Ghost Candidate" : `Current${dragging ? " candidate" : ""}`
      }`
    );
    // Current reads its own source Address on the map, where it is looked at.
    if (!currentMarkerTime.parentElement) {
      elements["current-marker"].appendChild(currentMarkerTime);
    }
    const markerTime = dragging ? formatClock(candidate) : formatTime(candidate);
    if (currentMarkerTime.textContent !== markerTime) currentMarkerTime.textContent = markerTime;
    // The departure marker has two owners now. A Current drag shows where the
    // gesture started; a Ghost gesture shows the Anchor -- the moment the reader
    // was at when they began looking back, which is the fixed end of the
    // relation and the thing they are measuring against. It is drawn solid,
    // because unlike the transient Ghost Position it is not moving.
    const ghostAnchor = state().ghostGesture?.anchor;
    const departureAddress = Number.isFinite(ghostAnchor)
      ? ghostAnchor
      : dragging ? currentDrag.originSource : null;
    setProperty(elements["current-departure-marker"], "hidden", departureAddress === null);
    if (departureAddress !== null) {
      setMarkerPosition(elements["current-departure-marker"], departureAddress);
      setProperty(elements["current-departure-marker"].dataset, "owner", Number.isFinite(ghostAnchor) ? "ghost" : "drag");
    }
    setProperty(elements["current-marker"].dataset, "ghostActive", Number.isFinite(ghostAnchor) ? "true" : "false");

    setAttribute(elements["range-start-handle"], "aria-valuemin", "0");
    setAttribute(elements["range-start-handle"], "aria-valuemax", Math.max(0, activeRange.end - minRangeSeconds));
    setAttribute(elements["range-start-handle"], "aria-valuenow", activeRange.start);
    setAttribute(elements["range-start-handle"], "aria-valuetext", `${formatTime(activeRange.start)}; Range begins`);
    setAttribute(elements["range-end-handle"], "aria-valuemin", Math.min(model().duration, activeRange.start + minRangeSeconds));
    setAttribute(elements["range-end-handle"], "aria-valuemax", model().duration);
    setAttribute(elements["range-end-handle"], "aria-valuenow", activeRange.end);
    setAttribute(elements["range-end-handle"], "aria-valuetext", `${formatTime(activeRange.end)}; Range ends`);

    const windowFill = elements["panorama-window-fill"];
    setProperty(windowFill, "hidden", !panoramaWindow);
    if (panoramaWindow) {
      setProperty(windowFill.dataset, "frozen", String(panoramaWindow.frozen));
      setSegment(windowFill, panoramaWindow.start, panoramaWindow.end);
    }
    renderActionPreview(reopenTargets ? null : previewResult, structuralPresentation, previewKind);
    renderTimelinePins();
    if (held) showRulerAddress(held.lastSource ?? held.originSource);
    else if (rulerX === null && !pointerTick.hidden) showRulerAddress(null);
    else if (rulerX === null) inspectCurrent();
    renderRetainedPreview();
    drawTransport(observation, targets);
    revealGuideSelection();
  }

  return {
    elements,
    formatTime,
    formatDuration,
    formatRange,
    setStatus,
    timeFromPointer,
    editTarget,
    ownerDetail,
    linkDescription,
    readMapAction,
    readRuler,
    render,
    renderGuide,
    revealGuideSelection,
    renderTransport,
    resizeTimeline() {
      measuredWidth = 0;
      renderTimelinePins();
    },
    closePinClusterMenu,
    openPinClusterMenu,
    focusTimelinePin,
    clusterAt,
    preview(target, leaving) {
      if ((leaving && leaving !== previewTarget) || previewTarget === target) return;
      const action = previewTarget?.dataset?.previewAction || target?.dataset?.previewAction;
      previewTarget = target;
      if (action) render();
      else {
        renderRetainedPreview();
        if (state().carryModifier) readMapAction();
      }
    },
    clearPreview() {
      if (!previewTarget) return;
      previewTarget = null;
      describeCarry(null);
      actionDetail = mapDetail = "";
      showOperatorPreview();
      if (reopenTargets) render();
      elements["action-preview-fill"].hidden = true;
      elements["preview-current-marker"].hidden = true;
      renderRetainedPreview();
    }
  };
}
