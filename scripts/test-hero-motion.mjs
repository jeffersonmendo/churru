import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "no-preference",
});
const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
await context.addCookies([{ name: "NEXT_LOCALE", value: "es", url: base }]);
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await page.goto(base, { waitUntil: "networkidle" });
  const motion = page.locator(".store-hero-motion");
  await motion.waitFor();
  const before = await page
    .locator(".store-hero-floater")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: node.dataset.product,
        category: node.dataset.category,
        position: node.dataset.position,
        src: node.querySelector("img").getAttribute("src"),
      })),
    );
  const cycle = await motion.getAttribute("data-cycle");
  assert.equal(
    await page
      .locator(".store-hero-drift")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "store-hero-float",
  );
  await page.waitForFunction(
    () =>
      document
        .querySelector(".store-hero-motion")
        ?.getAttribute("data-phase") === "out",
    {},
    { timeout: 10_000 },
  );
  assert.equal(
    await page
      .locator(".store-hero-pop")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "store-hero-pop-out",
  );
  await page.waitForFunction(
    (previous) =>
      document
        .querySelector(".store-hero-motion")
        ?.getAttribute("data-cycle") !== previous,
    cycle,
    { timeout: 3000 },
  );
  const after = await page
    .locator(".store-hero-floater")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        id: node.dataset.product,
        category: node.dataset.category,
        position: node.dataset.position,
        src: node.querySelector("img").getAttribute("src"),
      })),
    );
  for(const frame of [before,after]) {
    assert.deepEqual(["churros","drinks","sauces"].map((category) => frame.filter((product) => product.category === category).length),[2,1,2],"Every animated combo keeps exactly two churros, one drink and two sauces");
  }
  before.forEach((item, index) => {
    assert.equal(item.id, after[index].id);
    assert.notEqual(item.position, after[index].position);
    assert.notEqual(item.src, after[index].src);
  });
  assert.equal(
    await page
      .locator(".store-hero-pop")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "store-hero-pop-in",
  );
  await page
    .getByRole("button", { name: "Pausar animación de productos" })
    .click();
  const pausedCycle = await motion.getAttribute("data-cycle");
  assert.equal(await motion.getAttribute("data-paused"), "true");
  assert.equal(
    await page
      .locator(".store-hero-drift")
      .first()
      .evaluate((node) => getComputedStyle(node).animationPlayState),
    "paused",
  );
  await new Promise((resolve) => setTimeout(resolve, 6600));
  assert.equal(
    await motion.getAttribute("data-cycle"),
    pausedCycle,
    "Pausing cancels the swap timer",
  );
  await page
    .getByRole("button", { name: "Reanudar animación de productos" })
    .click();
  assert.equal(await motion.getAttribute("data-paused"), "false");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(
    () =>
      document
        .querySelector(".store-hero-motion")
        ?.getAttribute("data-paused") === "true",
  );
  assert.equal(await page.locator(".store-hero-motion-toggle").count(), 0);
  assert.equal(
    await page
      .locator(".store-hero-drift")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "none",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Hero motion checks passed: float, pop-out/pop-in, all five position/flavor swaps, pause/resume and reduced motion.",
  );
} finally {
  await browser.close();
}
