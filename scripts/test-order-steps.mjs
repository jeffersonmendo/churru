import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
await mkdir(".e2e/storefront", { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];

try {
  for (const locale of ["es", "en"]) {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    await context.addCookies([
      { name: "NEXT_LOCALE", value: locale, url: base },
    ]);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base);
    const steps = page.getByRole("region", {
      name:
        locale === "es"
          ? "Tu antojo, en tres pasos."
          : "Your craving, in three steps.",
    });
    await expect(steps).toBeVisible();
    await expect(steps.getByRole("listitem")).toHaveCount(3);
    const combo = steps.locator(".store-step-combo");
    await expect(combo.locator("img")).toHaveCount(4);
    for (const [position, asset] of [
      ["churro", "churro-cheese.png"],
      ["drink", "drink-maltin-polar.png"],
      ["sauce", "sauce-guasacaca.png"],
      ["second-sauce", "sauce-pink.png"],
    ]) {
      await expect(
        combo.locator(`[data-position="${position}"]`),
      ).toHaveAttribute("src", new RegExp(asset.replaceAll(".", "\\.")));
    }
    await expect(combo.locator(".store-step-selected")).toHaveCount(0);
    await expect(steps.locator(".store-step-brand")).toHaveAttribute(
      "href",
      "/churru-mark.svg",
    );
    await expect(steps.locator(".store-step-brand")).toHaveAttribute(
      "width",
      "18",
    );
    await expect(steps.locator(".store-step-brand")).toHaveAttribute(
      "height",
      "18",
    );
    await expect(steps.locator(".store-step-whatsapp")).toHaveCount(0);
    await expect(steps.locator(".store-step-chat-pattern svg")).toHaveCount(20);
    await expect(steps.locator(".store-step-bag-body")).toHaveCount(1);
    await expect(steps.locator(".store-step-bag-tissue")).toHaveCount(1);
    await expect(steps.locator(".store-step-bag-brand image")).toHaveAttribute(
      "href",
      "/churru-mark.svg",
    );
    await expect(steps.locator(".store-step-pickup-receipt")).toHaveCount(1);
    await expect(steps.getByRole("heading", { level: 3 })).toHaveText(
      locale === "es"
        ? ["Arma tu combo", "Envía por WhatsApp", "Paga y recoge"]
        : ["Make your combo", "Send on WhatsApp", "Pay & pick up"],
    );
    assert.deepEqual(
      await page
        .locator("main > section")
        .evaluateAll((nodes) => nodes.map((node) => node.className)),
      ["store-hero", "store-flavors", "store-order-steps", "store-final"],
      "Show flavors before explaining the order, then offer the final CTA",
    );
    await expect(
      page.locator(".store-includes, .store-mini-steps"),
    ).toHaveCount(0);
    await expect(page.locator(".store-final-art > *")).toHaveCount(2);
    await expect(page.locator(".store-final-art > img")).toHaveCount(2);
    await expect(page.locator(".store-final-eyebrow")).toHaveCount(0);
    assert.ok(await page.locator(".store-final").evaluate((node) =>
      getComputedStyle(node).backgroundImage.includes("gradient") &&
      ["::before", "::after"].every((pseudo) =>
        getComputedStyle(node, pseudo).content === "none",
      ),
    ), "Final CTA uses only a gradient, without decorative lines or borders");
    await expect(
      page.locator(".store-final-orbit, .store-final-spark"),
    ).toHaveCount(0);

    for (const width of [320, 390, 760, 761, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await steps.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          steps
            .locator("img")
            .evaluateAll((nodes) =>
              nodes.every((node) => node.complete && node.naturalWidth > 0),
            ),
        )
        .toBe(true);
      const boxes = await steps.locator("li").evaluateAll((nodes) =>
        nodes.map((node) => {
          const { x, y, width, height } = node.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
      assert.ok(
        await page.locator(".store-final-art").evaluate((node) => {
          const art = node.getBoundingClientRect();
          const churro = node.querySelector(".store-final-churro").getBoundingClientRect();
          if (innerWidth <= 760) {
            const section = node.closest(".store-final");
            const title = section.querySelector("h2").getBoundingClientRect();
            const note = section.querySelector(".store-final-note").getBoundingClientRect();
            const cta = section.querySelector(".store-primary-cta").getBoundingClientRect();
            return title.right <= art.left &&
              Math.abs(title.y + title.height / 2 - art.y - art.height / 2) < 1 &&
              note.top >= Math.max(title.bottom, art.bottom) &&
              cta.top >= note.bottom &&
              churro.left >= art.left && churro.right <= art.right;
          }
          const copy = node.previousElementSibling.getBoundingClientRect();
          return churro.left >= art.left && churro.right <= art.right &&
            churro.width < art.width &&
            (art.left >= copy.right || art.top >= copy.bottom);
        }),
        `${locale}, ${width}px: final artwork fits beside the mobile title or desktop copy`,
      );
      assert.ok(
        await steps.locator(".store-step-art").evaluateAll((nodes) =>
          nodes.every((node) => {
            const { width, height } = node.getBoundingClientRect();
            return Math.abs(width - height) < 1;
          }),
        ),
        `${locale}, ${width}px: all three illustration containers are square`,
      );
      assert.ok(
        await steps.locator(".store-step-art").evaluateAll((nodes) =>
          nodes.every((node, index) => {
            if (index > 0) {
              return (
                getComputedStyle(node).backgroundImage !==
                getComputedStyle(nodes[0]).backgroundImage
              );
            }
            const art = getComputedStyle(node.firstElementChild);
            return (
              getComputedStyle(node).backgroundImage !== "none" &&
              ["::before", "::after"].every((pseudo) => {
                const detail = getComputedStyle(node, pseudo);
                return (
                  detail.content !== "none" &&
                  detail.pointerEvents === "none" &&
                  detail.animationName === "none" &&
                  Number(detail.zIndex) < Number(art.zIndex)
                );
              })
            );
          }),
        ),
        `${locale}, ${width}px: the combo pattern is unique and behind its illustration`,
      );
      assert.ok(
        await combo
          .locator("img")
          .evaluateAll((nodes) =>
            nodes.every((node) =>
              getComputedStyle(node).filter.includes("drop-shadow"),
            ),
          ),
        `${locale}, ${width}px: every combo item has a contact shadow`,
      );
      assert.ok(
        await combo.evaluate((node) => {
          const art = node.parentElement.getBoundingClientRect();
          const bounds = node.getBoundingClientRect();
          const churro = node
            .querySelector('[data-position="churro"]')
            .getBoundingClientRect();
          const layer = (position) =>
            Number(
              getComputedStyle(
                node.querySelector(`[data-position="${position}"]`),
              ).zIndex,
            );
          return (
            bounds.left >= art.left &&
            bounds.right <= art.right &&
            bounds.top >= art.top &&
            bounds.bottom <= art.bottom &&
            churro.width <= bounds.width * 0.8 &&
            layer("churro") > layer("drink")
          );
        }),
        `${locale}, ${width}px: combo fits the artwork with churros in front of the drink`,
      );
      assert.ok(
        await steps.locator(".store-step-phone").evaluate((phone) => {
          const art = phone.closest(".store-step-art").getBoundingClientRect();
          const bounds = phone.getBoundingClientRect();
          const frame = phone.querySelector(".store-step-phone-frame");
          return (
            Number(frame.getAttribute("width")) /
              Number(frame.getAttribute("height")) <
              0.55 &&
            bounds.left >= art.left &&
            bounds.right <= art.right &&
            bounds.top >= art.top &&
            bounds.bottom <= art.bottom
          );
        }),
        `${locale}, ${width}px: slender phone fits inside the patterned artwork`,
      );
      assert.ok(
        await steps.locator(".store-step-pickup").evaluate((bag) => {
          const art = bag.closest(".store-step-art").getBoundingClientRect();
          const bounds = bag.getBoundingClientRect();
          const scene = bag.closest(".store-step-pickup-scene");
          return (
            bounds.left >= art.left &&
            bounds.right <= art.right &&
            bounds.top >= art.top &&
            bounds.bottom <= art.bottom &&
            getComputedStyle(scene).backgroundImage.includes("gradient") &&
            getComputedStyle(scene, "::after").backgroundImage.includes(
              "churru-mark.svg",
            )
          );
        }),
        `${locale}, ${width}px: detailed pickup bag fits its textured branded background`,
      );
      if (width <= 760) {
        assert.ok(
          await steps.locator("li").evaluateAll((nodes) =>
            nodes.every((node) => {
              const artwork = node
                .querySelector(".store-step-art")
                .getBoundingClientRect();
              const copy = node
                .querySelector(".store-step-copy")
                .getBoundingClientRect();
              return Math.abs(artwork.width - copy.width) < 1;
            }),
          ),
          `${locale}, ${width}px: illustration and copy share the row equally`,
        );
        assert.ok(boxes[0].y + boxes[0].height <= boxes[1].y);
        assert.ok(boxes[1].y + boxes[1].height <= boxes[2].y);
        assert.equal(boxes[0].x, boxes[2].x);
      } else {
        assert.equal(boxes[0].y, boxes[2].y);
        assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x);
      }
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${locale}, ${width}px: no horizontal overflow`,
      );
      // Each line of explanatory copy must fit its own column, not just the page.
      assert.ok(
        await steps
          .locator(".store-step-copy")
          .evaluateAll((nodes) =>
            nodes.every((node) => node.scrollWidth <= node.clientWidth),
          ),
      );
      if ([320, 390, 761, 1440].includes(width)) {
        await steps.screenshot({
          path: `.e2e/storefront/order-steps-${locale}-${width}.png`,
        });
        if (locale === "es") {
          await page.locator(".store-final").screenshot({
            path: `.e2e/storefront/final-clean-${width}.png`,
          });
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: `.e2e/storefront/landing-new-${locale}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: `.e2e/storefront/landing-new-${locale}-mobile.png`,
      fullPage: true,
    });
    await page.locator('.store-final a[href="/combo-personal"]').click();
    await page.waitForURL("**/combo-personal");
    await context.close();
  }

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base);
  const hero = page.locator(".store-hero-motion");
  const pop = page.locator(".store-hero-pop").first();
  await expect.poll(() => hero.getAttribute("data-offscreen")).toBe("false");
  await expect
    .poll(() => pop.evaluate((node) => getComputedStyle(node).animationName))
    .toBe("none");
  assert.equal(
    await page
      .locator(".store-header")
      .evaluate((node) => getComputedStyle(node, "::before").backdropFilter),
    "none",
  );

  await page.mouse.move(180, 400);
  // Exercise fast wheel input in both directions without overriding native scroll.
  for (const delta of [1500, -1500, 2000, -2000, 1200]) {
    const before = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, delta);
    await expect.poll(() => page.evaluate(() => scrollY)).not.toBe(before);
  }
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => hero.getAttribute("data-offscreen")).toBe("true");
  await expect
    .poll(() => pop.evaluate((node) => getComputedStyle(node).animationName))
    .toBe("none");
  assert.ok(
    await hero.evaluate((node) =>
      node
        .getAnimations({ subtree: true })
        .every((animation) => animation.playState !== "running"),
    ),
    "Offscreen hero does not animate",
  );
  const offscreenCycle = await hero.getAttribute("data-cycle");
  // Longer than a complete 5.2s hold + 220ms swap + 1s entrance.
  await new Promise((resolve) => setTimeout(resolve, 7000));
  assert.equal(
    await hero.getAttribute("data-cycle"),
    offscreenCycle,
    "No hidden product swaps while scrolling the rest of the landing",
  );

  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => hero.getAttribute("data-offscreen")).toBe("false");
  await expect
    .poll(() => pop.evaluate((node) => getComputedStyle(node).animationName))
    .toBe("none");
  await expect
    .poll(() => hero.getAttribute("data-cycle"), { timeout: 8000 })
    .not.toBe(offscreenCycle);
  await page.locator(".store-hero-motion-toggle").click();
  await expect(hero).toHaveAttribute("data-paused", "true");
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(hero).toHaveAttribute("data-offscreen", "true");
  await page.evaluate(() => scrollTo(0, 0));
  await expect(hero).toHaveAttribute("data-offscreen", "false");
  await expect(hero).toHaveAttribute("data-paused", "true");
  assert.equal(
    await pop.evaluate((node) => getComputedStyle(node).animationName),
    "none",
    "Scrolling back never overrides a manual pause",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".store-hero-motion-toggle")).toHaveCount(0);
  assert.equal(
    await pop.evaluate((node) => getComputedStyle(node).animationName),
    "none",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: ES/EN order flow, six responsive widths, illustrations, CTA, fast native scroll, offscreen pause/resume, manual pause and reduced motion",
  );
} finally {
  await browser.close();
}
