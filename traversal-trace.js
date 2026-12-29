// Traversal Trace: the order in which a reader actually encountered source Addresses.
//
// This is the fourth temporal order in the project and the only one that was
// missing. Source time is the video's own order. Timeline Space is the weighted
// projection through which source time is crossed. Semantic history is the
// sequence of committed states that Undo walks. None of them records the one
// thing a reader actually remembers: that they were somewhere before they were
// here.
//
// Undo answers "what was the world before this transaction?" and to answer it
// it must restore that world. Traversal Trace answers "where was I before this
// moment?", which is a different question and must not disturb anything: the
// Pins, Sections, Weights and Focus established since then are exactly what
// makes returning worth doing.
//
// The ledger is append-only for ordinary reader movement. Ghost merely changes
// the cursor within one frozen view of that ledger; it does not manufacture a
// second kind of occurrence. Ripple may append transient future Addresses to
// that view, and settling one through canonical Go records the resulting
// ordinary movement in the ledger.
//
// This module is a pure ledger. It reads no DOM, issues no media command, holds
// no Session, knows nothing of Guide topology, and never persists itself.
import { EPSILON, clamp, contains } from "./range-geometry.js";

export const TRAVERSAL_KIND = Object.freeze({
  ATOMIC: "atomic",
  SEQUENCE: "sequence",
  CONTINUOUS: "continuous"
});

export const UNIT_KIND = Object.freeze({
  // Two Addresses the reader occupied, with nothing observed between them.
  JUMP: "jump",
  // Source time that was continuously watched, so any Address inside it was
  // genuinely seen and may be recalled.
  PASSAGE: "passage"
});

const near = (first, second) => Math.abs(first - second) <= EPSILON;

export function createTraversalTrace(initialAddress = 0) {
  const address = Number.isFinite(Number(initialAddress)) ? Number(initialAddress) : 0;
  return Object.freeze({
    nextRecordId: 1,
    records: Object.freeze([]),
    latestOccurrence: Object.freeze({
      address,
      recordId: null,
      unitIndex: null
    })
  });
}

function positiveUnit(unit) {
  return Number.isFinite(unit?.from)
    && Number.isFinite(unit?.to)
    && !near(unit.from, unit.to);
}

function appendTraceEntry(traversalTrace, { cause, kind, units, createdAt, provenance }) {
  const clean = (Array.isArray(units) ? units : []).filter(positiveUnit).map(unit =>
    Object.freeze({ kind: unit.kind, from: Number(unit.from), to: Number(unit.to) })
  );
  // A movement that moved nothing is not an occurrence. Recording it would put
  // a position in the stream the reader never distinguished from the one before.
  if (!clean.length) return { traversalTrace, record: null, changed: false };
  const record = Object.freeze({
    id: traversalTrace.nextRecordId,
    cause: String(cause || "unknown"),
    kind,
    units: Object.freeze(clean),
    createdAt: Number.isFinite(Number(createdAt)) ? Number(createdAt) : 0,
    ...(provenance ? { provenance: Object.freeze(provenance) } : {})
  });
  const last = clean.at(-1);
  return {
    changed: true,
    record,
    traversalTrace: Object.freeze({
      nextRecordId: traversalTrace.nextRecordId + 1,
      records: Object.freeze([...traversalTrace.records, record]),
      latestOccurrence: Object.freeze({
        address: last.to,
        recordId: record.id,
        unitIndex: clean.length - 1
      })
    })
  };
}

export function appendAtomicTraversal(traversalTrace, { from, to, cause, createdAt } = {}) {
  return appendTraceEntry(traversalTrace, {
    cause,
    kind: TRAVERSAL_KIND.ATOMIC,
    createdAt,
    units: [{ kind: UNIT_KIND.JUMP, from, to }]
  });
}

// A held or rapidly repeated gesture is one semantic decision but many
// encounters. The ledger keeps every one of them in order, including reversals:
// collapsing a Step sequence to its extremes would erase the fact that the
// reader went out and came back, which is exactly the shape they remember.
export function appendSequenceTraversal(traversalTrace, { points, cause, createdAt } = {}) {
  const ordered = (Array.isArray(points) ? points : [])
    .map(Number)
    .filter(Number.isFinite);
  const units = [];
  for (let index = 1; index < ordered.length; index += 1) {
    units.push({ kind: UNIT_KIND.JUMP, from: ordered[index - 1], to: ordered[index] });
  }
  return appendTraceEntry(traversalTrace, {
    cause,
    kind: TRAVERSAL_KIND.SEQUENCE,
    createdAt,
    units
  });
}

export function appendObservedPassages(traversalTrace, { spans, cause, createdAt } = {}) {
  const units = (Array.isArray(spans) ? spans : []).map(span => ({
    kind: span?.kind === UNIT_KIND.JUMP ? UNIT_KIND.JUMP : UNIT_KIND.PASSAGE,
    from: Number(span?.from),
    to: Number(span?.to)
  }));
  return appendTraceEntry(traversalTrace, {
    cause,
    kind: TRAVERSAL_KIND.CONTINUOUS,
    createdAt,
    units
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

// Step makes a regular grid in Timeline Space. Inside any one segment its
// inverse is also regular in source time. Keep that run as first, stride and
// count so the first wheel turn costs one pass over the terrain even for a
// long watch at the smallest Step. Only the two watched boundaries are exact
// extra stops. Crossing a Weight boundary never restarts the grid.
function* passagePositions(unit, range, projection, stepDistance) {
  const low = Math.max(Math.min(unit.from, unit.to), range.start);
  const high = Math.min(Math.max(unit.from, unit.to), range.end);
  if (high - low <= EPSILON) return;
  const forward = unit.to > unit.from;
  const sign = forward ? 1 : -1;
  const first = forward ? low : high;
  const last = forward ? high : low;
  yield { address: first };

  const reach = Number(forward ? stepDistance?.forward : stepDistance?.backward);
  if (reach > 0 && projection?.segments?.length) {
    const length = projection.timelineDistance(first, last);
    // An exact multiple can round to either side of an integer after a
    // projection round trip. Snap only floating-point error, in grid units.
    const roundoff = 8 * Number.EPSILON * Math.max(1, length / reach);
    const gridIndex = distance => {
      const value = distance / reach;
      const nearest = Math.round(value);
      return Math.abs(value - nearest) <= roundoff ? nearest : value;
    };
    const limit = Math.ceil(gridIndex(projection.timelineDistance(first, last - sign * EPSILON))) - 1;
    const segments = projection.segments;
    let start = Math.floor(gridIndex(projection.timelineDistance(first, first + sign * EPSILON))) + 1;
    let distance = 0;
    for (let i = 0; i < segments.length && start <= limit; i++) {
      const segment = segments[forward ? i : segments.length - i - 1];
      if (segment.end <= low || segment.start >= high) continue;
      // Carry the distance already crossed. Restarting the integral at
      // first for each boundary makes one wheel turn quadratic in Sections.
      const left = Math.max(low, segment.start);
      const right = Math.min(high, segment.end);
      const before = distance;
      distance += (right - left) * segment.weight;
      const end = Math.min(limit, Math.floor(gridIndex(distance)));
      if (start > end) continue;

      // Retain the global grid phase. The first distinguishable grid point
      // after a run may lie across one or more changes of Weight.
      const skip = Math.floor(EPSILON * segment.weight / reach) + 1;
      const count = 1 + Math.floor((end - start) / skip);
      const entry = forward ? left : right;
      const address = clamp(entry + sign * (start * reach - before) / segment.weight, left, right);
      const stride = sign * skip * reach / segment.weight;
      yield { address, stride, count };
      const previous = address + (count - 1) * stride;
      const gap = projection.timelineDistance(previous, previous + sign * EPSILON);
      start += (count - 1) * skip + Math.floor(gridIndex(gap)) + 1;
    }
  }
  yield { address: last };
}

// Jump endpoints, runs and Ripple prospects share one encounter order.
// Nothing inside a frozen read refers back to mutable Guide or player state.
export function beginGhostRead(traversalTrace, {
  current,
  frozenStreamEnd,
  futureEntries = [],
  range,
  projection,
  stepDistance
} = {}) {
  const limit = Number.isFinite(frozenStreamEnd)
    ? clamp(Math.trunc(frozenStreamEnd), 0, traversalTrace.records.length)
    : traversalTrace.records.length;
  const bounds = {
    start: Number.isFinite(range?.start) ? range.start : Number.NEGATIVE_INFINITY,
    end: Number.isFinite(range?.end) ? range.end : Number.POSITIVE_INFINITY
  };
  const runs = [];
  let length = 0;
  let previous = null;
  let index = -1;
  function push({ address, stride = 0, count = 1 }, identity) {
    // Only adjacent duplicate visits merge. A later return must survive.
    if (previous !== null && near(previous, address)) {
      if (count === 1) return;
      address += stride;
      count -= 1;
    }
    // The newest historical match is the pivot, even when it falls inside
    // a passage. A future at Current can never take its place.
    if (identity.streamKind === "trace") {
      const offset = stride === 0 ? 0 : clamp(
        Math.floor((current - address + Math.sign(stride) * EPSILON) / stride),
        0, count - 1
      );
      if (near(address + offset * stride, current)) index = length + offset;
    }
    runs.push({ start: length, address, stride, identity });
    previous = address + (count - 1) * stride;
    length += count;
  }

  for (let i = 0; i < limit; i += 1) {
    const record = traversalTrace.records[i];
    record.units.forEach((unit, unitIndex) => {
      const identity = { recordId: record.id, unitIndex, streamKind: "trace" };
      if (unit.kind === UNIT_KIND.PASSAGE) {
        for (const run of passagePositions(unit, bounds, projection, stepDistance)) {
          push(run, identity);
        }
        return;
      }
      for (const address of [unit.from, unit.to]) {
        if (contains(bounds, address)) push({ address }, identity);
      }
    });
  }
  // A placement with no recorded match is still the Anchor. Keep it
  // between the historical tail and any Ripple prospects, even when
  // crossing it in reverse. It never becomes a new Trace record.
  if (index < 0 && contains(bounds, current)) {
    push({ address: current }, { recordId: null, unitIndex: null, streamKind: "trace" });
  }
  const historyLength = length;
  for (const entry of Array.isArray(futureEntries) ? futureEntries : []) {
    const address = Number(entry?.address);
    if (!contains(bounds, address)) continue;
    push({ address }, {
      recordId: null, unitIndex: null, streamKind: "future",
      prospect: Object.freeze({ ...entry })
    });
  }

  function at(position) {
    if (!Number.isInteger(position) || position < 0 || position >= length) return undefined;
    let low = 0;
    let high = runs.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (runs[middle].start <= position) low = middle;
      else high = middle - 1;
    }
    const run = runs[low];
    return Object.freeze({
      ...run.identity,
      address: run.address + (position - run.start) * run.stride
    });
  }
  const positions = Object.freeze({
    length,
    at,
    *[Symbol.iterator]() {
      for (let i = 0; i < length; i += 1) yield at(i);
    }
  });
  // A gap in the middle is not an explanation for either end. Report
  // a clipped edge only when the Trace actually continues that way.
  const blocked = Object.freeze({
    backward: limit > 0 && !contains(bounds, traversalTrace.records[0].units[0].from),
    forward: limit > 0 && historyLength === length
      && !contains(bounds, traversalTrace.records[limit - 1].units.at(-1).to)
  });
  return Object.freeze({ positions, blocked, index, origin: Number.isFinite(current) ? current : 0 });
}

// One wheel quantum. Backward and forward name a direction in *user* time; the
// source Address may move either way, because the reader's path did.
// The frozen read owns the route even if the live Trace changes meanwhile.
export function moveGhostRead(_traversalTrace, ghostRead, direction) {
  if (!ghostRead?.positions?.length) {
    return { changed: false, reason: "no-traversal-trace", read: ghostRead };
  }
  const step = direction === "backward" ? -1 : 1;
  const next = ghostRead.index + step;
  if (next < 0 || next >= ghostRead.positions.length) {
    return {
      changed: false,
      reason: ghostRead.blocked[direction] ? "range-blocked" : "stream-end",
      read: ghostRead
    };
  }
  const position = ghostRead.positions.at(next);
  return {
    changed: true,
    address: position.address,
    cursor: position,
    read: Object.freeze({ ...ghostRead, index: next })
  };
}
