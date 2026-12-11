// Run only through the isolated browser-test environment, never the working app.
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertCompactForms,
  assertGuidedIssue,
} from "./assert-guided-issue.mjs";

const workdir = process.env.CHURRU_E2E_WORKDIR;
const projectId = process.env.CHURRU_E2E_PROJECT_ID;
if (!workdir || !/^churru-e2e-[0-9a-f]{12}$/.test(projectId ?? ""))
  throw new Error("Run node scripts/run-admin-e2e.mjs guided.");
if (
  !readFileSync(join(workdir, "supabase/config.toml"), "utf8").includes(
    `project_id = "${projectId}"`,
  )
)
  throw new Error("Isolated project config mismatch.");
const origin = process.env.ADMIN_TEST_URL;
if (!origin || !["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error("Refusing a non-local application.");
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
const fixtures = join(workdir, "supabase/tests/fixtures");
sql(
  readFileSync(join(fixtures, "backend.inc"), "utf8").replace(
    "\\ir catalog.inc",
    readFileSync(join(fixtures, "catalog.inc"), "utf8"),
  ),
);
// Test-only consumables: these must remain in stock/accounting, not the card's contents.
sql(`insert into churru_private.combo_consumables(combo_id,product_id,quantity) values
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000008',1),
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000009',1),
  ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000010',2);`);
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const root = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
const owner = createClient(config.API_URL, config.ANON_KEY, options);
const email = `guided-${randomUUID()}@example.test`;
const password = randomUUID() + "Aa!9";
const created = await root.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (created.error) throw created.error;
sql(
  `insert into churru_private.admin_members(user_id,role) values('${created.data.user.id}','owner');`,
);
const signedIn = await owner.auth.signInWithPassword({ email, password });
if (signedIn.error) throw signedIn.error;
const rpc = async (name, args = {}) => {
  const { data, error } = await owner.schema("api").rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
};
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
let browser, page;
try {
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
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin + "/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin/);
  await assertCompactForms(page, origin);
  const order = await assertGuidedIssue(page, rpc, items, origin);
  const data = await rpc("admin_get_order", { p_order: order.order_id });
  if (
    !data.components.some(
      (component) => component.category_slug === "packaging",
    )
  )
    throw new Error("Packaging must remain in the actual order snapshot.");
  await page.goto(origin + "/admin/service");
  const card = page.locator(`[data-order-id="${order.order_id}"]`);
  await expect(
    card.getByText(/Waiting for the customer/).first(),
  ).toBeVisible();
  await expect(card.locator('[data-slot="card-footer"] button')).toHaveCount(0);
  await expect(card.locator('[data-product-category="packaging"]')).toHaveCount(
    0,
  );
  const categories = await card
    .locator("[data-product-category]")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-product-category")),
    );
  if (categories.length)
    throw new Error("Unconfirmed cards must not display products.");
  const response = await root.schema("api").rpc("bot_respond_issue", {
    p_key: randomUUID(),
    p_phone: "+15550000100",
    p_issue: data.issues[0].id,
    p_response: "Browser Corrected Payer",
  });
  if (response.error) throw response.error;
  await page.reload();
  await expect(card.getByText(/The customer responded/)).toBeVisible();
  await expect(
    card.getByText("Browser Corrected Payer", { exact: true }),
  ).toHaveCount(0);
  await expect(card.getByRole("button")).toHaveCount(1);
  await card.screenshot({
    path: "/tmp/churru-contextual-card.png",
    animations: "disabled",
  });
  await card.getByRole("button").click();
  const sidePanel = page.locator('[data-slot="drawer-popup"][data-open]');
  await expect(
    sidePanel.getByText(/Browser Corrected Payer/).first(),
  ).toBeVisible();
  await expect(
    sidePanel.getByRole("button", { name: "Verify funds", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    sidePanel.getByRole("button", { name: "Verify funds", exact: true }),
  ).toBeInViewport();
  await page.screenshot({
    path: "/tmp/churru-contextual-card-mobile.png",
    animations: "disabled",
  });
  await sidePanel.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/admin/orders/${order.order_id}`);
  await expect(
    page.getByRole("columnheader", { name: "Customer response", exact: false }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("cell", { name: "Browser Corrected Payer", exact: true })
      .first(),
  ).toBeVisible();
  await page.screenshot({
    path: "/tmp/churru-guided-response.png",
    fullPage: true,
    animations: "disabled",
  });
  const issueRow = page
    .getByRole("row")
    .filter({ hasText: "Browser Corrected Payer" });
  await issueRow.getByRole("button", { name: "Resolve", exact: true }).click();
  const resolutionDialog = page.getByRole("dialog", {
    name: "Resolve issue",
    exact: true,
  });
  await expect(resolutionDialog.locator("textarea")).toHaveValue("");
  await expect(resolutionDialog.locator("textarea")).not.toHaveAttribute(
    "required",
  );
  await resolutionDialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(resolutionDialog).not.toBeVisible();
  const resolvedOrder = await rpc("admin_get_order", {
    p_order: order.order_id,
  });
  const resolvedIssue = resolvedOrder.issues.find(
    (issue) => issue.id === data.issues[0].id,
  );
  if (!resolvedIssue?.resolved_at || resolvedIssue.resolution !== null)
    throw new Error(
      "Blank resolution did not close the issue without inventing a note.",
    );
  console.log(
    "PASS: issue resolved from the dialog without writing a resolution note",
  );
  const declaration = resolvedOrder.declarations.find(
    (item) => item.status === "pending",
  );
  await rpc("admin_record_payment", {
    p_key: randomUUID(),
    p_order: order.order_id,
    p_declaration: declaration.id,
    p_amount_cents: declaration.amount_cents,
    p_payer_name: declaration.payer_name,
    p_bank_date: sql(
      "select (now() at time zone 'America/Los_Angeles')::date;",
    ),
  });
  const checkReports = async (expected) => {
    await page.goto(`${origin}/admin/orders/${order.order_id}`);
    await page
      .getByRole("button", { name: "Report issue", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Report order issue",
      exact: true,
    });
    await dialog
      .getByRole("combobox", { name: "Issue type", exact: true })
      .click();
    await expect(page.getByRole("option")).toHaveText(expected);
    await page.getByRole("option", { name: "Other", exact: true }).click();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  };
  await checkReports([
    "Delay at current stage",
    "Preparation problem",
    "Other",
  ]);
  await rpc("admin_advance_order", {
    p_key: randomUUID(),
    p_order: order.order_id,
    p_target: "preparing",
  });
  await checkReports([
    "Delay at current stage",
    "Preparation problem",
    "Other",
  ]);
  await rpc("admin_advance_order", {
    p_key: randomUUID(),
    p_order: order.order_id,
    p_target: "packing",
  });
  await checkReports([
    "Delay at current stage",
    "Contents or packing problem",
    "Other",
  ]);
  await rpc("admin_advance_order", {
    p_key: randomUUID(),
    p_order: order.order_id,
    p_target: "ready",
  });
  await checkReports([
    "Vehicle Color",
    "Vehicle Model",
    "Vehicle Details",
    "Delay at current stage",
    "Pickup problem",
    "Other",
  ]);
  const earlyVehicle = await rpc("admin_report_issue", {
    p_key: randomUUID(),
    p_order: order.order_id,
    p_kind: "vehicle_details",
  });
  const earlyReply = await root.schema("api").rpc("bot_respond_issue", {
    p_key: randomUUID(),
    p_phone: "+15550000100",
    p_issue: earlyVehicle.issue_id,
    p_response: "White Toyota Corolla",
  });
  if (earlyReply.error) throw earlyReply.error;
  const beforeArrival = await rpc("admin_get_order", {
    p_order: order.order_id,
  });
  if (beforeArrival.arrived_at !== null)
    throw new Error(
      "Vehicle corrections must never register physical arrival.",
    );
  await page.goto(origin + "/admin/service");
  await expect(card.getByRole("button")).toHaveCount(1);
  await card.getByRole("button").click();
  await expect(
    sidePanel.getByRole("button", {
      name: "Confirm vehicle details",
      exact: true,
    }),
  ).toBeVisible();
  await sidePanel
    .getByRole("button", { name: "Confirm vehicle details", exact: true })
    .click();
  await sidePanel
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(sidePanel.locator("[data-order-confirmation]")).toContainText(
    "The order will remain in:",
  );
  await sidePanel
    .getByRole("button", {
      name: "Confirm: Confirm vehicle details",
      exact: true,
    })
    .click();
  await expect(sidePanel).toHaveCount(0);
  const packingProblem = await rpc("admin_report_issue", {
    p_key: randomUUID(),
    p_order: order.order_id,
    p_kind: "pickup_issue",
  });
  await page.reload();
  await expect(card.getByText(/Pickup problem/)).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(1);
  await card.screenshot({
    path: "/tmp/churru-stage-issue-card.png",
    animations: "disabled",
  });
  await card.getByRole("button").click();
  await expect(
    sidePanel.getByRole("button", { name: "Resolve issue", exact: true }),
  ).toBeVisible();
  await expect(
    sidePanel.getByRole("button", { name: "Mark delivered", exact: true }),
  ).toHaveCount(0);
  await sidePanel.getByRole("button", { name: "Close", exact: true }).click();
  await rpc("admin_resolve_issue", {
    p_key: randomUUID(),
    p_issue: packingProblem.issue_id,
  });
  console.log(
    "PASS: one full-card trigger, contextual drawer actions and stage-specific issue options",
  );
  if (errors.length) throw new Error(errors.join("; "));
  console.log(
    "PASS: customer response is visible in the admin order with no browser runtime errors",
  );
} catch (error) {
  if (page) {
    console.log("Failure URL:", page.url());
    console.log((await page.locator("body").innerText()).slice(0, 3500));
    await page.screenshot({
      path: "/tmp/churru-guided-failure.png",
      fullPage: true,
    });
  }
  throw error;
} finally {
  await browser?.close();
  await owner.auth.signOut();
}
