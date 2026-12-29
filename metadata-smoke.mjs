import assert from "node:assert/strict";
import { createSmokeEnvironment } from "./smoke-harness.mjs";

const env = createSmokeEnvironment({ duration: 0 });
const { byId, flush, poll, currentText } = env;

const api = window.YT;
delete window.YT;
await import("./app.js");
const scripts = () => document.head.children.filter(child => child.src?.endsWith("/iframe_api"));
assert.equal(scripts().length, 1);
scripts()[0].dispatch("error");
assert.match(byId.get("status").textContent, /Load to retry/);
byId.get("youtube-url").value = "metadata001";
byId.get("load-video").click();
const retry = scripts().at(-1);
assert.equal(scripts().length, 2, "Load should retry a failed initial connection.");
byId.get("youtube-url").value = "https://youtu.be/dQw4w9WgXcQ";
byId.get("load-video").click();
assert.equal(scripts().at(-1), retry, "A pending connection belongs to the page, not a URL.");
scripts()[0].dispatch("error");
assert.match(byId.get("status").textContent, /Waiting/);
window.YT = api;
window.onYouTubeIframeAPIReady();
await flush();
assert.equal(env.center().videoId, "dQw4w9WgXcQ");
assert.equal(env.center().commands.filter(([op]) => op === "prepareVideo").length, 1);
await flush(4);

assert.match(byId.get("status").textContent, /metadata/i);
assert.equal(byId.get("range-label").textContent, "—", "A zero-duration metadata response must not create a false Range.");

await poll();
env.center().duration = 100;
await poll();

assert.equal(byId.get("range-label").textContent, "0:00–1:40");
assert.equal(currentText(), "Current 0:00");
assert.match(byId.get("status").textContent, /Loaded 1:40 video/);

// A fresh load can report the previous ID even after CUED. No further
// state event is required for either the new ID or its duration to arrive.
const center = env.center();
const clock = Date.now;
const reader = byId.get("reader-column");
try {
  let now = clock();
  Date.now = () => now;
  byId.get("youtube-url").value = "youtu.be/metadata002?t=18";
  byId.get("load-video").click();
  center.videoId = "dQw4w9WgXcQ";
  await flush();
  now += 4100;
  await poll();
  assert.equal(reader.classList.contains("awaiting-duration"), false);
  assert.equal(byId.get("range-label").textContent, "—");
  assert.match(byId.get("status").textContent, /confirm the video/);

  center.videoId = "metadata002";
  center.duration = 0;
  await poll();
  assert.equal(reader.classList.contains("awaiting-duration"), true);
  assert.match(byId.get("status").textContent, /Play in Center/);
  assert.equal(byId.get("range-label").textContent, "—");
  assert.equal(center.state, 5);
  assert.equal(center.commands.some(([op]) => ["play", "place"].includes(op)), false,
    "An idle load cannot start playback, even by seeking from CUED.");

  center.playVideo();
  await flush();
  center.duration = 170;
  await poll();
  assert.equal(reader.classList.contains("awaiting-duration"), false);
  assert.equal(byId.get("range-label").textContent, "0:00–2:50");
  assert.equal(currentText(), "Current 0:18");
  assert.equal(center.state, 1, "Native activation continues through metadata arrival.");
  assert.equal(center.commands.filter(([op]) => op === "play").length, 1);
} finally {
  Date.now = clock;
}

console.log("Metadata smoke passed: delayed YouTube duration is retried and loaded without a false zero-length session.");
