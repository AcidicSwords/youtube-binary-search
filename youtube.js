// Sole raw YouTube IFrame API adapter. Other modules consume this normalized boundary.
import { parseAddress } from "./format.js";

export const YOUTUBE_STATE = Object.freeze({
  UNSTARTED: "unstarted",
  ENDED: "ended",
  PLAYING: "playing",
  PAUSED: "paused",
  BUFFERING: "buffering",
  CUED: "cued",
  UNKNOWN: "unknown"
});

const RAW_STATE = Object.freeze({
  [-1]: YOUTUBE_STATE.UNSTARTED,
  0: YOUTUBE_STATE.ENDED,
  1: YOUTUBE_STATE.PLAYING,
  2: YOUTUBE_STATE.PAUSED,
  3: YOUTUBE_STATE.BUFFERING,
  5: YOUTUBE_STATE.CUED
});

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const INTERNAL_PAUSE_TTL_MS = 1200;
const DEFAULT_IFRAME_ALLOW = [
  "accelerometer",
  "autoplay",
  "clipboard-write",
  "encrypted-media",
  "gyroscope",
  "picture-in-picture",
  "web-share"
].join("; ");

function playerStateName(value) {
  return RAW_STATE[value] || YOUTUBE_STATE.UNKNOWN;
}

function urlTime(value) {
  const time = parseAddress(value);
  if (time !== null) return time;
  // YouTube also accepts hour, minute and second suffixes.
  const units = String(value ?? "").trim().match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/i);
  if (!units?.[0]) return null;
  const seconds = Number(units[1] || 0) * 3600
    + Number(units[2] || 0) * 60
    + Number(units[3] || 0);
  return Number.isFinite(seconds) ? seconds : null;
}

export function parseTimeValue(value) {
  return urlTime(value) ?? 0;
}

function hashTime(url) {
  const hash = String(url.hash || "").replace(/^#/, "");
  if (!hash) return 0;
  const params = new URLSearchParams(hash);
  return urlTime(params.get("t")) ?? urlTime(params.get("start")) ?? parseTimeValue(hash);
}

export function parseYouTubeUrl(input) {
  const value = String(input || "").trim();
  if (VIDEO_ID.test(value)) return { videoId: value, startSeconds: 0 };

  let url;
  try {
    // A pasted host and path can omit the scheme. Apply the same host
    // and video checks to both forms.
    url = new URL(/^[\w.-]+\//.test(value) ? "https://" + value : value);
  } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol)) return null;

  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  const isYouTubeHost = host === "youtube.com" || host.endsWith(".youtube.com")
    || host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com");
  let videoId = null;

  if (host === "youtu.be") {
    videoId = url.pathname.split("/").filter(Boolean)[0] || null;
  } else if (isYouTubeHost) {
    videoId = url.searchParams.get("v");
    if (!videoId) {
      const parts = url.pathname.split("/").filter(Boolean);
      const index = parts.findIndex(part => ["embed", "shorts", "live"].includes(part));
      videoId = index >= 0 ? parts[index + 1] : null;
    }
  }

  if (!VIDEO_ID.test(videoId || "")) return null;
  const startSeconds = urlTime(url.searchParams.get("t"))
    ?? urlTime(url.searchParams.get("start"))
    ?? hashTime(url);
  return { videoId, startSeconds };
}

function currentOrigin() {
  const origin = globalThis.location?.origin;
  return typeof origin === "string" && /^https?:\/\//.test(origin) ? origin : null;
}

function loadedVideoId(rawPlayer) {
  const data = rawPlayer?.getVideoData?.();
  const value = data?.video_id ?? data?.videoId;
  // The public IFrame API exposes getVideoUrl. Keep a known identity
  // authoritative even if the two getters update at different moments.
  if (!value) return parseYouTubeUrl(rawPlayer?.getVideoUrl?.())?.videoId ?? null;
  return VIDEO_ID.test(value) ? String(value) : null;
}

export function isYouTubeApiReady() {
  return typeof globalThis.YT?.Player === "function";
}

export function createYouTubePlayer(elementId, options = {}) {
  if (!isYouTubeApiReady()) throw new Error("YouTube IFrame API is not ready.");
  let rawPlayer = null;
  let prepared = null;
  let still = null;
  let internalPauseUntil = 0;
  let internalPauseCount = 0;
  const callbacks = options.events || {};
  const origin = currentOrigin();
  const playerVars = {
    playsinline: 1,
    controls: 1,
    rel: 0,
    ...(origin ? { origin } : {}),
    ...(options.playerVars || {})
  };

  function configureIframe() {
    const iframe = rawPlayer?.getIframe?.();
    if (!iframe) return null;
    iframe.setAttribute?.("allow", options.iframeAllow || DEFAULT_IFRAME_ALLOW);
    if (options.accessible === false) {
      iframe.setAttribute?.("tabindex", "-1");
      iframe.setAttribute?.("aria-hidden", "true");
    } else {
      iframe.setAttribute?.("tabindex", "0");
    }
    return iframe;
  }

  function requestPause() {
    const now = Date.now();
    if (now > internalPauseUntil) internalPauseCount = 0;
    internalPauseCount += 1;
    internalPauseUntil = now + INTERNAL_PAUSE_TTL_MS;
    rawPlayer?.pauseVideo();
  }

  // The mute and its Pause acknowledgement belong to one video.
  // Only the adapter can protect them before dispatching an event.
  function foreignStillEvent() {
    const id = still && loadedVideoId(rawPlayer);
    return id && id !== prepared?.videoId;
  }

  function releaseStill() {
    const restore = still?.restoreSound;
    still = null;
    if (restore) rawPlayer?.unMute?.();
  }

  const adapter = {
    prepareVideo(videoId, startSeconds = 0) {
      releaseStill();
      internalPauseCount = 0;
      prepared = { videoId, startSeconds };
      rawPlayer?.cueVideoById(prepared);
    },
    play() {
      releaseStill();
      rawPlayer?.playVideo();
    },
    pause() {
      const state = rawPlayer?.getPlayerState?.();
      // A paused/cued player needs no pause command. Avoiding redundant calls
      // also prevents delayed PAUSED events from cancelling a later transport.
      if (state !== 1 && state !== 3) return;
      requestPause();
    },
    place(address, { playing = false } = {}) {
      // A paused seek stays paused. A cued or ended seek starts playback.
      // Leave Center cued on Load. A subsequent deliberate movement needs
      // a decoded picture, even before the first Play.
      if (playing) releaseStill();
      const state = playerStateName(rawPlayer?.getPlayerState?.());
      if (still) {
        // Replace the destination of the same pending still. This includes
        // another movement before the iframe leaves its CUED state.
        rawPlayer.seekTo(address, true);
        if (state !== YOUTUBE_STATE.PAUSED) rawPlayer.pauseVideo();
        return;
      }
      if (!playing && [YOUTUBE_STATE.CUED, YOUTUBE_STATE.UNSTARTED, YOUTUBE_STATE.ENDED].includes(state)) {
        // Cue alone may show the same poster in both side panes. Ask for
        // the still, then pause in the same command sequence. The Panorama
        // also parks any delayed PLAYING callback without a live owner.
        if (options.mutedProjection) {
          rawPlayer?.mute?.();
          rawPlayer?.seekTo(address, true);
          rawPlayer?.pauseVideo();
          return;
        }
        const videoId = loadedVideoId(rawPlayer);
        if (!videoId || videoId !== prepared?.videoId) return;
        if (state === YOUTUBE_STATE.CUED && address === prepared.startSeconds) return;
        const muted = rawPlayer?.isMuted?.();
        if (state === YOUTUBE_STATE.UNSTARTED || typeof muted !== "boolean") {
          adapter.prepareVideo(videoId, address);
          return;
        }
        still = { restoreSound: !muted };
        if (!muted) rawPlayer.mute();
        rawPlayer.seekTo(address, true);
        requestPause();
        return;
      }
      rawPlayer?.seekTo(address, true);
    },
    setRate(rate) {
      rawPlayer?.setPlaybackRate(rate);
    },
    mute() {
      rawPlayer?.mute?.();
    },
    unmute() {
      rawPlayer?.unMute?.();
    },
    releaseKeyboardFocus(activeElement) {
      const iframe = rawPlayer?.getIframe?.();
      if (!iframe || activeElement !== iframe) return false;
      iframe.blur?.();
      return true;
    },
    destroy() {
      rawPlayer?.destroy?.();
      rawPlayer = null;
    },
    read() {
      const time = rawPlayer?.getCurrentTime?.();
      const duration = rawPlayer?.getDuration?.();
      const rate = rawPlayer?.getPlaybackRate?.();
      const rawState = rawPlayer?.getPlayerState?.();
      const rates = rawPlayer?.getAvailablePlaybackRates?.();
      const videoId = loadedVideoId(rawPlayer);
      // While cued, getCurrentTime may still be zero. The only position
      // available then is the prepared entry on this same source. Once
      // playback starts the decoded clock is authoritative, including zero.
      const entry = rawState === 5 && prepared?.videoId === videoId
        ? prepared.startSeconds : 0;
      return {
        videoId,
        time: Number.isFinite(time) && time !== 0 ? time : entry,
        duration: Number.isFinite(duration) ? duration : 0,
        rate: Number.isFinite(rate) ? rate : 1,
        state: playerStateName(rawState),
        rawState: Number.isFinite(rawState) ? rawState : -1,
        availableRates: Array.isArray(rates) && rates.length ? rates : [1]
      };
    }
  };

  rawPlayer = new globalThis.YT.Player(elementId, {
    width: options.width || "100%",
    height: options.height || "100%",
    playerVars,
    events: {
      onReady: event => {
        configureIframe();
        callbacks.onReady?.(adapter, event);
      },
      onStateChange: event => {
        if (foreignStillEvent()) return;
        // A muted still must never create a native Playback transaction.
        if (still && (event.data === 1 || event.data === 3)) {
          // Retry the same Pause without reserving another acknowledgement.
          if (event.data === 1 && rawPlayer.getPlayerState() === 1) rawPlayer.pauseVideo();
          return;
        }
        if (Date.now() > internalPauseUntil) internalPauseCount = 0;
        const internal = event.data === 2 && internalPauseCount > 0;
        if (internal) internalPauseCount -= 1;
        // A delayed or duplicate Pause may arrive during the next pass.
        // Consume its acknowledgement, but do not stop a running clock.
        if (event.data === 2 && [1, 3].includes(rawPlayer?.getPlayerState?.())) return;
        if (event.data === 2 || event.data === 0) releaseStill();
        callbacks.onStateChange?.(playerStateName(event.data), event.data, { event, internal });
      },
      onPlaybackRateChange: event => callbacks.onPlaybackRateChange?.(event.data, event),
      onAutoplayBlocked: event => {
        if (foreignStillEvent()) return;
        releaseStill();
        callbacks.onAutoplayBlocked?.(event);
      },
      onError: event => {
        if (foreignStillEvent()) return;
        releaseStill();
        callbacks.onError?.(event.data, event);
      }
    }
  });
  configureIframe();

  return adapter;
}
