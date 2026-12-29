// The exact string read from the canonical key is its revision. Restoring an
// older history entry can move updatedAt backwards, so time cannot order edits.
const COPY_PREFIX = "binary-youtube-reader:copy:";

export function copyKey(videoId, kind) {
  const nonce = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
  return `${COPY_PREFIX}${videoId}:${Date.now()}:${kind}:${nonce}`;
}

export function guideCopies(videoId) {
  const prefix = COPY_PREFIX + videoId + ":";
  const copies = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const [time, kind] = key.slice(prefix.length).split(":");
    copies.push({ key, time: Number(time), kind });
  }
  return copies.sort((a, b) => b.time - a.time);
}

// Capture an immutable Guide and its source record before queuing. By the time
// the lock is granted the reader may be working on a different video.
export function saveGuideSnapshot(record, report) {
  const guide = record.guide;
  const fail = () => report("Guide unsaved. Export it from Files before closing this page.");
  const save = () => {
    try {
      const payload = JSON.stringify(guide);
      if (payload === record.revision) return report(null);
      const key = record.copyKey || record.key;
      if (localStorage.getItem(key) !== record.revision) {
        record.copyKey = copyKey(guide.videoId, "conflict");
      }
      const destination = record.copyKey || record.key;
      localStorage.setItem(destination, payload);
      // Without Web Locks another context may race the read and the write.
      // If a competing save is already visible, retain our draft separately.
      if (localStorage.getItem(destination) !== payload) {
        record.copyKey = copyKey(guide.videoId, "conflict");
        localStorage.setItem(record.copyKey, payload);
      }
      record.revision = payload;
      return report(null);
    } catch {
      return fail();
    }
  };
  if (!globalThis.navigator?.locks?.request) return save();
  navigator.locks.request(record.key, save).catch(fail);
  return true;
}
