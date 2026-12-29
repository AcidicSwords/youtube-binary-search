import assert from "node:assert/strict";
import {
  YOUTUBE_STATE,
  createYouTubePlayer,
  parseTimeValue,
  parseYouTubeUrl
} from "./youtube.js";

assert.equal(parseTimeValue("1:02"), 62);
assert.equal(parseTimeValue("1h2m3.5s"), 3723.5);
assert.deepEqual(
  parseYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?t=42"),
  { videoId: "dQw4w9WgXcQ", startSeconds: 42 }
);

assert.equal(parseTimeValue("90:00.25"), 5400.25);
assert.equal(parseTimeValue("9".repeat(350) + "s"), 0);
for (const url of [
  "youtu.be/dQw4w9WgXcQ?t=90:00.25",
  "www.youtube.com/watch?v=dQw4w9WgXcQ#t=1:30:00.25",
  "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=5400.25"
]) assert.deepEqual(parseYouTubeUrl(url), { videoId: "dQw4w9WgXcQ", startSeconds: 5400.25 });
assert.equal(parseYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?t=0#t=5").startSeconds, 0);
assert.equal(parseYouTubeUrl("youtu.be.example.org/dQw4w9WgXcQ?t=1"), null);

const originalYT = globalThis.YT;
const originalLocation = globalThis.location;
let rawPlayer = null;
const confirmedRates = [];

class FakePlayer {
  constructor(_elementId, config) {
    this.events = config.events;
    this.videoId = null;
    this.time = 0;
    this.duration = 120;
    this.actualRate = 1;
    this.state = 5;
    this.rateRequests = [];
    this.commands = [];
    this.iframe = {
      setAttribute(name, value) { this[name] = value; },
      blur() {}
    };
    rawPlayer = this;
  }

  cueVideoById({ videoId, startSeconds }) {
    this.commands.push(["prepareVideo", startSeconds]);
    this.videoId = videoId;
    this.state = 5;
    // A cued player may still have no decoded clock.
    this.time = 0;
  }

  seekTo(time) {
    this.commands.push(["place", time]);
    this.time = time;
    if (this.state !== 2) this.state = 1;
  }

  getVideoData() { return { video_id: this.videoId }; }
  getCurrentTime() { return this.time; }
  getDuration() { return this.duration; }
  getPlaybackRate() { return this.actualRate; }
  getPlayerState() { return this.state; }
  getAvailablePlaybackRates() { return [0.5, 1, 1.5, 2]; }
  getIframe() { return this.iframe; }
  setPlaybackRate(rate) { this.rateRequests.push(rate); }
  playVideo() {}
  mute() { this.commands.push(["mute"]); }
  pauseVideo() { this.commands.push(["pause"]); this.state = 2; }

  confirmRate(rate) {
    this.actualRate = rate;
    this.events.onPlaybackRateChange?.({ data: rate, target: this });
  }
}

try {
  globalThis.location = { origin: "https://example.test" };
  globalThis.YT = { Player: FakePlayer };

  const player = createYouTubePlayer("player", {
    events: {
      onPlaybackRateChange: rate => confirmedRates.push(rate)
    }
  });

  assert.deepEqual(player.read(), {
    videoId: null,
    time: 0,
    duration: 120,
    rate: 1,
    state: YOUTUBE_STATE.CUED,
    rawState: 5,
    availableRates: [0.5, 1, 1.5, 2]
  });

  assert.equal(rawPlayer.iframe.tabindex, "0", "Keyboard users can enter the native Center controls.");
  assert.equal(rawPlayer.iframe["aria-hidden"], undefined);

  player.prepareVideo("dQw4w9WgXcQ", 12);
  assert.equal(player.read().videoId, "dQw4w9WgXcQ",
    "The adapter snapshot exposes the source identity actually loaded by YouTube.");
  assert.equal(player.read().time, 12);

  // Some players expose the current URL before their video data, or
  // without the optional data getter. The requested ID proves nothing.
  rawPlayer.getVideoUrl = () => "https://www.youtube.com/watch?v=jNQXAC9IVRw";
  assert.equal(player.read().videoId, "dQw4w9WgXcQ");
  rawPlayer.getVideoData = undefined;
  assert.equal(player.read().videoId, "jNQXAC9IVRw");
  assert.equal(player.read().time, 0, "A different loaded URL cannot stand in for the requested cue.");
  rawPlayer.getVideoData = () => ({ video_id: "" });
  rawPlayer.getVideoUrl = () => "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  assert.equal(player.read().time, 12);
  rawPlayer.getVideoUrl = () => "https://example.org/watch?v=dQw4w9WgXcQ";
  assert.equal(player.read().videoId, null);
  delete rawPlayer.getVideoData;
  delete rawPlayer.getVideoUrl;

  player.place(12);
  assert.equal(rawPlayer.commands.length, 1, "The loading placement reuses the prepared entry.");
  player.place(22);
  assert.equal(player.read().state, YOUTUBE_STATE.CUED);
  assert.equal(player.read().time, 22);
  player.place(0, { playing: true });
  assert.equal(player.read().state, YOUTUBE_STATE.PLAYING);
  assert.equal(player.read().time, 0, "A decoded zero supersedes the prepared Address.");
  rawPlayer.state = 2;
  player.place(34);
  assert.equal(player.read().state, YOUTUBE_STATE.PAUSED);
  rawPlayer.state = 0;
  player.place(28);
  assert.equal(player.read().state, YOUTUBE_STATE.CUED);
  assert.deepEqual(rawPlayer.commands, [
    ["prepareVideo", 12], ["prepareVideo", 22],
    ["place", 0], ["place", 34], ["prepareVideo", 28]
  ]);

  player.setRate(2);
  assert.deepEqual(rawPlayer.rateRequests, [2]);
  assert.equal(player.read().rate, 1,
    "Issuing a rate request does not fabricate an accepted actual rate.");
  assert.deepEqual(confirmedRates, [],
    "Only YouTube's playback-rate event confirms actual rate.");

  rawPlayer.confirmRate(1.5);
  assert.equal(player.read().rate, 1.5);
  assert.deepEqual(confirmedRates, [1.5]);

  rawPlayer.videoId = "bad!";
  assert.equal(player.read().videoId, null,
    "Malformed adapter source identity cannot satisfy a load generation.");

  for (const initiallyMuted of [false, true]) {
    const states = [];
    const center = createYouTubePlayer("player", {
      events: { onStateChange: state => states.push(state) }
    });
    let muted = initiallyMuted;
    rawPlayer.isMuted = () => muted;
    rawPlayer.mute = () => { muted = true; };
    rawPlayer.unMute = () => { muted = false; };
    center.prepareVideo("metadata002", 5);
    center.place(5);
    assert.equal(rawPlayer.commands.length, 1);
    center.place(18);
    assert.equal(muted, true);
    assert.equal(rawPlayer.time, 18);
    assert.equal(rawPlayer.state, 2);
    rawPlayer.videoId = "metadata001";
    rawPlayer.events.onStateChange({ data: 2 });
    rawPlayer.events.onError({ data: 100 });
    rawPlayer.events.onAutoplayBlocked({});
    assert.equal(muted, true, "The previous video cannot unmute an unfinished still.");
    assert.deepEqual(states, []);
    rawPlayer.videoId = "metadata002";
    for (const data of [3, 1, 2]) rawPlayer.events.onStateChange({ data });
    assert.deepEqual(states, [YOUTUBE_STATE.PAUSED],
      "A still cannot create a native Playback or a watched passage.");
    assert.equal(muted, initiallyMuted, "Restore the reader's own audio choice.");

    center.prepareVideo("metadata003", 1);
    center.place(3);
    assert.equal(muted, true);
    center.play();
    assert.equal(muted, initiallyMuted, "Play takes over an unacknowledged still.");
    rawPlayer.events.onStateChange({ data: 1 });
    assert.equal(states.at(-1), YOUTUBE_STATE.PLAYING);
  }

  // YouTube can report BUFFERING, then PLAYING before a requested pause
  // takes effect. A second placement still belongs to this muted operation.
  const events = [];
  const center = createYouTubePlayer("player", {
    events: { onStateChange: (state, _raw, meta) => events.push([state, meta.internal]) }
  });
  let muted = false;
  rawPlayer.isMuted = () => muted;
  rawPlayer.mute = () => { muted = true; };
  rawPlayer.unMute = () => { muted = false; };
  rawPlayer.pauseVideo = () => rawPlayer.commands.push(["pause"]);
  const report = data => {
    rawPlayer.state = data;
    rawPlayer.events.onStateChange({ data });
  };
  center.prepareVideo("metadata004", 0);
  center.place(50);
  report(3);
  center.place(25);
  report(1);
  assert.equal(muted, true);
  assert.equal(rawPlayer.time, 25);
  assert.equal(rawPlayer.commands.at(-1)[0], "pause");
  report(2);
  assert.equal(muted, false);
  center.play();
  report(1);
  report(2);
  assert.deepEqual(events, [
    [YOUTUBE_STATE.PAUSED, true], [YOUTUBE_STATE.PLAYING, false], [YOUTUBE_STATE.PAUSED, false]
  ], "A repeated pause request for one still cannot consume the next native Pause.");

  const tail = createYouTubePlayer("player-tail", { accessible: false, mutedProjection: true });
  assert.equal(rawPlayer.iframe.tabindex, "-1");
  assert.equal(rawPlayer.iframe["aria-hidden"], "true");
  tail.prepareVideo("dQw4w9WgXcQ", 22);
  tail.place(12);
  assert.deepEqual(rawPlayer.commands, [
    ["prepareVideo", 22], ["mute"], ["place", 12], ["pause"]
  ], "A muted side decodes a still instead of re-cueing the poster.");
  assert.equal(tail.read().state, YOUTUBE_STATE.PAUSED);
  tail.place(12.05);
  assert.equal(tail.read().time, 12.05);
  assert.equal(tail.read().state, YOUTUBE_STATE.PAUSED);
  assert.equal(rawPlayer.commands.length, 5);
} finally {
  if (originalYT === undefined) delete globalThis.YT;
  else globalThis.YT = originalYT;
  if (originalLocation === undefined) delete globalThis.location;
  else globalThis.location = originalLocation;
}

console.log("YouTube adapter tests passed: loaded-source identity is observable and playback-rate events remain actual-rate authority.");
