// Customer-facing tracking QA uses only the disposable stack owned by the runner.
import { chromium, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const workdir = process.env.CHURRU_E2E_WORKDIR;
const projectId = process.env.CHURRU_E2E_PROJECT_ID;
if (!workdir || !/^churru-e2e-[0-9a-f]{12}$/.test(projectId ?? ""))
  throw new Error(
    "Run node scripts/run-admin-e2e.mjs tracking to create an isolated environment.",
  );
if (
  !readFileSync(join(workdir, "supabase/config.toml"), "utf8").includes(
    `project_id = "${projectId}"`,
  )
)
  throw new Error("Isolated project identity mismatch.");
const origin = process.env.ADMIN_TEST_URL;
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error("Refusing non-local app URL.");
const state = JSON.parse(
  execFileSync(
    "supabase",
    ["status", "--workdir", workdir, "--output", "json"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ),
);
if (
  state.API_URL !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
  new URL(state.API_URL).port === "54321" ||
  new URL(state.DB_URL).port === "54322"
)
  throw new Error("Refusing the working database.");
const sql = (input) =>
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
    { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
const token = randomBytes(32).toString("base64url");
const fixture = readFileSync(
  join(workdir, "supabase/tests/fixtures/backend.inc"),
  "utf8",
).replace(
  "\\ir catalog.inc",
  readFileSync(join(workdir, "supabase/tests/fixtures/catalog.inc"), "utf8"),
);
sql(`begin;
${fixture}
set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.order_id',api.admin_create_manual_order('tracking-browser-create','+15550000001',pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint','cash','${token}','Tracking Test')->>'order_id',true);
select api.admin_accept_manual_cash('tracking-browser-accept',current_setting('test.order_id')::uuid);
select api.admin_advance_order('tracking-browser-prepare',current_setting('test.order_id')::uuid,'preparing');
reset role;
update churru_private.orders set estimated_ready_at=now()+interval '14 minutes' where id=current_setting('test.order_id')::uuid;
update churru_private.products set image_url='${origin}/logo.svg' where id='20000000-0000-0000-0000-000000000001';
update churru_private.products set image_url='${origin}/missing-product-photo.png' where id='20000000-0000-0000-0000-000000000004';
update churru_private.business_settings set pickup_instructions='Show your order number at the pickup counter.';
commit;`);
const orderId = sql(
  `select order_id from churru_private.tracking_tokens where token_hash=churru_private.validate_token('${token}');`,
);
const errors = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1150 },
  locale: "es-US",
});
page.on("pageerror", (error) => errors.push(error.message));
const screenshots = join(process.cwd(), ".e2e/tracking");
mkdirSync(screenshots, { recursive: true });
try {
  await page.goto(`${origin}/es/track/${token}`);
  await expect(
    page.getByRole("heading", { name: "Recién hecho, para ti" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(/~1[34]/);
  await expect(page.getByRole("status")).toContainText(
    /\d{1,2}:\d{2}\s*(AM|PM)/,
  );
  await expect(page.locator('[aria-current="step"]')).toContainText(
    "En preparación",
  );
  await expect(
    page
      .getByRole("list", { name: "Estado de tu pedido" })
      .locator(":scope > li"),
  ).toHaveCount(6);
  await expect(page.locator('.brand-mark img[src="/churru-mark.svg"]')).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  const statusCard = page.locator('[aria-labelledby="tracking-status-title"]');
  await expect(statusCard.locator('.brand-mark img[src="/churru-mark.svg"]')).toBeVisible();
  await expect(statusCard.locator('[aria-label^="Tu pedido #"]')).toHaveText(
    /^#\d+$/,
  );
  await expect(
    page.getByText("Seguimiento de tu pedido", { exact: true }),
  ).toHaveCount(0);
  await expect(statusCard.locator(".size-20")).toHaveCount(0);

  await expect(
    page.getByText("Show your order number at the pickup counter."),
  ).toBeVisible();
  await expect(
    page.locator(
      '[aria-labelledby="tracking-selection-title"] img[src$="/logo.svg"]',
    ),
  ).toBeVisible();
  await expect(
    page.locator(
      '[aria-labelledby="tracking-selection-title"] img[src$="missing-product-photo.png"]',
    ),
  ).toHaveCount(0);
  await expect(
    page.locator('[aria-labelledby="tracking-selection-title"] li li'),
  ).toHaveCount(3);
  const wordmark = page.locator(".brand-lockup");
  await expect(wordmark).toHaveText("churru.");
  expect(await wordmark.evaluate((el) => getComputedStyle(el).color)).toBe(
    await page.locator("h1").evaluate((el) => getComputedStyle(el).color),
  );
  await expect(page.locator("main")).not.toContainText("hora de California");
  await expect(page.locator('[data-slot="badge"]')).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Tu orden", exact: true }),
  ).toBeVisible();
  expect(
    await wordmark.evaluate((el) => getComputedStyle(el).fontFamily),
  ).toContain("Fredoka");

  await expect(page.locator('[data-slot="card"]')).toHaveCount(0);
  const timeline = page.getByRole("list", { name: "Estado de tu pedido" });
  const timelineBox = await timeline.boundingBox();
  const timelineHeading = await page
    .getByRole("heading", { name: "Estado de tu pedido", exact: true })
    .boundingBox();
  const firstStepIcon = await timeline
    .locator(":scope > li > div")
    .first()
    .boundingBox();
  expect(Math.abs(timelineBox.x - timelineHeading.x)).toBeLessThan(1);
  // Progress fills the central content column, not the viewport.
  const introBox = await page
    .locator("#tracking-status-title")
    .locator("..")
    .boundingBox();
  const orderDetailsBox = await page
    .locator('[aria-labelledby="tracking-selection-title"]')
    .boundingBox();
  expect(introBox.width).toBe(768);
  expect(orderDetailsBox.width).toBe(768 - 64);
  expect(Math.abs(timelineBox.width - orderDetailsBox.width)).toBeLessThan(1);
  expect(Math.abs(timelineBox.x - orderDetailsBox.x)).toBeLessThan(1);
  expect(Math.abs(firstStepIcon.x - timelineHeading.x)).toBeLessThan(1);
  const lastStepIcon = await timeline
    .locator("[data-step-icon]")
    .last()
    .boundingBox();
  const iconCenters = await timeline
    .locator("[data-step-icon]")
    .evaluateAll((icons) =>
      icons.map((icon) => {
        const box = icon.getBoundingClientRect();
        return box.x + box.width / 2;
      }),
    );
  const stepInterval =
    (iconCenters.at(-1) - iconCenters[0]) / (iconCenters.length - 1);
  for (let i = 1; i < iconCenters.length; i++) {
    expect(
      Math.abs(iconCenters[i] - iconCenters[i - 1] - stepInterval),
    ).toBeLessThan(1);
  }
  expect(
    Math.abs(
      lastStepIcon.x + lastStepIcon.width - timelineBox.x - timelineBox.width,
    ),
  ).toBeLessThan(1);
  const penultimate = timeline.locator(":scope > li").nth(4);
  const penultimateBox = await penultimate.boundingBox();
  const connector = await penultimate.evaluate((el) => {
    const style = getComputedStyle(el, "::before");
    return { left: parseFloat(style.left), width: parseFloat(style.width) };
  });
  expect(
    Math.abs(
      penultimateBox.x +
        connector.left +
        connector.width -
        (lastStepIcon.x - 4),
    ),
  ).toBeLessThan(1);
  expect(
    await timeline.evaluate((el) => getComputedStyle(el).paddingInlineStart),
  ).toBe("0px");

  await expect(
    page.getByRole("button", {
      name: "Actualizaciones del pedido",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Se actualiza automáticamente")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(
    "Las más recientes primero",
  );
  const desktopSelection = await page
    .locator('[aria-labelledby="tracking-selection-title"]')
    .boundingBox();
  const desktopProgress = await page
    .locator('[aria-labelledby="tracking-status-title"]')
    .boundingBox();
  expect(desktopSelection.y).toBeGreaterThanOrEqual(
    desktopProgress.y + desktopProgress.height,
  );
  await page.screenshot({
    path: join(screenshots, "desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const selection = await page
    .locator('[aria-labelledby="tracking-selection-title"]')
    .boundingBox();
  const progress = await page
    .locator('[aria-labelledby="tracking-status-title"]')
    .boundingBox();
  expect(selection.y).toBeGreaterThanOrEqual(progress.y + progress.height);
  await page.screenshot({
    path: join(screenshots, "mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 720 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  sql(
    `update churru_private.orders set estimated_ready_at=now()-interval '1 minute' where id='${orderId}';`,
  );
  await page.reload();
  await expect(page.getByRole("status")).toContainText(
    "Está tomando un poco más",
  );
  await expect(page.locator('[aria-current="step"]')).toContainText(
    "En preparación",
  );
  sql(
    `update churru_private.orders set estimated_ready_at=null where id='${orderId}';`,
  );
  await page.reload();
  await expect(page.getByRole("status")).toContainText("Calculando tu tiempo");

  for (const [stage, title] of [
    ["packing", "Los últimos detalles"],
    ["ready", "¡Tu Churru está listo!"],
  ]) {
    sql(
      `begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000001"}',true); select api.admin_advance_order('tracking-browser-${stage}','${orderId}','${stage}'); commit;`,
    );
    // Realtime invalidation (or the 15-second safety poll) must update without reload.
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible({ timeout: 22000 });
  }
  await expect(page.getByRole("status")).toHaveCount(0);
  sql(
    `begin; set local role authenticated; select set_config('request.jwt.claims','{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000001"}',true); select api.admin_record_payment('tracking-browser-pay','${orderId}',1500); select api.admin_advance_order('tracking-browser-deliver','${orderId}','delivered'); commit;`,
  );
  await expect(
    page.getByRole("heading", { name: "¡Disfruta tu Churru!" }),
  ).toBeVisible({ timeout: 22000 });
  await expect(page.locator('[aria-current="step"]')).toContainText("Recogido");
  await expect(page.getByText("Pago recibido", { exact: true })).toBeVisible();
  await expect(
    page.locator('[aria-current="step"] [data-step-icon]'),
  ).toHaveClass(/bg-success/);
  await expect(
    page.locator('[data-state="done"] [data-step-icon]').first(),
  ).toHaveClass(/bg-foreground/);
  await expect(page.locator("[data-step-icon]").first()).toHaveCSS(
    "border-top-width",
    "0px",
  );
  await expect(page.locator("[data-step-icon]").first()).toHaveCSS(
    "width",
    "32px",
  );
  await expect(page.locator("#rating")).toHaveCount(0);
  // Advance only the disposable order's delivery time. The live page must reveal
  // the card on its next refresh, without a restart or a manual navigation.
  sql(
    `update churru_private.orders set delivered_at=now()-interval '4 minutes 59 seconds' where id='${orderId}';`,
  );
  await page.reload();
  await expect(page.locator("#rating")).toHaveCount(0);
  await expect(page.locator("#rating")).toBeVisible({ timeout: 22000 });
  await page.goto(`${origin}/es/track/${token}#rating`);
  const experience = page.locator('[aria-labelledby="rating-experience"]');
  const taste = page.locator('[aria-labelledby="rating-taste"]');
  const submitRating = page.getByRole("button", {
    name: "Enviar mi calificación",
    exact: true,
  });
  await expect(submitRating).toBeDisabled();
  await experience
    .getByRole("button", { name: "5 de 5 · Excelente", exact: true })
    .click();
  await expect(submitRating).toBeDisabled();
  await taste
    .getByRole("button", { name: "4 de 5 · Buena", exact: true })
    .click();
  await expect(submitRating).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: join(screenshots, "rating-mobile.png"),
    fullPage: true,
  });
  // Reproduce Funnel/mobile topology: only Next is reachable by the browser;
  // Supabase's loopback URL is reachable by the app server, not the customer.
  let directFeedbackRequests = 0;
  await page.route(`${state.API_URL}/**`, (route) => {
    if (route.request().url().includes("/rpc/submit_order_feedback"))
      directFeedbackRequests++;
    return route.abort();
  });
  // A failed same-origin action must leave the scores available for a retry.
  let failAction = true;
  await page.route(`${origin}/**`, (route) => {
    if (
      route.request().method() === "POST" &&
      route.request().headers()["next-action"] &&
      failAction
    ) {
      failAction = false;
      return route.abort();
    }
    return route.continue();
  });
  await submitRating.click();
  await expect(page.locator("#rating").getByRole("alert")).toContainText(
    "No pudimos guardar tu calificación",
  );
  await expect(
    experience.getByRole("button", { name: "5 de 5 · Excelente", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await submitRating.click();
  await expect(
    page.getByRole("heading", { name: "¡Gracias por calificarnos!" }),
  ).toBeVisible();
  await expect(page.locator("#rating")).toContainText(
    "Experiencia: 5/5 · Sabor: 4/5",
  );
  expect(
    directFeedbackRequests,
    "Customer browsers must not call an internal Supabase URL to save ratings",
  ).toBe(0);
  expect(
    sql(
      `select ob.status from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id where e.order_id='${orderId}' and e.event_type='feedback_requested';`,
    ),
  ).toBe("skipped");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "¡Gracias por calificarnos!" }),
  ).toBeVisible();
  await expect(submitRating).toHaveCount(0);
  // Exercise the payment-brand presentation on the disposable fixture only.
  sql(
    `update churru_private.orders set payment_method='zelle' where id='${orderId}';`,
  );
  await page.reload();
  await expect(
    page.getByRole("img", { name: "Zelle", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("img", { name: "Zelle", exact: true })
    .scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      page
        .getByRole("img", { name: "Zelle", exact: true })
        .evaluate((image) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  await page.setViewportSize({ width: 1440, height: 1150 });
  await page.screenshot({
    path: join(screenshots, "completed.png"),
    fullPage: true,
  });
  await page.goto(`${origin}/en/track/${token}`);
  await expect(
    page.getByRole("heading", { name: "Enjoy your Churru!" }),
  ).toBeVisible();
  await expect(page.locator("time").first()).toContainText(/AM|PM/);
  await expect(
    page.getByRole("heading", { name: "Thank you for rating us!" }),
  ).toBeVisible();
  sql(
    `update churru_private.tracking_tokens set revoked_at=now() where order_id='${orderId}';`,
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "This tracking link is unavailable" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  console.log(
    "Tracking browser QA passed: mobile/desktop, photos and fallback, AM/PM, countdown and delay, all stages, automatic updates, completed order, automatic five-minute feedback card, network retry, shared rating persistence and reminder cancellation, no redundant event history and stacked products, English and revoked bearer.",
  );
  console.log(`Screenshots: ${screenshots}`);
} finally {
  await browser.close();
}
