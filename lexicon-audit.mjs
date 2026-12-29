// Mechanical enforcement for the naming authority in LEXICON.md.
//
//   node lexicon-audit.mjs          report only
//   node lexicon-audit.mjs --strict fail on retired vocabulary or authority drift
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const STRICT = process.argv.includes("--strict");
const SCANNED_EXTENSIONS = new Set([".js", ".mjs", ".css", ".html", ".md"]);
const SKIP_DIRS = new Set([".git", "node_modules"]);
// These files necessarily quote retired vocabulary in order to reject it.
const EXEMPT_FILES = new Set([
  "LEXICON.md",
  "integration-check.mjs",
  "lexicon-audit.mjs",
  "project-audit.mjs"
]);

function term(pattern, replacement, options = {}) {
  return {
    pattern,
    replacement,
    flags: options.caseInsensitive ? "gi" : "g",
    category: options.category || "term"
  };
}

// Patterns are consequential project concepts, not generic English. Qualified
// mathematical/media uses of interval, resolution, density, frame, and extent
// remain legal.
export const RETIRED_TERMS = [
  // Current Neighborhood and Active Span correspondence.
  term("originResolutionBasis", "originNeighborhoodBasis", { category: "neighborhood" }),
  term("originResolution", "originNeighborhood", { category: "neighborhood" }),
  term("parentResolutionBasis", "parentNeighborhoodBasis", { category: "neighborhood" }),
  term("currentResolution", "currentNeighborhood", { category: "neighborhood" }),
  term("previewResolution", "previewNeighborhood", { category: "neighborhood" }),
  term("resolutionBasis|RESOLUTION_BASIS", "neighborhoodBasis / NEIGHBORHOOD_BASIS", { category: "neighborhood" }),
  term("timeline-key-resolution|resolution-label|resolution-marker|resolution-fill|resolution-(?:start|end)-marker", "Current Neighborhood identifiers", { category: "neighborhood" }),
  term("Resolution (?:Basis|Level|limit)", "Current Neighborhood qualifier", { caseInsensitive: true, category: "neighborhood" }),
  term("Working[- ]Interval|No Interval|working-section", "Active Span", { caseInsensitive: true, category: "active-span" }),
  term("workingSection|positiveWorkingInterval|releaseWorkingInterval", "Active Span identifiers", { category: "active-span" }),
  term("syncIntervalPinSelection", "syncActiveSpanPinSelection", { category: "active-span" }),
  term("FOCUS_KIND\\.WORKING", "FOCUS_KIND.ACTIVE_SPAN", { category: "active-span" }),
  term("activeSide", "activeEnd", { category: "active-span" }),

  // Operator and selection grammar.
  // Product labels are title-cased. Lowercase `tag` remains ordinary DOM and
  // parsing vocabulary and must not require an audit escape hatch.
  term("\\bTag(?: as Pin| as Section| Pin| Section)?\\b", "Retain / Retain Pin / Retain Section", { category: "operator" }),
  term("saveCurrentIntervalAsSection", "retainActiveSpanAsSection", { category: "operator" }),
  term("Switch Endpoint|switchEndpoint|switchCurrentEndpoint|switch-endpoint", "Switch End / switchActiveEnd", { caseInsensitive: true, category: "operator" }),
  term("guide-compose-toggle", "extend-span-toggle", { category: "operator" }),
  term("Guide(?:'s)?(?: one-shot)? [`*]*Extend[`*]*\\b(?! Span)", "Guide Extend Span", { category: "operator" }),
  term("Guide Focus|Acquired Timeline Operand", "Guide Selection / Timeline Selection", { caseInsensitive: true, category: "selection" }),
  term("selectedRetained", "timelineSelection", { category: "selection" }),

  // Guide, Weighting, and topography.
  term("\\bactive Groups?\\b|\\bGroup activity\\b|Group Active", "Groups with Use Weights", { caseInsensitive: true, category: "group" }),
  term("group\\.active|sectionIsActive", "group.weightsEnabled / sectionWeightIsUsed", { category: "group" }),
  term("visibleGroupId|visibleGroup|groupIsVisible", "shownGroupId / shownGroup / groupIsShown", { category: "group" }),
  term("\\bSection Weight\\b(?!ing)", "Section Weighting", { caseInsensitive: true, category: "weighting" }),
  term("SECTION_WEIGHT_VALUES\\b|DEFAULT_SECTION_WEIGHT\\b|normalizeSectionWeight\\b|setSectionWeight\\b", "Section Weighting identifiers", { category: "weighting" }),
  term("weightedSections|weightAtSource", "weightContributors / effectiveWeightAtSource", { category: "weighting" }),
  term("Deformation|deformationBypass|toggleDeformation", "Temporal Topography / Weight relaxation", { caseInsensitive: true, category: "topography" }),
  term("\\bStraighten(?:ed|ing)?\\b", "Relax / Restore Weights", { caseInsensitive: true, category: "topography" }),
  term("\\batmosphere\\b|sourceGridLines", "Weight Gradient / Source-Time Grid", { caseInsensitive: true, category: "topography" }),
  term("formatStretch\\b", "formatTimelineAllocationFactor", { category: "topography" }),

  // Panorama and Playback.
  term("Panoramic Phase (?:Field|Panorama)|Step Field|Field Frame|Field Breath|Breath Rate", "Panorama vocabulary", { caseInsensitive: true, category: "panorama" }),
  term("Hold both|Hold Panorama|Stretch both", "Freeze Panorama / Stretch Panorama", { category: "panorama" }),
  term("stepField|STEP_FIELD_PHASE|FIELD_SIDE_MODE|BREATH_PHASE|BREATH_RATE_STEPS|DEFAULT_FIELD_BREATH|breathRatePair|holdPanorama|resumePanorama|resumeCycle|step-pane", "Panorama identifiers", { category: "panorama" }),
  term("Dynamic Playback|Dynamic Weight Texture|Follow Section weight", "Textured Playback", { caseInsensitive: true, category: "playback" }),
  term("dynamicRatePolicy|desiredCenterRate|dynamic-weight-texture", "Textured Playback identifiers", { category: "playback" }),

  // Traversal and Ghost.
  term("Ghost Continuation|ghostContinuation|continuationPosition|ghostResumeCursor", "fresh newest-occurrence Ghost read", { caseInsensitive: true, category: "trace" }),
  term("latestTracePositionAtAddress|tracePositionIsValid", "beginGhostRead newest-occurrence selection", { category: "trace" }),
  term("User Time|Encounter Order|Trace Cursor|Observed Span", "Traversal Trace vocabulary", { category: "trace" }),
  term("createUserTime|userTime|UNIT_KIND\\.SPAN|appendContinuousTraversal|latestCursorAtAddress|cursorIsValid", "Traversal Trace identifiers", { category: "trace" }),
  term("GHOST_(?:INJECTION|RETURN)|ghost-(?:injection|return)|appendGhost(?:Injection|Return)|Ghost (?:Injection|Return|Current)", "ordinary Ghost settlement", { caseInsensitive: true, category: "trace" }),

  // Chapters, surfaces, and settings.
  term("parseCueList|cueName|cuesOnTimeline|\\bCues\\b", "Chapters", { category: "chapters" }),
  term("\\bParameters\\b", "State & Settings", { category: "surface" }),
  term("Step Reach", "Step Distance", { category: "surface" }),
  term("contextSeconds|nudgeSeconds", "current setting identifiers", { category: "settings" }),
  term("chapterdGeneration", "chapterGeneration", { category: "settings" }),
  term("Section Stretch Factor|Stretch Factor", "Section Weighting / Timeline Allocation Factor", { caseInsensitive: true, category: "topography" })
];

function walk(dir, output = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full, output);
    else if (SCANNED_EXTENSIONS.has(extname(entry)) && !EXEMPT_FILES.has(basename(full))) {
      output.push(full);
    }
  }
  return output;
}

const files = walk(ROOT);
const perTerm = new Map();
const perFile = new Map();
const consistencyFailures = [];
let total = 0;

for (const file of files) {
  // Backward-compatible persisted keys are legal only on a line carrying a
  // documented compatibility exception.
  const source = readFileSync(file, "utf8")
    .split("\n")
    .filter(line => !line.includes("lexicon-allow"))
    .join("\n");
  const relative = file.slice(ROOT.length);
  for (const entry of RETIRED_TERMS) {
    const matches = source.match(new RegExp(entry.pattern, entry.flags));
    if (!matches?.length) continue;
    total += matches.length;
    perTerm.set(entry.pattern, (perTerm.get(entry.pattern) || 0) + matches.length);
    perFile.set(relative, (perFile.get(relative) || 0) + matches.length);
  }
}

// The authority must not retire a term it simultaneously defines as canonical.
const lexicon = readFileSync(new URL("./LEXICON.md", import.meta.url), "utf8")
  .replace(/\r\n?/g, "\n");
const retiredBlock = lexicon.match(/## Retired terms[\s\S]*?```([\s\S]*?)```/)?.[1] || "";
const retiredItems = new Set(retiredBlock
  .split(/·|\n/)
  .map(value => value.trim().replace(/[.,;]+$/, ""))
  .filter(Boolean));
const canonicalHeadings = [...lexicon.matchAll(/^### (.+)$/gm)].map(match => match[1].trim());
for (const heading of canonicalHeadings) {
  if (retiredItems.has(heading)) {
    consistencyFailures.push(`LEXICON defines and retires the same canonical entry: ${heading}.`);
  }
}
for (const line of lexicon.match(/^.*\*\*Code stem\*\*.*$/gm) || []) {
  for (const match of line.matchAll(/`([^`]+)`/g)) {
    if (retiredItems.has(match[1])) {
      consistencyFailures.push(`LEXICON retires canonical code stem: ${match[1]}.`);
    }
  }
}
for (const required of ["Carry", "Endpoint Frame", "Retain Pin", "Retain Section", "Textured Playback"] ) {
  if (!canonicalHeadings.includes(required)) {
    consistencyFailures.push(`LEXICON lacks canonical entry: ${required}.`);
  }
  if (retiredItems.has(required)) {
    consistencyFailures.push(`LEXICON retired block contradicts canonical entry: ${required}.`);
  }
}
if (/^### Ghost Continuation$/m.test(lexicon)) {
  consistencyFailures.push("LEXICON still defines Ghost Continuation.");
}

// Cross-surface seams enforce the final meaning behind the names.
const app = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const view = readFileSync(new URL("./view.js", import.meta.url), "utf8");
const transport = readFileSync(new URL("./transport.js", import.meta.url), "utf8");
const guide = readFileSync(new URL("./guide.js", import.meta.url), "utf8");
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
if (!/options\.completeRipple === true[\s\S]*appendRippleProspects/.test(app)) {
  consistencyFailures.push("Ripple prospect publication is not completion-owned.");
}
const beginRipple = app.match(/function beginRippleObservation\([^)]*\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
if (!beginRipple || /appendRippleProspects/.test(beginRipple)) {
  consistencyFailures.push("Ripple acquisition must exist and publish no prospect.");
}
if (!/const showCursor = \(moving \|\| physicallyDisplaced\)/.test(view)) {
  consistencyFailures.push("Ordinary Cursor is not available for non-Current observation.");
}
if (/renderRippleProjection|data-traversal-prospect/.test(view + html)) {
  consistencyFailures.push("Ripple retains a separate Timeline presentation.");
}
if (!/TEXTURED:\s*"textured"[\s\S]*panoramaTriplet/.test(transport)) {
  consistencyFailures.push("Textured Playback and symmetric Panorama triplet are not one transport law.");
}
if (!/createGroup\(guide, "Group 1", \{ id: DEFAULT_GROUP_ID \}\)/.test(guide)) {
  consistencyFailures.push("New Guide default is not Group 1.");
}
if (!/"Show on Timeline"[\s\S]*"Use Weights"/.test(view)) {
  consistencyFailures.push("Guide does not expose Show on Timeline and Use Weights.");
}

const preferenceWriter = app.match(/function persistPreferences\(\)\s*\{[\s\S]*?\n\}/)?.[0] || "";
if (!preferenceWriter || /\bripple/i.test(preferenceWriter)) {
  consistencyFailures.push("Ripple entered preference persistence.");
}
if (/\bripple/i.test(guide)) {
  consistencyFailures.push("Ripple entered Guide persistence.");
}

const allowedCompatibilityReasons = [
  "v8 preference back-compat",
  "legacy preference back-compat",
  "v9 Guide back-compat",
  "legacy preference migration fixture",
  "legacy preference migration assertion"
];
for (const file of files) {
  const relative = file.slice(ROOT.length);
  readFileSync(file, "utf8").split("\n").forEach((line, index) => {
    if (!line.includes("lexicon-allow")) return;
    if (!allowedCompatibilityReasons.some(reason => line.includes(reason))) {
      consistencyFailures.push(`${relative}:${index + 1} has an undocumented lexicon exception.`);
    }
  });
}

if (existsSync(new URL("./HANDOFF.md", import.meta.url))) {
  consistencyFailures.push("HANDOFF.md is a retired delivery artifact.");
}

const byCount = (first, second) => second[1] - first[1];
console.log(`Lexicon audit — ${STRICT ? "STRICT" : "report only"}`);
console.log(`Scanned ${files.length} product-surface files.`);
console.log(`Retired-term occurrences remaining: ${total}`);
if (total) {
  console.log("By term:");
  for (const [pattern, count] of [...perTerm.entries()].sort(byCount)) {
    const entry = RETIRED_TERMS.find(candidate => candidate.pattern === pattern);
    console.log(`  ${String(count).padStart(4)}  ${pattern} → ${entry.replacement}`);
  }
  console.log("By file:");
  for (const [file, count] of [...perFile.entries()].sort(byCount)) {
    console.log(`  ${String(count).padStart(4)}  ${file}`);
  }
}
if (consistencyFailures.length) {
  console.log("Canonical-surface failures:");
  for (const failure of consistencyFailures) console.log(`  - ${failure}`);
}

if (STRICT && (total || consistencyFailures.length)) {
  console.error(`Lexicon audit FAILED: ${total} retired occurrences, ${consistencyFailures.length} authority failures.`);
  process.exit(1);
}
console.log(total || consistencyFailures.length
  ? "Lexicon audit reported findings."
  : "Lexicon audit clean.");
