// Pure source-time <-> timeline-space projection.
//
// Source addresses remain the only stored coordinates. Each retained Section
// contributes a positive spatial multiplier over its source extent. Integrating
// the resulting piecewise-constant density yields one continuous, strictly
// increasing timeline coordinate. Overlapping Section scales compose by
// multiplication.
import { EPSILON, clamp, contains, stepTarget } from "./range-geometry.js";
import {
  DEFAULT_SECTION_WEIGHTING,
  normalizeSectionWeighting,
  sortedSections,
  orderedPins,
  sectionWeightIsUsed
} from "./guide.js";

/**
 * Average Timeline-Space allocation across a positive Source-Time extent.
 * This is derived from the effective projection; it is neither a stored
 * Section Weighting nor the pointwise Effective Weight.
 */
export function timelineAllocationFactor(projectedExtent, sourceExtent) {
  if (!Number.isFinite(projectedExtent) || !Number.isFinite(sourceExtent)) return null;
  if (!(sourceExtent > 0)) return null;
  const factor = projectedExtent / sourceExtent;
  return Number.isFinite(factor) && factor > 0 ? factor : null;
}

function activeWeight(section) {
  return normalizeSectionWeighting(section?.weighting, DEFAULT_SECTION_WEIGHTING);
}

// Use direct multiplication for ordinary overlaps. A large stack can
// exhaust the exponent range before later contributions cancel them.
// In that case sum the exponents for the whole interval before bounding it.
const MIN_NORMAL = Number.MIN_VALUE / Number.EPSILON;

function segmentWeight(contributors, maximum) {
  let weight = 1;
  for (const section of contributors) {
    weight *= activeWeight(section);
    if (!Number.isFinite(weight) || weight < MIN_NORMAL) {
      const power = contributors.reduce((sum, s) => sum + Math.log2(activeWeight(s)), 0);
      return clamp(2 ** power, MIN_NORMAL, maximum);
    }
  }
  return Math.min(weight, maximum);
}

function resolvedWeightRelaxation(guide, weightRelaxation) {
  if (weightRelaxation?.kind === "all") {
    return Object.freeze({ kind: "all" });
  }
  if (
    weightRelaxation?.kind === "section"
    && typeof weightRelaxation.sectionId === "string"
    && guide?.sections?.some(section => section.id === weightRelaxation.sectionId)
  ) {
    return Object.freeze({
      kind: "section",
      sectionId: weightRelaxation.sectionId
    });
  }
  return null;
}

function buildSegments(duration, guide, weightRelaxation = null) {
  // A Section deforms the map only while its Group is active. Nothing is
  // frozen: a Group with Use Weights off stops contributing to Effective Weight,
  // so toggling it is exact and instantaneous in both directions.
  const source = guide || { sections: [], pins: [], groups: [] };
  // A weight relaxation changes only the effective projection. Stored Weight
  // remains visible and untouched; every consumer receives this same compiled
  // set instead of independently deciding which Sections count.
  const bypass = resolvedWeightRelaxation(source, weightRelaxation);
  const sections = bypass?.kind === "all" ? [] : sortedSections(source).filter(section =>
    section.id !== bypass?.sectionId
    && sectionWeightIsUsed(source, section)
    && activeWeight(section) !== 1
  );
  const boundaries = [...new Set([
    0,
    duration,
    ...sections.flatMap(section => [
      clamp(section.start, 0, duration),
      clamp(section.end, 0, duration)
    ])
  ])].sort((first, second) => first - second);

  // Leave room for a full integral and its conversion to percentages.
  const maximumWeight = Number.MAX_VALUE / 128 / Math.max(1, duration);
  let timeline = 0;
  let next = 0;
  let contributors = [];
  const segments = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    // Distinct boundaries partition the source exactly. A 20 ms gap still
    // has an integral, even if it is too short for a navigation gesture.
    // Sections arrive in Start order. Visit only those crossing this
    // interval, keeping their canonical order for both product and identity.
    while (next < sections.length && sections[next].start < end) {
      contributors.push(sections[next++]);
    }
    contributors = contributors.filter(section => section.end > start);
    const weight = segmentWeight(contributors, maximumWeight);
    const timelineStart = timeline;
    timeline += (end - start) * weight;
    segments.push(Object.freeze({
      start,
      end,
      weight,
      timelineStart,
      timelineEnd: timeline,
      sectionIds: Object.freeze(contributors.map(section => section.id))
    }));
  }

  return {
    segments: Object.freeze(segments),
    timelineExtent: timeline,
    weightContributors: Object.freeze(sections),
    weightRelaxation: bypass
  };
}

// Both coordinates use the same half-open partition. The final segment
// owns the closing edge. Do not widen boundaries by the movement tolerance.
function segmentIndex(segments, value, endKey) {
  let low = 0;
  let high = segments.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (value < segments[middle][endKey]) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * Build one immutable spatial projection for a render or semantic transaction.
 */
export function createTimelineProjection({
  duration = 0,
  guide = null,
  view = null,
  weightRelaxation = null
} = {}) {
  const end = Math.max(0, Number(duration) || 0);
  const {
    segments,
    timelineExtent,
    weightContributors,
    weightRelaxation: effectiveWeightRelaxation
  } = buildSegments(end, guide, weightRelaxation);

  function sourceToTimeline(value) {
    const source = clamp(Number(value) || 0, 0, end);
    const segment = segments[segmentIndex(segments, source, "end")];
    if (!segment) return 0;
    return clamp(
      segment.timelineStart
        + (source - segment.start) * segment.weight,
      0,
      timelineExtent
    );
  }

  function timelineToSource(value) {
    const coordinate = clamp(
      Number(value) || 0,
      0,
      timelineExtent
    );
    if (coordinate === timelineExtent) return end;
    const segment = segments[segmentIndex(segments, coordinate, "timelineEnd")];
    if (!segment) return 0;
    return clamp(
      segment.start
        + (coordinate - segment.timelineStart) / segment.weight,
      0,
      end
    );
  }

  // The integral between two Addresses is independent of everything
  // before them. Subtracting large absolute coordinates can erase a whole
  // compressed passage. Integrate and invert from the occupied Address
  // instead, using exactly the same segments as the full map.
  function displacement(from, to) {
    if (from === to) return 0;
    if (to < from) return -displacement(to, from);
    if (from >= end) return 0;
    if (from <= 0) return sourceToTimeline(to);
    let distance = 0;
    for (let i = segmentIndex(segments, from, "end"); i < segments.length; i++) {
      const segment = segments[i];
      const edge = Math.min(to, segment.end);
      distance += (edge - from) * segment.weight;
      if (edge === to) break;
      from = edge;
    }
    return distance;
  }

  function sourceAtOffset(from, delta) {
    const origin = clamp(from, 0, end);
    if (!delta) return origin;
    if (origin === 0) return timelineToSource(delta);
    const sign = Math.sign(delta);
    let remaining = Math.abs(delta);
    let source = origin;
    let i = segmentIndex(segments, origin, "end");
    for (; i >= 0 && i < segments.length; i += sign) {
      const segment = segments[i];
      const edge = sign > 0 ? segment.end : segment.start;
      const width = Math.abs(edge - source) * segment.weight;
      if (remaining === width) return edge;
      if (remaining < width) {
        return clamp(source + sign * remaining / segment.weight, segment.start, segment.end);
      }
      remaining -= width;
      source = edge;
    }
    return sign > 0 ? end : 0;
  }

  function timelineDistance(first, second) {
    return Math.abs(displacement(first, second));
  }

  function timelineMidpoint(first, second) {
    return sourceAtOffset(first, displacement(first, second) / 2);
  }

  function stepSourceByTimeline(current, seconds, direction, range) {
    const amount = Number(seconds);
    if (!Number.isFinite(amount) || amount < 0) {
      throw new TypeError("Timeline Step requires a non-negative distance.");
    }
    if (direction !== "backward" && direction !== "forward") {
      throw new TypeError(`Unknown direction: ${direction}`);
    }
    return amount === 0
      ? clamp(current, range.start, range.end)
      : stepTarget(current, amount, direction, range, metric);
  }

  function segmentAtSource(value) {
    const source = clamp(Number(value) || 0, 0, end);
    return segments[segmentIndex(segments, source, "end")];
  }

  function effectiveWeightAtSource(value) {
    return segmentAtSource(value)?.weight ?? 1;
  }

  function projectExtent(extent) {
    if (!extent) return null;
    return {
      start: sourceToTimeline(extent.start),
      end: sourceToTimeline(extent.end)
    };
  }

  function orderedPinStops(range, sourceGuide = guide) {
    return orderedPins(sourceGuide || { pins: [] })
      .filter(pin => contains(range, pin.t))
      .map(pin => ({
        ...pin,
        sourcePin: pin,
        stopKind: "pin",
        timeline: sourceToTimeline(pin.t)
      }))
      .sort((first, second) =>
        first.timeline - second.timeline
        || first.t - second.t
        || first.createdAt - second.createdAt
        || first.id.localeCompare(second.id)
      );
  }

  const metric = Object.freeze({
    toCoordinate: sourceToTimeline,
    fromCoordinate: timelineToSource,
    displacement,
    sourceAtOffset,
    midpoint: timelineMidpoint
  });

  // The viewport is the source extent the map is drawn across. It is a
  // presentation extent and nothing else: it never touches sourceToTimeline,
  // timelineToSource, or any Step, Refine, or Reach arithmetic, so no operator
  // can observe it. Its only job is to answer "where across the drawn map does
  // this coordinate fall", which is what Focus needs in order to make the
  // focused extent occupy the whole timeline.
  const viewExtent = Object.freeze(
    Number.isFinite(view?.start) && Number.isFinite(view?.end)
      && view.end - view.start > EPSILON
      ? { start: clamp(view.start, 0, end), end: clamp(view.end, 0, end) }
      : { start: 0, end }
  );
  const viewStart = sourceToTimeline(viewExtent.start);
  const viewEnd = sourceToTimeline(viewExtent.end);
  const viewSpan = displacement(viewExtent.start, viewExtent.end);

  function sourceToFraction(source) {
    return viewSpan > 0 ? displacement(viewExtent.start, source) / viewSpan : 0;
  }

  function fractionToSource(fraction) {
    const part = clamp(Number(fraction) || 0, 0, 1);
    return part === 1 ? viewExtent.end
      : sourceAtOffset(viewExtent.start, part * viewSpan);
  }

  function coordinateToFraction(coordinate) {
    if (!(viewSpan > 0)) return 0;
    return (Number(coordinate) - viewStart) / viewSpan;
  }

  function fractionToCoordinate(fraction) {
    const part = clamp(Number(fraction) || 0, 0, 1);
    return part === 1 ? viewEnd : viewStart + part * viewSpan;
  }

  // A pixel-space length converted into timeline units. Widths and distances
  // scale by the drawn span, never by the whole map.
  function fractionToDistance(fraction) {
    return (Number(fraction) || 0) * viewSpan;
  }

  function withinView(source) {
    return source >= viewExtent.start && source <= viewExtent.end;
  }

  function overlapsView(extent) {
    return extent.end > viewExtent.start && extent.start < viewExtent.end;
  }

  return Object.freeze({
    duration: end,
    timelineExtent,
    viewExtent,
    viewStart,
    viewEnd,
    viewSpan,
    sourceToFraction,
    fractionToSource,
    coordinateToFraction,
    fractionToCoordinate,
    fractionToDistance,
    withinView,
    overlapsView,
    segments,
    weightContributors,
    weightRelaxation: effectiveWeightRelaxation,
    sourceToTimeline,
    timelineToSource,
    displacement,
    sourceAtOffset,
    timelineDistance,
    timelineMidpoint,
    stepSourceByTimeline,
    stepTarget: stepSourceByTimeline,
    effectiveWeightAtSource,
    segmentAtSource,
    projectExtent,
    orderedPinStops,
    metric
  });
}

// Focus is the operator that makes a relation become the world. Once a Section
// or Active Span is the world, the map must be drawn across it: the
// focused extent occupies the whole timeline. An ordinary Range is admissible
// territory inside a world that is still visible around it, so it does not
// take the viewport.
export function projectionForModel(model, options = {}) {
  return createTimelineProjection({
    duration: model?.duration,
    guide: model?.guide,
    view: model?.focus ? model.range : null,
    weightRelaxation: options.weightRelaxation ?? null
  });
}
