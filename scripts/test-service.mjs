// Uses only the disposable stack owned by run-admin-e2e.mjs service.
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
    "Run node scripts/run-admin-e2e.mjs service to create an isolated test environment.",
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
let orderNumber = 0;
async function order(owner, method = "cash", phone, customerName) {
  const quote = await rpc(owner.client, "quote_cart", { p_items: items });
  return rpc(owner.client, "admin_create_manual_order", {
    p_key: randomUUID(),
    p_customer_name: customerName,
    p_phone: phone ?? `+1555010${String(++orderNumber).padStart(4, "0")}`,
    p_items: items,
    p_quote_fingerprint: quote.fingerprint,
    p_payment_method: method,
    p_tracking_token:
      randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
  });
}
const panel = (target = page) =>
  target.locator('[data-slot="drawer-popup"][data-open]');
async function closePanel(target = page) {
  if (await panel(target).count()) {
    await panel(target)
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(panel(target)).toHaveCount(0);
  }
}
const selectedCards = new WeakMap();
async function openCard(locator, target = page) {
  selectedCards.set(target, locator);
  await closePanel(target);
  await locator.getByRole("button").click();
  await expect(panel(target).locator("[data-order-drawer]")).toBeVisible();
}
async function confirmNext(label, target = page) {
  await panel(target).getByRole("button", { name: label, exact: true }).click();
  await panel(target)
    .getByRole("button", { name: `Confirm: ${label}`, exact: true })
    .click();
  await expect(panel(target)).toHaveCount(0);
  if (label !== "Mark delivered")
    await openCard(selectedCards.get(target), target);
}
async function savePanelForm() {
  await panel()
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await panel()
    .getByRole("button", { name: /^Confirm:/ })
    .click();
  await expect(panel()).toHaveCount(0);
  await openCard(selectedCards.get(page));
}
async function savePayment(page) {
  if (await panel(page).count()) {
    await savePanelForm();
    return;
  }
  const dialog = page.getByRole("dialog", {
    name: "Verify received payment",
    exact: true,
  });
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(dialog).toBeHidden({ timeout: 8000 });
}
try {
  // Fixtures are safe here only because the isolated identity guards passed.
  const fixture = readFileSync(
    join(workdir, "supabase/tests/fixtures/backend.inc"),
    "utf8",
  ).replace(
    "\\ir catalog.inc",
    readFileSync(join(workdir, "supabase/tests/fixtures/catalog.inc"), "utf8"),
  );
  sql(fixture);
  const owner = await user("owner");
  const kitchen = await user("kitchen");
  const outsider = await user("outsider");
  await outsider.client.realtime.setAuth();
  const denied = outsider.client.channel("churru:staff:updates", {
    config: { private: true },
  });
  const unauthorized = await new Promise((resolve) => {
    const timeout = setTimeout(() => resolve("timeout"), 10000);
    denied.subscribe((status) => {
      if (["CHANNEL_ERROR", "TIMED_OUT", "SUBSCRIBED"].includes(status)) {
        clearTimeout(timeout);
        resolve(status);
      }
    });
  });
  if (unauthorized !== "CHANNEL_ERROR")
    throw new Error(
      `Non-staff private subscription was not rejected: ${unauthorized}`,
    );
  await outsider.client.removeAllChannels();
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ??
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  page.on("pageerror", (error) =>
    console.error("BROWSER ERROR:", error.message),
  );
  await login(page, owner.email);
  await expect(page).toHaveURL(/\/admin\/service$/);
  await expect(
    page.locator('[data-service-summary] > [data-slot="card"]'),
  ).toHaveCount(4, {
    timeout: 15000,
  });
  const cash = await order(owner);
  const cashCard = page.locator(`[data-order-id="${cash.order_id}"]`);
  await expect(cashCard).toBeVisible({ timeout: 8000 });
  await openCard(cashCard);
  for (const label of [
    "Accept cash order",
    "Start preparing",
    "Start packing",
    "Ready for pickup",
  ])
    await confirmNext(label);
  await expect(
    panel().getByRole("button", { name: "Mark delivered", exact: true }),
  ).toHaveCount(0);
  await panel()
    .getByRole("button", { name: "Collect cash", exact: true })
    .click();
  await savePayment(page);
  await confirmNext("Mark delivered");
  await closePanel();
  await expect(cashCard).toHaveCount(0, { timeout: 8000 });
  await expect(page).toHaveURL(/\/admin\/service$/);
  console.log(
    "PASS: cash confirmation, frying, packing, collection and delivery without page navigation",
  );
  const zelle = await order(owner, "zelle", undefined, "Service Customer");
  const zelleCard = page.locator(`[data-order-id="${zelle.order_id}"]`);
  await openCard(zelleCard);
  await panel()
    .getByRole("button", { name: "Record reported transfer", exact: true })
    .click();
  const declarationDialog = panel();
  await expect(declarationDialog.getByLabel(/^Transfer sender/)).toHaveValue(
    "Service Customer",
  );
  await expect(
    declarationDialog.locator('output[aria-label="Transfer amount"]'),
  ).toHaveText("$15.00");
  await expect(
    declarationDialog.getByRole("spinbutton", { name: /^Transfer amount/ }),
  ).toHaveCount(0);
  await expect(declarationDialog.getByLabel(/^Reason/)).toHaveCount(0);
  await declarationDialog
    .getByLabel(/^Transfer sender/)
    .fill("Service bank payer");
  await savePanelForm();
  await expect(
    panel().getByRole("button", { name: "Verify funds", exact: true }),
  ).toBeVisible({ timeout: 8000 });
  await expect(
    panel().getByRole("button", { name: "Start preparing", exact: true }),
  ).toHaveCount(0);
  await panel()
    .getByRole("button", { name: "Verify funds", exact: true })
    .click();
  const payer = panel().getByLabel(/^Verified payer name/);
  await expect(payer).toHaveValue("Service bank payer");
  await payer.fill("Preserved while another order arrives");
  const concurrent = await order(owner);
  await page.waitForTimeout(600);
  await expect(payer).toHaveValue("Preserved while another order arrives");
  await panel().getByRole("button", { name: "Cancel", exact: true }).click();
  await closePanel();
  await expect(
    page.locator(`[data-order-id="${concurrent.order_id}"]`),
  ).toBeVisible({ timeout: 8000 });
  await openCard(zelleCard);
  await panel()
    .getByRole("button", { name: "Verify funds", exact: true })
    .click();
  await savePayment(page);
  await expect(
    panel().getByRole("button", { name: "Start preparing", exact: true }),
  ).toBeVisible({ timeout: 8000 });
  await closePanel();
  console.log(
    "PASS: realtime transfer declarations, bank verification and preservation of open forms",
  );
  const kitchenContext = await browser.newContext();
  const kitchenPage = await kitchenContext.newPage();
  await login(kitchenPage, kitchen.email);
  await expect(kitchenPage).toHaveURL(/\/admin\/kitchen$/);
  await expect(
    kitchenPage.getByText(
      `Order #${String(zelle.order_number).padStart(5, "0")}`,
      { exact: true },
    ),
  ).toBeVisible({ timeout: 8000 });
  await rpc(owner.client, "admin_advance_order", {
    p_key: randomUUID(),
    p_order: zelle.order_id,
    p_target: "preparing",
  });
  await openCard(
    kitchenPage.locator(`[data-order-id="${zelle.order_id}"]`),
    kitchenPage,
  );
  await expect(
    panel(kitchenPage).getByRole("button", {
      name: "Start packing",
      exact: true,
    }),
  ).toBeVisible({ timeout: 8000 });
  await closePanel(kitchenPage);
  await kitchenPage.goto(origin + "/admin/service");
  await expect(kitchenPage).toHaveURL(/\/admin\/kitchen$/);
  console.log(
    "PASS: separate kitchen session updates automatically without gaining service or bank access",
  );
  const inventoryContext = await browser.newContext({
    storageState: await context.storageState(),
  });
  const inventoryPage = await inventoryContext.newPage();
  await inventoryPage.goto(origin + "/admin/inventory");
  const drink = "20000000-0000-0000-0000-000000000004";
  const inventoryBefore = await rpc(owner.client, "admin_get_inventory");
  const before = inventoryBefore.balances.find(
    (p) => p.product_id === drink,
  ).on_hand;
  await rpc(owner.client, "admin_record_purchase", {
    p_key: randomUUID(),
    p_supplier: null,
    p_date: new Date().toISOString().slice(0, 10),
    p_items: [{ product_id: drink, quantity: 7, unit_cost_cents: 50 }],
  });
  const stockPanel = inventoryPage.getByRole("region", {
    name: "Stock balances",
    exact: true,
  });
  await stockPanel
    .getByRole("textbox", { name: "Filter loaded records", exact: true })
    .fill("Coca-Cola");
  const drinkRow = stockPanel
    .getByRole("row")
    .filter({
      has: inventoryPage.getByRole("cell", { name: "Coca-Cola", exact: true }),
    })
    .first();
  await expect(drinkRow.getByRole("cell").nth(2)).toHaveText(
    String(before + 7),
    { timeout: 8000 },
  );
  console.log("PASS: inventory updates from purchases made in another session");
  // Board columns own their scroll; horizontal overflow never expands the page.
  const preparingBefore = (
    await rpc(owner.client, "admin_get_service")
  ).orders.filter((o) => o.kitchen_status === "preparing").length;
  const boardOrders = [];
  for (let i = 0; i < 10; i++) {
    const item = await order(owner);
    await rpc(owner.client, "admin_accept_manual_cash", {
      p_key: randomUUID(),
      p_order: item.order_id,
    });
    await rpc(owner.client, "admin_advance_order", {
      p_key: randomUUID(),
      p_order: item.order_id,
      p_target: "preparing",
    });
    boardOrders.push(item);
  }
  const packing = boardOrders.shift();
  await rpc(owner.client, "admin_advance_order", {
    p_key: randomUUID(),
    p_order: packing.order_id,
    p_target: "packing",
  });
  await expect(
    page.locator(`[data-lane="packing"] [data-order-id="${packing.order_id}"]`),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-lane="preparing"] [data-order-id]'),
  ).toHaveCount(9 + preparingBefore);
  const laneViewports = page.locator(
    '[data-lane-scroll] > [data-slot="scroll-area-viewport"]',
  );
  await laneViewports.evaluateAll((elements) =>
    elements.forEach((el) => {
      el.scrollTop = 0;
    }),
  );
  await page
    .locator(
      '[data-lane="preparing"] [data-lane-scroll] > [data-slot="scroll-area-viewport"]',
    )
    .evaluate((el) => {
      el.scrollTop = 150;
    });
  const workspaceGeometry = await page.evaluate(() => {
    const board = document.querySelector(
      '[data-order-board] > [data-slot="scroll-area-viewport"]',
    );
    const heading = document.querySelector("h1").getBoundingClientRect();
    const before = { left: heading.left, top: heading.top };
    board.scrollLeft = 350;
    const after = document.querySelector("h1").getBoundingClientRect();
    return {
      before,
      after: { left: after.left, top: after.top },
      pageWidth: document.documentElement.scrollWidth,
      width: innerWidth,
      pageHeight: document.documentElement.scrollHeight,
      height: innerHeight,
      boardLeft: board.scrollLeft,
    };
  });
  if (
    workspaceGeometry.pageWidth > workspaceGeometry.width + 1 ||
    workspaceGeometry.pageHeight > workspaceGeometry.height + 1 ||
    workspaceGeometry.boardLeft < 100 ||
    JSON.stringify(workspaceGeometry.before) !==
      JSON.stringify(workspaceGeometry.after)
  )
    throw new Error(
      `Board scrolling moves or expands the workspace: ${JSON.stringify(workspaceGeometry)}`,
    );
  const scrolls = await laneViewports.evaluateAll((elements) =>
    elements.map((el) => ({
      lane: el.closest("[data-lane]").dataset.lane,
      top: el.scrollTop,
      height: el.clientHeight,
      total: el.scrollHeight,
      mask: getComputedStyle(el).maskImage,
    })),
  );
  if (
    scrolls.find((s) => s.lane === "preparing").top < 100 ||
    scrolls.some((s) => s.lane !== "preparing" && s.top !== 0)
  )
    throw new Error("Lane scrolling is not independent");
  if (scrolls.some((s) => s.mask === "none"))
    throw new Error("Vertical lane scrolling must keep its scroll-aware fade");
  await expect(
    page.locator(
      '[data-lane="preparing"] [data-lane-scroll] > [data-slot="scroll-area-scrollbar"]',
    ),
  ).toBeHidden();
  await expect(
    page.locator(".order-lane-heading svg, .order-lane-heading p"),
  ).toHaveCount(0);
  await expect(
    page.locator(
      '[data-order-board] > [data-slot="scroll-area-scrollbar"][data-orientation="horizontal"]',
    ),
  ).toHaveCount(1);
  await expect(
    page.locator('[data-order-board] > [data-slot="scroll-area-viewport"]'),
  ).toHaveClass(/scroll-fade-x/);
  await expect(
    page.getByRole("button", { name: /Start.*batch|cooking batch/i }),
  ).toHaveCount(0);
  // An arbitrary sender is scoped to one declaration, never a future default.
  const payerPhone = sql(
    `select c.whatsapp_phone from churru_private.customers c join churru_private.orders o on o.customer_id=c.id where o.id='${zelle.order_id}'`,
  );
  const overrideOrder = await order(owner, "zelle", payerPhone);
  await openCard(page.locator(`[data-order-id="${overrideOrder.order_id}"]`));
  await panel()
    .getByRole("button", { name: "Record reported transfer", exact: true })
    .click();
  await expect(declarationDialog.getByLabel(/^Transfer sender/)).toHaveValue(
    "Service Customer",
  );
  await declarationDialog.getByLabel(/^Transfer sender/).fill("asdasd");
  await declarationDialog
    .getByRole("button", { name: "Change amount", exact: true })
    .click();
  await declarationDialog
    .getByRole("spinbutton", { name: /^Transfer amount/ })
    .fill("10.00");
  await savePanelForm();
  const repeatZelle = await order(owner, "zelle", payerPhone);
  const repeatCard = page.locator(`[data-order-id="${repeatZelle.order_id}"]`);
  await openCard(repeatCard);
  await panel()
    .getByRole("button", { name: "Record reported transfer", exact: true })
    .click();
  await expect(declarationDialog.getByLabel(/^Transfer sender/)).toHaveValue(
    "Service Customer",
  );
  await declarationDialog
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  const separateCustomer = await order(
    owner,
    "zelle",
    "+15558880002",
    "Another Customer",
  );
  await openCard(
    page.locator(`[data-order-id="${separateCustomer.order_id}"]`),
  );
  await panel()
    .getByRole("button", { name: "Record reported transfer", exact: true })
    .click();
  await expect(declarationDialog.getByLabel(/^Transfer sender/)).toHaveValue(
    "Another Customer",
  );
  await declarationDialog
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  const customerAfterDeclaration = await rpc(
    owner.client,
    "admin_find_customer",
    { p_phone: payerPhone },
  );
  if (customerAfterDeclaration.name !== "Service Customer")
    throw new Error("Transfer sender changed the customer profile");
  console.log(
    "PASS: configured customer prefill, per-transfer sender edits, and isolation across later orders and other customers",
  );
  // Fully paid late transfers need review, never another declaration for $0.
  const paidReviewOrder = await order(
    owner,
    "zelle",
    undefined,
    "Paid Review Customer",
  );
  sql(
    `update churru_private.orders set reservation_expires_at=now()-interval '1 minute' where id='${paidReviewOrder.order_id}';`,
  );
  const lateDeclaration = await rpc(
    owner.client,
    "admin_record_zelle_declaration",
    {
      p_key: randomUUID(),
      p_order: paidReviewOrder.order_id,
      p_payer_name: "Late review payer",
      p_amount_cents: 1500,
    },
  );
  await rpc(owner.client, "admin_record_payment", {
    p_key: randomUUID(),
    p_order: paidReviewOrder.order_id,
    p_amount_cents: 1500,
    p_declaration: lateDeclaration.declaration_id,
    p_payer_name: "Late review payer",
    p_bank_date: sql("select (now() at time zone 'America/Los_Angeles')::date"),
  });
  const paidReviewCard = page.locator(
    `[data-order-id="${paidReviewOrder.order_id}"]`,
  );
  await openCard(paidReviewCard);
  await expect(
    panel().getByRole("button", {
      name: "Resolve payment review",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    panel().getByRole("button", {
      name: "Record reported transfer",
      exact: true,
    }),
  ).toHaveCount(0);
  await panel()
    .getByRole("button", { name: "Resolve payment review", exact: true })
    .click();
  await savePanelForm();
  await expect(
    panel().getByRole("button", {
      name: "Start preparing",
      exact: true,
    }),
  ).toBeVisible();
  console.log(
    "PASS: transfer amount comes from the order, optional amount corrections work, and a fully paid review is resolved without a zero-value declaration",
  );
  // Tracking remains inside the detailed panel, never on the compact card.
  await openCard(repeatCard);
  await expect(
    panel().getByRole("button", { name: "View order", exact: true }),
  ).toBeVisible();
  const popupPromise = page.waitForEvent("popup");
  await panel()
    .getByRole("button", { name: "Open tracking", exact: true })
    .click();
  const trackingPage = await popupPromise;
  await expect(trackingPage).toHaveURL(/\/track\/[A-Za-z0-9_-]+$/);
  await trackingPage.close();
  await closePanel();
  console.log(
    "PASS: independent board/column scrolling preserves the workspace heading and viewport bounds",
  );
  // Reproduce the reported manual checkout with complete selections, in Spanish.
  // Only this disposable stack is closed/reopened; the working business is untouched.
  const copy = JSON.parse(
    readFileSync(join(workdir, "app/messages/es.json"), "utf8"),
  ).App;
  const manualContext = await browser.newContext({
    storageState: await context.storageState(),
    viewport: { width: 1440, height: 1000 },
  });
  await manualContext.addCookies([
    { name: "NEXT_LOCALE", value: "es", url: origin },
  ]);
  const manualPage = await manualContext.newPage();
  const manualTranslationErrors = [];
  manualPage.on("console", (message) => {
    if (
      message.type() === "error" &&
      message.text().includes("MISSING_MESSAGE")
    )
      manualTranslationErrors.push(message.text());
  });
  await manualPage.goto(origin + "/admin/service");
  await manualPage
    .getByRole("button", { name: copy.newManualOrder, exact: true })
    .click();
  const manualDialog = manualPage.getByRole("dialog", {
    name: copy.newManualOrder,
    exact: true,
  });
  await manualDialog
    .getByLabel(copy.whatsappPhone, { exact: true })
    .fill("+15550999999");
  await manualDialog
    .getByLabel(copy.customerName, { exact: true })
    .fill("Manual Customer");
  sql(
    "update churru_private.stock set on_hand=reserved+committed where product_id='20000000-0000-0000-0000-000000000002';",
  );
  sql(
    `update churru_private.products set image_url='${origin}/logo.png' where id='20000000-0000-0000-0000-000000000001';`,
  );
  await manualDialog
    .getByRole("button", { name: copy.addCombo, exact: true })
    .click();
  const comboEditor = manualPage.getByRole("dialog", {
    name: copy.configureThisCombo,
    exact: true,
  });
  await comboEditor
    .getByRole("button", { name: "Elegir Churru Combo", exact: true })
    .click();
  await expect(
    comboEditor.getByRole("button", {
      name: copy.saveComboToOrder,
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    comboEditor.getByRole("button", {
      name: "Agregar Ham and cheese churro",
      exact: true,
    }),
  ).toBeDisabled();
  const emptyProduct = comboEditor
    .locator('[data-slot="item"]')
    .filter({ hasText: "Ham and cheese churro" });
  await expect(emptyProduct).toContainText("0 disponibles");
  await expect(
    comboEditor.getByRole("img", { name: "Cheese churro", exact: true }),
  ).toBeVisible();
  for (const product of [
    "Cheese churro",
    "Cheese churro",
    "Coca-Cola",
    "Test sauce",
    "Test sauce",
  ])
    await comboEditor
      .getByRole("button", { name: `Agregar ${product}`, exact: true })
      .click();
  await expect(
    comboEditor.getByRole("button", {
      name: "Agregar Cheese churro",
      exact: true,
    }),
  ).toBeDisabled();
  await comboEditor
    .getByRole("button", { name: copy.saveComboToOrder, exact: true })
    .click();
  await expect(comboEditor).toBeHidden();
  await expect(
    manualDialog.getByRole("button", { name: copy.editCombo, exact: true }),
  ).toBeVisible();
  await expect(
    manualDialog.getByLabel(copy.whatsappPhone, { exact: true }),
  ).toHaveValue("5550999999");
  await manualDialog
    .getByRole("button", { name: copy.editCombo, exact: true })
    .click();
  await comboEditor
    .getByRole("button", { name: "Quitar Cheese churro", exact: true })
    .click();
  await comboEditor
    .getByRole("button", { name: copy.cancel, exact: true })
    .click();
  await manualDialog
    .getByRole("button", { name: copy.editCombo, exact: true })
    .click();
  await expect(
    comboEditor.getByRole("button", {
      name: copy.saveComboToOrder,
      exact: true,
    }),
  ).toBeEnabled();
  await manualPage.screenshot({
    path: "/tmp/churru-manual-combo-desktop.png",
    animations: "disabled",
  });
  await comboEditor
    .getByRole("button", { name: copy.cancel, exact: true })
    .click();
  await manualDialog
    .getByRole("button", { name: copy.reviewCurrentTotal, exact: true })
    .click();
  await manualDialog
    .getByRole("checkbox", {
      name: copy.theCustomerApprovedThisExactSelectionAndTotal,
      exact: true,
    })
    .check();
  sql(
    "update churru_private.products set sale_price_cents=600 where sku='DR-COKE';",
  );
  // Live catalog changes revoke approval without discarding the draft order.
  await expect(
    manualDialog.getByRole("button", {
      name: copy.reviewCurrentTotal,
      exact: true,
    }),
  ).toBeVisible({ timeout: 20000 });
  await manualDialog
    .getByRole("button", { name: copy.reviewCurrentTotal, exact: true })
    .click();
  await manualDialog
    .getByRole("checkbox", {
      name: copy.theCustomerApprovedThisExactSelectionAndTotal,
      exact: true,
    })
    .check();
  for (const mode of ["closed", "open"]) {
    sql(
      `update churru_private.business_settings set launch_ready=false,operating_mode='${mode}';`,
    );
    await manualDialog
      .getByRole("button", {
        name: copy.createOrderAndReserveInventory,
        exact: true,
      })
      .click();
    await expect(
      manualPage
        .getByText(copy.manualOrderBusinessNotAccepting, { exact: true })
        .first(),
    ).toBeVisible();
    await expect(manualDialog).toBeVisible();
    if (
      sql(
        "select count(*) from churru_private.orders o join churru_private.customers c on c.id=o.customer_id where c.whatsapp_phone='+15550999999';",
      ) !== "0"
    )
      throw new Error("Rejected manual checkout created an order");
    const errorsToDismiss = manualPage
      .locator('[data-slot="toast"]:not([data-ending-style])')
      .filter({ hasText: copy.manualOrderBusinessNotAccepting });
    while (await errorsToDismiss.count()) {
      await errorsToDismiss
        .last()
        .getByRole("button", { name: copy.closeToast, exact: true })
        .click();
    }
    await expect(errorsToDismiss).toHaveCount(0);
  }
  // Follow the exact continuation named in the error, in a second tab.
  const settingsPage = await manualContext.newPage();
  await settingsPage.goto(origin + "/admin/settings");
  await settingsPage
    .getByRole("button", { name: copy.editOperation, exact: true })
    .click();
  const businessDialog = settingsPage.getByRole("dialog", {
    name: copy.businessOperation,
    exact: true,
  });
  await businessDialog
    .getByRole("switch", { name: copy.launchSetupIsComplete, exact: true })
    .check();
  await businessDialog
    .getByRole("combobox", { name: copy.operation, exact: true })
    .click();
  await settingsPage
    .getByRole("option", { name: "Abierto", exact: true })
    .click();
  await businessDialog
    .getByRole("button", { name: copy.saveChanges, exact: true })
    .click();
  await expect(businessDialog).toBeHidden({ timeout: 8000 });
  await manualDialog
    .getByRole("button", {
      name: copy.createOrderAndReserveInventory,
      exact: true,
    })
    .click();
  await expect(manualDialog).toBeHidden({ timeout: 8000 });
  await expect(manualPage).toHaveURL(/\/admin\/service$/);
  if (
    sql(
      "select count(*) from churru_private.orders o join churru_private.customers c on c.id=o.customer_id where c.whatsapp_phone='+15550999999';",
    ) !== "1"
  )
    throw new Error("Manual checkout retry did not create exactly one order");
  const savedManualCustomer = await rpc(owner.client, "admin_find_customer", {
    p_phone: "+15550999999",
  });
  if (savedManualCustomer.name !== "Manual Customer")
    throw new Error("Manual customer name was not persisted");
  await manualPage
    .getByRole("button", { name: copy.newManualOrder, exact: true })
    .click();
  await manualDialog
    .getByLabel(copy.whatsappPhone, { exact: true })
    .fill("+15550999999");
  await expect(
    manualDialog.getByLabel(copy.customerName, { exact: true }),
  ).toHaveValue("Manual Customer");
  await manualDialog
    .getByLabel(copy.customerName, { exact: true })
    .fill("Editable remembered name");
  await manualDialog
    .getByRole("button", { name: copy.cancel, exact: true })
    .click();
  sql(
    "update churru_private.products set sale_price_cents=500 where sku='DR-COKE';",
  );
  await manualPage.setViewportSize({ width: 390, height: 844 });
  await manualPage
    .getByRole("button", { name: copy.newManualOrder, exact: true })
    .click();
  await manualDialog
    .getByLabel(copy.whatsappPhone, { exact: true })
    .fill("+15550999998");
  await manualDialog
    .getByRole("button", { name: copy.addCombo, exact: true })
    .click();
  await comboEditor
    .getByRole("button", { name: "Elegir Churru Combo", exact: true })
    .click();
  for (const product of [
    "Cheese churro",
    "Cheese churro",
    "Coca-Cola",
    "Test sauce",
    "Test sauce",
  ])
    await comboEditor
      .getByRole("button", { name: `Agregar ${product}`, exact: true })
      .click();
  await expect(
    comboEditor.getByRole("button", {
      name: copy.saveComboToOrder,
      exact: true,
    }),
  ).toBeEnabled();
  sql(
    "update churru_private.stock set on_hand=reserved+committed where product_id='20000000-0000-0000-0000-000000000001';",
  );
  await expect(
    comboEditor.getByRole("button", {
      name: copy.saveComboToOrder,
      exact: true,
    }),
  ).toBeDisabled({ timeout: 20000 });
  await expect(
    comboEditor.getByText(copy.orderInventoryChanged, { exact: false }),
  ).toBeVisible();
  await manualPage.screenshot({
    path: "/tmp/churru-manual-combo-mobile.png",
    animations: "disabled",
  });
  if (
    await manualPage.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 1,
    )
  )
    throw new Error("Nested mobile combo drawer overflows horizontally");
  await comboEditor
    .getByRole("button", { name: copy.cancel, exact: true })
    .click();
  await expect(
    manualDialog.getByLabel(copy.whatsappPhone, { exact: true }),
  ).toHaveValue("5550999998");
  await manualDialog
    .getByRole("button", { name: copy.cancel, exact: true })
    .click();
  sql(
    "update churru_private.stock set on_hand=1000 where product_id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');",
  );
  if (manualTranslationErrors.length)
    throw new Error(manualTranslationErrors.join("\n"));
  await manualContext.close();
  console.log(
    "PASS: nested manual combo sheets/drawers block sold-out products, show photos and stock, preserve cancelled edits, refresh live availability and invalidate stale approvals",
  );
  // Important tables expose contextual actions, without allowing historical sales edits.
  const historyPage = await context.newPage();
  await historyPage.goto(origin + "/admin/orders");
  const historyRow = historyPage.getByRole("row").filter({
    has: historyPage.getByRole("link", {
      name: `#${String(repeatZelle.order_number).padStart(5, "0")}`,
      exact: true,
    }),
  });
  await expect(
    historyRow.getByRole("button", {
      name: "Record reported transfer",
      exact: true,
    }),
  ).toBeVisible();
  await historyRow
    .getByRole("button", {
      name: `Actions for order #${String(repeatZelle.order_number).padStart(5, "0")}`,
      exact: true,
    })
    .click();
  await rpc(owner.client, "admin_report_issue", {
    p_key: randomUUID(),
    p_order: repeatZelle.order_id,
    p_kind: "other",
    p_public_message: "Menu remains usable during live updates",
  });
  await historyPage.waitForTimeout(500);
  await expect(
    historyPage.getByRole("menuitem", { name: "View order", exact: true }),
  ).toBeVisible();
  await historyPage
    .getByRole("menuitem", { name: "View order", exact: true })
    .click();
  await expect(historyPage).toHaveURL(
    new RegExp(`/admin/orders/${repeatZelle.order_id}$`),
  );
  await historyPage
    .getByRole("button", { name: "Record customer declaration", exact: true })
    .click();
  const detailsDeclaration = historyPage.getByRole("dialog", {
    name: "Record customer transfer declaration",
    exact: true,
  });
  await expect(detailsDeclaration.getByLabel(/^Transfer sender/)).toHaveValue(
    "Service Customer",
  );
  await detailsDeclaration
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await historyPage.goto(origin + "/admin/customers");
  await historyPage
    .getByRole("textbox", { name: "Filter loaded records", exact: true })
    .fill("+15550999999");
  await historyPage
    .getByRole("button", { name: "Customer actions", exact: true })
    .click();
  await historyPage
    .getByRole("menuitem", { name: "Edit customer", exact: true })
    .click();
  const customerDialog = historyPage.getByRole("dialog", {
    name: "Edit customer",
    exact: true,
  });
  await customerDialog
    .getByLabel(/^Customer name/)
    .fill("Edited Manual Customer");
  await customerDialog
    .getByRole("switch", { name: /^Block new orders/ })
    .check();
  await customerDialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(customerDialog).toBeHidden();
  const updatedCustomer = await rpc(owner.client, "admin_find_customer", {
    p_phone: "+15550999999",
  });
  if (
    !updatedCustomer.blocked ||
    updatedCustomer.name !== "Edited Manual Customer"
  )
    throw new Error("Customer table edits did not persist");
  await historyPage.close();
  // All availability modes have their own text, not a generic Closed label.
  for (const mode of ["paused", "sold_out", "open"]) {
    sql(
      `update churru_private.business_settings set operating_mode='${mode}';`,
    );
    await expect(
      page.getByRole("status", { name: "Business status", exact: true }),
    ).toContainText(
      mode === "paused" ? "Paused" : mode === "sold_out" ? "Sold out" : "Open",
      { timeout: 10000 },
    );
  }
  console.log(
    "PASS: separate packing lane, independent column scroll, contextual menus, tracking, editable remembered customer/payer, customer blocking, and availability badges",
  );
  await context.setOffline(true);
  const disconnected = await order(owner);
  await context.setOffline(false);
  await expect(
    page.locator(`[data-order-id="${disconnected.order_id}"]`),
  ).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-live-state="reconnecting"]')).toBeHidden({
    timeout: 15000,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  if (
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 1,
    )
  )
    throw new Error("Service workspace overflows on mobile");
  const mobileBounds = await page.evaluate(() => ({
    width: innerWidth,
    contentWidth: document.documentElement.scrollWidth,
    height: innerHeight,
    contentHeight: document.documentElement.scrollHeight,
  }));
  if (
    mobileBounds.contentHeight > mobileBounds.height + 1 ||
    mobileBounds.contentWidth > mobileBounds.width + 1
  )
    throw new Error(
      `Mobile workspace escapes its viewport: ${JSON.stringify(mobileBounds)}`,
    );
  const touchContext = await browser.newContext({
    storageState: await context.storageState(),
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const touchPage = await touchContext.newPage();
  await touchPage.goto(origin + "/admin/service");
  const touchCard = touchPage.locator(
    `[data-order-id="${disconnected.order_id}"]`,
  );
  await openCard(touchCard, touchPage);
  await confirmNext("Accept cash order", touchPage);
  await confirmNext("Start preparing", touchPage);
  await closePanel(touchPage);
  await expect(
    touchPage.locator(
      `[data-lane="preparing"] [data-order-id="${disconnected.order_id}"]`,
    ),
  ).toHaveCount(1);
  await touchContext.close();
  console.log("PASS: touch actions and mobile viewport bounds");
  await page.screenshot({
    path: "/tmp/churru-service-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "/tmp/churru-service-desktop.png",
    fullPage: true,
  });
  sql(
    `update churru_private.admin_members set active=false where user_id='${owner.id}';`,
  );
  await expect(page).toHaveURL(/\/login/, { timeout: 8000 });
  console.log(
    "PASS: reconnect catch-up, mobile layout, and live membership revocation",
  );
  await kitchenContext.close();
  await inventoryContext.close();
} catch (error) {
  if (page)
    await page
      .screenshot({ path: "/tmp/churru-service-failure.png", fullPage: true })
      .catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
