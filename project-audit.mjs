import { existsSync, readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`./${path}`, import.meta.url), "utf8")
  .replace(/\r\n?/g, "\n");
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};
const has = (source, pattern, message) => {
  pattern.lastIndex = 0;
  check(pattern.test(source), message);
};
const lacks = (source, pattern, message) => {
  pattern.lastIndex = 0;
  check(!pattern.test(source), message);
};

const authorityNames = [
  "CLOCKWORK.md",
  "LEXICON.md",
  "PROJECT.md",
  "SPEC.md",
  "IMPLEMENTATION.md",
  "INTERFACE.md",
  "GLOSSARY.md",
  "VALIDATION.md",
  "DEVELOPMENT.md",
  "README.md"
];
const derivativeNames = authorityNames.filter(name => name !== "LEXICON.md");
const docs = Object.fromEntries(authorityNames.map(name => [name, read(name)]));
const pkg = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
const html = read("index.html");
const styles = read("styles.css");
const app = read("app.js");
const view = read("view.js");
const guide = read("guide.js");
const projection = read("timeline-projection.js");
const transport = read("transport.js");
const trace = read("traversal-trace.js");
const prospects = read("traversal-prospects.js");
const grammar = read("operator-grammar.js");
const workflow = read(".github/workflows/verify.yml");
const deployWorkflow = existsSync(new URL("./.github/workflows/deploy-pages.yml", import.meta.url))
  ? read(".github/workflows/deploy-pages.yml")
  : "";

// Release and repository boundary.
check(pkg.name === "video-cartography", "The package keeps its canonical name.");
check(docs["SPEC.md"].includes(`package release **${pkg.version}**`),
  "The canonical specification names the package version.");
check(lock.version === pkg.version && lock.packages?.[""]?.version === pkg.version,
  "package-lock root versions match package.json.");
check(pkg.private === true && pkg.type === "module",
  "The static private ES-module boundary remains explicit.");
check(pkg.scripts?.verify === "npm run check && npm run test:browser",
  "verify composes deterministic and Chromium gates.");
check(pkg.scripts?.audit === "node integration-check.mjs && node project-audit.mjs && node lexicon-audit.mjs --strict",
  "All three authority audits run in the deterministic gate.");
has(workflow, /npm ci[\s\S]*?npm run verify/,
  "Continuous verification installs the lockfile and runs the complete gate.");
if (deployWorkflow) has(deployWorkflow, /npm ci[\s\S]*?npm run verify/,
  "Pages verifies the locked release before deployment.");

for (const retired of [
  "HANDOFF.md", "PATCHSET.md", "TEST_REPORT.md", "source-field.js",
  "source-field-tests.mjs", "structure.js", "traversal.js"
]) {
  check(!existsSync(new URL(`./${retired}`, import.meta.url)),
    `Retired artifact remains: ${retired}.`);
}

// Authority is explicit and directional.
has(docs["CLOCKWORK.md"], /Governing relation[\s\S]*Source Time is authoritative/,
  "CLOCKWORK owns the project-wide relation.");
has(docs["LEXICON.md"], /normative naming authority/i,
  "LEXICON explicitly owns naming.");
has(docs["GLOSSARY.md"], /derived from[\s\S]*LEXICON\.md/i,
  "GLOSSARY declares itself a lexicon derivative.");
has(docs["README.md"], /CLOCKWORK\.md[\s\S]*LEXICON\.md[\s\S]*operator grammar/i,
  "README states the authority direction.");

// Exact matrix identity is shared by fixture, DOM, CSS, and every derivative.
const matrix = /Q[\s|`*_]+Refine Backward[\s\S]{0,140}?W[\s|`*_]+Reopen[\s\S]{0,140}?E[\s|`*_]+Refine Forward[\s\S]{0,200}?A[\s|`*_]+Step Backward[\s\S]{0,140}?S[\s|`*_]+Switch End[\s\S]{0,140}?D[\s|`*_]+Step Forward[\s\S]{0,200}?R[\s|`*_]+Release[\s\S]{0,140}?T[\s|`*_]+Retain[\s\S]{0,140}?F[\s|`*_]+Focus/;
has(grammar, /refine-backward[\s\S]*?reopen[\s\S]*?refine-forward[\s\S]*?step-backward[\s\S]*?switch-end[\s\S]*?step-forward[\s\S]*?release[\s\S]*?retain[\s\S]*?focus-toggle/,
  "The frozen grammar contains QWE / ASD / RTF in order.");
has(html, /id="refine-backward"[\s\S]*?id="reopen"[\s\S]*?id="refine-forward"[\s\S]*?id="step-backward"[\s\S]*?id="switch-end"[\s\S]*?id="step-forward"[\s\S]*?id="release"[\s\S]*?id="retain"[\s\S]*?id="focus-toggle"/,
  "The DOM contains the exact matrix order.");
has(styles, /\.navigation-deck\s*\{[\s\S]*?aspect-ratio:\s*1[\s\S]*?"refine-backward reopen refine-forward"[\s\S]*?"step-backward switch-end step-forward"[\s\S]*?"release retain focus"/,
  "The square CSS grid contains the exact matrix geometry.");
for (const name of [
  "PROJECT.md", "SPEC.md", "IMPLEMENTATION.md", "INTERFACE.md",
  "VALIDATION.md", "README.md"
]) {
  has(docs[name], matrix, `${name} states QWE / ASD / RTF with T Retain.`);
}

// Canonical documents must converge on consequential distinctions.
const behaviorDocs = [
  "CLOCKWORK.md", "PROJECT.md", "SPEC.md", "IMPLEMENTATION.md",
  "INTERFACE.md", "GLOSSARY.md", "VALIDATION.md", "README.md"
];
for (const name of behaviorDocs) {
  const source = docs[name];
  has(source, /Textured Playback/, `${name} names Textured Playback.`);
  has(source, /Effective Weight/, `${name} distinguishes Effective Weight.`);
  has(source, /Panorama[\s\S]{0,500}triplet|triplet[\s\S]{0,500}Panorama/i,
    `${name} binds Textured Panorama to a complete rate triplet.`);
  has(source, /Ghost[\s\S]{0,900}(?:ordinary|records|appends)[\s\S]{0,300}(?:movement|traversal)/i,
    `${name} states ordinary historical Ghost settlement.`);
  has(source, /Ripple[\s\S]{0,1000}(?:successful|completed|completion)[\s\S]{0,400}(?:publish|prospect|future)/i,
    `${name} states completion-owned Ripple publication.`);
  has(source, /Cursor/, `${name} names ordinary Cursor for observation.`);
  has(source, /Show on Timeline[\s\S]{0,500}Use Weights|Use Weights[\s\S]{0,500}Show on Timeline/,
    `${name} separates Group presentation and participation.`);
  has(source, /Section Weighting/, `${name} preserves the stored Weighting term.`);
  has(source, /Freeze[\s\S]{0,500}Stretch|Stretch[\s\S]{0,500}Freeze/,
    `${name} keeps the Panorama Freeze/Stretch pair.`);
}

const staleDerivativeTerms = [
  [/\bTag(?: as Pin| as Section)?\b/, "retired Retain alias"],
  [/\bDynamic Playback\b/i, "retired playback label"],
  [/Panoramic Phase Panorama/i, "retired Panorama label"],
  [/\bsourceGridLines\b/, "implementation identifier in product prose"],
  [/\bactive Groups?\b|\bGroup activity\b/i, "retired Group ontology"],
  [/Ghost Continuation|continuation cursor/i, "cross-gesture Ghost state"],
  [/Ripple draws nothing|Ripple leaves Timeline/i, "obsolete Ripple invisibility law"],
  [/\bSection Weight\b(?!ing)/i, "stored Weighting collapsed into Weight"],
  [/Guide (?:`|\*\*)?Extend(?:`|\*\*)?(?! Span)/i, "naked Guide Extend label"]
];
for (const name of derivativeNames) {
  for (const [pattern, description] of staleDerivativeTerms) {
    lacks(docs[name], pattern, `${name} contains ${description}.`);
  }
}

// Runtime law: one Effective Projection and one transient relaxation.
has(projection, /export function createTimelineProjection/,
  "timeline-projection.js owns Effective Projection construction.");
has(projection, /weightContributors[\s\S]*effectiveWeightAtSource[\s\S]*sourceToTimeline[\s\S]*timelineToSource/,
  "The projection publishes contributors, Weight, and both transforms.");
has(app, /function timelineProjection\(\)[\s\S]*?weightRelaxation:\s*validWeightRelaxation\(\)/,
  "The composition root resolves Weight relaxation into projection construction.");
const topography = view.match(/function renderTemporalTopography\([\s\S]*?\n {2}\}/)?.[0] ?? "";
has(topography, /projection\.segments[\s\S]*?weight-gradient/,
  "Weight Gradient reads the exact segments of the Effective Projection.");
has(topography, /source-time-grid[\s\S]*?projection\.viewExtent[\s\S]*?projection\.sourceToFraction\(source\)/,
  "Source-Time Grid places its samples through the visible projection.");
lacks(app, /deformationBypass|toggleNormalize|state\.normalize\b/,
  "No parallel product-facing normalization state remains.");
has(html, /id="weight-relaxation-toggle"[\s\S]*?Relax Weights/,
  "Relax/Restore is one auxiliary Operators control.");

// Playback authority and Textured compatibility.
has(transport, /TEXTURED:\s*"textured"/,
  "Textured Playback has one rate-policy identity.");
has(transport, /shiftPlayback === true && !textured[\s\S]*?CENTER_ONLY[\s\S]*?textured[\s\S]*?texturedRatePolicy/,
  "Fixed Shift is Center-only while Textured is distinct.");
has(transport, /supportsPanoramaRate\(confirmedRate, offeredRates\)/,
  "Textured Panorama eligibility uses the confirmed symmetric triplet.");
has(transport, /actualRate/, "Transport stores confirmed actual-rate authority.");

// Ghost and Ripple share existing owners and close their lifecycle exactly.
lacks(app + trace, /ghostContinuation|continuationPosition|latestTracePositionAtAddress|tracePositionIsValid/,
  "No historical Ghost continuation machinery remains.");
has(trace, /function beginGhostRead[\s\S]*passagePositions\(unit, bounds[\s\S]*push\(run, identity\)[\s\S]*futureEntries[\s\S]*push\(\{ address \}, \{[\s\S]*streamKind: "future"[\s\S]*const positions = Object\.freeze/,
  "One frozen Ghost read combines past and future positions.");
has(app, /function settleGhostGesture\([\s\S]*?recordTraversal\(gesture\.originModel, \{ cause: "ghost-traverse" \}\)/,
  "Historical Ghost settlement records ordinary chronology.");
has(app, /function settleGhostGesture\([\s\S]*?goTo\(state\.session, prospect\?\.address[\s\S]*?consumeTraversalProspect/,
  "Future Ghost settlement uses Go before exact prospect consumption.");
has(prospects, /appendRippleProspects[\s\S]*availableTraversalProspects[\s\S]*consumeTraversalProspect/,
  "Prospects have one append/availability/consumption owner.");
const beginRipple = app.match(/function beginRippleObservation\([^)]*\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
lacks(beginRipple, /appendRippleProspects/,
  "Ripple acquisition cannot publish futures.");
has(app, /rippleObservation\?\.generation === loadGeneration[\s\S]*?rippleOwnsContext\(active\)[\s\S]*?ripple && options\.completeRipple === true[\s\S]*?appendRippleProspects/,
  "Only successful current-generation Context completion publishes Ripple futures.");
lacks(html + styles + view, /ripple-address-marker|ripple-context-window-fill|traversal-prospect-marker|renderRippleProjection/,
  "Ripple introduces no dedicated Timeline object.");
has(view, /const showCursor = \(moving \|\| physicallyDisplaced\)[\s\S]*?cursor-marker/,
  "Ordinary Cursor remains available during shared Context observation.");

// Guide vocabulary and backward-compatible default behavior.
has(guide, /createGroup\(guide, "Group 1", \{ id: DEFAULT_GROUP_ID \}\)/,
  "New Guides begin with Group 1.");
has(guide, /defaultSource\.label \|\| "Map"/,
  "Older persisted Map labels remain readable without changing new defaults.");
has(view, /"Show on Timeline"[\s\S]*?"Use Weights"/,
  "Guide exposes the two independent Group relations.");
has(view, /weightLabel\.textContent = "Weighting"/,
  "Section editing names the stored attribute Weighting.");
has(html, /Structure and Chapters[\s\S]*?id="extend-span-toggle"[\s\S]*?>Extend Span</,
  "Guide heading and Extend Span control match final grammar.");

// Source transition and recovery remain explicit.
has(app, /function createLoadRequest\([\s\S]*?generation:[\s\S]*?videoId:/,
  "Source loading is generation-owned.");
has(app, /function transitionSourceBoundary\([\s\S]*?resetSourceScopedState/,
  "Source replacement crosses one explicit boundary.");
has(app, /quarantine|recovery/i,
  "Application retains explicit Guide recovery handling.");

// Required separating proofs are wired, not merely present on disk.
const scriptCorpus = Object.values(pkg.scripts || {}).join(" ");
for (const suite of [
  "operator-grammar-tests.mjs", "traversal-trace-tests.mjs",
  "traversal-prospects-tests.mjs", "ripple-random-tests.mjs",
  "ghost-tests.mjs", "transport-tests.mjs", "group-tests.mjs",
  "route-correspondence-tests.mjs", "cross-interaction-stress.mjs",
  "source-boundary-smoke.mjs", "guide-recovery-smoke.mjs",
  "ripple-smoke.mjs", "ripple-render-smoke.mjs", "browser-smoke.mjs",
  "guide-transfer-smoke.mjs", "map-reading-smoke.mjs"
]) {
  check(existsSync(new URL(`./${suite}`, import.meta.url)), `${suite} exists.`);
  check(scriptCorpus.includes(suite), `${suite} is wired into a package gate.`);
}
has(read("cross-interaction-stress.mjs"), /Ripple[\s\S]*(?:Step|Refine|Go|Nudge|Playback|Focus|Retain|source)/,
  "Ordinary interaction stress includes Ripple takeover ownership.");

if (failures.length) {
  console.error(`Project audit failed (${failures.length}):`);
  failures.forEach((failure, index) => console.error(`${index + 1}. ${failure}`));
  process.exitCode = 1;
} else {
  console.log("Project audit passed: authority, runtime ownership, product grammar, locked release, and final separating proofs agree.");
}
