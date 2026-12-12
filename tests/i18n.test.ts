import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import es from "../messages/es.json";
import keys from "../i18n/copy-keys.json";
import { createCopy } from "../i18n/copy";
import { routing } from "../i18n/routing";
import { fieldPlaceholder } from "../lib/admin/field-help";
import { operationSpec } from "../lib/admin/operations";
import { operationFeedback, validateOperation } from "../lib/admin/validation";
import { money, dateTime } from "../lib/admin/format";
import { BusinessStatus } from "../components/admin/business-status";
import { OrderCard } from "../components/admin/order-card";
import { OrderContents } from "../components/admin/order-contents";
import { OrderConfirmation } from "../components/admin/order-confirmation";
import { ServiceSummary } from "../components/admin/service-summary";
import { ServiceConnectionNotice } from "../components/admin/service-live-status";
import { DataTable, StatusBadge } from "../components/admin/data-table";

function translator(locale: "en" | "es") {
  const messages: Record<string, Record<string, string>> = locale === "en"
    ? en
    : es;
  return createTranslator({
    locale,
    messages,
    namespace: "App",
    onError(error) {
      throw error;
    },
  });
}
function render(element: React.ReactNode, locale: "en" | "es" = "es") {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages: locale === "en" ? en : es,
      timeZone: "America/Los_Angeles",
      children: element,
    }),
  );
}

test("service summary renders four actionable cards with counts independent of order volume", () => {
  for (const locale of routing.locales) {
    const t = translator(locale);
    const html = render(
      createElement(ServiceSummary, {
        orders: [
          {
            status: "confirmed",
            kitchen_status: "preparing",
            arrived_at: "2026-12-07T12:00:00Z",
            components: [{ category: "churros", quantity: 2 }],
          },
          {
            status: "confirmed",
            kitchen_status: "queued",
            components: [{ category: "churros", quantity: 3 }],
          },
          {
            status: "awaiting_payment",
            components: [{ category: "churros", quantity: 10 }],
          },
          { status: "payment_review" },
          { status: "cancelled" },
        ],
        capacity: { basket_count: 2, basket_capacity: 4 },
      }),
      locale,
    );

    assert.equal((html.match(/data-slot="card"/g) ?? []).length, 4);
    assert.equal((html.match(/data-size="sm"/g) ?? []).length, 4);
    for (const key of [
      "needsConfirmation",
      "customersWaiting",
      "kitchenLoad",
      "churrosInQueue",
    ])
      assert.ok(html.includes(t(key)), `${locale}.${key}`);
    assert.ok(html.includes(t("preparingLoad", { v0: 2, v1: 8 })));
    const values = [
      ...html.matchAll(/data-slot="card-title"[^>]*>(.*?)<\/div>/g),
    ].map((match) => match[1]);
    assert.deepEqual(values, ["2", "1", "2 / 8", "3"]);
    assert.ok(!html.includes(t("activeOrders")));
    assert.ok(!html.includes("data-live-state"));
  }
});

test("service connection notice only appears during reconnection", () => {
  for (const locale of routing.locales) {
    for (const state of ["connecting", "live"] as const)
      assert.equal(
        render(createElement(ServiceConnectionNotice, { state }), locale),
        "",
      );
    const html = render(
      createElement(ServiceConnectionNotice, { state: "reconnecting" }),
      locale,
    );
    assert.ok(html.includes('role="status"'));
    assert.ok(html.includes('data-live-state="reconnecting"'));
    assert.ok(html.includes(translator(locale)("liveReconnecting")));
  }
});

test("service workspace omits the heading and management buttons while retaining its board", () => {
  const source = readFileSync(
    new URL("../components/admin/service-view.tsx", import.meta.url),
    "utf8",
  );
  for (const removed of ["PageHeading", "OperationDialog", "ManualOrder"])
    assert.ok(!source.includes(removed), removed);
  for (const retained of ["ServiceLiveStatus", "ServiceSummary", "OrderBoard"])
    assert.ok(source.includes(`<${retained}`), retained);
});

test("shared admin header omits breadcrumbs, reload, clock, and theme while retaining other controls", () => {
  const source = readFileSync(
    new URL("../components/admin/shell.tsx", import.meta.url),
    "utf8",
  );
  const header = source.slice(
    source.indexOf("<header"),
    source.indexOf("</header>"),
  );
  assert.ok(header);
  assert.doesNotMatch(
    header,
    /t\("workspace"\)|section\?\.name|<Separator|>\/<\/span>|refreshWorkspace|RefreshIcon|router\.refresh|CaliforniaClock|ModeToggle/,
  );
  for (const control of [
    "SidebarTrigger",
    "BusinessStatus",
    "MobileMenuButton",
  ])
    assert.ok(header.includes(`<${control}`), control);
});

test("checkout and nested editors reference existing messages, including sold-out products", () => {
  for (const file of [
    "order-combo-editor",
    "manual-order",
    "record-collection",
    "composite-fields",
    "order-board",
    "order-card",
    "order-drawer",
    "order-confirmation",
    "order-actions",
    "customer-actions",
    "service-view",
    "service-summary",
    "service-live-status",
  ]) {
    const source = readFileSync(
      new URL(`../components/admin/${file}.tsx`, import.meta.url),
      "utf8",
    );
    for (const [, key] of source.matchAll(/\bt\(\s*"([^"]+)"/g)) {
      for (const locale of routing.locales)
        assert.ok(translator(locale).has(key), `${file}: ${locale}.App.${key}`);
    }
  }
  assert.equal(es.Labels.sold_out, "Agotado");
  assert.equal(en.Labels.sold_out, "Sold out");
});

test("catalogs have identical keys and all ICU messages format in both languages", () => {
  assert.deepEqual(Object.keys(en.App).sort(), Object.keys(es.App).sort());
  assert.deepEqual(
    Object.keys(en.Labels).sort(),
    Object.keys(es.Labels).sort(),
  );
  for (const locale of routing.locales) {
    const t = translator(locale);
    for (const key of Object.keys(en.App)) {
      const message = t(key as keyof typeof en.App, {
        v0: "example",
        v1: "example",
        v2: "example",
        count: 2,
        amount: "$10",
        phone: "+15551234567",
        source: "WhatsApp",
        date: "Nov 29",
        number: "00042",
        stage: "Packing",
        minutes: 5,
        action: "Start packing",
        payer: "Alex",
      });
      assert.ok(message.trim(), `${locale}.${key}`);
    }
    for (const key of Object.values(keys)) assert.ok(t.has(key), key);
  }
});

test("static operation descriptors translate without changing RPC fields, IDs, or values", () => {
  const copy = createCopy(translator("es"));
  const original = operationSpec("product");
  const localized = operationSpec("product", copy);
  assert.equal(localized.title, "Guardar producto");
  assert.equal(localized.rpc, original.rpc);
  assert.deepEqual(
    localized.fields.map((f) => f.key),
    original.fields.map((f) => f.key),
  );
  assert.equal(localized.fields.find((f) => f.key === "name")?.label, "Nombre");
  const mode = operationSpec("business", copy).fields.find(
    (f) => f.key === "operating_mode",
  )!;
  assert.equal(mode.options?.find((o) => o.value === "open")?.label, "Abierto");
  assert.equal(
    fieldPlaceholder({ key: "name", label: "Name", kind: "select" }, copy),
    "Selecciona nombre",
  );
  assert.match(
    fieldPlaceholder({ key: "p_body", label: "Message" }, copy)!,
    /\{order_number\}/,
  );
  assert.match(
    copy(
      "Keep required placeholders such as {order_number}, {total}, and {tracking_url} intact.",
    ),
    /\{tracking_url\}/,
  );
});

test("validation feedback translates while retaining nested field paths", () => {
  const result = validateOperation("product", {});
  assert.equal(result.success, false);
  if (result.success) return;
  const feedback = operationFeedback(
    "product",
    result.error.issues,
    createCopy(translator("es")),
  );
  assert.match(feedback.fields.name, /Nombre: Completa este campo/);
});

test("table copy and status labels translate without translating customer data", () => {
  const html = render(
    createElement(DataTable, {
      data: [{ name: "Products", status: "confirmed", payment_method: "cash" }],
      columns: [
        { key: "name", label: "Name" },
        { key: "status", label: "Status", kind: "status" },
        { key: "payment_method", label: "Method", kind: "label" },
      ],
    }),
  );
  assert.match(html, /Nombre/);
  assert.match(html, /Confirmado/);
  assert.match(html, /Efectivo/);
  assert.match(html, /Products/);
  assert.match(html, /1 registro cargado/);
  assert.match(html, /Página 1 de 1/);
  assert.match(
    render(createElement(StatusBadge, { value: "awaiting_payment" })),
    /Pendiente de pago/,
  );
});

test("locale changes display formatting, not USD currency or California business time", () => {
  assert.notEqual(money(123456, "en"), money(123456, "es"));
  assert.match(money(123456, "es"), /US\$|USD/);
  assert.notEqual(
    dateTime("2026-11-29T22:30:00Z", "en"),
    dateTime("2026-11-29T22:30:00Z", "es"),
  );
  assert.equal(routing.localePrefix, "never");
});

test("section headings use functional names and brief task descriptions", () => {
  const t = translator("es");
  assert.equal(t("sectionKitchenTitle"), "Cocina");
  assert.equal(
    t("sectionKitchenDescription"),
    "Pasa los pedidos de preparación a empaque y listos para recoger.",
  );
  assert.equal(t("sectionOverviewTitle"), "Resumen");
  assert.equal(t("sectionSettingsTitle"), "Configuración");
});

test("the language picker is only mounted in settings", async () => {
  const { readFile } = await import("node:fs/promises");
  const layout = await readFile(
    new URL("../app/[locale]/layout.tsx", import.meta.url),
    "utf8",
  );
  const settings = await readFile(
    new URL("../components/admin/settings-view.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(layout, /LanguageSwitcher/);
  assert.match(settings, /<TabsContent value="language">/);
  assert.match(settings, /<LanguageSwitcher/);
});

test("locale rewrites preserve public URLs, query parameters, and cookie precedence", async () => {
  const { NextRequest } = await import("next/server");
  const { default: createMiddleware } = await import("next-intl/middleware");
  const middleware = createMiddleware(routing);
  const response = middleware(
    new NextRequest("https://churru.test/admin/settings?tab=language", {
      headers: {
        cookie: "NEXT_LOCALE=es",
        "accept-language": "en-US,en;q=0.8",
      },
    }),
  );
  const target = new URL(response.headers.get("x-middleware-rewrite")!);
  assert.equal(target.pathname, "/es/admin/settings");
  assert.equal(target.search, "?tab=language");
  assert.equal(response.headers.get("location"), null);
  const detected = middleware(
    new NextRequest("https://churru.test/login", {
      headers: { "accept-language": "es-ES,es;q=0.9" },
    }),
  );
  assert.match(detected.headers.get("x-middleware-rewrite")!, /\/es\/login$/);
  assert.equal(
    detected.headers.get("x-middleware-request-x-next-intl-locale"),
    "es",
  );
  const fallback = middleware(
    new NextRequest("https://churru.test/login", {
      headers: { cookie: "NEXT_LOCALE=invalid", "accept-language": "fr" },
    }),
  );
  assert.match(fallback.headers.get("x-middleware-rewrite")!, /\/en\/login$/);
});

test("business badges display every real availability mode, not a closed fallback", () => {
  for (const status of [
    "open",
    "closed",
    "paused",
    "sold_out",
    "temporarily_unavailable",
  ] as const) {
    const html = render(
      createElement(BusinessStatus, {
        initialStatus: status,
        canManage: false,
      }),
    );
    assert.ok(html.includes(es.Labels[status]), status);
  }
});
test("operational status badges use distinct semantic color variants", () => {
  for (const [value, variant] of [
    ["paid", "success"],
    ["queued", "warning"],
    ["preparing", "info"],
    ["packing", "packing"],
    ["cancelled", "destructive"],
  ])
    assert.ok(
      render(createElement(StatusBadge, { value })).includes(
        `data-variant="${variant}"`,
      ),
    );
});

test("stage-specific report options and card labels are translated without changing issue kinds", () => {
  for (const locale of routing.locales) {
    const messages = locale === "es" ? es : en;
    const options = operationSpec(
      "issue",
      createCopy(translator(locale)),
    ).fields.find((field) => field.key === "p_kind")!.options!;
    for (const kind of [
      "order_delay",
      "preparation_issue",
      "packing_issue",
      "pickup_issue",
    ] as const) {
      assert.equal(
        options.find((option) => option.value === kind)?.label,
        messages.Labels[kind],
      );
      assert.ok(translator(locale).has(`issueInstruction_${kind}`));
    }
  }
});

test("service cards expose only stage-specific information and one full-card trigger", () => {
  for (const locale of routing.locales) {
    const t = translator(locale);
    for (const stage of [
      "confirmation",
      "queued",
      "preparing",
      "packing",
      "ready",
    ]) {
      const html = render(
        createElement(OrderCard, {
          order: {
            id: "order",
            order_number: 42,
            customer: { name: "Alex" },
            total_cents: 2400,
            balance_due_cents: 500,
            status: stage === "confirmation" ? "payment_review" : "confirmed",
            kitchen_status: stage,
            payment_method: "cash",
            components: [{ id: "product", name: "Cheese churro", quantity: 2 }],
          },
          kitchenOnly: false,
          onOpen() {},
        }),
        locale,
      );
      assert.ok(html.includes("00042"));
      assert.equal((html.match(/<button/g) ?? []).length, 1);
      assert.ok(html.includes(t("openOrderDrawer", { number: "00042" })));
      assert.equal(
        html.includes("Cheese churro"),
        ["preparing", "packing"].includes(stage),
      );
      assert.equal(
        html.includes("data-card-payment"),
        ["confirmation", "ready"].includes(stage),
      );
      assert.ok(html.includes("Alex"));
      assert.match(html, /data-stage-time=/);
      assert.ok(html.includes("order-card"));
      assert.ok(!html.includes("focus-within:ring"));
    }
  }
});

test("cards and drawer contents show combo groups once, with prices only when requested", () => {
  const order = {
    id: "order",
    order_number: 43,
    status: "confirmed",
    kitchen_status: "preparing",
    items: [
      {
        id: "combo-line",
        combo_name: "Personal combo",
        quantity: 2,
        unit_price_cents: 1800,
      },
    ],
    components: [
      {
        id: "food",
        order_item_id: "combo-line",
        product_id: "churro",
        name: "Ham churro",
        image_url: "/ham.png",
        category: "churros",
        quantity: 4,
      },
      {
        id: "bag",
        order_item_id: "combo-line",
        product_id: "bag",
        name: "Paper bag",
        category: "packaging",
        quantity: 2,
      },
    ],
  };
  for (const locale of routing.locales) {
    for (const stage of ["preparing", "packing"]) {
      const html = render(
        createElement(OrderCard, {
          order: { ...order, kitchen_status: stage },
          kitchenOnly: false,
          onOpen() {},
        }),
        locale,
      );
      assert.equal((html.match(/1 × Personal combo/g) ?? []).length, 2);
      assert.equal((html.match(/>Ham churro<\/span>/g) ?? []).length, 2);
      assert.equal((html.match(/<img /g) ?? []).length, 2);
      assert.ok(html.includes('src="/ham.png"'));
      assert.ok(!html.includes("Paper bag"));
      assert.ok(!html.includes(money(3600, locale)));
    }
    const html = render(
      createElement(OrderContents, { order, showPrices: true }),
      locale,
    );
    assert.equal((html.match(/>Ham churro<\/span>/g) ?? []).length, 2);
    assert.equal((html.match(/<img /g) ?? []).length, 2);
    assert.ok(html.includes("×2"));
    assert.ok(html.includes(money(1800, locale)));
    assert.ok(!html.includes("Paper bag"));
  }
  const drawer = readFileSync(
    new URL("../components/admin/order-drawer.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(
    drawer.includes("<OrderContents order={o} showPrices={!restricted} />"),
  );
  assert.ok(!drawer.includes("rows(o.components).map"));
  assert.ok(!drawer.includes("rows(o.items).map"));
});

test("report confirmation identifies the order and explicitly leaves its stage unchanged", () => {
  for (const locale of routing.locales) {
    const html = render(
      createElement(OrderConfirmation, {
        order: {
          order_number: 42,
          status: "confirmed",
          kitchen_status: "ready",
          customer: { name: "Alex" },
          issues: [{ id: "report", kind: "vehicle_color" }],
        },
        operation: "resolveIssue",
        input: { p_issue: "report", p_resolution: "Vehicle identified" },
      }),
      locale,
    );
    assert.ok(html.includes("00042"));
    assert.ok(html.includes("Alex"));
    assert.ok(html.includes(translator(locale)("orderReportResolved")));
    assert.ok(html.includes("Vehicle identified"));
    assert.ok(!html.includes(translator(locale)("orderStageIrreversible")));
  }
});
