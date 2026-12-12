import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
await mkdir(".e2e/storefront", { recursive: true });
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
        src: node.querySelector(".store-hero-cutout").getAttribute("src"),
        trails: node.querySelectorAll(".store-hero-trail").length,
      })),
    );
  const cycle = await motion.getAttribute("data-cycle");
  assert.equal(
    await page
      .locator(".store-hero-pop")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "none",
    "Product swaps rest between transitions",
  );
  assert.equal(
    await page
      .locator(".store-hero-drift")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "store-hero-float",
    "Visible products retain their gentle floating movement",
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
  const after = await page.locator(".store-hero-floater").evaluateAll((nodes) =>
    nodes.map((node) => ({
      id: node.dataset.product,
      category: node.dataset.category,
      position: node.dataset.position,
      src: node.querySelector(".store-hero-cutout").getAttribute("src"),
      trails: node.querySelectorAll(".store-hero-trail").length,
    })),
  );
  for (const frame of [before, after]) {
    for (const product of frame) {
      assert.equal(
        product.trails,
        0,
        "Products have no blur trail or duplicate cutout",
      );
    }
    assert.deepEqual(
      ["churros", "drinks", "sauces"].map(
        (category) =>
          frame.filter((product) => product.category === category).length,
      ),
      [2, 1, 2],
      "Every animated combo keeps exactly two churros, one drink and two sauces",
    );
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
      .locator(".store-hero-pop")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "none",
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
      .locator(".store-hero-pop")
      .first()
      .evaluate((node) => getComputedStyle(node).animationName),
    "none",
  );
  assert.equal(
    await page
      .locator(".store-hero-copy")
      .evaluate((node) => getComputedStyle(node).filter),
    "none",
    "Hero text stays sharp",
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".store-hero-motion").waitFor();
  assert.equal(await page.locator(".store-hero-trail").count(), 0);
  assert.ok(
    await page
      .locator(".store-hero-cutout")
      .evaluateAll((nodes) =>
        nodes.every(
          (node) =>
            getComputedStyle(node).animationName === "none" &&
            !getComputedStyle(node).filter.includes("blur"),
        ),
      ),
    "Products remain sharp without blur",
  );
  await page
    .locator(".store-hero")
    .screenshot({ path: ".e2e/storefront/hero-clear-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator(".store-hero")
    .screenshot({ path: ".e2e/storefront/hero-clear-mobile.png" });
  for (const width of [320, 390, 760, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const corner = page.locator('.store-hero-floater[data-position="drink"]');
    assert.equal(
      await corner.evaluate((node) => getComputedStyle(node).top),
      width <= 760 ? "20px" : "35px",
      "Lower the upper-right product on mobile without moving it on desktop",
    );
    const cornerBox = await corner.boundingBox();
    const headingBox = await page.locator(".store-hero h1").boundingBox();
    if (width <= 760) {
      assert.ok(
        cornerBox &&
          headingBox &&
          cornerBox.y + cornerBox.height < headingBox.y,
        "The lowered product stays clear of the mobile headline",
      );
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    "Hero motion checks passed: gentle float, pop-out/pop-in, all five position/flavor swaps, pause/resume and reduced motion.",
  );
} finally {
  await browser.close();
}
