// Uses the live catalog and read-only quotes; never submits an order or changes stock.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname))
  throw new Error("Refusing non-local app URL.");
await mkdir(".e2e/storefront", { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: "no-preference",
});
await context.addCookies([{ name: "NEXT_LOCALE", value: "es", url: base }]);
const page = await context.newPage();
page.setDefaultTimeout(20_000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const storedBag = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem("churru:bag:v1")));
const add = page.getByRole("button", {
  name: "Añadir a la bolsa",
  exact: true,
});
const headerBag = page.locator(".store-bag-button");
const feedback = headerBag;
const prompt = page.locator(".store-stale-bag");
const closeBag = async () => {
  await page.getByRole("button", { name: "Cerrar bolsa", exact: true }).click();
  await expect(page.locator('[data-slot="drawer-popup"]')).toHaveCount(0);
};

try {
  await page.goto(`${base}/combo-personal`, { waitUntil: "networkidle" });
  await expect(page.locator(".store-bag-label")).toBeVisible();
  await expect(headerBag).toContainText("0");
  assert.ok((await headerBag.getAttribute("class")).includes("border-border"));
  await expect(feedback).toHaveAttribute("data-feedback", "0");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const brand = await page
      .locator(".store-header .store-brand")
      .boundingBox();
    const nav = await page.locator(".store-header nav").boundingBox();
    const button = await headerBag.boundingBox();
    assert.ok(
      brand.x + brand.width <= nav.x,
      `Header does not overlap at ${width}px`,
    );
    assert.ok(
      button.x + button.width <= width,
      `Bag stays inside the viewport at ${width}px: ${JSON.stringify({ brand, nav, button })}`,
    );
    await expect(page.locator(".store-bag-label")).toBeVisible();
  }
  if (
    await page
      .getByText(
        "Puedes ver el menú. Podrás pedir cuando estemos disponibles.",
        {
          exact: true,
        },
      )
      .isVisible()
  ) {
    throw new Error(
      "Header checks passed. Remaining bag checks require the business to be open; no business status or stock was changed by this test.",
    );
  }
  for (const section of await page.locator(".store-choice-section").all()) {
    const quantity = Number(
      (await section.locator(".store-group-count").innerText()).match(
        /de (\d+)/,
      )[1],
    );
    const option = section.locator(".store-choice-card:not(:disabled)").first();
    for (let i = 0; i < quantity; i++) await option.click();
  }
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.locator(".store-bag-item")).toHaveCount(1);
  await expect(feedback).toHaveAttribute("data-feedback", "1");
  assert.ok((await headerBag.getAttribute("class")).includes("bg-primary"));
  const saved = await storedBag();
  assert.ok(saved.modifiedAt > Date.now() - 10_000);
  const item = saved.items[0];
  const picks = {};
  for (const selection of item.selections)
    picks[selection.group_id] = [
      ...(picks[selection.group_id] ?? []),
      ...Array(selection.quantity).fill(selection.product_id),
    ];
  await closeBag();

  async function seed(modifiedAt, quantity = 2, locale = "es") {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: locale, url: base },
    ]);
    await page.evaluate(
      ({ saved, item, picks, modifiedAt, quantity }) => {
        localStorage.setItem(
          "churru:bag:v1",
          JSON.stringify({
            ...saved,
            comboId: item.combo_id,
            picks,
            items: [{ ...item, quantity }],
            modifiedAt,
          }),
        );
        sessionStorage.setItem("churru:handoff:v1", "test-stale-reference");
      },
      { saved, item, picks, modifiedAt, quantity },
    );
    await page.goto(`${base}/combo-personal`, {
      waitUntil: "domcontentloaded",
    });
    await expect(headerBag).toHaveAttribute(
      "aria-label",
      `${locale === "es" ? "Tu bolsa" : "Your bag"} (${quantity})`,
    );
  }

  const oldTime = Date.now() - 45 * 60_000;
  await seed(oldTime);
  await expect(feedback).toHaveAttribute("data-feedback", "0");
  await expect(feedback).toHaveAttribute("data-feedback", "1", {
    timeout: 4000,
  });
  assert.equal(
    await feedback.evaluate((node) => getComputedStyle(node).animationName),
    "store-bag-bounce",
  );
  await page.waitForFunction(
    () =>
      document.querySelector(".store-bag-button").getAnimations().length === 0,
  );
  await expect(feedback).toHaveAttribute("data-feedback", "1");

  // Looking at the bag and changing the builder draft must not renew its age.
  await headerBag.click();
  await expect(
    page.getByRole("button", { name: "Editar combo 1", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Eliminar combo 1", exact: true }),
  ).toBeVisible();
  assert.equal(await page.getByRole("menuitem").count(), 0);
  await closeBag();
  assert.equal((await storedBag()).modifiedAt, oldTime);
  const drink = page
    .locator(".store-choice-section")
    .nth(1)
    .locator('.store-choice-card:not(:disabled)[aria-pressed="false"]')
    .first();
  await drink.click();
  await expect(add).toBeEnabled();
  const before = await storedBag();
  assert.equal(before.modifiedAt, oldTime);
  await add.click();
  await expect(prompt).toContainText(
    "Combos en tu bolsa: 2. No la has modificado en 45 minutos.",
  );
  await expect(prompt.getByRole("heading")).toBeFocused();
  await expect(
    prompt.locator('[data-slot="dialog-footer"]').getByRole("button"),
  ).toHaveCount(2);
  await expect(
    prompt.getByRole("button", { name: "Cancelar", exact: true }),
  ).toHaveCount(0);
  await expect(prompt).toHaveCSS("opacity", "1");
  assert.deepEqual(await storedBag(), before);
  await page.screenshot({ path: ".e2e/storefront/stale-bag-mobile.png" });
  await prompt.locator('[data-slot="dialog-close"]').click();
  await expect(prompt).toHaveCount(0);
  await expect(add).toBeFocused();
  assert.deepEqual(await storedBag(), before);
  await add.click();
  await page.keyboard.press("Escape");
  await expect(prompt).toHaveCount(0);
  assert.deepEqual(await storedBag(), before);

  await add.click();
  await prompt
    .getByRole("button", { name: "Conservar y agregar", exact: true })
    .click();
  await expect(prompt).toHaveCount(0);
  await expect(page.locator(".store-bag-item")).toHaveCount(2);
  const kept = await storedBag();
  assert.deepEqual(kept.items[0], before.items[0]);
  assert.equal(
    kept.items.reduce((sum, entry) => sum + entry.quantity, 0),
    3,
  );
  assert.ok(kept.modifiedAt > Date.now() - 10_000);
  assert.deepEqual(kept.picks, {});
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("churru:handoff:v1")),
    null,
  );
  await closeBag();

  // Legacy oversized bags must remain recoverable instead of disappearing.
  await seed(oldTime, 50);
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.locator('[data-slot="toast"]')).toContainText(
    "Llegaste al máximo de 5 combos en este pedido.",
  );
  await expect(prompt).toHaveCount(0);
  assert.equal((await storedBag()).items[0].quantity, 50);
  await headerBag.click();
  await page.getByRole("button", { name: "Vaciar bolsa", exact: true }).click();
  await closeBag();
  await add.click();
  await expect(page.locator(".store-bag-item")).toHaveCount(1);
  assert.deepEqual((await storedBag()).items, [item]);
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("churru:handoff:v1")),
    null,
  );
  await closeBag();

  // Current bags append without a prompt; restored legacy bags require consent.
  await seed(Date.now());
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.locator(".store-bag-item")).toHaveCount(2);
  await expect(prompt).toHaveCount(0);
  await closeBag();
  await seed(undefined);
  await expect(add).toBeEnabled();
  await add.click();
  await expect(prompt).toContainText("de una visita anterior");
  await prompt.locator('[data-slot="dialog-close"]').click();
  await expect(prompt).toHaveCount(0);

  // Reduced motion and English copy retain the same protection.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seed(oldTime, 2, "en");
  const englishAdd = page.getByRole("button", {
    name: "Add to bag",
    exact: true,
  });
  await expect(englishAdd).toBeEnabled();
  await expect(feedback).toHaveAttribute("data-feedback", "1", {
    timeout: 4000,
  });
  assert.equal(
    await feedback.evaluate((node) => getComputedStyle(node).animationName),
    "none",
  );
  await englishAdd.click();
  await expect(prompt).toContainText("Keep the combos in your bag?");
  await page.screenshot({ path: ".e2e/storefront/stale-bag-desktop.png" });
  await prompt
    .getByRole("button", { name: "Clear and add", exact: true })
    .click();
  await expect(page.locator(".store-bag-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Close bag", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await seed(Date.now(), 4);
  await add.click();
  assert.equal(
    (await storedBag()).items.reduce((sum, entry) => sum + entry.quantity, 0),
    5,
  );
  await expect(page.locator(".store-bag-item")).toHaveCount(2);
  await closeBag();
  await seed(Date.now(), 5);
  await add.click();
  assert.equal(
    (await storedBag()).items.reduce((sum, entry) => sum + entry.quantity, 0),
    5,
    "A sixth combo is never appended",
  );
  const limitToast = page.locator('[data-slot="toast"]');
  await expect(limitToast).toBeInViewport({ ratio: 1 });
  await expect(limitToast).toContainText(
    "Llegaste al máximo de 5 combos en este pedido.",
  );
  await expect(limitToast).toContainText(
    "podrás hacer otro pedido por separado después, según disponibilidad.",
  );
  await add.click();
  await expect(limitToast).toHaveCount(1);
  await expect(prompt).toHaveCount(0);
  await expect(
    page.getByText(
      "Puedes pedir hasta 5 combos en total. Quita combos para continuar.",
      { exact: true },
    ),
  ).toHaveCount(0);
  await page.screenshot({ path: ".e2e/storefront/order-limit-toast.png" });
  await headerBag.click();
  await expect(
    page.getByRole("button", { name: "Continuar por WhatsApp", exact: true }),
  ).toBeEnabled();
  await expect(page.locator('[data-slot="alert"]')).toHaveCount(0);
  await closeBag();
  await seed(oldTime, 5, "en");
  await expect(englishAdd).toBeEnabled();
  await englishAdd.click();
  await expect(page.locator('[data-slot="toast"]')).toContainText(
    "You've reached the maximum of 5 combos for this order.",
  );
  await expect(prompt).toHaveCount(0);
  assert.equal((await storedBag()).items[0].quantity, 5);
  await seed(Date.now(), 6);
  await headerBag.click();
  await expect(page.locator(".store-bag-item")).toHaveCount(1);
  assert.equal(
    (await storedBag()).items[0].quantity,
    6,
    "Legacy contents remain available to remove or correct",
  );
  await expect(
    page.getByRole("button", { name: "Continuar por WhatsApp", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText(
      "Puedes pedir hasta 5 combos en total. Quita combos para continuar.",
      { exact: true },
    ),
  ).toBeVisible();
  assert.deepEqual(errors, []);
  console.log(
    "Bag checks passed: delayed one-shot reminder, immediate add feedback, stale/legacy confirmation, cancel/Escape, keep/replace/cap, timestamp integrity, bilingual copy and reduced motion.",
  );
} finally {
  await browser.close();
}
