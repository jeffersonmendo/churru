import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";

const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const browser = await chromium.launch({ headless: true });
const errors = [];

try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 1000 },
      reducedMotion: "no-preference",
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base, { waitUntil: "networkidle" });
    const hero = page.locator(".store-hero-motion");
    const upper = hero.locator('[data-position="drink"]');
    const lower = hero.locator('[data-position="guava"]');
    const driftState = (product) =>
      product
        .locator(".store-hero-drift")
        .evaluate((node) => getComputedStyle(node).animationPlayState);

    await expect.poll(() => driftState(upper)).toBe("running");
    await expect.poll(() => driftState(lower)).toBe("running");
    const upperBox = await upper.boundingBox();
    await page.evaluate(
      (offset) => scrollTo(0, offset),
      Math.ceil(upperBox.y + upperBox.height + 20),
    );
    await expect(upper).toHaveAttribute("data-offscreen", "true");
    await expect(lower).toHaveAttribute("data-offscreen", "false");
    await expect(hero).toHaveAttribute("data-offscreen", "false");
    await expect.poll(() => driftState(upper)).toBe("paused");
    await expect.poll(() => driftState(lower)).toBe("running");
    const clock = () =>
      upper.locator(".store-hero-drift").evaluate(async (node) => {
        const [animation] = node.getAnimations();
        await animation.ready;
        return animation.currentTime;
      });
    const pausedTime = await clock();
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.equal(
      await clock(),
      pausedTime,
      "An offscreen image's animation clock stops while other images remain visible",
    );

    await page.evaluate(() =>
      scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect(hero).toHaveAttribute("data-offscreen", "true");
    assert.ok(
      await hero.evaluate((node) =>
        node
          .getAnimations({ subtree: true })
          .every((animation) => animation.playState !== "running"),
      ),
      "No animations run when all products leave the viewport",
    );
    const offscreenCycle = await hero.getAttribute("data-cycle");
    await new Promise((resolve) => setTimeout(resolve, 7000));
    assert.equal(
      await hero.getAttribute("data-cycle"),
      offscreenCycle,
      "Offscreen product-swap timers are cancelled",
    );

    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => driftState(upper)).toBe("running");
    await expect.poll(() => driftState(lower)).toBe("running");
    await expect
      .poll(() => hero.getAttribute("data-cycle"), { timeout: 8000 })
      .not.toBe(offscreenCycle);
    await page.locator(".store-hero-motion-toggle").click();
    await expect(hero).toHaveAttribute("data-paused", "true");
    await page.evaluate(() =>
      scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect(hero).toHaveAttribute("data-offscreen", "true");
    await page.evaluate(() => scrollTo(0, 0));
    await expect(hero).toHaveAttribute("data-offscreen", "false");
    await expect.poll(() => driftState(upper)).toBe("paused");
    await expect.poll(() => driftState(lower)).toBe("paused");
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await upper
        .locator(".store-hero-drift")
        .evaluate((node) => getComputedStyle(node).animationName),
      "none",
    );
    console.log(
      `PASS: ${width}px: visible float, per-image pause, stopped animation clock, cancelled hidden timers, resume, manual pause and reduced motion`,
    );
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
