import { assertGuidedIssue } from "./assert-guided-issue.mjs";
// Disposable browser test, launched only by run-admin-e2e.mjs.
// The runner owns and removes the complete isolated Supabase stack and app copy.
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
    "Run npm run test:admin:e2e to create an isolated test environment.",
  );
if (
  !readFileSync(join(workdir, "supabase/config.toml"), "utf8").includes(
    `project_id = "${projectId}"`,
  )
)
  throw new Error("Test workdir does not match the isolated Supabase project.");
const origin = process.env.ADMIN_TEST_URL;
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error("Refusing a non-local app URL");
const config = JSON.parse(
  execFileSync(
    "supabase",
    ["status", "--workdir", workdir, "--output", "json"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  ),
);
if (!["localhost", "127.0.0.1"].includes(new URL(config.API_URL).hostname))
  throw new Error("Refusing a non-local database");
if (
  config.API_URL !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
  new URL(config.API_URL).port === "54321" ||
  new URL(config.DB_URL).port === "54322"
)
  throw new Error(
    "Browser tests must use their isolated API/database, never the working stack.",
  );
const supabase = createClient(config.API_URL, config.SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const suffix = randomUUID().slice(0, 8);
const password = randomUUID() + "Aa!9";
const productImage = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=",
  "base64",
);
let browser;
let debugPage;
function sql(query) {
  return execFileSync(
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
}
async function makeUser(role) {
  const email = `admin-smoke-${role}-${suffix}@example.test`;
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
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
async function assertImageStorageAccess(email, allowed, bucketName) {
  const client = createClient(config.API_URL, config.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let uid = "anonymous";
  if (email) {
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    uid = data.user.id;
  }
  const bucket = client.storage.from(bucketName);
  const path = `${uid}/${randomUUID()}.png`;
  const { error } = await bucket.upload(path, productImage, {
    contentType: "image/png",
  });
  if (Boolean(error) === allowed)
    throw new Error(
      `Unexpected Storage permission for ${email ?? "anonymous"}: ${error?.message}`,
    );
  if (!allowed) return;
  const publicImage = await fetch(bucket.getPublicUrl(path).data.publicUrl);
  if (!publicImage.ok)
    throw new Error(`${bucketName} image is not publicly readable`);
  const wrongFolder = await bucket.upload(
    `another-user/${randomUUID()}.png`,
    productImage,
    { contentType: "image/png" },
  );
  if (!wrongFolder.error)
    throw new Error("Image uploads must stay in the user's folder");
  for (const [body, contentType] of [
    [Buffer.from("<svg/>"), "image/svg+xml"],
    [Buffer.alloc(5 * 1024 * 1024 + 1), "image/png"],
  ]) {
    const rejected = await bucket.upload(`${uid}/${randomUUID()}`, body, {
      contentType,
    });
    if (!rejected.error)
      throw new Error("Storage did not enforce image format/size restrictions");
  }
  const overwrite = await bucket.upload(path, productImage, {
    contentType: "image/png",
    upsert: true,
  });
  if (!overwrite.error) throw new Error("Images must not be overwritten");
}
// Exercise real overflow at a short viewport, not a mocked scroll container.
async function assertFixedOverlayChrome(page, overlay, viewport) {
  const previousViewport = page.viewportSize();
  await page.setViewportSize(viewport);
  const footer = overlay.locator('[data-slot="form-overlay-footer"]');
  await expect(
    overlay.locator('[data-slot="form-overlay-body"] h3'),
  ).toHaveCount(0);
  for (const title of [
    "Business details",
    "Service & taxes",
    "Product details",
    "Pricing & stock",
    "Ingredients & allergens",
    "Customer & payment",
    "Combo selections",
  ])
    await expect(overlay.getByText(title, { exact: true })).toHaveCount(0);
  await expect(
    overlay.getByText(
      "Information customers use to recognize the business and collect their orders.",
      { exact: true },
    ),
  ).toHaveCount(0);
  const flatGrid = overlay.locator(
    '[data-slot="form-overlay-body"] > [data-slot="field-set"] > [data-slot="field-group"]',
  );
  if (await flatGrid.count()) {
    const layout = await flatGrid.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        wide: element.getBoundingClientRect().width >= 448,
        columns: style.gridTemplateColumns.split(" ").length,
        display: style.display,
      };
    });
    if (layout.wide && (layout.display !== "grid" || layout.columns !== 2))
      throw new Error("Flat forms must retain responsive two-column inputs");
  }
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
      hasOverflow: body.scrollHeight > body.clientHeight + 1,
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
    (layout.hasOverflow && layout.scrollTop <= 0) ||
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
async function assertChartCard(page, title) {
  const card = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });
  await expect(card).toHaveCount(1);
  await expect(card.locator('[data-slot="card-description"]')).toBeVisible();
  await expect(card.locator('[data-slot="card-content"]')).toBeVisible();
  await expect(
    card.getByText("No activity yet", { exact: true }),
  ).toBeVisible();
}
async function assertToastAboveOverlay(page, overlay, message) {
  const notification = page
    .locator('[data-slot="toast"]')
    .filter({ hasText: message })
    .last();
  await expect(notification).toBeVisible();
  await expect
    .poll(
      () =>
        notification.evaluate((toast) => {
          const rect = toast.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return hit?.closest('[data-slot="toast"]') === toast;
        }),
      {
        timeout: 2500,
        message:
          "Toast must be above the open overlay, not merely present behind it",
      },
    )
    .toBe(true);
  await notification.hover();
  await notification
    .getByRole("button", { name: "Close toast", exact: true })
    .click();
  await expect(notification).toBeHidden();
  await expect(overlay).toBeVisible();
}
try {
  sql(`begin;
    insert into churru_private.categories(slug,name) values('browser-${suffix}','Browser fixture ${suffix}');
    insert into churru_private.products(category_id,sku,name,sort_order,sale_price_cents)
      select c.id,'BROWSER-${suffix}-'||n,'Browser product '||n||' ${suffix}',n-100,500
      from churru_private.categories c cross join generate_series(1,6) n where c.slug='browser-${suffix}';
    insert into churru_private.stock(product_id) select id from churru_private.products where sku like 'BROWSER-${suffix}-%';
    insert into churru_private.combos(slug,name) values('browser-${suffix}','Browser combo ${suffix}');
    insert into churru_private.combo_groups(combo_id,name,quantity,sort_order)
      select id,'Browser group '||n,1,n from churru_private.combos cross join generate_series(1,2) n where slug='browser-${suffix}';
    insert into churru_private.combo_options(group_id,product_id)
      select g.id,p.id from churru_private.combo_groups g join churru_private.combos c on c.id=g.combo_id
      cross join churru_private.products p where c.slug='browser-${suffix}' and p.sku like 'BROWSER-${suffix}-%'
      and (right(p.sku,1)::integer<=3)=(g.sort_order=1);
    commit;`);
  const owner = await makeUser("owner");
  const kitchen = await makeUser("kitchen");
  const outsider = await makeUser("outsider");
  const admin = await makeUser("admin");
  const pickup = await makeUser("pickup");
  for (const bucket of ["product-images", "brand-images"]) {
    for (const email of [owner, admin])
      await assertImageStorageAccess(email, true, bucket);
    for (const email of [undefined, kitchen, pickup, outsider])
      await assertImageStorageAccess(email, false, bucket);
  }
  sql(
    `update churru_private.admin_members set active=false where user_id=(select id from auth.users where email='${admin}');`,
  );
  for (const bucket of ["product-images", "brand-images"])
    await assertImageStorageAccess(admin, false, bucket);
  console.log(
    "PASS: product/brand image Storage permissions, public reads, immutable uploads, format and size limits",
  );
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
  await page.getByLabel("Email address", { exact: true }).fill("invalid-email");
  await page
    .getByLabel("Password", { exact: true })
    .fill("not-a-real-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByLabel("Email address", { exact: true }),
  ).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Email address", { exact: true })).toBeFocused();
  await expect(page.locator('[id="email-error"]')).toHaveText(
    "Enter a valid email address.",
  );
  await login(page, owner);
  await expect(page).toHaveURL(/\/admin\/service$/);
  await page.goto(origin + "/admin");
  await expect(
    page.getByRole("heading", { name: "A little clarity. A better day." }),
  ).toBeVisible({ timeout: 30000 });
  const statusContext = await browser.newContext({
    storageState: await context.storageState(),
  });
  const statusPage = await statusContext.newPage();
  await statusPage.goto(origin + "/admin/settings");
  await statusPage.waitForLoadState("networkidle");
  const businessStatus = statusPage
    .locator("header")
    .getByRole("status", { name: "Business status" });
  const menu = await supabase.schema("api").rpc("get_menu");
  if (menu.error) throw menu.error;
  await expect(businessStatus).toHaveText(
    menu.data.business.status === "open" ? "Open" : "Closed",
  );
  const menuRoute = "**/rest/v1/rpc/get_menu";
  let mockedStatus = "open";
  await statusPage.route(menuRoute, (route) =>
    route.fulfill({
      status: mockedStatus === null ? 503 : 200,
      contentType: "application/json",
      body: JSON.stringify(
        mockedStatus === null
          ? { message: "Unavailable" }
          : { business: { status: mockedStatus } },
      ),
    }),
  );
  for (const status of [
    "open",
    "closed",
    "paused",
    "sold_out",
    "temporarily_unavailable",
    null,
  ]) {
    mockedStatus = status;
    const response = statusPage.waitForResponse((response) =>
      response.url().includes("/rest/v1/rpc/get_menu"),
    );
    await statusPage.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await response;
    const expected =
      status === null
        ? "Status unavailable"
        : status === "open"
          ? "Open"
          : "Closed";
    await expect(businessStatus).toHaveText(expected);
    const link = businessStatus.getByRole("link");
    await expect(link).toHaveAttribute("href", "/admin/settings");
    await expect(link).toHaveAttribute(
      "data-variant",
      status === null
        ? "secondary"
        : status === "open"
          ? "success"
          : "destructive",
    );
  }
  await statusPage.unroute(menuRoute);
  await statusPage.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(businessStatus).toHaveText(
    menu.data.business.status === "open" ? "Open" : "Closed",
  );
  for (const width of [320, 390, 767]) {
    await statusPage.setViewportSize({ width, height: 844 });
    const header = statusPage.locator('[data-slot="sidebar-inset"] > header');
    const brand = header.getByRole("link", { name: "Churru home" });
    const menuButton = header.getByRole("button", {
      name: "Toggle Sidebar",
      exact: true,
    });
    await expect(brand).toBeVisible();
    await expect(brand).toHaveText("churru");
    await expect(brand.locator("img")).toBeVisible();
    await expect(menuButton).toBeVisible();
    await expect(header.getByRole("button")).toHaveCount(1);
    await expect(header.getByText("Workspace", { exact: true })).toBeHidden();
    await expect(businessStatus).toBeHidden();
    await expect(header.locator("time")).toBeHidden();
    const brandBox = await brand.boundingBox();
    const menuBox = await menuButton.boundingBox();
    if (brandBox.x >= width / 2 || menuBox.x <= width / 2)
      throw new Error("Mobile header must place branding left and menu right");
    await menuButton.click();
    const sidebar = statusPage.locator(
      '[data-slot="sidebar"][data-mobile="true"]',
    );
    await expect(sidebar).toBeVisible();
    await sidebar.getByRole("link", { name: "Products", exact: true }).click();
    await expect(statusPage).toHaveURL(/\/admin\/products/);
    await expect(sidebar).toBeHidden();
    await expect(
      statusPage
        .locator("header")
        .getByRole("button", { name: "Toggle Sidebar", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
  }
  await statusPage.screenshot({ path: "/tmp/churru-header-mobile.png" });
  await statusPage.setViewportSize({ width: 1440, height: 1000 });
  await expect(businessStatus).toBeVisible();
  await expect(
    statusPage.locator("header").getByText("Workspace", { exact: true }),
  ).toBeVisible();
  await expect(
    statusPage.locator("header").getByRole("link", { name: "Churru home" }),
  ).toBeHidden();
  console.log(
    "PASS: mobile header branding, right-hand hamburger and sidebar navigation; desktop header unchanged",
  );
  await statusContext.close();
  console.log(
    "PASS: header business status, link, variants, polling and unavailable state",
  );
  await page.screenshot({
    path: "/tmp/churru-admin-desktop.png",
    fullPage: true,
  });
  await page.locator("h1").click();
  await assertChartCard(page, "Today's order flow");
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
    if (["analytics", "finances"].includes(section)) {
      await assertChartCard(page, "Order volume by hour");
      await assertChartCard(page, "Sales by channel");
      if (section === "analytics")
        await page.screenshot({
          path: "/tmp/churru-chart-cards.png",
          fullPage: true,
        });
    }
  }
  console.log("PASS: all 16 admin modules load against real local RPCs");
  await page.goto(origin + "/admin/products");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Combos", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/combos/);
  await page.waitForLoadState("networkidle");
  const navigationRequests = [];
  const trackNavigation = (request) => {
    if (
      new URL(request.url()).pathname === "/admin/products" &&
      request.headers().rsc === "1" &&
      !request.headers()["next-router-prefetch"]
    )
      navigationRequests.push(request.url());
  };
  page.on("request", trackNavigation);
  await page.getByRole("link", { name: "Products", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products/);
  await page.waitForLoadState("networkidle");
  page.off("request", trackNavigation);
  if (navigationRequests.length)
    throw new Error(
      "Visited product page was fetched again instead of using Router Cache",
    );
  console.log("PASS: products → combos → products reuses cached page data");
  for (const viewport of [
    { width: 1440, height: 360 },
    { width: 390, height: 480 },
  ]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
    const header = page.locator('[data-slot="sidebar-inset"] > header');
    await expect(header).toHaveCSS("position", "sticky");
    await expect
      .poll(() =>
        header.evaluate((node) => Math.abs(node.getBoundingClientRect().top)),
      )
      .toBeLessThan(1);
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log(
    "PASS: workspace header stays at the top on desktop and mobile scroll",
  );
  await page.getByRole("button", { name: "Add category", exact: true }).click();
  let dialog = page.locator("[data-slot=dialog-content]");
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Duplicate category test");
  await dialog
    .getByLabel("URL slug", { exact: true })
    .fill("browser-" + suffix);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await assertToastAboveOverlay(page, dialog, "duplicate key");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add category", exact: true }).click();
  dialog = page.locator("[data-slot=dialog-content]");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(dialog.locator('[data-slot="field-error"]')).toHaveCount(2);
  await dialog.getByLabel("Name", { exact: true }).fill("Smoke " + suffix);
  await dialog.getByLabel("URL slug").fill("smoke-" + suffix);
  await assertFixedOverlayChrome(page, dialog, { width: 1440, height: 360 });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  await expect(
    page
      .getByRole("button", { name: "Add product", exact: true })
      .locator("svg"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  dialog = page.locator("[data-slot=sheet-content]");
  await dialog.getByRole("combobox", { name: "Category", exact: true }).click();
  await page
    .getByRole("option", { name: "Smoke " + suffix, exact: true })
    .click();
  await expect(dialog.getByLabel("SKU", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await expect(dialog.getByLabel("SKU", { exact: true })).toHaveAttribute(
    "placeholder",
    "e.g. CH-001",
  );
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveAttribute(
    "placeholder",
    "e.g. Cheese churro",
  );
  await expect(
    dialog.getByLabel("Description", { exact: false }),
  ).toHaveAttribute("placeholder", /Describe/);
  await expect(
    dialog
      .getByRole("combobox", { name: "Category", exact: true })
      .locator('[data-slot="select-value"] svg'),
  ).toHaveCount(1);
  await dialog.getByLabel("SKU", { exact: true }).fill("SMOKE-" + suffix);
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Test product " + suffix);
  const imageInput = dialog.getByLabel("Upload product image file", {
    exact: true,
  });
  await imageInput.setInputFiles({
    name: "not-an-image.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg/>"),
  });
  await expect(dialog.getByRole("alert")).toHaveText(
    "Choose a JPG, PNG, WebP, or GIF image.",
  );
  await imageInput.setInputFiles({
    name: "product.png",
    mimeType: "image/png",
    buffer: productImage,
  });
  await expect(dialog.getByAltText("Product image preview")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await expect(dialog.getByText("product.png", { exact: true })).toBeVisible();
  await assertFixedOverlayChrome(page, dialog, { width: 1440, height: 360 });
  await expect(
    dialog.getByRole("button", { name: "Next", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByLabel("Unit cost (USD)", { exact: true }),
  ).toBeVisible();
  await expect(dialog.getByLabel("Ingredients")).toBeVisible();
  const ingredients = dialog.getByRole("combobox", { name: /^Ingredients/ });
  await ingredients.fill("Wheat");
  await ingredients.press("Enter");
  await ingredients.fill("Milk");
  await ingredients.press("Enter");
  await expect(
    dialog.getByRole("button", { name: "Remove Milk", exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Remove Milk", exact: true })
    .click();
  const allergens = dialog.getByRole("combobox", { name: /^Allergens/ });
  await allergens.fill("Wheat");
  await allergens.press("Enter");
  const archiveDate = dialog.locator('[data-slot="date-picker"]');
  await archiveDate
    .getByRole("button", { name: /^Open archive date.* calendar$/i })
    .click();
  await expect(dialog.getByRole("grid")).toBeVisible();
  await page.screenshot({
    path: "/tmp/churru-date-calendar.png",
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("grid")).toBeHidden();
  await expect(dialog).toBeVisible();
  await archiveDate
    .getByRole("button", { name: "Open archive date calendar", exact: true })
    .click();
  await dialog.getByRole("grid").getByRole("button", { name: /15,/ }).click();
  await archiveDate.getByRole("spinbutton", { name: /^hour,/ }).press("1");
  const minuteSegment = archiveDate.getByRole("spinbutton", {
    name: /^minute,/,
  });
  await minuteSegment.press("3");
  await minuteSegment.press("0");
  await archiveDate.getByRole("spinbutton", { name: /^AM\/PM,/ }).press("a");
  await expect(
    archiveDate.locator('input[type="hidden"][name="archived_at"]'),
  ).toHaveValue(/^\d{4}-\d{2}-15T\d{2}:30:00$/);
  await archiveDate
    .getByRole("button", { name: "Clear archive date", exact: true })
    .click();
  await expect(
    archiveDate.locator('input[type="hidden"][name="archived_at"]'),
  ).toHaveValue("");
  const describedControls = await dialog
    .locator(
      "input[data-field-path], textarea[data-field-path], button[data-field-path]",
    )
    .evaluateAll((controls) =>
      controls.map((control) => ({
        field: control.getAttribute("data-field-path"),
        hasHelp: (control.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .some(
            (id) =>
              document.getElementById(id)?.getAttribute("data-slot") ===
              "field-description",
          ),
      })),
    );
  if (describedControls.some((control) => !control.hasHelp))
    throw new Error(
      "Missing field descriptions: " + JSON.stringify(describedControls),
    );
  const cost = dialog.getByLabel("Unit cost (USD)", { exact: true });
  await expect(cost).toHaveAttribute("type", "number");
  await expect(cost).toHaveAttribute("step", "0.01");
  await expect(cost).toHaveAttribute("min", "0");
  await expect(cost).toHaveAttribute("placeholder", "0.00");
  await dialog.getByLabel("Selling price (USD)", { exact: true }).fill("5.00");
  await cost.fill("1.001");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(cost).toBeFocused();
  await expect(cost).toHaveAttribute("aria-invalid", "true");
  const costError = await cost.getAttribute("aria-errormessage");
  await expect(dialog.locator(`[id="${costError}"]`)).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(
    "Test product " + suffix,
  );
  await dialog.getByLabel("Unit cost (USD)", { exact: true }).fill("1.50");
  if (
    sql(
      `select count(*) from churru_private.products where sku='SMOKE-${suffix}';`,
    ) !== "0"
  )
    throw new Error("Form wrote a product before final submission");
  await page.screenshot({ path: "/tmp/churru-admin-sheet.png" });
  const countImages = () =>
    sql(
      "select count(*) from storage.objects where bucket_id='product-images';",
    );
  const beforeImages = countImages();
  const storageRoute = "**/storage/v1/object/product-images/**";
  await page.route(storageRoute, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ message: "Storage temporarily unavailable" }),
    }),
  );
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByText(/Unable to upload the image/)).toBeVisible();
  await expect(dialog.getByAltText("Product image preview")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await assertToastAboveOverlay(page, dialog, "Unable to upload the image");
  if (
    countImages() !== beforeImages ||
    sql(
      `select count(*) from churru_private.products where sku='SMOKE-${suffix}';`,
    ) !== "0"
  )
    throw new Error("An upload failure must not persist a product or image");
  await page.unroute(storageRoute);
  // A successful image upload must survive a rejected RPC without uploading twice.
  await dialog.getByLabel("SKU", { exact: true }).fill(`BROWSER-${suffix}-1`);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await assertToastAboveOverlay(page, dialog, "duplicate key value");
  if (Number(countImages()) !== Number(beforeImages) + 1)
    throw new Error(
      "The successful upload should be retained after an RPC rejection",
    );
  await dialog.getByLabel("SKU", { exact: true }).fill("SMOKE-" + suffix);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  await page
    .getByRole("textbox", { name: "Filter loaded records" })
    .first()
    .fill("Test product " + suffix);
  await expect(
    page.getByRole("cell", { name: "Test product " + suffix, exact: true }),
  ).toBeVisible();
  const savedTags = JSON.parse(
    sql(
      `select jsonb_build_object('ingredients',ingredients,'allergens',allergens) from churru_private.products where sku='SMOKE-${suffix}';`,
    ),
  );
  if (
    JSON.stringify(savedTags.ingredients) !== '["Wheat"]' ||
    JSON.stringify(savedTags.allergens) !== '["Wheat"]'
  )
    throw new Error("Tag selections were not persisted as arrays");
  const imageUrl = () =>
    sql(
      `select coalesce(image_url,'') from churru_private.products where sku='SMOKE-${suffix}';`,
    );
  const firstImage = imageUrl();
  if (
    !firstImage.includes("/storage/v1/object/public/product-images/") ||
    !firstImage.endsWith(".png")
  )
    throw new Error("Product image URL was not persisted");
  if (Number(countImages()) !== Number(beforeImages) + 1)
    throw new Error("Expected one uploaded product image");
  await expect(page.locator(`img[src="${firstImage}"]`)).toBeVisible();
  const editProduct = async () => {
    await page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", {
          name: "Test product " + suffix,
          exact: true,
        }),
      })
      .getByRole("button", { name: "Edit", exact: true })
      .click();
    return page.locator("[data-slot=sheet-content]");
  };
  dialog = await editProduct();
  await expect(dialog.getByAltText("Product image preview")).toHaveAttribute(
    "src",
    firstImage,
  );
  await dialog
    .getByRole("button", { name: "Remove product image", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  if (imageUrl() !== firstImage)
    throw new Error("Cancel must preserve the saved image");
  dialog = await editProduct();
  await dialog
    .getByLabel("Upload product image file", { exact: true })
    .setInputFiles({
      name: "replacement.png",
      mimeType: "image/png",
      buffer: productImage,
    });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  if (!imageUrl() || imageUrl() === firstImage)
    throw new Error("Replacement image was not saved with a new URL");
  dialog = await editProduct();
  await dialog
    .getByRole("button", { name: "Remove product image", exact: true })
    .click();
  await expect(dialog.getByAltText("Product image preview")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  if (imageUrl() !== "")
    throw new Error("Remove must clear the persisted image URL");
  console.log(
    "PASS: image preview, failed upload/retry, persistence, replacement, removal and cancellation",
  );
  await page.goto(origin + "/admin/settings");
  await page.getByRole("tab", { name: "Web & brand", exact: true }).click();
  const brandContent = () =>
    JSON.parse(
      sql("select public_content from churru_private.business_settings;"),
    );
  const brandImageCount = () =>
    Number(
      sql(
        "select count(*) from storage.objects where bucket_id='brand-images';",
      ),
    );
  const beforeBrand = brandContent();
  const beforeBrandImages = brandImageCount();
  const editBrand = async () => {
    await page
      .getByRole("button", { name: "Edit public content", exact: true })
      .click();
    return page.locator("[data-slot=sheet-content]");
  };
  dialog = await editBrand();
  await expect(
    dialog.getByRole("textbox", { name: "Logo URL", exact: true }),
  ).toHaveCount(0);
  const logoFile = () => dialog.getByLabel("Upload logo file", { exact: true });
  await logoFile().setInputFiles({
    name: "too-large.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
  });
  await expect(dialog.getByRole("alert")).toHaveText(
    "Choose an image no larger than 5 MB.",
  );
  await logoFile().setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: productImage,
  });
  await expect(dialog.getByAltText("Logo preview")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await expect(dialog.getByAltText("Logo preview")).toHaveCSS(
    "object-fit",
    "contain",
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  if (
    brandImageCount() !== beforeBrandImages ||
    JSON.stringify(brandContent()) !== JSON.stringify(beforeBrand)
  )
    throw new Error(
      "Cancelling logo selection must not upload or save changes",
    );
  dialog = await editBrand();
  await logoFile().setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: productImage,
  });
  await dialog.getByLabel(/^Homepage headline/).fill("Fresh brand " + suffix);
  await dialog
    .getByLabel(/^Instagram URL/)
    .fill("https://www.instagram.com/churru");
  await page.screenshot({
    path: "/tmp/churru-brand-image-upload.png",
    animations: "disabled",
  });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  const savedLogo = brandContent().logo_url;
  if (!savedLogo?.includes("/storage/v1/object/public/brand-images/"))
    throw new Error("Logo URL was not persisted in public content");
  await expect(
    page.getByAltText("Business logo", { exact: true }),
  ).toHaveAttribute("src", savedLogo);
  await page.reload();
  await page.getByRole("tab", { name: "Web & brand", exact: true }).click();
  dialog = await editBrand();
  await expect(dialog.getByAltText("Logo preview")).toHaveAttribute(
    "src",
    savedLogo,
  );
  await dialog
    .getByRole("button", { name: "Remove logo", exact: true })
    .click();
  await logoFile().setInputFiles({
    name: "replacement-logo.png",
    mimeType: "image/png",
    buffer: productImage,
  });
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  if (
    brandContent().logo_url === savedLogo ||
    brandImageCount() !== beforeBrandImages + 2
  )
    throw new Error("Logo replacement must save a new immutable image");
  dialog = await editBrand();
  await dialog
    .getByRole("button", { name: "Remove logo", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  const clearedBrand = brandContent();
  if (
    clearedBrand.logo_url !== null ||
    clearedBrand.headline !== "Fresh brand " + suffix ||
    clearedBrand.instagram_url !== "https://www.instagram.com/churru"
  )
    throw new Error(
      "Logo removal must clear only the image and preserve other brand content",
    );
  await expect(page.getByAltText("Business logo", { exact: true })).toHaveCount(
    0,
  );
  console.log(
    "PASS: shared logo upload, size validation, preview, cancellation, reload persistence, replacement and removal without changing normal URL fields",
  );
  await page.goto(origin + "/admin/production");
  await page
    .getByRole("button", { name: "Plan production", exact: true })
    .click();
  dialog = page.locator("[data-slot=dialog-content]");
  const productionDate = dialog.locator('[data-slot="date-picker"]');
  await expect(productionDate.locator('[contenteditable="true"]')).toHaveCount(
    3,
  );
  await productionDate
    .getByRole("button", { name: "Open date calendar", exact: true })
    .click();
  const dateGrid = dialog.getByRole("grid");
  await expect(dateGrid).toBeVisible();
  await dateGrid.getByRole("button", { name: /15,/ }).click();
  await expect(dateGrid).toBeHidden();
  await expect(
    dialog.locator('input[type="hidden"][name="p_date"]'),
  ).toHaveValue(/-15$/);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  console.log(
    "PASS: segmented dates and calendar selection work inside a dialog",
  );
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
  const deltaControl = dialog.getByLabel("Unit change", { exact: true });
  await expect(deltaControl).toHaveAttribute("type", "number");
  await expect(deltaControl).toHaveAttribute("step", "1");
  await deltaControl.fill("3");
  await deltaControl.press("e");
  await deltaControl.press(".");
  await deltaControl.press("a");
  await expect(deltaControl).toHaveValue("3");
  await deltaControl.fill("-2");
  await expect(deltaControl).toHaveValue("-2");
  await dialog.getByLabel("Unit change", { exact: true }).fill("3");
  const reasonInput = dialog.getByRole("combobox", { name: /^Reason/ });
  await reasonInput.fill("Browser smoke test");
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Save changes" }).focus();
  await expect(reasonInput).toHaveValue("Browser smoke test");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden({ timeout: 15000 });
  const units = sql(
    `select s.available from churru_private.stock s join churru_private.products p on p.id=s.product_id where p.sku='SMOKE-${suffix}';`,
  );
  if (units !== "3")
    throw new Error("Stock action did not record exactly 3 units");
  for (const reason of ["", "Stock Count"]) {
    await page
      .getByRole("button", { name: "Adjust inventory", exact: true })
      .click();
    dialog = page.locator("[data-slot=sheet-content]");
    await dialog
      .getByRole("combobox", { name: "Product", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Test product " + suffix, exact: true })
      .click();
    await dialog
      .getByRole("combobox", { name: "Movement", exact: true })
      .click();
    await page.getByRole("option", { name: "Restock", exact: true }).click();
    await dialog.getByLabel("Unit change", { exact: true }).fill("1");
    const reasonControl = dialog.getByRole("combobox", { name: /^Reason/ });
    if (reason) {
      await reasonControl.click();
      await page.getByRole("option", { name: reason, exact: true }).click();
      await expect(reasonControl).toHaveValue(reason);
    }
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden({ timeout: 15000 });
    if (
      sql(
        `select count(*) from churru_private.inventory_movements m join churru_private.products p on p.id=m.product_id where p.sku='SMOKE-${suffix}' and m.reason='${reason}';`,
      ) !== "1"
    )
      throw new Error("Reason was required, fabricated, or lost");
  }
  console.log(
    "PASS: inventory accepts blank, suggested and custom reasons and preserves them in SQL",
  );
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
  await dialog.getByLabel("Unit change", { exact: true }).fill("0");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page
      .locator('[data-slot="toast"]')
      .filter({ hasText: "Invalid inventory adjustment" }),
  ).toBeVisible();
  await expect(
    dialog.locator('[data-slot="alert"][data-variant="destructive"]'),
  ).toHaveCount(0);
  await assertToastAboveOverlay(page, dialog, "Invalid inventory adjustment");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  console.log("PASS: failed operations display a toast, not an error card");
  console.log(
    "PASS: category/product creation and audited inventory adjustment",
  );
  await page.goto(origin + "/admin/combos");
  await page
    .locator('[data-slot="card"]')
    .filter({ hasText: `Browser combo ${suffix}` })
    .getByRole("button", { name: "Edit combo", exact: true })
    .click();
  dialog = page.locator("[data-slot=sheet-content]");
  const comboParent = page.getByRole("dialog", {
    name: "Save combo",
    exact: true,
  });
  await expect(
    comboParent.getByLabel("Group name", { exact: true }),
  ).toHaveCount(0);
  await comboParent
    .getByRole("button", { name: "Edit Browser group 1", exact: true })
    .click();
  const groupEditor = page.getByRole("dialog", {
    name: "Selection groups",
    exact: true,
  });
  await groupEditor
    .getByLabel("Group name", { exact: true })
    .fill("Unsaved group");
  await groupEditor
    .getByRole("button", { name: "Save item", exact: true })
    .click();
  await expect(groupEditor).toBeHidden();
  await comboParent
    .getByRole("button", { name: "Edit Browser group 2", exact: true })
    .click();
  await groupEditor
    .getByLabel("Group name", { exact: true })
    .fill("Discard this name");
  await groupEditor
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(
    comboParent.getByRole("button", {
      name: "Edit Browser group 2",
      exact: true,
    }),
  ).toBeVisible();
  await comboParent
    .getByRole("button", { name: "Edit Unsaved group", exact: true })
    .click();
  await expect(
    groupEditor.getByLabel("Group name", { exact: true }),
  ).toHaveValue("Unsaved group");
  await groupEditor
    .getByLabel("Find a product for Unsaved group", { exact: true })
    .fill("Browser product");
  await expect(groupEditor.getByRole("checkbox")).toHaveCount(6);
  const firstProduct = groupEditor.getByRole("checkbox").first();
  const wasChecked = await firstProduct.isChecked();
  await firstProduct.click();
  await groupEditor
    .getByLabel("Find a product for Unsaved group", { exact: true })
    .fill("Browser product 6");
  await groupEditor
    .getByLabel("Find a product for Unsaved group", { exact: true })
    .fill("Browser product");
  await expect(groupEditor.getByRole("checkbox").first()).toBeChecked({
    checked: !wasChecked,
  });
  await groupEditor
    .getByRole("button", { name: "Save item", exact: true })
    .click();
  await comboParent
    .getByRole("button", { name: "Edit Unsaved group", exact: true })
    .click();
  await expect(groupEditor.getByRole("checkbox").first()).toBeChecked({
    checked: !wasChecked,
  });
  await expect(groupEditor.getByLabel(/Supplement override/)).toHaveCount(0);
  await page.screenshot({ path: "/tmp/churru-admin-options.png" });
  await groupEditor
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await comboParent
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(comboParent).toBeHidden();
  console.log(
    "PASS: nested group sheets preserve saved drafts, discard cancelled edits, and search products without artificial pages",
  );
  await page.getByRole("button", { name: "Create combo", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Save combo", exact: true });
  await dialog
    .getByLabel("Name", { exact: true })
    .fill("Validation draft " + suffix);
  await dialog
    .getByLabel("URL slug", { exact: true })
    .fill("validation-" + suffix);
  await expect(
    dialog.getByLabel("Base price (USD)", { exact: true }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Add selection group", exact: true })
    .click();
  await groupEditor
    .getByRole("button", { name: "Save item", exact: true })
    .click();
  const invalidName = groupEditor.locator(
    'input[data-field-path="p_groups.0.name"]',
  );
  await expect(invalidName).toHaveAttribute("aria-invalid", "true");
  await expect(invalidName).toBeFocused();
  await invalidName.fill("First group");
  await groupEditor
    .getByRole("button", { name: "Save item", exact: true })
    .click();
  const invalidOptions = groupEditor.locator(
    '[data-field-path="p_groups.0.options"][aria-invalid="true"]',
  );
  await expect(invalidOptions).toBeVisible();
  await expect(invalidOptions).toBeFocused();
  await groupEditor.getByRole("checkbox").first().check();
  await groupEditor
    .getByRole("button", { name: "Save item", exact: true })
    .click();
  await expect(groupEditor).toBeHidden();
  await expect(
    dialog.getByRole("button", { name: "Edit First group", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "/tmp/churru-form-errors.png" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  console.log(
    "PASS: child records validate before insertion and focus exact controls without submitting the parent form",
  );
  await page.goto(origin + "/admin/orders");
  await expect(
    page
      .getByRole("button", { name: "Apply filters", exact: true })
      .locator("svg"),
  ).toHaveCount(1);
  const statusFilter = page.getByRole("combobox", {
    name: "Order status",
    exact: true,
  });
  const fromPicker = page.locator('[data-slot="date-picker"]').first();
  await expect(fromPicker.locator('[contenteditable="true"]')).toHaveCount(3);
  await fromPicker
    .getByRole("button", { name: "Open from calendar", exact: true })
    .click();
  await expect(page.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(statusFilter).toContainText("All statuses");
  await statusFilter.click();
  await expect(
    page
      .getByRole("option", { name: "All statuses", exact: true })
      .locator("svg"),
  ).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "New manual order", exact: true })
    .click();
  dialog = page.locator("[data-slot=sheet-content]");
  const phoneControl = dialog.getByLabel("WhatsApp phone", { exact: true });
  await expect(
    dialog.getByText("Checking available inventory…", { exact: true }),
  ).toBeHidden();
  let prematureRequests = 0;
  const observeManualRequest = (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/admin/orders"
    )
      prematureRequests++;
  };
  page.on("request", observeManualRequest);
  await dialog
    .getByRole("button", { name: "Review current total", exact: true })
    .click();
  await expect(phoneControl).toHaveAttribute("aria-invalid", "true");
  await expect(phoneControl).toBeFocused();
  await expect(dialog.locator('[id="manual-phone-error"]')).toBeVisible();
  await expect(
    page.locator('[data-slot="toast"]').filter({
      hasText: "Add at least one combo and complete its selections.",
    }),
  ).toHaveCount(0);
  page.off("request", observeManualRequest);
  if (prematureRequests)
    throw new Error(
      "Manual order sent a request before validating the phone locally",
    );
  await phoneControl.fill("+15551234567");
  await expect(phoneControl).toHaveAttribute("type", "tel");
  await dialog.getByRole("combobox", { name: /^Phone country:/ }).click();
  await page
    .getByRole("combobox", { name: "Search phone country", exact: true })
    .fill("United Kingdom");
  await page.getByRole("option", { name: /United Kingdom/ }).click();
  await phoneControl.fill("02079460018");
  await expect(phoneControl).toHaveValue("2079460018");
  await expect(
    dialog.locator('input[type="hidden"][name="p_phone"]'),
  ).toHaveValue("+442079460018");
  await expect(
    dialog.getByRole("combobox", { name: /^Phone country:/ }),
  ).toHaveAccessibleName(/United Kingdom.*44/);
  await phoneControl.fill("+15551234567");
  await assertFixedOverlayChrome(page, dialog, { width: 1440, height: 360 });
  await expect(
    dialog.getByRole("button", { name: "Add combo", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Next", exact: true }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Review current total", exact: true })
    .click();
  await expect(
    page.locator('[data-slot="toast"]').filter({
      hasText: "Add at least one combo and complete its selections.",
    }),
  ).toBeVisible();
  await expect(dialog.locator('[data-slot="field-error"]')).toHaveCount(0);
  await assertToastAboveOverlay(
    page,
    dialog,
    "Add at least one combo and complete its selections.",
  );
  await expect(dialog.getByLabel("WhatsApp phone")).toHaveValue("5551234567");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "New manual order", exact: true })
    .click();
  const mobileOrder = page.locator('[data-slot="drawer-content"]');
  await mobileOrder
    .getByLabel("WhatsApp phone", { exact: true })
    .fill("+15551234567");
  await mobileOrder
    .getByRole("button", { name: "Review current total", exact: true })
    .click();
  await assertToastAboveOverlay(
    page,
    mobileOrder,
    "Add at least one combo and complete its selections.",
  );
  await mobileOrder
    .getByRole("button", { name: "Close form", exact: true })
    .click();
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
  await expect(
    mobileForm.getByRole("combobox", { name: "Operation", exact: true }),
  ).toBeVisible();
  await expect(
    mobileForm.getByRole("combobox", { name: /^Reason/ }),
  ).toBeVisible();
  await expect(
    mobileForm.getByRole("button", { name: "Next", exact: true }),
  ).toHaveCount(0);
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
    .locator('[data-slot="card"]')
    .filter({ hasText: `Browser combo ${suffix}` })
    .getByRole("button", { name: "Edit combo", exact: true })
    .click();
  await mobileForm
    .getByRole("button", { name: "Edit Browser group 1", exact: true })
    .click();
  const mobileGroup = page.getByRole("dialog", {
    name: "Selection groups",
    exact: true,
  });
  await expect(
    mobileGroup.getByLabel("Group name", { exact: true }),
  ).toHaveValue("Browser group 1");
  await mobileGroup
    .getByLabel("Group name", { exact: true })
    .fill("Cancelled mobile draft");
  await page.screenshot({
    path: "/tmp/churru-admin-mobile-options.png",
    animations: "disabled",
  });
  await mobileGroup
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(mobileGroup).toBeHidden();
  await expect(
    mobileForm.getByRole("button", {
      name: "Edit Browser group 1",
      exact: true,
    }),
  ).toBeVisible();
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
  // Use a real owner JWT to prepare a paid order, then exercise cancellation and
  // completed-refund recording through the UI. No bank or payment API is called.
  const ownerClient = createClient(config.API_URL, config.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ownerLogin = await ownerClient.auth.signInWithPassword({
    email: owner,
    password,
  });
  if (ownerLogin.error) throw ownerLogin.error;
  async function ownerRpc(name, args = {}) {
    const result = await ownerClient.schema("api").rpc(name, args);
    if (result.error) throw new Error(`${name}: ${result.error.message}`);
    return result.data;
  }
  const setup = await ownerRpc("admin_get_configuration");
  const testCombo = setup.combos.find(
    (combo) => combo.slug === `browser-${suffix}`,
  );
  for (const group of testCombo.groups) {
    const product = group.options[0].product_id;
    await ownerRpc("admin_adjust_inventory", {
      p_key: randomUUID(),
      p_product: product,
      p_delta: 10,
      p_kind: "restock",
    });
  }
  await ownerRpc("admin_save_combo", {
    p_key: randomUUID(),
    p_id: testCombo.id,
    p_data: { active: true },
    p_groups: testCombo.groups,
    p_consumables: [],
  });
  await ownerRpc("admin_configure_business", {
    p_key: randomUUID(),
    p_patch: {
      operating_mode: "open",
      launch_ready: true,
      tax_reserve_bps: 2000,
      max_wait_minutes: 480,
    },
  });
  const items = [
    {
      combo_id: testCombo.id,
      quantity: 1,
      selections: testCombo.groups.map((group) => ({
        group_id: group.id,
        product_id: group.options[0].product_id,
        quantity: group.quantity,
      })),
    },
  ];
  const quote = await ownerRpc("quote_cart", { p_items: items });
  const paidOrder = await ownerRpc("admin_create_manual_order", {
    p_key: randomUUID(),
    p_phone: "+15550000099",
    p_items: items,
    p_quote_fingerprint: quote.fingerprint,
    p_payment_method: "cash",
    p_tracking_token:
      randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
  });
  await ownerRpc("admin_accept_manual_cash", {
    p_key: randomUUID(),
    p_order: paidOrder.order_id,
    p_reason: "Browser test acceptance",
  });
  await ownerRpc("admin_record_payment", {
    p_key: randomUUID(),
    p_order: paidOrder.order_id,
    p_amount_cents: 1000,
  });
  const policyContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const policyPage = await policyContext.newPage();
  debugPage = policyPage;
  await login(policyPage, owner);
  await expect(policyPage).toHaveURL(/\/admin/);
  await assertGuidedIssue(policyPage, ownerRpc, items, origin);
  await policyPage.goto(`${origin}/admin/orders/${paidOrder.order_id}`);
  await policyPage
    .getByRole("button", { name: "Cancel / mark not collected", exact: true })
    .click();
  const policyDialog = policyPage.locator('[data-slot="dialog-content"]');
  await policyDialog
    .getByRole("combobox", { name: "Cancellation cause", exact: true })
    .click();
  await policyPage
    .getByRole("option", {
      name: "Customer cancellation / no-show",
      exact: true,
    })
    .click();
  await policyDialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await policyPage
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(policyDialog).toBeHidden();
  await expect(
    policyPage.getByText("Standard refundable amount remaining: $5.00.", {
      exact: false,
    }),
  ).toBeVisible();
  await policyPage
    .getByRole("button", { name: "Record refund", exact: true })
    .click();
  await expect(
    policyDialog.getByLabel("Amount (USD)", { exact: true }),
  ).toHaveValue("5.00");
  await policyDialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await policyPage
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(policyDialog).toBeHidden();
  await expect(
    policyPage.getByText("Standard refundable amount remaining: $0.00.", {
      exact: false,
    }),
  ).toBeVisible();
  if (
    sql(
      `select sum(amount_cents) from churru_private.refunds where order_id='${paidOrder.order_id}';`,
    ) !== "500"
  )
    throw new Error("Cancellation/refund UI did not preserve the 50% policy");
  await policyContext.close();
  await ownerClient.auth.signOut();
  console.log(
    "PASS: cancellation cause, 50% refund allowance, default amount and completed-refund recording work through the UI",
  );
  const restricted = await browser.newContext();
  const restrictedPage = await restricted.newPage();
  debugPage = restrictedPage;
  await login(restrictedPage, kitchen);
  await expect(restrictedPage).toHaveURL(/\/admin\/kitchen/);
  await expect(
    restrictedPage
      .locator("header")
      .getByRole("status", { name: "Business status" }),
  ).toBeVisible();
  await expect(
    restrictedPage
      .locator("header")
      .getByRole("status", { name: "Business status" })
      .getByRole("link"),
  ).toHaveCount(0);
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
  console.log(
    "Browser closed; runner will remove the disposable test environment.",
  );
}
