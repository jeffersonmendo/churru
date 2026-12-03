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

test("checkout and nested editors reference existing messages, including sold-out products", () => {
  for (const file of [
    "order-combo-editor",
    "manual-order",
    "record-collection",
    "composite-fields",
    "order-board",
    "order-actions",
    "customer-actions",
    "service-view",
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
