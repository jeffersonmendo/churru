// Local browser smoke test. Creates temporary Auth users and catalog records,
// then removes only those fixtures. Never reads service credentials into output.
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
const origin = process.env.ADMIN_TEST_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error("Refusing a non-local app URL");
const config = JSON.parse(
  execFileSync("supabase", ["status", "--output", "json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }),
);
if (!["localhost", "127.0.0.1"].includes(new URL(config.API_URL).hostname))
  throw new Error("Refusing a non-local database");
const supabase = createClient(config.API_URL, config.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const suffix = randomUUID().slice(0, 8);
const password = randomUUID() + "Aa!9";
const users = [];
let browser;
let debugPage;
function sql(query) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      "supabase_db_churru",
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-Atq",
    ],
    { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
}
async function makeUser(role) {
  const email = `admin-smoke-${role}-${suffix}@example.test`;
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  users.push(data.user.id);
  if (role !== "outsider")
    sql(
      `insert into churru_private.admin_members(user_id,role) values('${data.user.id}','${role}');`,
    );
  return email;
}
async function login(page, email) {
  await page.goto(origin + "/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
// Exercise real overflow at a short viewport, not a mocked scroll container.
async function assertFixedOverlayChrome(page, overlay, viewport) {
  const previousViewport = page.viewportSize();
  await page.setViewportSize(viewport);
  const footer = overlay.locator('[data-slot="form-overlay-footer"]');
  await expect(
    overlay.locator('[data-slot="form-overlay-body"] h3'),
  ).toHaveCount(0);
  for (const label of await overlay
    .locator('[data-slot="field-legend"], [data-slot="form-step-status"]')
    .all())
    await expect(label).toHaveClass(/sr-only/);
  await expect(footer).toBeInViewport();
  await overlay.evaluate(async (root) => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
    await Promise.all(
      root
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  await expect
    .poll(() =>
      footer.evaluate(
        (element) =>
          element.getBoundingClientRect().bottom <= window.innerHeight + 1,
      ),
    )
    .toBe(true);
  const layout = await overlay.evaluate((root) => {
    const header = root.querySelector(
      '[data-slot="dialog-header"], [data-slot="sheet-header"], [data-slot="drawer-header"]',
    );
    const footer = root.querySelector('[data-slot="form-overlay-footer"]');
    const body = root.querySelector('[data-slot="form-overlay-body"]');
    const beforeHeader = header.getBoundingClientRect();
    const beforeFooter = footer.getBoundingClientRect();
    body.scrollTop = body.scrollHeight;
    const afterHeader = header.getBoundingClientRect();
    const afterFooter = footer.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const result = {
      viewportHeight: window.innerHeight,
      headerTop: afterHeader.top,
      footerBottom: afterFooter.bottom,
      scrollTop: body.scrollTop,
      headerShift: Math.abs(beforeHeader.top - afterHeader.top),
      footerShift: Math.abs(beforeFooter.top - afterFooter.top),
      regionsDoNotOverlap:
        afterHeader.bottom <= bodyRect.top + 1 &&
        bodyRect.bottom <= afterFooter.top + 1,
      chromeInViewport:
        afterHeader.top >= 0 && afterFooter.bottom <= window.innerHeight + 1,
      chromeOutsideScroll: !body.contains(header) && !body.contains(footer),
      separators: root.querySelectorAll('[data-slot="separator"]').length,
      footerPosition: getComputedStyle(footer).position,
    };
    body.scrollTop = 0;
    return result;
  });
  if (
    layout.scrollTop <= 0 ||
    layout.headerShift > 1 ||
    layout.footerShift > 1 ||
    !layout.regionsDoNotOverlap ||
    !layout.chromeInViewport ||
    !layout.chromeOutsideScroll ||
    layout.separators ||
    layout.footerPosition !== "static"
  )
    throw new Error(
      "Overlay does not isolate scroll from static chrome: " +
        JSON.stringify(layout),
    );
  await page.setViewportSize(previousViewport);
}
try {
  const owner = await makeUser("owner");
  const kitchen = await makeUser("kitchen");
  const outsider = await makeUser("outsider");
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ??
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  debugPage = page;
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error") console.log("CONSOLE:", m.text().slice(0, 600));
  });
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("BROWSER ERROR:", e.message.slice(0, 700));
  });
  await page.goto(origin + "/admin");
  await expect(page).toHaveURL(/\/login/);
  await login(page, owner);
  await expect(
    page.getByRole("heading", { name: "A little clarity. A better day." }),
  ).toBeVisible({ timeout: 30000 });
  await page.screenshot({
    path: "/tmp/churru-admin-desktop.png",
    fullPage: true,
  });
  await page.locator("h1").click();
  const raised = await page
    .locator(
      '[data-slot="card"], [data-slot="button"], [data-slot="sidebar-inset"]',
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => getComputedStyle(node).boxShadow !== "none")
        .map((node) => node.getAttribute("data-slot")),
    );
  if (raised.length)
    throw new Error("Decorative shadows remain: " + raised.join(", "));
  console.log(
    "PASS: unauthenticated redirect, staff login, and flat primitives",
  );
  for (const section of [
    "orders",
    "kitchen",
    "pickups",
    "payments",
    "products",
    "combos",
    "inventory",
    "production",
    "customers",
    "analytics",
    "finances",
    "purchases",
    "notifications",
    "settings",
    "audit",
  ]) {
    await page.goto(origin + "/admin/" + section);
    await expect(page.locator("h1")).toBeVisible({ timeout: 30000 });
    await expect(
      page.getByText("We couldn't load the workspace", { exact: true }),
    ).toHaveCount(0);
  }
  console.log("PASS: all 16 admin modules load against real local RPCs");
  await page.goto(origin + "/admin/products");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Add category", exact: true }).click();
  let dialog = page.locator("[data-slot=dialog-content]");
  await dialog.getByLabel("Name", { exact: true }).fill("Smoke " + suffix);
  await dialog.getByLabel("URL slug").fill("smoke-" + suffix);
  await assertFixedOverlayChrome(page, dialog, { width: 1440, height: 360 });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  dialog = page.locator("[data-slot=sheet-content]");
  await dialog.getByRole("combobox", { name: "Category", exact: true }).click();
  await page
    .getByRole("option", { name: "Smoke " + suffix, exact: true })
    .click();
  await dialog.getByLabel("SKU", { exact: true }).fill("SMOKE-" + suffix);
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Test product " + suffix);
  await assertFixedOverlayChrome(page, dialog, { width: 1440, height: 360 });
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(
    "Test product " + suffix,
  );
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByLabel("Unit cost (USD)", { exact: true }).fill("1.50");
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  if (
    sql(
      `select count(*) from churru_private.products where sku='SMOKE-${suffix}';`,
    ) !== "0"
  )
    throw new Error("Wizard wrote a product before final submission");
  await page.screenshot({ path: "/tmp/churru-admin-sheet.png" });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  await page
    .getByRole("textbox", { name: "Filter loaded records" })
    .first()
    .fill("Test product " + suffix);
  await expect(
    page.getByRole("cell", { name: "Test product " + suffix, exact: true }),
  ).toBeVisible();
  await page.goto(origin + "/admin/inventory");
  await page
    .getByRole("button", { name: "Adjust inventory", exact: true })
    .click();
  dialog = page.locator("[data-slot=sheet-content]");
  await dialog.getByRole("combobox", { name: "Product", exact: true }).click();
  await page
    .getByRole("option", { name: "Test product " + suffix, exact: true })
    .click();
  await dialog.getByRole("combobox", { name: "Movement", exact: true }).click();
  await page.getByRole("option", { name: "Restock", exact: true }).click();
  await dialog.getByLabel("Unit change", { exact: true }).fill("3");
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByLabel("Reason", { exact: true }).fill("Browser smoke test");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  const units = sql(
    `select s.available from churru_private.stock s join churru_private.products p on p.id=s.product_id where p.sku='SMOKE-${suffix}';`,
  );
  if (units !== "3")
    throw new Error("Stock action did not record exactly 3 units");
  console.log(
    "PASS: category/product creation and audited inventory adjustment",
  );
  await page.goto(origin + "/admin/combos");
  await page
    .getByRole("button", { name: "Edit combo", exact: true })
    .first()
    .click();
  dialog = page.locator("[data-slot=sheet-content]");
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await expect(dialog.getByLabel("Group name", { exact: true })).toHaveCount(1);
  await dialog.getByLabel("Group name", { exact: true }).fill("Unsaved group");
  await dialog.getByRole("button", { name: "Next group", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Previous group", exact: true })
    .click();
  await expect(dialog.getByLabel("Group name", { exact: true })).toHaveValue(
    "Unsaved group",
  );
  await dialog.getByRole("tab", { name: /Allowed products/ }).click();
  await expect(dialog.getByRole("checkbox")).toHaveCount(4);
  const firstProduct = dialog.getByRole("checkbox").first();
  const wasChecked = await firstProduct.isChecked();
  await firstProduct.click();
  await dialog
    .getByRole("button", { name: "Next products", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Previous products", exact: true })
    .click();
  await expect(dialog.getByRole("checkbox").first()).toBeChecked({
    checked: !wasChecked,
  });
  const supplementButton = dialog
    .getByRole("button", { name: /^Edit supplement for/ })
    .first();
  const supplementLabel = await supplementButton.getAttribute("aria-label");
  await supplementButton.click();
  await dialog.getByLabel(/Supplement override.*\(USD\)/).fill("1.25");
  await dialog
    .getByRole("button", { name: "Back to products", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: supplementLabel, exact: true })
    .click();
  await expect(dialog.getByLabel(/Supplement override.*\(USD\)/)).toHaveValue(
    "1.25",
  );
  await dialog
    .getByRole("button", { name: "Back to products", exact: true })
    .click();
  await page.screenshot({ path: "/tmp/churru-admin-options.png" });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  console.log(
    "PASS: long forms preserve steps and edit one paginated group at a time",
  );
  await page.goto(origin + "/admin/orders");
  await page
    .getByRole("button", { name: "New manual order", exact: true })
    .click();
  dialog = page.locator("[data-slot=sheet-content]");
  await dialog.getByLabel("WhatsApp phone").fill("+15551234567");
  await assertFixedOverlayChrome(page, dialog, { width: 1440, height: 360 });
  await dialog.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Add combo", exact: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(dialog.getByLabel("WhatsApp phone")).toHaveValue("+15551234567");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + "/admin");
  await expect(page.locator("h1")).toBeVisible();
  await page.screenshot({
    path: "/tmp/churru-admin-mobile.png",
    fullPage: true,
  });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  if (overflow) throw new Error("Mobile layout has horizontal overflow");
  console.log("PASS: mobile workspace fits the viewport");
  await page
    .getByRole("button", { name: "Manage service", exact: true })
    .click();
  const mobileForm = page.locator('[data-slot="drawer-content"]');
  await expect(mobileForm).toBeVisible();
  await assertFixedOverlayChrome(page, mobileForm, { width: 390, height: 480 });
  await mobileForm
    .getByLabel("Business name", { exact: true })
    .fill("Unsaved mobile draft");
  await mobileForm.getByRole("button", { name: "Next", exact: true }).click();
  await expect(mobileForm.locator('[data-slot="form-step-status"]')).toHaveText(
    /Step 2 of 3:/,
  );
  await expect(
    mobileForm.locator('[data-slot="form-step-status"]'),
  ).toHaveClass(/sr-only/);
  await mobileForm.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    mobileForm.getByLabel("Business name", { exact: true }),
  ).toHaveValue("Unsaved mobile draft");
  await page.screenshot({ path: "/tmp/churru-admin-drawer.png" });
  await mobileForm
    .getByRole("button", { name: "Close form", exact: true })
    .click();
  await expect(mobileForm).toBeHidden();
  console.log(
    "PASS: dialogs, sheets, and drawers keep headers/actions fixed and scroll only the body, without separators",
  );
  await page.goto(origin + "/admin/combos");
  await page
    .getByRole("button", { name: "Edit combo", exact: true })
    .first()
    .click();
  await mobileForm.getByRole("button", { name: "Next", exact: true }).click();
  await mobileForm.getByRole("button", { name: "Next", exact: true }).click();
  await mobileForm.getByRole("tab", { name: /Allowed products/ }).click();
  await expect(mobileForm.getByRole("checkbox")).toHaveCount(2);
  await page.screenshot({
    path: "/tmp/churru-admin-mobile-options.png",
    animations: "disabled",
  });
  await mobileForm
    .getByRole("button", { name: "Close form", exact: true })
    .click();
  await expect(mobileForm).toBeHidden();
  await page
    .getByRole("button", { name: "Toggle Sidebar", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Open account menu", exact: true })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Change password", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCSS(
    "opacity",
    "1",
  );
  await page.screenshot({
    path: "/tmp/churru-admin-account-mobile.png",
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("button", { name: "Open account menu", exact: true })
    .click();
  await expect(
    page.getByRole("menuitem", { name: "Change password", exact: true }),
  ).toBeVisible();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/settings/);
  await page
    .getByRole("button", { name: "Open account menu", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login/);
  console.log("PASS: account dropdown settings and sign-out work");
  await context.close();
  const restricted = await browser.newContext();
  const restrictedPage = await restricted.newPage();
  debugPage = restrictedPage;
  await login(restrictedPage, kitchen);
  await expect(restrictedPage).toHaveURL(/\/admin\/kitchen/);
  await restrictedPage.goto(origin + "/admin/finances");
  await expect(restrictedPage).toHaveURL(/\/admin\/kitchen/);
  await restrictedPage
    .getByRole("button", { name: "Open account menu", exact: true })
    .click();
  await expect(
    restrictedPage.getByRole("menuitem", { name: "Settings", exact: true }),
  ).toHaveCount(0);
  await expect(
    restrictedPage.getByRole("menuitem", { name: "Sign out", exact: true }),
  ).toBeVisible();
  console.log(
    "PASS: kitchen staff cannot enter finance routes or account settings",
  );
  await restricted.close();
  const denied = await browser.newContext();
  const deniedPage = await denied.newPage();
  debugPage = deniedPage;
  await login(deniedPage, outsider);
  await expect(
    deniedPage.getByText("This account does not have active staff access."),
  ).toBeVisible();
  console.log("PASS: non-staff accounts cannot sign in to the workspace");
  await denied.close();
  if (errors.length) throw new Error("Browser errors: " + errors.join("; "));
  console.log("PASS: no uncaught browser runtime errors");
} catch (error) {
  if (debugPage && !debugPage.isClosed()) {
    console.log("Failure URL:", debugPage.url());
    console.log((await debugPage.locator("body").innerText()).slice(0, 4000));
    await debugPage.screenshot({
      path: "/tmp/churru-admin-failure.png",
      fullPage: true,
    });
  }
  throw error;
} finally {
  await browser?.close();
  for (const id of users) {
    sql(`begin;
      delete from churru_private.inventory_movements where actor_id='${id}';
      delete from churru_private.stock where product_id in(select id from churru_private.products where sku='SMOKE-${suffix}');
      delete from churru_private.products where sku='SMOKE-${suffix}';
      delete from churru_private.categories where slug='smoke-${suffix}';
      delete from churru_private.audit_log where actor_id='${id}';
      delete from churru_private.commands where actor='${id}';
      delete from churru_private.admin_members where user_id='${id}';commit;`);
    const { error } = await supabase.auth.admin.deleteUser(id);
    if (error) throw error;
  }
  console.log("Temporary local browser fixtures removed");
}
