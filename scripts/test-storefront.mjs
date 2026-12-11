import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const base = process.env.E2E_BASE_URL ?? "http://localhost:3000";
await mkdir(".e2e/storefront", { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce",
});
await context.addCookies([{ name: "NEXT_LOCALE", value: "es", url: base }]);
const page = await context.newPage();
page.setDefaultTimeout(20_000);
async function comboAction(index, name) {
  await page
    .locator(".store-bag-item")
    .nth(index)
    .getByRole("button", { name: /Acciones del combo/ })
    .click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const posters = [];
page.on("request", (request) => {
  if (/\/poster-/i.test(request.url())) posters.push(request.url());
});
try {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("heading", { level: 1 }).waitFor();
  assert.match(await page.locator("h1").innerText(), /Tu antojo/);
  assert.equal(await page.locator(".store-inclusion").count(), 3);
  assert.equal(
    await page.locator(".store-hero-art .store-hero-cutout").count(),
    5,
    "Two churro flavors, two sauces and one drink surround the centered hero",
  );
  assert.equal(
    await page
      .locator(".store-hero-copy")
      .evaluate((node) => getComputedStyle(node).textAlign),
    "center",
  );
  assert.equal(
    await page
      .locator(".store-hero-copy > p")
      .evaluate((node) => getComputedStyle(node).textAlign),
    "center",
  );
  assert.deepEqual(
    await page
      .locator(".store-product-fan")
      .evaluateAll((hands) =>
        hands.map((hand) => hand.querySelectorAll(".store-fan-product").length),
      ),
    [3, 4, 3],
  );
  assert.equal(
    await page.locator(".store-card-corner, .store-card-flavor").count(),
    0,
    "No playing-card details",
  );
  const fanSurfaces = await page
    .locator(".store-fan-product")
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        background: getComputedStyle(node).backgroundColor,
        shadow: getComputedStyle(node).boxShadow,
        border: getComputedStyle(node).borderWidth,
      })),
    );
  for (const surface of fanSurfaces) {
    assert.equal(surface.background, "rgba(0, 0, 0, 0)");
    assert.equal(surface.shadow, "none");
    assert.equal(surface.border, "0px");
  }
  const ingredient = page.locator(".store-ingredient").first();
  await ingredient.scrollIntoViewIfNeeded();
  assert.equal(
    await page
      .locator(".store-header")
      .evaluate((node) => getComputedStyle(node).position),
    "sticky",
  );
  const stickyHeader = await page.locator(".store-header").boundingBox();
  assert.ok(
    stickyHeader && Math.abs(stickyHeader.y) < 1,
    "Header stays at top:0 while the page scrolls",
  );
  const beforeHover = await ingredient.boundingBox();
  await ingredient.hover();
  const afterHover = await ingredient.boundingBox();
  assert.ok(
    beforeHover && afterHover && Math.abs(beforeHover.y - afterHover.y) < 0.5,
    "Category card stays in place on hover",
  );
  assert.equal(
    await ingredient.evaluate((node) => getComputedStyle(node).transform),
    "none",
  );
  await page.mouse.move(0, 0);
  const landingCopy = await page.locator(".storefront").innerText();
  for (const removed of [
    "836 King Dr",
    "Made for pickup",
    "Taking orders",
    "Choose here.",
    "Inside your combo",
    "Your favorites, together.",
  ])
    assert.ok(!landingCopy.includes(removed), `Removed copy: ${removed}`);
  assert.equal(
    await page.locator(".store-mini-steps").count(),
    0,
    "No duplicated step strip",
  );
  await page.screenshot({
    path: ".e2e/storefront/landing-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: ".e2e/storefront/landing-mobile.png",
    fullPage: true,
  });
  assert.ok(
    await page
      .locator(".store-flavor-viewport")
      .evaluate((node) => node.scrollWidth > node.clientWidth),
    "Flavor groups swipe horizontally on mobile",
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "No mobile overflow",
  );
  await page.locator('a[href="/combo-personal"]').first().click();
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForURL("**/combo-personal");
  await page.getByRole("heading", { name: "Arma tu combo." }).waitFor();
  assert.match(page.url(), /combo-personal/);
  assert.equal(
    await page.locator(".store-builder-heading .store-reset-icon").count(),
    0,
    "Reset is inside the summary, not the heading",
  );
  assert.equal(
    await page.locator(".store-mobile-actions .store-reset-icon").innerText(),
    "",
    "Mobile reset is icon-only",
  );
  assert.equal(
    await page.locator(".store-draft-actions .store-reset-icon").innerText(),
    "",
    "Desktop reset is icon-only",
  );
  const builderCopy = await page.locator(".store-builder").innerText();
  for (const removed of [
    "Full?",
    "Tap your favorite.",
    "A combo, your way",
    "Back to Churru",
    "El siguiente toque",
    "Toca tu favorito",
    "Volver a Churru",
  ])
    assert.ok(
      !builderCopy.includes(removed),
      `Removed builder copy: ${removed}`,
    );
  for (const border of await page
    .locator(".store-choice-section")
    .evaluateAll((nodes) =>
      nodes.map((n) => getComputedStyle(n).borderBottomWidth),
    ))
    assert.equal(border, "0px");
  assert.doesNotMatch(
    await page.locator(".store-mobile-bar strong").innerText(),
    /—/,
    "The initial price has no dash placeholder",
  );
  const groups = page.locator(".store-choice-section");
  assert.ok((await groups.count()) >= 3, "Live combo groups render");
  for (const section of await groups.all()) {
    const ordering = await section
      .locator(".store-choice-card")
      .evaluateAll((nodes) => nodes.map((node) => node.disabled));
    assert.deepEqual(
      ordering,
      [...ordering].sort((a, b) => Number(a) - Number(b)),
      "Sold-out choices stay at the end",
    );
    for (const badge of await section
      .locator(".store-choice-card:disabled [data-slot=badge]")
      .all())
      assert.equal(await badge.innerText(), "Agotado");
  }
  for (const section of await groups.all()) {
    const count = await section.locator(".store-group-count").innerText();
    const quantity = Number(count.match(/de (\d+)/)[1]);
    const available = section.locator(".store-choice-card:not(:disabled)");
    assert.ok(
      (await available.count()) > 0,
      "At least one option is available",
    );
    for (let i = 0; i < quantity; i++) await available.first().click();
    assert.match(
      await section.locator(".store-group-count").innerText(),
      new RegExp(`${quantity} de ${quantity}`),
    );
  }
  // Saturated repeated choices must be reversible, including the original
  // first slot. Use real available options only; no test stock is added.
  for (const section of await groups.all()) {
    const text = await section.locator(".store-group-count").innerText();
    const quantity = Number(text.match(/de (\d+)/)[1]);
    const options = section.locator(".store-choice-card:not(:disabled)");
    await options.first().click();
    assert.match(
      await section.locator(".store-group-count").innerText(),
      new RegExp(`0 de ${quantity}`),
      "A saturated card can clear its selection",
    );
    assert.equal(
      await page.locator(".store-mobile-bar .store-primary-cta").isDisabled(),
      true,
      "An incomplete combo cannot be added",
    );
    for (let i = 0; i < quantity; i++) await options.first().click();
    if (quantity === 2 && (await options.count()) > 1) {
      // Two A -> one A + one B -> two B: never add two units in one tap.
      await options.nth(1).click();
      assert.match(
        await options.first().getAttribute("aria-label"),
        /1 elegidos/,
      );
      assert.match(
        await options.nth(1).getAttribute("aria-label"),
        /1 elegidos/,
      );
      await options.nth(1).click();
      assert.equal(await options.first().getAttribute("aria-pressed"), "false");
      assert.match(
        await options.nth(1).getAttribute("aria-label"),
        /2 elegidos/,
      );
      // Reverse direction without pinning the first flavor.
      await options.first().click();
      assert.match(
        await options.first().getAttribute("aria-label"),
        /1 elegidos/,
      );
      assert.match(
        await options.nth(1).getAttribute("aria-label"),
        /1 elegidos/,
      );
      await options.first().click();
      assert.equal(await options.nth(1).getAttribute("aria-pressed"), "false");
      assert.match(
        await options.first().getAttribute("aria-label"),
        /2 elegidos/,
      );
      await options.first().click();
      assert.match(
        await section.locator(".store-group-count").innerText(),
        /0 de 2/,
      );
      await options.first().click();
      await options.first().click();
    }
    if (quantity === 1 && (await options.count()) > 1) {
      await options.nth(1).click();
      assert.equal(await options.first().getAttribute("aria-pressed"), "false");
      assert.equal(await options.nth(1).getAttribute("aria-pressed"), "true");
      await options.first().click();
    }
  }
  const add = page
    .locator(".store-mobile-bar")
    .getByRole("button", { name: /Añadir a la bolsa/ });
  await add.waitFor();
  await add.isEnabled();
  await page.screenshot({
    path: ".e2e/storefront/builder-mobile-before-quote.png",
    fullPage: true,
  });
  await page.waitForFunction(
    () =>
      !document.querySelector(".store-mobile-bar .store-primary-cta")?.disabled,
    {},
    { timeout: 20_000 },
  );
  const drinkOptions = page
    .locator('.store-choice-grid[data-single="true"]')
    .first()
    .locator(".store-choice-card:not(:disabled)");
  if ((await drinkOptions.count()) > 1) {
    const previousTotal = await page
      .locator(".store-mobile-bar strong")
      .innerText();
    await page.evaluate(() => {
      const bar = document.querySelector(".store-mobile-bar");
      const samples = [];
      const observer = new MutationObserver(() =>
        samples.push({
          price: bar.querySelector("strong").textContent,
          disabled: bar.querySelector(".store-primary-cta").disabled,
        }),
      );
      observer.observe(bar, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      window.__storefrontPriceCheck = { samples, observer };
    });
    await drinkOptions.nth(1).click();
    await page.waitForFunction(
      () =>
        !document.querySelector(".store-mobile-bar .store-primary-cta")
          ?.disabled,
      {},
      { timeout: 20_000 },
    );
    const priceSamples = await page.evaluate(() => {
      const check = window.__storefrontPriceCheck;
      check.observer.disconnect();
      delete window.__storefrontPriceCheck;
      return check.samples;
    });
    assert.ok(
      priceSamples.some(
        (sample) => sample.disabled && sample.price === previousTotal,
      ),
      "Keep the previous total visible while the current quote is not ready",
    );
    assert.ok(
      priceSamples.every((sample) => !sample.price.includes("—")),
      "No dash flashes during repricing",
    );
    assert.doesNotMatch(
      await page.locator(".store-mobile-bar strong").innerText(),
      /—/,
    );
    await drinkOptions.first().click();
    await page.waitForFunction(
      () =>
        !document.querySelector(".store-mobile-bar .store-primary-cta")
          ?.disabled,
      {},
      { timeout: 20_000 },
    );
  }
  await page.screenshot({
    path: ".e2e/storefront/builder-mobile.png",
    fullPage: true,
  });
  const savedComboPrice = await page
    .locator(".store-mobile-bar strong")
    .innerText();
  await add.click();
  await page.getByRole("dialog").waitFor();
  assert.equal(
    await page
      .locator(".storefront-drawer .store-summary-total strong")
      .innerText(),
    savedComboPrice,
    "Opening the bag retains the exact price already quoted for the saved combo",
  );
  assert.equal(
    await page.locator('[data-slot="drawer-popup"].storefront-drawer').count(),
    1,
  );
  assert.equal(await page.locator('[data-slot="sheet-content"]').count(), 0);
  assert.equal(
    await page
      .locator(".storefront-drawer")
      .getAttribute("data-swipe-direction"),
    "down",
  );
  await page.screenshot({ path: ".e2e/storefront/bag-mobile.png" });
  assert.equal(await page.locator(".store-bag-item").count(), 1);
  const savedBag = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("churru:bag:v1")),
  );
  const bagItem = page.locator(".store-bag-item").first();
  assert.ok((await bagItem.locator(".store-bag-thumbnail img").count()) > 0);
  const actionTrigger = bagItem.getByRole("button", {
    name: "Acciones del combo 1",
    exact: true,
  });
  assert.equal(await bagItem.getByRole("button").count(), 1);
  assert.equal(await actionTrigger.innerText(), "");
  await actionTrigger.click();
  await page
    .getByRole("menuitem", { name: "Editar combo", exact: true })
    .waitFor();
  assert.equal(await page.getByRole("menuitem").count(), 2);
  assert.equal(
    await page
      .getByRole("menuitem", { name: "Eliminar combo", exact: true })
      .getAttribute("data-variant"),
    "destructive",
  );
  await page.screenshot({ path: ".e2e/storefront/bag-actions-mobile.png" });
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
  const contentBox = await bagItem
    .locator(".store-bag-item-content")
    .boundingBox();
  const actionsBox = await bagItem
    .locator(".store-bag-item-actions")
    .boundingBox();
  assert.ok(
    contentBox && actionsBox && actionsBox.x >= contentBox.x + contentBox.width,
    "Icon actions sit beside the combo instead of below it",
  );
  await page.locator(".store-bag-breakdown").waitFor();
  assert.match(
    await page.locator(".store-bag-breakdown").innerText(),
    /Subtotal[\s\S]*Impuestos estimados/,
  );
  const cents = (text) =>
    Math.round(Number(text.replace(/[^\d,.-]/g, "").replace(",", ".")) * 100);
  const breakdown = await page
    .locator(".store-bag-breakdown dd")
    .allTextContents();
  assert.equal(
    breakdown.reduce((sum, amount) => sum + cents(amount), 0),
    cents(
      await page
        .locator(".storefront-drawer .store-summary-total strong")
        .innerText(),
    ),
    "Subtotal, taxes and any combo adjustment reconcile to the quoted total",
  );
  const totalStyle = await page
    .locator(".storefront-drawer .store-summary-total")
    .evaluate((row) => ({
      label: parseFloat(getComputedStyle(row.querySelector("span")).fontSize),
      amount: parseFloat(
        getComputedStyle(row.querySelector("strong")).fontSize,
      ),
      labelColor: getComputedStyle(row.querySelector("span")).color,
      amountColor: getComputedStyle(row.querySelector("strong")).color,
    }));
  assert.ok(totalStyle.label >= totalStyle.amount * 0.85);
  assert.notEqual(totalStyle.labelColor, totalStyle.amountColor);
  assert.equal(
    await page.getByRole("button", { name: "Agregar otro combo" }).count(),
    0,
  );
  await page.getByRole("button", { name: "Cerrar bolsa", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /Tu bolsa/ }).click();
  const mainDraft = await page.evaluate(
    () => JSON.parse(localStorage.getItem("churru:bag:v1")).picks,
  );
  await comboAction(0, "Editar combo");
  const editor = page.locator(".store-combo-editor");
  await editor.waitFor();
  assert.equal(
    await page.locator('[data-slot="drawer-popup"]').count(),
    2,
    "The editor is nested above the still-open bag",
  );
  assert.match(
    await editor.locator(".store-group-count").first().innerText(),
    /2 de 2/,
  );
  const alternateDrink = editor
    .locator(".store-choice-section")
    .nth(1)
    .locator('.store-choice-card:not(:disabled)[aria-pressed="false"]')
    .first();
  const alternateName = await alternateDrink
    .locator(".store-choice-name")
    .innerText();
  await alternateDrink.click();
  await editor.locator('strong[data-loading="false"]').waitFor();
  await page.screenshot({ path: ".e2e/storefront/bag-editor-mobile.png" });
  await editor
    .getByRole("button", { name: "Cancelar edición", exact: true })
    .click();
  await editor.waitFor({ state: "hidden" });
  assert.deepEqual(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("churru:bag:v1")).items,
    ),
    savedBag.items,
    "Cancel discards changes",
  );
  assert.equal(
    await actionTrigger.evaluate((button) => button === document.activeElement),
    true,
    "Closing the editor returns focus to its combo menu",
  );
  await comboAction(0, "Editar combo");
  await editor.waitFor();
  assert.equal(
    await editor
      .getByRole("button", { name: new RegExp(alternateName) })
      .getAttribute("aria-pressed"),
    "false",
    "Reopening starts from the saved choices",
  );
  await editor.getByRole("button", { name: new RegExp(alternateName) }).click();
  await editor
    .getByRole("button", { name: "Guardar cambios", exact: true })
    .click();
  await editor.waitFor({ state: "hidden" });
  assert.match(await bagItem.innerText(), new RegExp(alternateName));
  assert.deepEqual(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("churru:bag:v1")).picks,
    ),
    mainDraft,
    "Editing the bag does not overwrite the main builder draft",
  );
  await page.getByRole("button", { name: "Cerrar bolsa", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => window.scrollTo(0, 300));
  const headerBox = await page.locator(".store-header:visible").boundingBox();
  const summaryBox = await page.locator(".store-draft-summary").boundingBox();
  assert.ok(
    headerBox &&
      summaryBox &&
      summaryBox.y >= headerBox.y + headerBox.height + 20,
    "The sticky combo summary stays below the sticky header instead of sliding behind it",
  );
  await page.screenshot({
    path: ".e2e/storefront/summary-scrolled-desktop.png",
  });
  await page.screenshot({
    path: ".e2e/storefront/builder-desktop.png",
    fullPage: true,
  });
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Tu bolsa/ }).click();
  const desktopDrawer = page.locator(
    '[data-slot="drawer-popup"].storefront-drawer',
  );
  await desktopDrawer.waitFor();
  assert.equal(
    await desktopDrawer.getAttribute("data-swipe-direction"),
    "right",
  );
  const drawerBox = await desktopDrawer.boundingBox();
  assert.ok(
    drawerBox &&
      drawerBox.width <= 384.5 &&
      Math.abs(drawerBox.x + drawerBox.width - 1440) < 1,
    "Desktop drawer is anchored to the right edge",
  );
  assert.ok(
    drawerBox &&
      Math.abs(drawerBox.y) < 1 &&
      Math.abs(drawerBox.height - 1000) < 1,
    "Desktop drawer spans the viewport height",
  );
  await page.locator(".store-bag-breakdown").waitFor();
  await page.screenshot({ path: ".e2e/storefront/bag-desktop.png" });
  await comboAction(0, "Editar combo");
  await editor.waitFor();
  assert.equal(await editor.getAttribute("data-swipe-direction"), "right");
  await editor.locator('strong[data-loading="false"]').waitFor();
  await page.screenshot({ path: ".e2e/storefront/bag-editor-desktop.png" });
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "hidden" });
  assert.equal(
    await page.locator('[data-slot="drawer-popup"]').count(),
    1,
    "Escape closes only the nested editor",
  );
  await page.getByRole("button", { name: "Cerrar bolsa", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: /Tu bolsa/ }).click();
  assert.equal(
    await page.locator(".store-bag-item").count(),
    1,
    "Bag survives a reload",
  );
  await comboAction(0, "Eliminar combo");
  assert.equal(await page.locator(".store-bag-item").count(), 0);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.locator(".store-choice-card:not(:disabled)").first().click();
  await page
    .locator(".store-draft-actions")
    .getByRole("button", { name: "Empezar de nuevo", exact: true })
    .click();
  for (const section of await groups.all())
    assert.match(
      await section.locator(".store-group-count").innerText(),
      /^0 de/,
    );
  assert.equal(
    await page.locator(".store-draft-actions .store-reset-icon").isDisabled(),
    true,
  );
  await page.evaluate((bag) => {
    localStorage.setItem(
      "churru:bag:v1",
      JSON.stringify({ ...bag, items: Array(3).fill(bag.items[0]) }),
    );
  }, savedBag);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Tu bolsa/ }).click();
  await page.locator(".store-bag-breakdown").waitFor();
  assert.equal(await page.locator(".store-bag-item").count(), 3);
  const threeBefore = await page.evaluate(
    () => JSON.parse(localStorage.getItem("churru:bag:v1")).items,
  );
  await comboAction(1, "Editar combo");
  await editor.waitFor();
  const secondDrink = editor
    .locator(".store-choice-section")
    .nth(1)
    .locator('.store-choice-card:not(:disabled)[aria-pressed="false"]')
    .first();
  await secondDrink.click();
  await editor
    .getByRole("button", { name: "Guardar cambios", exact: true })
    .click();
  await editor.waitFor({ state: "hidden" });
  const threeAfter = await page.evaluate(
    () => JSON.parse(localStorage.getItem("churru:bag:v1")).items,
  );
  assert.deepEqual(threeAfter[0], threeBefore[0]);
  assert.notDeepEqual(threeAfter[1], threeBefore[1]);
  assert.deepEqual(threeAfter[2], threeBefore[2]);
  await page.screenshot({ path: ".e2e/storefront/bag-three-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () =>
      document
        .querySelector(".storefront-drawer")
        ?.getAttribute("data-swipe-direction") === "down",
  );
  const scrolling = await page
    .locator(".store-bag-scroll")
    .evaluate((body) => ({
      height: body.clientHeight,
      content: body.scrollHeight,
    }));
  assert.ok(
    scrolling.content > scrolling.height,
    "Multiple combos scroll while totals remain fixed",
  );
  assert.ok(
    await page.locator(".storefront-drawer .store-summary-total").isVisible(),
  );
  await page.screenshot({ path: ".e2e/storefront/bag-three-mobile.png" });
  await comboAction(0, "Eliminar combo");
  assert.equal(await page.locator(".store-bag-item").count(), 2);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Switch to English" }).click();
  await page.getByRole("heading", { name: "Build your combo." }).waitFor();
  if (await page.locator(".store-hero-motion").count())
    assert.equal(
      await page.locator(".store-hero-motion").getAttribute("data-cycle"),
      "0",
      "Reduced motion leaves the hero cycle unchanged",
    );
  assert.deepEqual(posters, [], "No posters requested by the storefront");
  assert.deepEqual(errors, [], "No browser runtime errors");
  console.log(
    "Storefront browser checks passed: responsive landing, live cards, repeats, bag/edit/remove/persistence, no posters, no runtime errors.",
  );
} finally {
  await browser.close();
}
