import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openApp, loadVideo } from "./browser-harness.mjs";
import { createGuide, createSectionFromTimes, ensurePin } from "./guide.js";

const { page, close, failures } = await openApp();
const id = "guidefile01";
const key = "binary-youtube-reader:v9:" + id;
const guide = createGuide(id);
createSectionFromTimes(guide, 20, 70, { label: "Distinction" });
const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const waitForPins = count => page.waitForFunction(
  ([key, n]) => JSON.parse(localStorage.getItem(key))?.pins.length === n, [key, count]
);
const upload = data => page.setInputFiles("#guide-file", {
  name: "guide.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data))
});
const showFiles = async () => {
  if (await page.isHidden("#guide-files-toggle")) await page.click("#guide-toggle");
  if (await page.isHidden("#guide-files")) await page.click("#guide-files-toggle");
};

try {
  page.setDefaultTimeout(15000);
  await loadVideo(page, id);
  await showFiles();
  await upload({ ...guide, videoId: "another0001" });
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("another video"));
  await upload({ ...guide, pins: [] });
  await page.waitForFunction(() => document.getElementById("status").textContent.includes("Invalid Guide"));
  assert.equal(await read(), null);
  await upload(guide);
  await page.click("#guide-dialog-cancel");
  assert.equal(await read(), null);
  await upload(guide);
  await page.click("#guide-dialog-confirm");
  await waitForPins(2);
  assert.deepEqual(await read(), guide);

  await showFiles();
  const download = page.waitForEvent("download");
  await page.click("#guide-export");
  const file = await download;
  assert.equal(file.suggestedFilename(), "Guide-" + id + ".json");
  assert.deepEqual(JSON.parse(await readFile(await file.path(), "utf8")), guide);

  const replacement = createGuide(id);
  ensurePin(replacement, 30, { label: "New" });
  await upload(replacement);
  await page.click("#guide-dialog-confirm");
  await waitForPins(1);
  await page.keyboard.press("z");
  await waitForPins(2);
  assert.deepEqual(await read(), guide, "Replacing a map is one undoable edit.");
  await showFiles();
  const previous = page.locator("#guide-copies button").filter({ hasText: "Previous" });
  assert.equal(await previous.count(), 1);
  await page.keyboard.press("c");
  await waitForPins(1);
  await previous.click();
  await page.click("#guide-dialog-confirm");
  await waitForPins(2);
  assert.deepEqual(await read(), guide);

  // Hold the same browser lock as a second tab. A local edit must queue
  // behind it, then protect both versions when the stored revision changes.
  await page.evaluate(key => new Promise(ready => {
    navigator.locks.request(key, () => new Promise(release => {
      window.releaseSave = release;
      ready();
    }));
  }), key);
  await page.keyboard.press("t");
  await page.waitForFunction(() => document.getElementById("pins-list-count").textContent === "3");
  assert.deepEqual(await read(), guide, "The edit waited for the browser lock.");
  await page.evaluate(([key, value]) => {
    localStorage.setItem(key, JSON.stringify(value));
    window.releaseSave();
  }, [key, replacement]);
  await page.waitForSelector("#guide-save-warning");
  assert.deepEqual(await read(), replacement, "The newer revision survived.");
  await loadVideo(page, "guidefile02");
  await loadVideo(page, id);
  await showFiles();
  const conflict = page.locator("#guide-copies button").filter({ hasText: "Conflict" });
  await conflict.click();
  await page.click("#guide-dialog-confirm");
  await waitForPins(3);
  assert.deepEqual((await read()).sections, guide.sections, "The separate edit can be restored.");
  assert.deepEqual(failures, []);
  console.log("Guide transfer passed. Validated files, backup, Undo, Web Locks and conflict recovery.");
} finally {
  await close();
}
