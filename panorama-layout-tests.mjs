import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PANORAMA_STATE,
  chooseNearestRate,
  derivePanorama,
  resolvePanoramaPhase,
  deriveObservedPanorama
} from "./panorama-geometry.js";
import { createSession, saveExtentAsSection } from "./session.js";

const targets = derivePanorama(50, { backward: 10, forward: 10, linked: true }, { start: 0, end: 100 });
const unfolding = deriveObservedPanorama({
  targets,
  phase: PANORAMA_STATE.UNFOLDING,
  centerAddress: 54,
  tailAddress: 52,
  leadAddress: 58,
  tailFrozen: false,
  leadFrozen: false
});
assert.deepEqual(unfolding.span, {
  start: 52,
  end: 58,
  duration: 6,
  available: true,
  frozen: false
});

const frozen = deriveObservedPanorama({
  targets: derivePanorama(60, { backward: 10, forward: 10, linked: true }, { start: 0, end: 100 }),
  phase: PANORAMA_STATE.FROZEN,
  centerAddress: 60,
  tailAddress: 50,
  leadAddress: 70,
  tailFrozen: true,
  leadFrozen: true
});
assert.equal(frozen.span.frozen, true);
assert.deepEqual({ start: frozen.span.start, end: frozen.span.end }, { start: 50, end: 70 });

assert.equal(chooseNearestRate([0.25, 0.5, 1, 1.5, 2], 0.6), 0.5);
assert.equal(chooseNearestRate([0.25, 0.5, 1, 1.5, 2], 1.8), 2);
assert.equal(chooseNearestRate([1], 0.5), 1);

assert.equal(resolvePanoramaPhase({
  enabled: true,
  suspended: false,
  sides: [
    { visible: true, available: true, frozen: true, offset: 0 },
    { visible: true, available: true, frozen: true, offset: 0 }
  ]
}), PANORAMA_STATE.COINCIDENT, "Frozen zero-offset sides remain physically coincident.");
assert.equal(resolvePanoramaPhase({
  enabled: true,
  suspended: false,
  sides: [
    { visible: true, available: true, frozen: true, offset: 10 },
    { visible: true, available: true, frozen: true, offset: 10 }
  ]
}), PANORAMA_STATE.FROZEN);

let session = createSession({ duration: 100, current: 50 });
const retained = saveExtentAsSection(session, { start: 40, end: 60 }, "Panorama reading", "panorama-span");
assert.equal(retained.changed, true);
session = retained.session;
assert.equal(session.model.activeSpan, null, "Retaining a Panorama span must not manufacture a movement Active Span.");
assert.equal(session.model.guide.sections.length, 1);
assert.equal(session.model.guide.pins.length, 2);
assert.equal(session.model.guide.sections[0].provenance, "panorama-span");

const html = readFileSync("index.html", "utf8");
const app = readFileSync("app.js", "utf8");
const panoramaSource = readFileSync("panorama.js", "utf8");
const css = readFileSync("panorama-layout.css", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

for (const retired of ["continue", "context-action", "skim", "speed-select", "panorama-span-loop", "panorama-span-retain", "loop"]) {
  assert.doesNotMatch(html, new RegExp(`id=["']${retired}["']`), `Retired playback control remains: ${retired}`);
}
for (const id of [
  "panorama-transport-state", "panorama-both-toggle", "panorama-window-fill",
  "panorama-inner-offset", "panorama-outer-offset", "panorama-cycle-rate",
  "section-retain-form", "section-source", "pin-retain-form", "pin-current",
  "release", "retain", "focus-toggle", "shift-layer-toggle",
  "step-distance", "step-mode-fixed", "step-mode-adaptive"
]) assert.match(html, new RegExp(`id=["']${id}["']`), `Missing Panorama/Guide control: ${id}`);

assert.match(app, /function applyPlayerEffect\(result[\s\S]*result\?\.activeSpan[\s\S]*startContext\(destination\)/,
  "Committed traversal must invoke automatic Context when enabled.");
assert.match(
  app,
  /const sideStep = role => event => \{[\s\S]*panorama\?\.getStepSelection[\s\S]*carryRetained: event\?\.altKey === true \|\| state\.carryModifier/
);
assert.match(app, /bindStepPress\(control[\s\S]*tap:\s*activateStep/);
assert.match(
  app,
  /function rangeLoops\(\)[\s\S]*isProperRange\(activeRange\(\), model\(\)\.duration\)/,
  "Every proper Range must be the stable playback loop operand."
);
assert.match(app, /function wrapPlaybackRange\([\s\S]*rebasePlaybackTransport\(transport,\s*range\.start\)[\s\S]*placePlayer\(range\.start\)[\s\S]*resumeAt[\s\S]*player\.play\(\)/,
  "Range wrap must rebase the Panorama without a Session transaction.");
assert.doesNotMatch(app, /createLoopTransport|TRANSPORT_KIND\.LOOP|data-loop-section/);
assert.doesNotMatch(
  app,
  /transportMaterializedExtents|expandedExtents/,
  "Playback and Context must not mutate timeline weighting."
);
assert.match(app, /saveExtentAsSection/);
assert.doesNotMatch(app, /createSkimTransport|completeSkim|reachSkimDestination/);
assert.match(panoramaSource, /PANORAMA_SIDE_MODE/);
assert.match(
  panoramaSource,
  /function stretch\(role = "both"\)[\s\S]*suspendedNow = suspensionRequired\(snapshot\)[\s\S]*stretchCycle\(runtime\.cycle[\s\S]*if \(centerRunning\) return tick\(\)[\s\S]*beginStretch\(sides\[name\], center, snapshot\)/,
  "Stretch resumes the live rate at the attained relation without re-cueing moving sides."
);
// A fresh leg is for discontinuities only: a scrub, a Range wrap, or Panorama
// returning after Center played alone. It restarts the phase, which is what
// makes an ordinary Weight-bucket change -- which never arrives here -- keep its
// direction, its offset and its deadline.
assert.match(panoramaSource, /function startCycle\(center, snapshot[\s\S]*restartPanoramaCycle\(runtime\.cycle, configured, now\(\)\)[\s\S]*Math\.min\(bounds\.inner, bounds\.outer\)/,
  "A discontinuity must begin a fresh cycle leg at the inner boundary and expand outward.");
assert.match(panoramaSource, /function beginStretch\(side, center, snapshot,[\s\S]*requestSideRateStep\(side, snapshotCenterRate\(snapshot\), true\)[\s\S]*adapter\?\.place[\s\S]*requestPlay\(side\)/,
  "Every running cycle must prime at the confirmed Center rate before directional-rate discovery.");
assert.doesNotMatch(panoramaSource, /onHoldOffsets/,
  "Freeze and Stretch must never persist a measured runtime offset.");
assert.doesNotMatch(app, /onHoldOffsets:/,
  "The application must not expose a Freeze-to-configuration write path.");
assert.match(app, /function changePanoramaBoundary[\s\S]*state\.panoramaCycle = normalizePanoramaCycle/,
  "Only explicit Inner/Outer Offset input may update the configured Panorama relation.");
assert.doesNotMatch(app, /state\.panoramaOffsets\s*=/,
  "Two independent side Offsets are replaced by one bounded cycling relation.");
assert.match(panoramaSource, /function beginStretch\(side, center, snapshot,[\s\S]*requestSideRateStep\(side, snapshotCenterRate\(snapshot\), true\)[\s\S]*requestPlay\(side\)/,
  "Side playback must prime at the confirmed Center rate inside the same Stretch transition.");
assert.match(panoramaSource, /function drivePanorama\(center, snapshot, centerRunning\)[\s\S]*advanceCycle\(runtime\.cycle/,
  "The whole Panorama cycles as one relation, so the state machine advances once per tick.");
assert.match(panoramaSource, /function followSide\([\s\S]*?requestPlay\(side\);[\s\S]*?refreshSideSnapshot\(side\)[\s\S]*?requestSideRateStep\(side, requested \?\? rate\)/,
  "Cycling rate must be requested only after a side is running and its capabilities are observable.");
assert.match(css, /data-phase="unfolding"/);
assert.match(css, /data-phase="frozen"/);
assert.match(css, /panorama-window-fill/);
assert.match(packageJson.scripts.test, /panorama-layout-tests\.mjs/);
assert.match(packageJson.scripts.check, /panorama-geometry\.js/);

console.log("Panorama grammar tests passed: automatic Context, independent Freeze/Stretch offsets, Range looping, side Step, and Guide retention.");
