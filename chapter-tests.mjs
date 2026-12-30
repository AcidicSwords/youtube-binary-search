// Chapters are candidates, not structure.
//
// These tests hold the two halves of that: a creator's description parses into
// a navigable contiguous partition, and nothing in this module ever produces a
// Pin, a Section, or anything the projection can see.
import assert from "node:assert/strict";
import { formatTime, parseAddress } from "./format.js";
import {
  parseTimestamp,
  parseChapters,
  chapterTitle, chapterAtTime
} from "./chapters.js";

// --- Addresses ----------------------------------------------------------------
{
  assert.equal(parseTimestamp("0:00"), 0);
  assert.equal(parseTimestamp("1:23"), 83);
  assert.equal(parseTimestamp("1:02:03"), 3723);
  assert.equal(parseTimestamp("12:34:56"), 45296);
  // A timestamp is minutes and seconds, so 60 seconds is not one.
  assert.equal(parseTimestamp("1:60"), null);
  assert.equal(parseTimestamp("1:60:00"), null);
  assert.equal(parseTimestamp("90"), null);
  assert.equal(parseTimestamp("1:2:3:4"), null);
  assert.equal(parseTimestamp(""), null);
  assert.equal(parseTimestamp(null), null);
  for (const invalid of [":", "1::03", "1e1:30", "0:60", "1:2.5:00", "9".repeat(310) + ":00"]) {
    assert.equal(parseTimestamp(invalid), null);
    assert.equal(parseAddress(invalid), null);
  }
  for (const address of [0.042, 21.875, 59.999, 3600.025, 43199.998]) {
    assert.equal(parseAddress(formatTime(address, 3)), address);
  }
  assert.equal(formatTime(3599.9996, 3), "1:00:00");
  for (const address of [0, 0.04, 59.99, 60, 3600, 43199.99]) {
    const label = formatTime(address);
    assert.equal(parseAddress(label), address);
    assert.equal(parseTimestamp(label), address);
    assert.equal(parseChapters(`${label} Start`)[0].time, address);
  }
  assert.deepEqual(
    parseChapters("90:00.25 Part A\n90:00.75 Part B").map(chapter => [chapter.time, chapter.label]),
    [[5400.25, "Part A"], [5400.75, "Part B"]]
  );
}

// --- A description is not a file format ---------------------------------------
// Real descriptions carry links, sponsor blocks and handles between chapter
// lines. A line earns its place by containing a timestamp; everything else is
// ignored rather than rejected.
{
  const description = [
    "Thanks to my sponsor, visit https://example.com/deal for 20% off",
    "0:00 Intro",
    "",
    "1:23 - The setup",
    "no timestamp here at all",
    "2:30 — Middle bit",
    "10:00 | Long section",
    "Follow me @somebody"
  ].join("\n");
  const chapters = parseChapters(description, { duration: 900 });
  assert.deepEqual(
    chapters.map(chapter => [chapter.time, chapter.label]),
    [[0, "Intro"], [83, "The setup"], [150, "Middle bit"], [600, "Long section"]],
    "Every separator convention resolves to the same Address and title."
  );
}

// --- A chapter list is a contiguous partition ---------------------------------
// Each Chapter runs to the next one's Address, and the last runs to the end of the
// source. That extent is what lets a Chapter behave exactly like a Section row
// under the Guide's composition rule rather than needing a grammar of its own.
{
  const chapters = parseChapters("0:00 A\n0:30 B\n1:00 C", { duration: 120 });
  assert.deepEqual(
    chapters.map(chapter => [chapter.start, chapter.end]),
    [[0, 30], [30, 60], [60, 120]],
    "Chapters tile the source without gaps or overlap."
  );
  for (let index = 1; index < chapters.length; index += 1) {
    assert.equal(chapters[index - 1].end, chapters[index].start,
      "No Chapter may leave a gap before the next.");
  }
}

// --- Order, duplicates, and bounds --------------------------------------------
{
  // A description may list chapters out of order; Addresses decide the order.
  const chapters = parseChapters("2:00 Second\n0:00 First\n1:00 Middle", { duration: 180 });
  assert.deepEqual(chapters.map(chapter => chapter.label), ["First", "Middle", "Second"]);

  // A repeated Address is one place, so it is one Chapter.
  const repeated = parseChapters("0:00 Intro\n0:00 Intro again\n1:00 Later", { duration: 120 });
  assert.deepEqual(repeated.map(chapter => chapter.label), ["Intro", "Later"]);

  // A timestamp past the end of the source addresses nothing.
  const clipped = parseChapters("0:00 A\n5:00 Beyond", { duration: 60 });
  assert.deepEqual(clipped.map(chapter => chapter.time), [0]);

  // Without a known duration the final Chapter is a point rather than a guess.
  const unbounded = parseChapters("0:00 A\n1:00 B");
  assert.deepEqual(unbounded.at(-1), { index: 1, time: 60, label: "B", start: 60, end: 60 });
}

// A cut belongs to exactly one Chapter, including an explicit end point.
{
  const list = parseChapters("0:05 First\n0:30 Next", { duration: 60 });
  assert.equal(chapterAtTime(list, 4.999), null);
  assert.equal(chapterAtTime(list, 29.999), list[0]);
  assert.equal(chapterAtTime(list, 30), list[1]);
  assert.equal(chapterAtTime(list, 60), list[1]);
  const point = parseChapters("0:00 First\n1:00 End", { duration: 60 });
  assert.equal(chapterAtTime(point, 60), point[1]);
}

// --- Nothing to offer is not an error ------------------------------------------
{
  for (const input of ["", "   ", "no timestamps here", null, undefined, 42]) {
    assert.deepEqual(parseChapters(input, { duration: 100 }), [],
      "Text carrying no Address produces no Chapters and no failure.");
  }
}

// --- A candidate never wears a name it was not given ---------------------------
// An unnamed Chapter is a bare Address. Inventing a title would make a candidate
// look like something already retained.
{
  const [named, bare] = parseChapters("0:00 Opening\n1:00", { duration: 120 });
  assert.equal(chapterTitle(named), "Opening");
  assert.equal(chapterTitle(bare), null);
  assert.equal(chapterTitle({ label: "   " }), null);
}

// --- Chapters are ephemeral by construction ----------------------------------------
// The module offers Addresses and extents and nothing else: no identity that
// could persist, no Pin, no Section, no Weight.
{
  const chapters = parseChapters("0:00 A\n1:00 B\n2:00 C", { duration: 180 });
  const keys = new Set(chapters.flatMap(chapter => Object.keys(chapter)));
  assert.deepEqual(
    [...keys].sort(),
    ["end", "index", "label", "start", "time"],
    "A Chapter carries only what is needed to navigate and retain it."
  );
  for (const chapter of chapters) {
    assert.ok(Object.isFrozen(chapter), "A candidate cannot be edited in place.");
  }
}

console.log("Chapter tests passed: timestamps in every conventional form, descriptions parsed leniently around their noise, a contiguous partition derived from consecutive Addresses, ordering and duplicates resolved, and Chapters that carry nothing persistable.");
