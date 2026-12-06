// Run only through the isolated browser-test environment, never the working app.
import { chromium, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assertGuidedIssue } from "./assert-guided-issue.mjs";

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
  const order = await assertGuidedIssue(page, rpc, items, origin);
  const data = await rpc("admin_get_order", { p_order: order.order_id });
  const response = await root
    .schema("api")
    .rpc("bot_respond_issue", {
      p_key: randomUUID(),
      p_phone: "+15550000100",
      p_issue: data.issues[0].id,
      p_response: "Browser Corrected Payer",
    });
  if (response.error) throw response.error;
  await page.reload();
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
