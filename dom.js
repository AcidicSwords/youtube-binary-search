// Playback revisits the same controls on every sample. DOM setters can
// trigger style, accessibility and focus work even when nothing changed.
// Compare against the DOM so direct edits need no separate cache.
export function setProperty(target, key, value) {
  if (target[key] !== value) target[key] = value;
}

export function setAttribute(element, key, value) {
  const text = String(value);
  if (element && element.getAttribute?.(key) !== text) element.setAttribute?.(key, text);
}
