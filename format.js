// Rendering an Address as text. Pure functions of a number, depended on by both
// the presentation layer and the semantic kernel's transaction labels -- a
// transaction that names an object has to name it the way the interface does,
// or Undo describes a different object than the one on screen. Kept out of
// view.js so the kernel can use them without importing the DOM layer.

// Guide fields, URL times and Chapters share the same Address grammar.
// Only the leading field can exceed 59 and only seconds admit a fraction.
// Zero is an Address. A missing or malformed value is null.
export function parseAddress(value) {
  const parts = String(value ?? "").trim().split(":").map(part => part.trim());
  if (parts.length > 3 || !/^\d+(?:\.\d+)?$/.test(parts.at(-1))) return null;
  if (parts.slice(0, -1).some(part => !/^\d+$/.test(part))) return null;
  if (parts.slice(1).some(part => Number(part) >= 60)) return null;
  const address = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return Number.isFinite(address) ? address : null;
}

// Clocks use centiseconds. The Guide's editable Addresses also show
// milliseconds, the resolution of a configured source-time Nudge.
export function formatTime(seconds, digits = 2, fixed = false) {
  if (!Number.isFinite(seconds)) return "—";
  const scale = 10 ** digits;
  const ticks = Math.max(0, Math.round(seconds * scale));
  const whole = Math.floor(ticks / scale);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const secs = whole % 60;
  const minuteText = hours ? String(minutes).padStart(2, "0") : String(minutes);
  const decimal = String(ticks % scale).padStart(digits, "0");
  const part = fixed ? decimal : decimal.replace(/0+$/, "");
  const fraction = part ? "." + part : "";
  return `${hours ? `${hours}:` : ""}${minuteText}:${String(secs).padStart(2, "0")}${fraction}`;
}

// Reserve both places on a running clock. A changing fraction should
// never move the minutes and seconds the eye is following.
export function formatClock(seconds) {
  return formatTime(seconds, 2, true);
}

export function formatRange(extent) {
  return extent ? `${formatTime(extent.start)}–${formatTime(extent.end)}` : "—";
}

// One name for an unnamed Section, everywhere. A title alone cannot tell four
// unnamed Sections apart, and "Untitled Section" in an Undo label names none of
// them; the Address is the only thing that identifies it. Guide rows state the
// Address as a field of the row, so their titles stay bare -- this is the form
// for every context that has no such field.
export function sectionDisplayName(section) {
  return section?.label?.trim() || `Section ${formatRange(section)}`;
}

// One way to name a rate, wherever a rate is shown. Trailing zeros are noise on
// a value the player may report at any granularity: 1.5, not 1.50.
export function formatRate(rate) {
  if (!Number.isFinite(rate) || rate <= 0) return "1×";
  return `${Number(rate.toFixed(2))}×`;
}
