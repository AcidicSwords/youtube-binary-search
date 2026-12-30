import assert from "node:assert/strict";
import { createGuide, ensurePin } from "./guide.js";
import { createSmokeEnvironment, fakeScheduler } from "./smoke-harness.mjs";

const VIDEO_ID = "dQw4w9WgXcQ";
const currentKey = `binary-youtube-reader:v9:${VIDEO_ID}`;
const olderKey = `binary-youtube-reader:v8:${VIDEO_ID}`;

async function boot(environment, name) {
  await import(`./app.js?guide-recovery=${name}-${Date.now()}`);
  window.onYouTubeIframeAPIReady();
  await environment.flush(3);
  environment.byId.get("youtube-url").value = `https://youtu.be/${VIDEO_ID}`;
  environment.byId.get("load-video").click();
  await environment.flush(8);
}

// A present empty string is damaged evidence, not an absent key. A successful
// quarantine preserves that exact value before the older Guide is migrated
// into the current key.
{
  const environment = createSmokeEnvironment();
  const fallback = createGuide(VIDEO_ID);
  ensurePin(fallback, 25, { label: "Recovered Pin" });
  environment.localStorage.values.set(currentKey, "");
  environment.localStorage.values.set(olderKey, JSON.stringify(fallback));

  await boot(environment, "empty-current-record");

  const quarantineKey = [...environment.localStorage.values.keys()].find(key =>
    key.startsWith(`binary-youtube-reader:unreadable:${VIDEO_ID}:`)
  );
  assert.ok(quarantineKey,
    "An empty current record must be quarantined before fallback recovery.");
  const evidence = JSON.parse(environment.localStorage.values.get(quarantineKey));
  assert.deepEqual(evidence, [{
    sourcePrefix: "binary-youtube-reader:v9:",
    stored: ""
  }], "Quarantine preserves the exact empty-string evidence.");
  assert.equal(environment.byId.get("pins-list-count").textContent, "1");
  assert.match(environment.byId.get("status").textContent, /recovered|preserving/i);
}

// An unreadable current record may fall back only after its evidence has been
// preserved. If that write fails, the recovered Guide remains usable in memory
// but the current key becomes read-only for this source.
{
  const environment = createSmokeEnvironment();
  const fallback = createGuide(VIDEO_ID);
  ensurePin(fallback, 25, { label: "Recovered Pin" });
  const damaged = "";
  environment.localStorage.values.set(currentKey, damaged);
  environment.localStorage.values.set(olderKey, JSON.stringify(fallback));
  environment.localStorage.throwOnSet = true;

  await boot(environment, "quarantine-write-failure");

  assert.equal(environment.byId.get("pins-list-count").textContent, "1",
    "A valid older Guide remains available even when quarantine storage fails.");
  assert.match(
    environment.byId.get("status").textContent,
    /could not be preserved|will not overwrite/i,
    "The interface must not claim preservation when quarantine failed."
  );
  assert.equal(environment.localStorage.values.get(currentKey), damaged);
  assert.equal(
    [...environment.localStorage.values.keys()]
      .some(key => key.startsWith(`binary-youtube-reader:unreadable:${VIDEO_ID}:`)),
    false
  );

  environment.localStorage.throwOnSet = false;
  environment.byId.get("retain").click();
  await environment.flush(3);
  assert.equal(environment.localStorage.values.get(currentKey), damaged,
    "Later semantic edits cannot overwrite evidence whose quarantine failed.");
}

// A storage read failure is not the same as an absent Guide. With no readable
// evidence to quarantine, recovery reports the failure and disables rewriting.
{
  const environment = createSmokeEnvironment();
  environment.localStorage.throwOnGet = true;

  await boot(environment, "read-failure");

  assert.equal(environment.byId.get("pins-list-count").textContent, "0");
  assert.match(
    environment.byId.get("status").textContent,
    /could not be read or preserved|saving is disabled/i,
    "An empty Guide caused by a read failure must not be reported as never saved."
  );

  environment.localStorage.throwOnGet = false;
  environment.byId.get("retain").click();
  await environment.flush(3);
  assert.equal(environment.localStorage.values.has(currentKey), false,
    "A read failure cannot be followed by a destructive current-version save.");
}

// Valid JSON alone does not establish a usable map. A malformed envelope must
// yield to an older valid save, while a damaged row must leave its peers intact.
for (const envelope of [true, false]) {
  const env = createSmokeEnvironment();
  const valid = createGuide(VIDEO_ID);
  ensurePin(valid, 10, { label: "Keep" });
  const original = JSON.stringify(envelope ? { pins: "broken" } : {
    ...valid, pins: [...valid.pins, { ...valid.pins[0], id: "lost", t: null }]
  });
  env.localStorage.setItem(currentKey, original);
  if (envelope) env.localStorage.setItem(olderKey, JSON.stringify(valid));
  await boot(env, "malformed-" + envelope);
  assert.deepEqual(JSON.parse(env.localStorage.getItem(currentKey)), valid);
  const quarantine = [...env.localStorage.values.keys()].find(key => key.includes(":unreadable:"));
  assert.equal(JSON.parse(env.localStorage.getItem(quarantine))[0].stored, original);
}

async function switchTo(env, videoId) {
  env.byId.get("youtube-url").value = "https://youtu.be/" + videoId;
  env.byId.get("load-video").click();
  await env.flush(8);
}

// Synchronous fallback without Web Locks. Even asking a stale clean tab to
// leave its source must leave a newer Guide intact. A dirty tab gets a copy.
for (const edit of [false, true]) {
  const env = createSmokeEnvironment();
  await boot(env, "stale-" + edit);
  const newer = createGuide(VIDEO_ID);
  ensurePin(newer, 35, { label: "Other tab" });
  env.localStorage.setItem(currentKey, JSON.stringify(newer));
  if (edit) env.byId.get("retain").click();
  await switchTo(env, "M7lc1UVf-VE");
  assert.deepEqual(JSON.parse(env.localStorage.getItem(currentKey)), newer);
  const copies = [...env.localStorage.values.keys()].filter(key => key.includes(":conflict:"));
  assert.equal(copies.length, Number(edit));
  if (edit) assert.equal(JSON.parse(env.localStorage.getItem(copies[0])).pins[0].t, 0);
}

{
  const env = createSmokeEnvironment();
  await boot(env, "failed-save");
  env.localStorage.throwOnSet = true;
  env.byId.get("retain").click();
  await switchTo(env, "M7lc1UVf-VE");
  await switchTo(env, VIDEO_ID);
  assert.equal(env.byId.get("pins-list-count").textContent, "1");
  assert.match(env.byId.get("guide-save-warning").textContent, /Export/);
}

// Reload can precede key release, the tap timer and visibilitychange.
// An accepted edit must reach storage or the unsaved-work warning first.
for (const [key, expected] of [
  [{ key: ".", code: "Period" }, 1 / 24],
  [{ key: "d", code: "KeyD", altKey: true }, 10]
]) {
  const env = createSmokeEnvironment({ scheduler: fakeScheduler() });
  await boot(env, "reload-" + key.code);
  env.byId.get("pin-retain-form").dispatch("submit");
  const savedAddress = () => JSON.parse(env.localStorage.getItem(currentKey)).pins[0].t;
  env.dispatchDocument("keydown", key);
  if (!key.altKey) env.dispatchDocument("keyup", key);
  assert.equal(savedAddress(), 0);
  const unload = env.windowListeners.get("beforeunload")[0];
  unload({ preventDefault: () => assert.fail("A settled synchronous save needs no warning.") });
  assert.equal(savedAddress(), expected);
  env.dispatchDocument("keydown", { key: "z", code: "KeyZ" });
  assert.equal(savedAddress(), 0, "One Undo recovers the departure after a cancelled reload.");
}

console.log("Guide recovery passed. Damaged records are preserved, stale tabs keep separate edits and unsaved drafts survive source changes.");
