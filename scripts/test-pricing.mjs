// Uses only the disposable stack owned by run-admin-e2e.mjs pricing.
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const workdir = process.env.CHURRU_E2E_WORKDIR;
const projectId = process.env.CHURRU_E2E_PROJECT_ID;
if (!workdir || !/^churru-e2e-[0-9a-f]{12}$/.test(projectId ?? ""))
  throw new Error(
    "Run node scripts/run-admin-e2e.mjs pricing to create an isolated test environment.",
  );
if (
  !readFileSync(join(workdir, "supabase/config.toml"), "utf8").includes(
    `project_id = "${projectId}"`,
  )
)
  throw new Error("Test workdir does not match the isolated Supabase project.");
const origin = process.env.ADMIN_TEST_URL;
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error("Refusing non-local app URL");
const config = JSON.parse(
  execFileSync(
    "supabase",
    ["status", "--workdir", workdir, "--output", "json"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ),
);
if (
  config.API_URL !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
  new URL(config.API_URL).port === "54321" ||
  new URL(config.DB_URL).port === "54322"
)
  throw new Error("Tests must never use the working database.");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const root = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
const password = randomUUID() + "Aa!9";
const suffix = randomUUID().slice(0, 8);
let browser;
let page;
const sql = (query) =>
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      `supabase_db_${projectId}`,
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
async function user(role) {
  const email = `service-${role}-${suffix}@example.test`;
  const { data, error } = await root.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  if (role !== "outsider")
    sql(
      `insert into churru_private.admin_members(user_id,role) values('${data.user.id}','${role}');`,
    );
  const client = createClient(config.API_URL, config.ANON_KEY, options);
  const login = await client.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  return { email, id: data.user.id, client };
}
async function rpc(client, name, args = {}) {
  const { data, error } = await client.schema("api").rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}
async function login(page, email) {
  await page.goto(origin + "/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
const items = [
  {
    combo_id: "30000000-0000-0000-0000-000000000001",
    quantity: 1,
    selections: [
      {
        group_id: "40000000-0000-0000-0000-000000000001",
        product_id: "20000000-0000-0000-0000-000000000001",
        quantity: 2,
      },
      {
        group_id: "40000000-0000-0000-0000-000000000002",
        product_id: "20000000-0000-0000-0000-000000000004",
        quantity: 1,
      },
      {
        group_id: "40000000-0000-0000-0000-000000000003",
        product_id: "20000000-0000-0000-0000-000000000099",
        quantity: 2,
      },
    ],
  },
];
try {
  const fixture = readFileSync(
    join(workdir, "supabase/tests/fixtures/backend.inc"),
    "utf8",
  ).replace(
    "\\ir catalog.inc",
    readFileSync(join(workdir, "supabase/tests/fixtures/catalog.inc"), "utf8"),
  );
  sql(`begin; ${fixture} commit;`);
  // Only one allowed churro makes the advertised minimum equal this selection.
  sql(
    "delete from churru_private.combo_options where product_id in ('20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003');",
  );
  const owner = await user("owner");
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ??
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: "en-US",
  });
  page = await context.newPage();
  await login(page, owner.email);
  await expect(page).toHaveURL(/\/admin\/service$/);
  await page.goto(origin + "/admin/products");
  await page
    .getByRole("row")
    .filter({ hasText: "CH-CHEESE" })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  let dialog = page.getByRole("dialog", { name: "Save product", exact: true });
  await expect(
    dialog.getByLabel("Supplement (USD)", { exact: true }),
  ).toHaveCount(0);
  await dialog.getByLabel("Selling price (USD)", { exact: true }).fill("6.00");
  await dialog
    .getByLabel("Product tax rate (%)", { exact: true })
    .fill("16.00");
  await expect(
    dialog.getByRole("switch", {
      name: "Tax included in selling price",
      exact: true,
    }),
  ).not.toBeChecked();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const quote = await rpc(owner.client, "quote_cart", { p_items: items });
  if (
    quote.subtotal_cents !== 1700 ||
    quote.tax_cents !== 192 ||
    quote.total_cents !== 1892
  )
    throw new Error("Product form did not update authoritative combo pricing.");
  await page.goto(origin + "/admin/combos");
  await expect(page.getByText("$18.92", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create combo", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Save combo", exact: true });
  await expect(
    dialog.getByLabel("Base price (USD)", { exact: true }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Add selection group", exact: true })
    .click();
  const group = page.getByRole("dialog", {
    name: "Selection groups",
    exact: true,
  });
  await expect(group.getByLabel(/Supplement override/)).toHaveCount(0);
  await group.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  console.log(
    "PASS: product form owns selling prices and taxes; combo total recalculates without legacy price controls",
  );

  await page.getByRole("button", { name: "Edit combo", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Save combo", exact: true });
  const adjustment = dialog.getByLabel("Combo price adjustment (%)", {
    exact: true,
  });
  await expect(adjustment).toHaveAttribute("min", "-100");
  await adjustment.fill("-10.00");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const discounted = await rpc(owner.client, "quote_cart", { p_items: items });
  if (
    discounted.subtotal_cents !== 1530 ||
    discounted.tax_cents !== 172 ||
    discounted.total_cents !== 1702
  )
    throw new Error(
      "Combo percentage did not adjust selling prices before product taxes.",
    );
  await expect(page.getByText("$17.02", { exact: true })).toBeVisible();
  await page.goto(origin + "/admin/service");
  await page
    .getByRole("button", { name: "New manual order", exact: true })
    .click();
  const manual = page.getByRole("dialog", {
    name: "New manual order",
    exact: true,
  });
  await manual.getByRole("button", { name: "Add combo", exact: true }).click();
  const comboEditor = page.getByRole("dialog", {
    name: "Configure this combo",
    exact: true,
  });
  await comboEditor
    .getByRole("button", { name: /^Choose / })
    .first()
    .click();
  await expect(comboEditor.getByText(/\$6\.26/)).toBeVisible();
  await expect(
    comboEditor.getByText("Price not configured", { exact: false }),
  ).toHaveCount(0);
  await comboEditor.screenshot({
    path: "/tmp/churru-adjusted-combo-editor.png",
    animations: "disabled",
  });
  const pricedCatalog = await rpc(owner.client, "admin_get_configuration");
  const productName = (sku) =>
    pricedCatalog.products.find((p) => p.sku === sku).name;
  await expect(comboEditor.getByText(/\+\$2\.70 per unit/)).toBeVisible();
  for (const sku of [
    "CH-CHEESE",
    "CH-CHEESE",
    "DR-MALTIN",
    "TEST-SAUCE",
    "TEST-SAUCE",
  ])
    await comboEditor
      .getByRole("button", { name: `Add ${productName(sku)}`, exact: true })
      .click();
  await comboEditor
    .getByRole("button", { name: "Save combo to order", exact: true })
    .click();
  await expect(manual.getByText("2 × $6.26", { exact: true })).toBeVisible();
  await expect(manual.getByText("1 × $7.20", { exact: true })).toBeVisible();
  await expect(manual.getByText("$12.52", { exact: true })).toBeVisible();
  await expect(
    manual.getByText("Combo total: $19.72", { exact: true }),
  ).toBeVisible();
  await manual
    .getByLabel("WhatsApp phone", { exact: true })
    .fill("+15550100003");
  await manual
    .getByLabel("Customer name", { exact: true })
    .fill("Itemized browser customer");
  await manual
    .getByRole("button", { name: "Review current total", exact: true })
    .click();
  await expect(manual.getByText("1 × $7.20", { exact: true })).toBeVisible();
  await expect(manual.getByText(/\+\$2\.70 per unit/)).toBeVisible();
  await manual.screenshot({
    path: "/tmp/churru-itemized-order-review.png",
    animations: "disabled",
  });
  await manual
    .getByRole("button", { name: "Back to order", exact: true })
    .click();
  await manual.getByRole("button", { name: "Cancel", exact: true }).click();
  console.log(
    "PASS: draft and approval summaries list unit prices, quantities, line totals and the Maltin price increase",
  );

  console.log(
    "PASS: manual combo editor shows configured adjusted unit prices, never a false missing-price label",
  );
  await page.goto(origin + "/admin/combos");
  await page.getByRole("button", { name: "Edit combo", exact: true }).click();
  await expect(adjustment).toHaveValue("-10.00");
  await adjustment.scrollIntoViewIfNeeded();
  await dialog.screenshot({
    path: "/tmp/churru-combo-percentage.png",
    animations: "disabled",
  });
  await adjustment.fill("0");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  console.log(
    "PASS: signed combo discount saves, recalculates product taxes and preview, and restores to zero",
  );

  await page.getByRole("button", { name: "Edit combo", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Dollars (USD)", exact: true })
    .click();
  const dollarAdjustment = dialog.getByLabel("Combo price adjustment (USD)", {
    exact: true,
  });
  await dollarAdjustment.fill("-2.001");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dollarAdjustment).toHaveAttribute("aria-invalid", "true");
  await dollarAdjustment.fill("-2");
  await expect(dialog.getByText(/Conversion base/)).toHaveCount(0);
  await dialog.screenshot({
    path: "/tmp/churru-combo-exact-dollar-adjustment.png",
    animations: "disabled",
  });
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const dollarDiscount = await rpc(owner.client, "quote_cart", {
    p_items: items,
  });
  if (
    dollarDiscount.items[0].price_adjustment_bps !== 0 ||
    dollarDiscount.items[0].price_adjustment_cents !== -200 ||
    dollarDiscount.total_cents !== quote.total_cents - 200 ||
    dollarDiscount.tax_cents !== quote.tax_cents
  )
    throw new Error(
      "Dollar discount must subtract exactly $2 after taxes, never an approximate percentage.",
    );
  await expect(page.getByText("$16.92", { exact: true })).toBeVisible();
  const exactDollarToken = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  await rpc(owner.client, "admin_create_manual_order", {
    p_key: randomUUID(), p_customer_name: "Exact dollar browser customer",
    p_phone: "+15550100004", p_items: items,
    p_quote_fingerprint: dollarDiscount.fingerprint,
    p_payment_method: "cash", p_tracking_token: exactDollarToken,
  });
  await page.goto(origin + `/track/${exactDollarToken}`);
  await expect(page.getByText("Combo adjustment", { exact: true })).toBeVisible();
  await expect(page.getByText("-$2.00", { exact: true })).toBeVisible();
  await expect(page.locator("dt").filter({ hasText: /^Total$/ }).locator("..").locator("dd")).toHaveText("$16.92");
  await page.screenshot({ path: "/tmp/churru-exact-dollar-receipt.png", animations: "disabled" });
  await page.goto(origin + "/admin/combos");

  await page.getByRole("button", { name: "Edit combo", exact: true }).click();
  await expect(dollarAdjustment).toHaveValue("-2.00");
  await expect(adjustment).toHaveCount(0);
  await dollarAdjustment.fill("2");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const dollarMarkup = await rpc(owner.client, "quote_cart", {
    p_items: items,
  });
  if (
    dollarMarkup.items[0].price_adjustment_bps !== 0 ||
    dollarMarkup.items[0].price_adjustment_cents !== 200 ||
    dollarMarkup.total_cents !== quote.total_cents + 200
  )
    throw new Error(
      "Positive dollar adjustment must add exactly $2 to the final total.",
    );
  await page.getByRole("button", { name: "Edit combo", exact: true }).click();
  await expect(dollarAdjustment).toHaveValue("2.00");
  await dialog
    .getByRole("button", { name: "Percentage (%)", exact: true })
    .click();
  await expect(adjustment).toHaveValue("0.00");
  await adjustment.fill("0");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  console.log(
    "PASS: exact signed dollar adjustments save, reopen as dollars and change final taxed totals by exactly $2",
  );

  await page.goto(origin + "/admin/settings");
  await page
    .getByRole("button", { name: "Edit operation", exact: true })
    .click();
  dialog = page.getByRole("dialog", {
    name: "Business operation",
    exact: true,
  });
  await expect(dialog.getByLabel("Tax rate (%)", { exact: true })).toHaveCount(
    0,
  );
  await dialog
    .getByLabel("Internal tax reserve (%)", { exact: true })
    .fill("25.00");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const afterReserve = await rpc(owner.client, "quote_cart", {
    p_items: items,
  });
  if (
    afterReserve.total_cents !== quote.total_cents ||
    afterReserve.fingerprint !== quote.fingerprint
  )
    throw new Error(
      "Internal reserve changed the customer charge or quote approval.",
    );
  const configuration = await rpc(owner.client, "admin_get_configuration");
  if (configuration.business.tax_reserve_bps !== 2500)
    throw new Error("Reserve setting was not persisted.");
  console.log(
    "PASS: internal reserve is editable in settings and never changes customer pricing",
  );

  // Tracking omits fiscal breakdown when no product tax is charged and never
  // displays the internal reserve; added product tax still has its own breakdown.
  const makeOrder = async (token, receiptItems = items) => {
    const q = await rpc(owner.client, "quote_cart", { p_items: receiptItems });
    return rpc(owner.client, "admin_create_manual_order", {
      p_key: randomUUID(),
      p_customer_name: "Pricing browser customer",
      p_phone: "+15550100001",
      p_items: receiptItems,
      p_quote_fingerprint: q.fingerprint,
      p_payment_method: "cash",
      p_tracking_token: token,
    });
  };
  const token =
    randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  await makeOrder(token);
  await page.goto(origin + `/track/${token}`);
  await expect(page.locator("#tracking-selection-title")).toBeVisible();
  await expect(page.locator("dt").filter({ hasText: /^Tax$/ })).toHaveCount(1);
  await expect(
    page.getByText(/Internal tax reserve|Estimated internal tax reserve/),
  ).toHaveCount(0);
  sql(
    "update churru_private.products set tax_rate_bps=0 where sku='CH-CHEESE';",
  );
  const noTaxToken =
    randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");
  const maltinItems = structuredClone(items);
  maltinItems[0].selections[1].product_id =
    "20000000-0000-0000-0000-000000000007";
  await makeOrder(noTaxToken, maltinItems);
  await page.goto(origin + `/track/${noTaxToken}`);
  await expect(
    page.locator("dt").filter({ hasText: /^Tax$|^Subtotal$/ }),
  ).toHaveCount(0);
  await expect(page.getByText("$20.00", { exact: true })).not.toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#tracking-selection-title")).toBeVisible();
  await expect(page.getByText("2 × $6.00", { exact: true })).toBeVisible();
  await expect(page.getByText("1 × $8.00", { exact: true })).toBeVisible();
  await expect(page.getByText(/\+\$3\.00 per unit/)).toBeVisible();
  await expect(
    page.locator("dt").filter({ hasText: /^Tax$|^Subtotal$/ }),
  ).toHaveCount(0);
  await page
    .locator('section[aria-labelledby="tracking-selection-title"]')
    .screenshot({
      path: "/tmp/churru-product-pricing-tracking.png",
      animations: "disabled",
    });
  console.log(
    "PASS: tracking shows real added taxes, omits a zero-tax breakdown, and never displays the internal reserve",
  );
  await page.goto(origin + "/admin/products");
  await page
    .getByRole("row")
    .filter({ hasText: "CH-CHEESE" })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Save product", exact: true });
  await dialog
    .getByLabel("Product tax rate (%)", { exact: true })
    .fill("9.875");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole("row")
    .filter({ hasText: "CH-CHEESE" })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expect(
    dialog.getByLabel("Product tax rate (%)", { exact: true }),
  ).toHaveValue("9.875");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  console.log(
    "PASS: three-decimal sales tax survives form save and reload without rounding",
  );
  await page.goto(origin + "/admin/finances");
  await expect(
    page.getByText("Estimated internal tax reserve", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Available after reserve", { exact: true }),
  ).toBeVisible();
  console.log(
    "PASS: finances separates estimated profit, internal reserve, and available funds",
  );
} catch (error) {
  if (page)
    await page
      .screenshot({
        path: "/tmp/churru-product-pricing-failure.png",
        fullPage: true,
      })
      .catch(() => {});
  throw error;
} finally {
  await browser?.close();
}
