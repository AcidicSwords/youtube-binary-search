// Follow a real cut through both projections, the side rail and the compact map.
import assert from "node:assert/strict";
import { openApp } from "./browser-harness.mjs";
import { createGuide, createSectionFromTimes, createGroup, unlinkSectionEndpoint } from "./guide.js";
import { createTimelineProjection } from "./timeline-projection.js";

const { page, close, failures } = await openApp({ reducedMotion: "reduce" });
const get = id => page.locator("#" + id);
const key = name => page.keyboard.press(name);
const open = async guide => {
  await page.evaluate(g => localStorage.setItem("binary-youtube-reader:v9:" + g.videoId, JSON.stringify(g)), guide);
  await get("youtube-url").fill(guide.videoId);
  await get("load-video").click();
  await page.waitForFunction(n => +document.getElementById("header-section-count").textContent === n, guide.sections.length);
  await page.evaluate(() => document.activeElement.blur());
};
const section = (g, start, end, label, weighting = 1) =>
  createSectionFromTimes(g, start, end, { label, weighting }).section;
const current = async () => Number(await get("current-marker").getAttribute("aria-valuenow"));
const pos = element => element.evaluate(e => [e.style.left, e.style.width]);

try {
  const g = createGuide("mapcheck001");
  const whole = section(g, 0, 100, "Whole", 2);
  const earlier = section(g, 5, 10, "Prerequisite");
  createGroup(g, "Detail");
  const local = section(g, 10, 20, "Passage", 0.75);
  const next = section(g, 20, 40, "Consequence");
  const independent = section(g, 60, 75, "Elsewhere");
  await open(g);
  assert.equal(await get("guide-toggle").getAttribute("aria-expanded"), "true");
  const track = page.locator(".track");
  const map = createTimelineProjection({ duration: 100, guide: g });
  const gradient = page.locator(".weight-gradient");
  assert.deepEqual(map.segmentAtSource(10).sectionIds, [whole.id, local.id]);
  assert.deepEqual(map.segmentAtSource(20).sectionIds, [whole.id]);
  assert.equal(map.segmentAtSource(100).weight, 2);
  assert.equal(await gradient.evaluate(e => e.classList.contains("has-compression")), false,
    "2 × 0.75 remains expanded throughout the overlap.");
  const rect = await track.boundingBox();
  await page.mouse.move(rect.x + rect.width * map.sourceToFraction(15), rect.y + 10);
  assert.equal(await get("local-weight").innerText(), "2 × 0.75 = 1.5× · 1 hidden Group");
  assert.match(await get("operator-preview-text").innerText(), /Whole.*hidden.*Passage/);
  await key("x");
  assert.ok(await get("local-weight").isHidden());
  assert.equal(await get("duration-time").innerText(), "1:40");
  await key("x");
  assert.equal((await track.boundingBox()).y, rect.y, "Local reading does not displace the map.");
  await page.mouse.move(0, 0);
  const pin = page.locator('#pin-lane [data-pin-go="' + local.endPinId + '"]');
  await pin.focus();
  assert.deepEqual(await page.locator(".timeline-section-body.linked-preview").evaluateAll(
    nodes => nodes.map(node => node.dataset.sectionGo)), [local.id, next.id]);
  const wire = s => page.locator('#section-lane [data-section-go="' + s.id + '"]');
  assert.ok((await wire(independent).boundingBox()).height >= 24);
  await wire(local).click();
  const preview = get("operator-preview-text");
  const passage = await wire(local).boundingBox();
  await page.keyboard.down("Shift");
  assert.match(await preview.innerText(), /wheel.*Nudge Section “Passage”/i);
  await page.mouse.move(passage.x + passage.width - 2, passage.y + passage.height / 2);
  assert.match(await preview.innerText(), /wheel.*Nudge Pin 0:20.*2 Sections/i);
  assert.equal(earlier.endPinId, local.startPinId);
  await page.mouse.move(passage.x + 2, passage.y + passage.height / 2);
  assert.match(await preview.innerText(), /Nudge Pin 0:10.*2 Sections.*1 hidden/);
  await page.mouse.move(rect.x + rect.width * map.sourceToFraction(15), rect.y + 10);
  assert.match(await preview.innerText(), /wheel.*Nudge Current/i);
  await page.keyboard.up("Shift");
  assert.match(await preview.innerText(), /Whole.*hidden.*Passage/);
  await page.keyboard.down("Alt");
  await page.mouse.move(rect.x + rect.width * map.sourceToFraction(60), rect.y + 10);
  assert.match(await preview.innerText(), /Go to .*Carry Section “Passage”.*limit/);
  await page.keyboard.up("Alt");
  await wire(next).hover();
  await page.keyboard.down("Alt");
  assert.match(await preview.innerText(), /Go to 0:30.*Carry Section “Passage”.*hidden/);
  await page.keyboard.up("Alt");
  await page.mouse.move(0, 0);
  await get("current-marker").focus();
  assert.equal(await current(), 15);
  assert.match(await get("local-weight").innerText(), /1\.5×/);
  await page.evaluate(() => document.activeElement.blur());
  await key("o");
  await key("x");
  assert.equal(await get("local-weight").isHidden(), true);
  assert.equal(await get("duration-time").innerText(), "1:40 · 2× Timeline allocation");
  await key("x");
  await key("f");
  await get("current-marker").focus();
  assert.match(await get("local-weight").innerText(), /1\.5×/);
  await page.evaluate(() => document.activeElement.blur());

  // Follow a shared boundary across a hidden Group. A reveal locates
  // the editor and keeps the original spatial operand and saved Range.
  await key("i");
  const revealPin = page.locator('[data-reveal-pin="' + local.startPinId + '"]');
  const owner = id => page.locator('[data-reveal-section="' + id + '"]');
  const checkEditor = async (kind, id) => {
    const row = page.locator(`#${kind}s-list [data-${kind}-go="${id}"]`);
    assert.ok(await row.evaluate(button => {
      const box = button.getBoundingClientRect();
      const panel = button.closest(".guide-tab-panel").getBoundingClientRect();
      return document.activeElement === button && box.top >= panel.top && box.bottom <= panel.bottom
        && !!button.closest(".retained-selected");
    }), kind + " reveal must focus the visible row.");
  };
  const bearings = () => page.evaluate(() => {
    const by = id => document.getElementById(id);
    return [
      by("current-marker").dataset.acceptedAddress, by("section-window").textContent,
      by("range-label").textContent, by("focused-section-title").textContent,
      by("guide-timeline-selection").title, by("weight-relaxation-toggle").title,
      by("return-action").dataset.depth, localStorage.getItem("binary-youtube-reader:v9:" + window.__players.player.videoId),
      ...Object.values(window.__players).map(p => [p.currentTime, p.commands.length])
    ];
  });
  const returnTo = await get("focus-toggle").getAttribute("aria-label");
  assert.match(returnTo, /Unfocus · restore Range 0:00–1:40/);
  for (const control of [get("unfocus"), page.locator("[data-unfocus]")]) {
    assert.equal(await control.getAttribute("aria-label"), returnTo);
    await control.focus();
    assert.equal(await preview.innerText(), returnTo);
  }
  const focused = await bearings();
  await revealPin.focus();
  assert.equal(await get("pin-preview-marker").isVisible(), true);
  await key("Enter");
  await checkEditor("pin", local.startPinId);
  await owner(earlier.id).focus();
  assert.match(await owner(earlier.id).textContent(), /End of Prerequisite.*hidden/);
  await key("Enter");
  await checkEditor("section", earlier.id);
  assert.deepEqual(await bearings(), focused);
  await revealPin.click();
  await owner(local.id).click();
  assert.deepEqual(await bearings(), focused);
  assert.equal(await page.locator('[data-section-weighting="' + local.id + '"]').isVisible(), true);
  // Read Chapters through the same Focus and Weighting as the map. A
  // pointing gesture must never acquire the new object or move a player.
  const chapter = i => page.locator('[data-chapter-go="' + i + '"]');
  await get("guide-tab-chapters").click();
  assert.ok(await get("chapter-empty").isHidden());
  await get("chapter-source").fill("0:00 Opening\n0:10 Passage\n0:20 Result\n1:40 End");
  await get("chapter-parse").focus();
  await key("Enter");
  assert.ok(await chapter(0).evaluate(e => e === document.activeElement));
  assert.ok(await get("chapter-source").isHidden());
  assert.equal(await chapter(1).getAttribute("aria-current"), "time");
  await key("Shift+Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "chapter-lane-toggle");
  await key("Enter");
  assert.equal(await page.locator(".timeline-chapter").count(), 1, "Adjacent Chapters only touch Focus.");
  await key("Tab");
  await key("Tab");
  await key("Tab");
  assert.ok(await chapter(1).evaluate(e => e === document.activeElement));
  const fill = get("section-preview-fill");
  assert.deepEqual(await pos(fill), ["0%", "100%"]);
  await chapter(2).hover();
  assert.ok(await fill.isHidden());
  await page.mouse.move(0, 0);
  assert.ok(await fill.isVisible(), "Leaving the pointer restores the keyboard preview.");
  assert.deepEqual(await bearings(), focused);
  await key("f");
  await chapter(2).hover();
  assert.ok(await fill.isVisible());
  assert.ok(Math.abs(parseFloat((await pos(fill))[0]) / 100 - map.sourceToFraction(20)) < 1e-6);
  await page.keyboard.down("Alt");
  assert.match(await preview.innerText(), /Go to .*Carry Section/);
  await page.keyboard.up("Alt");
  await chapter(3).hover();
  assert.ok(await get("pin-preview-marker").isVisible());
  assert.ok(await fill.isHidden());
  await key("o");

  const tied = createGuide("mapcheck002");
  const left = section(tied, 10, 20, "Before");
  const right = section(tied, 20, 30, "After");
  const split = unlinkSectionEndpoint(tied, right.id, "start").section;
  await open(tied);
  assert.equal(await get("operator-toggle").getAttribute("aria-expanded"), "true",
    "An explicit rail choice persists across sources.");
  await key("Shift+d");
  for (const direction of ["d", "a"]) {
    await page.keyboard.down("Shift");
    assert.match(await get(direction === "d" ? "step-forward-meta" : "step-backward-meta").textContent(), /2 Pins/);
    await key(direction);
    await page.keyboard.up("Shift");
    assert.equal(await current(), 20);
    assert.match(await get("status").textContent(), /Multiple Pins/);
    assert.doesNotMatch(await get("guide-timeline-selection").textContent(), /Pin/);
    if (direction === "d") await key("Shift+d");
  }
  await page.locator(".timeline-pin.cluster").click();
  await page.locator('#pin-cluster-menu [data-pin-go="' + split.startPinId + '"]').click();
  await page.mouse.move(0, 0);
  await key(".");
  await page.waitForFunction(id => {
    const g = JSON.parse(localStorage.getItem("binary-youtube-reader:v9:mapcheck002"));
    return g.pins.find(pin => pin.id === id).t > 20;
  }, split.startPinId);
  assert.equal(await page.evaluate(id =>
    JSON.parse(localStorage.getItem("binary-youtube-reader:v9:mapcheck002")).pins.find(pin => pin.id === id).t,
    left.endPinId), 20);

  await page.setViewportSize({ width: 390, height: 844 });
  await key("o");
  await get("compact-map").waitFor({ state: "visible" });
  await key("e");
  assert.equal((await pos(get("compact-current")))[0], (await pos(get("current-marker")))[0]);
  assert.deepEqual(await pos(get("compact-span")), await pos(get("active-span-fill")));
  await page.locator(".reader-tools").evaluate(el => { el.scrollTop = 0; });
  await get("compact-map").waitFor({ state: "hidden" });
  await key("i");
  await get("guide-tab-sections").click();
  await page.locator('#sections-list [data-section-go="' + left.id + '"]').click();
  await key("i");
  const compactBefore = await bearings();
  await page.locator('[data-reveal-pin="' + left.endPinId + '"]').focus();
  await key("Enter");
  await checkEditor("pin", left.endPinId);
  assert.equal(await page.locator("[data-reveal-section]").count(), 1);
  await owner(left.id).focus();
  await key("Space");
  await checkEditor("section", left.id);
  assert.deepEqual(await bearings(), compactBefore);
  assert.equal(await get("guide-panel").getAttribute("aria-modal"), "true");

  // Join the nudged endpoint by identity, entirely from the keyboard.
  // Looking through the targets is inert. Link moves only on confirmation.
  await page.locator('[data-reveal-pin="' + left.endPinId + '"]').focus();
  await key("Enter");
  const link = page.locator("[data-link-pin]");
  await link.focus();
  const beforeLink = await bearings();
  await key("Enter");
  const target = get("guide-target");
  const confirm = get("guide-dialog-confirm");
  assert.ok(await target.evaluate(el => el === document.activeElement));
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(await target.locator("option").count(), 3, "Exclude the source and the opposite endpoint.");
  await key("ArrowDown");
  assert.equal(await target.inputValue(), split.startPinId);
  assert.match(await get("guide-target-detail").innerText(), /Start of After/);
  await key("Escape");
  assert.ok(await link.evaluate(el => el === document.activeElement));
  assert.deepEqual(await bearings(), beforeLink);
  await key("Enter");
  await key("ArrowDown");
  await key("Tab");
  await key("Tab");
  assert.ok(await confirm.evaluate(el => el === document.activeElement));
  await key("Enter");
  await checkEditor("pin", split.startPinId);
  assert.equal(await page.locator("[data-reveal-section]").count(), 2);
  const saved = async count => {
    await page.waitForFunction(n =>
      JSON.parse(localStorage.getItem("binary-youtube-reader:v9:mapcheck002")).pins.length === n, count);
    return JSON.parse((await bearings())[7]);
  };
  const afterLink = await saved(3);
  assert.equal(afterLink.sections.find(s => s.id === left.id).endPinId, split.startPinId);
  assert.equal(afterLink.pins.some(p => p.id === left.endPinId), false);
  const unlink = page.locator('[data-unlink-section-endpoint="' + left.id + '"]');
  await unlink.focus();
  await key("Enter");
  await key("Enter");
  const detached = (await saved(4)).sections.find(s => s.id === left.id).endPinId;
  await checkEditor("pin", detached);
  await link.focus();
  await key("Enter");
  assert.equal(await target.inputValue(), split.startPinId, "Only one possible exact inverse.");
  await key("Escape");
  await key("Escape");
  assert.equal(await get("guide-toggle").getAttribute("aria-expanded"), "false");
  await key("z");
  assert.deepEqual(await saved(3), afterLink);
  await key("z");
  assert.deepEqual(await saved(4), JSON.parse(beforeLink[7]));
  // Compact Guide keeps the video in sight. Keyboard Retain takes focus
  // to the saved row even if it already existed.
  await key("i");
  await get("guide-tab-chapters").click();
  assert.equal(await get("chapter-source").inputValue(), "");
  assert.ok(await get("chapter-source").isVisible());
  await page.mouse.move(5, 40);
  const backdrop = await get("guide-scrim").evaluate(el => getComputedStyle(el).backgroundColor);
  assert.match(backdrop, /rgba\(.+, 0\./);
  await get("chapter-source").fill("0:00 One\n0:40 Two");
  await get("chapter-parse").click();
  for (let i = 0; i < 2; i++) {
    await get("guide-tab-chapters").click();
    await page.locator('[data-chapter-retain="1"]').focus();
    await key("Enter");
    const row = page.locator("#sections-list .retained-selected [data-section-go]");
    assert.ok(await row.evaluate(e => e === document.activeElement));
    assert.match(await row.innerText(), /Two/);
    assert.equal(await get("header-section-count").textContent(), "3");
  }
  assert.deepEqual(failures, []);
  console.log("Map reading passed. Local factors, sign, shared Pins, tied stops, rail choice and compact marks agree.");
} finally {
  await close();
}
