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
    "Run node scripts/run-admin-e2e.mjs cards to create an isolated test environment.",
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
const errors = [];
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
async function order(
  owner,
  method = "cash",
  phone,
  customerName,
  orderItems = items,
) {
  const quote = await rpc(owner.client, "quote_cart", { p_items: orderItems });
  return rpc(owner.client, "admin_create_manual_order", {
    p_key: randomUUID(),
    p_customer_name: customerName,
    p_phone: phone ?? `+1555010${String(++orderNumber).padStart(4, "0")}`,
    p_items: orderItems,
    p_quote_fingerprint: quote.fingerprint,
    p_payment_method: method,
    p_tracking_token:
      randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
  });
}
const visibleNumber = (value) => String(value).padStart(5, "0");
const drawer = () => page.locator('[data-slot="drawer-popup"][data-open]');
const card = (id) => page.locator(`[data-order-id="${id}"]`);
async function openOrder(id) {
  await card(id).getByRole("button").click();
  await expect(page.locator(`[data-order-drawer="${id}"]`)).toBeVisible();
  await expect(
    drawer().getByText("Order times", { exact: true }),
  ).toBeVisible();
}
async function confirmAction(label, edit = false) {
  await drawer().getByRole("button", { name: label, exact: true }).click();
  if (edit)
    await drawer()
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
  await expect(page.locator("[data-order-confirmation]")).toBeVisible();
  await drawer()
    .getByRole("button", { name: `Confirm: ${label}`, exact: true })
    .click();
  await expect(page.locator("[data-order-confirmation]")).toHaveCount(0);
  await expect(drawer()).toHaveCount(0);
}
async function closeOrder() {
  await drawer().getByRole("button", { name: "Close", exact: true }).click();
  await expect(drawer()).toHaveCount(0);
}
try {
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
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  const cash = await order(owner, "cash", undefined, "Alex Example");
  await login(page, owner.email);
  await expect(page).toHaveURL(/\/admin\/service$/);
  await expect(card(cash.order_id)).toBeVisible({ timeout: 15000 });
  await expect(card(cash.order_id).getByRole("button")).toHaveCount(1);
  const timeBadge = card(cash.order_id).locator("[data-stage-time]");
  await expect(timeBadge).toHaveAttribute("data-slot", "badge");
  const titleBounds = await card(cash.order_id)
    .getByRole("heading")
    .boundingBox();
  const timeBounds = await timeBadge.boundingBox();
  if (
    timeBounds.x <= titleBounds.x ||
    Math.abs(timeBounds.y - titleBounds.y) > 8
  )
    throw new Error("Elapsed badge is not in the top-right corner");
  const surfaces = await card(cash.order_id).evaluate((el) => ({
    card: getComputedStyle(el).backgroundColor,
    heading: getComputedStyle(
      el.closest("[data-lane]").querySelector(".order-lane-heading"),
    ).backgroundColor,
  }));
  if (
    surfaces.card === surfaces.heading ||
    surfaces.card === "rgb(255, 255, 255)"
  )
    throw new Error("Card needs a lighter state tint than its lane heading");
  await expect(card(cash.order_id)).toContainText(
    `Order #${visibleNumber(cash.order_number)}`,
  );
  await expect(card(cash.order_id).locator("ul")).toHaveCount(0);
  await expect(card(cash.order_id).locator("[data-card-payment]")).toHaveCount(
    1,
  );
  const trigger = card(cash.order_id).getByRole("button");
  const target = await trigger.boundingBox();
  await page.mouse.move(target.x + target.width / 2, target.y + 20);
  await page.mouse.down();
  await expect
    .poll(() =>
      card(cash.order_id).evaluate((el) => getComputedStyle(el).transform),
    )
    .toBe("matrix(0.98, 0, 0, 0.98, 0, 0)");
  await page.mouse.move(4, 4);
  await page.mouse.up();
  await expect(drawer()).toHaveCount(0);
  await expect
    .poll(() =>
      card(cash.order_id).evaluate((el) => getComputedStyle(el).transform),
    )
    .toBe("none");
  const cardStyle = await card(cash.order_id).evaluate((el) => ({
    border: getComputedStyle(el).borderTopWidth,
    shadow: getComputedStyle(el).boxShadow,
  }));
  if (cardStyle.border !== "0px" || cardStyle.shadow !== "none")
    throw new Error("Compact cards must have no border or outer focus ring");
  console.log(
    "PASS: press feedback shrinks the card and resets on release without opening it",
  );
  await openOrder(cash.order_id);
  await expect(drawer().getByText("Alex Example", { exact: true })).toHaveCount(
    2,
  );
  await expect(
    drawer().getByText("Churro de queso", { exact: true }),
  ).toBeVisible();
  await drawer()
    .getByRole("button", { name: "Accept cash order", exact: true })
    .click();
  await expect(page.locator("[data-order-confirmation]")).toContainText(
    "You cannot return to the previous stage",
  );
  await expect
    .poll(
      async () =>
        (await rpc(owner.client, "admin_get_order", { p_order: cash.order_id }))
          .status,
    )
    .toBe("awaiting_payment");
  await drawer().getByRole("button", { name: "Go back", exact: true }).click();
  await confirmAction("Accept cash order");
  await expect(card(cash.order_id)).toHaveAttribute(
    "data-card-stage",
    "queued",
  );
  await expect(card(cash.order_id)).toContainText("Alex Example");
  await expect(
    card(cash.order_id).locator("ul, [data-card-payment]"),
  ).toHaveCount(0);
  await openOrder(cash.order_id);
  await confirmAction("Start preparing");
  await openOrder(cash.order_id);
  await confirmAction("Start packing");
  await expect(card(cash.order_id)).toHaveAttribute(
    "data-card-stage",
    "packing",
  );
  await expect(
    card(cash.order_id).getByText("Churro de queso", { exact: true }),
  ).toBeVisible();
  await expect(card(cash.order_id).locator("[data-card-payment]")).toHaveCount(
    0,
  );
  console.log(
    "PASS: stage-specific cards close the drawer after each successful transition",
  );

  const report = await rpc(owner.client, "admin_report_issue", {
    p_key: randomUUID(),
    p_order: cash.order_id,
    p_kind: "packing_issue",
    p_internal_note: "Check the sealed bag",
  });
  await page.reload();
  await expect(card(cash.order_id).locator("[data-issue-focus]")).toBeVisible();
  await expect(card(cash.order_id)).not.toContainText("Check the sealed bag");
  await openOrder(cash.order_id);
  await expect(drawer().getByText(/Check the sealed bag/)).toBeVisible();
  await drawer()
    .getByRole("button", { name: "Resolve issue", exact: true })
    .first()
    .click();
  await drawer()
    .getByLabel(/^Resolution/)
    .fill("Bag checked and sealed");
  await drawer()
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(page.locator("[data-order-confirmation]")).toContainText(
    "The order will remain in: Packing",
  );
  await expect(page.locator("[data-order-confirmation]")).toContainText(
    "Bag checked and sealed",
  );
  await drawer()
    .getByRole("button", { name: "Confirm: Resolve issue", exact: true })
    .click();
  await expect(drawer()).toHaveCount(0);
  await expect(card(cash.order_id).locator("[data-issue-focus]")).toHaveCount(
    0,
  );
  const resolved = await rpc(owner.client, "admin_get_order", {
    p_order: cash.order_id,
  });
  if (
    resolved.kitchen_status !== "packing" ||
    !resolved.issues.find((i) => i.id === report.issue_id)?.resolved_at
  )
    throw new Error("Report closure incorrectly changed the order stage");
  await openOrder(cash.order_id);
  await page.screenshot({ path: "/tmp/churru-order-drawer-desktop.png" });
  console.log(
    "PASS: report resolution closes the drawer without advancing the order",
  );

  // An operator on another screen can change the stage after this panel was loaded.
  await drawer()
    .getByRole("button", { name: "Ready for pickup", exact: true })
    .click();
  await rpc(owner.client, "admin_advance_order", {
    p_key: randomUUID(),
    p_order: cash.order_id,
    p_target: "ready",
  });
  await drawer()
    .getByRole("button", { name: "Confirm: Ready for pickup", exact: true })
    .click();
  await expect(
    page.locator("[data-order-confirmation] [role=alert]"),
  ).toBeVisible();
  await expect(page.locator("[data-order-confirmation]")).toBeVisible();
  await drawer().getByRole("button", { name: "Go back", exact: true }).click();
  await closeOrder();
  await openOrder(cash.order_id);
  await expect(
    drawer().getByRole("button", { name: "Mark delivered", exact: true }),
  ).toHaveCount(0);
  await confirmAction("Collect cash", true);
  await openOrder(cash.order_id);
  await confirmAction("Mark delivered");
  await expect(card(cash.order_id)).toHaveCount(0);
  console.log(
    "PASS: stale transitions retain the confirmation error; verified collection gates delivery",
  );

  const next = await order(owner, "cash", undefined, "Mobile Example");
  await page.reload();
  await openOrder(next.order_id);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawer()).toBeVisible();
  await expect(drawer()).toHaveAttribute("data-swipe-direction", "right");
  await expect(page.locator('[data-slot="sheet-content"]')).toHaveCount(0);
  const bounds = await drawer().boundingBox();
  if (bounds.x < -1 || bounds.x + bounds.width > 391)
    throw new Error("Mobile panel overflows the screen");
  await page.screenshot({ path: "/tmp/churru-order-drawer-mobile.png" });
  await closeOrder();
  await card(next.order_id).getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(drawer()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer()).toHaveCount(0);
  console.log(
    "PASS: mobile right-side panel, keyboard activation and Escape dismissal",
  );

  await rpc(owner.client, "admin_accept_manual_cash", {
    p_key: randomUUID(),
    p_order: next.order_id,
  });
  const kc = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const kp = await kc.newPage();
  await login(kp, kitchen.email);
  await expect(kp).toHaveURL(/\/admin\/kitchen$/);
  await kp
    .locator(`[data-order-id="${next.order_id}"]`)
    .getByRole("button")
    .click();
  await expect(kp.locator("[data-order-drawer]")).toBeVisible();
  await expect(
    kp.locator('[data-slot="drawer-popup"][data-open]'),
  ).toContainText("Mobile Example");
  await expect(
    kp.getByRole("dialog").getByText("Churro de queso", { exact: true }),
  ).toBeVisible();
  for (const privateValue of [
    "Customer and pickup",
    "Payment records",
    "Order controls",
  ])
    await expect(kp.getByRole("dialog")).not.toContainText(privateValue);
  await expect(
    kp
      .getByRole("dialog")
      .getByRole("button", { name: "Start preparing", exact: true }),
  ).toBeVisible();
  await kc.close();
  for (let index = 0; index < 4; index++) {
    const queued = await order(
      owner,
      "cash",
      undefined,
      `Scroll Customer ${index}`,
    );
    await rpc(owner.client, "admin_accept_manual_cash", {
      p_key: randomUUID(),
      p_order: queued.order_id,
    });
    await rpc(owner.client, "admin_advance_order", {
      p_key: randomUUID(),
      p_order: queued.order_id,
      p_target: "preparing",
    });
  }
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.reload();
  const lane = page.locator('[data-lane="preparing"]');
  await expect(lane.locator("[data-order-id]")).toHaveCount(4);
  await lane.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  const viewport = lane.locator(
    '[data-lane-scroll] > [data-slot="scroll-area-viewport"]',
  );
  const geometry = async () =>
    lane.evaluate((el) => {
      const header = el
        .querySelector(".order-lane-heading")
        .getBoundingClientRect();
      const viewport = el.querySelector(
        '[data-lane-scroll] > [data-slot="scroll-area-viewport"]',
      );
      return {
        headerTop: header.top,
        gap: viewport.getBoundingClientRect().top - header.bottom,
        scrollTop: viewport.scrollTop,
      };
    });
  await expect(viewport).toHaveClass(/scroll-fade-y/);
  const before = await geometry();
  await viewport.evaluate((el) => {
    el.scrollTop = 150;
  });
  const after = await geometry();
  await expect
    .poll(() =>
      viewport.evaluate((el) =>
        parseFloat(getComputedStyle(el).getPropertyValue("--scroll-fade-t")),
      ),
    )
    .toBeGreaterThan(0);
  const headerMask = await lane
    .locator(".order-lane-heading")
    .evaluate((el) => getComputedStyle(el).maskImage);
  if (headerMask !== "none")
    throw new Error("The column header must never be faded");
  if (
    before.gap < 11 ||
    after.gap < 11 ||
    before.headerTop !== after.headerTop ||
    after.scrollTop < 100
  )
    throw new Error(
      `The fixed header-to-card gutter disappeared during scroll: ${JSON.stringify({ before, after })}`,
    );
  const productBackground = await lane
    .locator('[data-slot="product-thumbnail"]')
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  if (productBackground !== "rgb(255, 255, 255)")
    throw new Error("Card product images must retain a white surface");
  await page.screenshot({ path: "/tmp/churru-service-scroll.png" });
  console.log(
    "PASS: column scrolling preserves the fixed header gutter, scroll-aware fade and white product surfaces in dark mode",
  );
  sql(
    "update churru_private.products set image_url='/drink-coca-cola.png' where sku='DR-COKE';",
  );
  const repeated = await order(owner, "cash", undefined, "Combo Example", [
    { ...items[0], quantity: 2 },
  ]);
  await rpc(owner.client, "admin_accept_manual_cash", {
    p_key: randomUUID(),
    p_order: repeated.order_id,
  });
  for (const stage of ["preparing", "packing"]) {
    await rpc(owner.client, "admin_advance_order", {
      p_key: randomUUID(),
      p_order: repeated.order_id,
      p_target: stage,
    });
    await page.reload();
    const comboBlocks = card(repeated.order_id).locator("[data-order-combo]");
    await expect(comboBlocks).toHaveCount(2);
    for (let index = 0; index < 2; index++) {
      await expect(comboBlocks.nth(index)).toContainText("1 × Combo Churru");
      await expect(
        comboBlocks.nth(index).locator("[data-product-category]"),
      ).toHaveCount(3);
      await expect(
        comboBlocks.nth(index).getByText("Churro de queso", { exact: true }),
      ).toHaveCount(1);
      await expect(
        comboBlocks
          .nth(index)
          .getByRole("img", { name: "Coca-Cola", exact: true }),
      ).toBeVisible();
    }
    await openOrder(repeated.order_id);
    await expect(drawer().locator("[data-order-combo]")).toHaveCount(2);
    await expect(
      drawer().getByText("Churro de queso", { exact: true }),
    ).toHaveCount(2);
    await expect(
      drawer().locator('[data-product-category="packaging"]'),
    ).toHaveCount(0);
    await expect(
      drawer().getByRole("img", { name: "Coca-Cola", exact: true }),
    ).toHaveCount(2);
    await closeOrder();
  }
  console.log(
    "PASS: identical combos remain separate with their own products and images, without duplicate drawer lists",
  );
  if (errors.length) throw new Error(errors.join("\n"));
  console.log(
    "PASS: kitchen drawer retains existing private-data restrictions",
  );
} catch (error) {
  if (page)
    await page
      .screenshot({ path: "/tmp/churru-order-cards-error.png" })
      .catch(() => {});
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
