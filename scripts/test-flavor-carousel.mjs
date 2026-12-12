import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
await mkdir(".e2e/storefront", { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
await context.addCookies([{ name: "NEXT_LOCALE", value: "es", url: base }]);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const carousel = page.locator(".store-flavor-carousel");
const cards = carousel.locator(".store-ingredient");
const previous = carousel.getByRole("button", { name: "Categoría anterior" });
const next = carousel.getByRole("button", { name: "Siguiente categoría" });
const track = carousel.locator(".store-ingredient-grid");
const position = () => cards.first().evaluate((node) => node.getBoundingClientRect().x);

try {
  await page.goto(base);
  await expect(cards).toHaveCount(3);
  assert.deepEqual(await cards.locator("h3").allTextContents(), ["Churros", "Bebida", "Salsas"]);
  const backgrounds = await cards.evaluateAll((nodes) => nodes.map((node) =>
    getComputedStyle(node).backgroundImage,
  ));
  assert.equal(new Set(backgrounds).size, 3, "Each flavor category has its own background");
  assert.ok(backgrounds.every((background) => background !== "none"));
  assert.ok(await cards.evaluateAll((nodes) => nodes.every((node) =>
    ["::before", "::after"].every((pseudo) => {
      const detail = getComputedStyle(node, pseudo);
      return detail.pointerEvents === "none" && detail.animationName === "none";
    }),
  )), "Background details never intercept links or animate");
  for (const width of [320, 390, 760]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(next).toBeEnabled();
    await expect(previous).toBeDisabled();
    await expect.poll(position).toBeCloseTo(20, 0);
    await carousel.screenshot({ path: `.e2e/storefront/flavor-backgrounds-${width}-first.png` });
    const start = await position();
    await next.click();
    await expect(previous).toBeEnabled();
    await expect.poll(position).toBeLessThan(start - 150);
    // Wider mobile layouts can fit two cards at the final snap.
    const steps = width === 760 ? 1 : 2;
    if (steps === 2) {
      await next.click();
    }
    await expect(next).toBeDisabled();
    await carousel.screenshot({ path: `.e2e/storefront/flavor-backgrounds-${width}-last.png` });
    // Keyboard navigation returns all the way to the first category.
    await previous.press("ArrowLeft");
    await expect(next).toBeEnabled();
    if (steps === 2) {
      await previous.press("ArrowLeft");
    }
    await expect(previous).toBeDisabled();
    await expect.poll(position).toBeCloseTo(start, 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await cards.first().scrollIntoViewIfNeeded();
  await expect.poll(position).toBeCloseTo(20, 0);
  const box = await cards.first().boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width - 25, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 25, box.y + 80, { steps: 20 });
  await page.mouse.up();
  await expect(previous).toBeEnabled();
  await expect.poll(position).toBeLessThan(-100);
  assert.equal(new URL(page.url()).pathname, "/", "Dragging does not follow the card link");
  await carousel.screenshot({ path: ".e2e/storefront/carousel-mobile.png" });

  for (const width of [761, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(next).toBeHidden();
    await expect(previous).toBeHidden();
    await expect.poll(() => track.evaluate((node) => getComputedStyle(node).transform)).toBe("none");
    const boxes = await cards.evaluateAll((nodes) => nodes.map((node) => {
      const { x, y, width } = node.getBoundingClientRect();
      return { x, y, width };
    }));
    assert.equal(boxes[0].y, boxes[1].y);
    assert.equal(boxes[1].y, boxes[2].y);
    assert.ok(boxes[0].x < boxes[1].x && boxes[1].x < boxes[2].x);
    assert.ok(Math.abs(boxes[0].width - boxes[2].width) < 1);
  }
  await carousel.screenshot({ path: ".e2e/storefront/carousel-desktop.png" });
  // Re-enabling after a desktop resize must restore working mobile controls.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(next).toBeEnabled();
  await next.click();
  await expect(previous).toBeEnabled();
  await expect.poll(position).toBeLessThan(-100);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await cards.last().click();
  await page.waitForURL("**/combo-personal");
  assert.deepEqual(errors, []);
  console.log("PASS: mobile navigation, drag, keyboard, breakpoints, desktop grid and card links");
} finally {
  await browser.close();
}
