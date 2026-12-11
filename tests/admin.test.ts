import {
  phoneCountries,
  phoneParts,
  internationalPhone,
} from "../lib/admin/phone";
import { selectIcon } from "../components/admin/select-icons";
import { FormField } from "../components/admin/controls";
import { operationSpec } from "../lib/admin/operations";
import { issuePreview } from "../lib/order-issues";
import { fieldHelp, fieldPlaceholder } from "../lib/admin/field-help";
import {
  fieldInputAttributes,
  acceptsNumericInput,
  calendarInputValue,
} from "../lib/admin/field-input";
import { parseDate, parseDateTime } from "@internationalized/date";
import { ReportChartCard } from "../components/admin/report-chart";
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { renderToStaticMarkup as renderMarkup } from "react-dom/server";
import { Metric, Panel, TablePanel } from "../components/admin/shared";
import { CustomerDetail } from "../components/admin/customer-detail";
import { DataTable } from "../components/admin/data-table";
import { ImageUpload } from "../components/admin/image-upload";
import { IMAGE_MAX_SIZE, imageError, imagePath } from "../lib/admin/images";
import {
  parseMoney,
  csvCell,
  californiaMidnight,
  nextDate,
  record,
  rows,
  californiaInput,
  californiaTimeToISO,
} from "../lib/admin/format";
import {
  validateOperation,
  rpcArguments,
  manualItemsSchema,
  operationErrors,
  operationFeedback,
} from "../lib/admin/validation";
import { canAccess, homeFor } from "../lib/admin/navigation";
import {
  usesLongForm,
  fieldRows,
  visibleFields,
  operationPrerequisite,
} from "../lib/admin/form-layout";
import { operations, type Operation } from "../lib/admin/operations";
import { manualOrderErrorKey } from "../lib/admin/order-errors";
const uuid = "a0000000-0000-4000-8000-000000000001";
test("resolving an issue requires no written explanation but preserves optional notes", () => {
  assert.equal(
    operationSpec("resolveIssue").fields.find(
      (field) => field.key === "p_resolution",
    )?.required,
    false,
  );
  for (const p_resolution of [undefined, null, ""]) {
    const parsed = validateOperation("resolveIssue", {
      p_issue: uuid,
      p_resolution,
    });
    assert.ok(parsed.success);
    const args = rpcArguments(
      "resolveIssue",
      parsed.data,
      "resolve-without-note",
    );
    assert.equal(args.p_issue, uuid);
    assert.equal(args.p_resolution, undefined);
  }
  const parsed = validateOperation("resolveIssue", {
    p_issue: uuid,
    p_resolution: "  Checked at pickup  ",
  });
  assert.ok(parsed.success);
  assert.equal(parsed.data.p_resolution, "Checked at pickup");
  assert.equal(validateOperation("resolveIssue", {}).success, false);
});
test("standard issue reports require no prose; other and received amounts are conditional", () => {
  for (const p_kind of [
    "payer_request",
    "payer_mismatch",
    "payment_missing",
    "possible_duplicate",
    "late_payment",
    "review_overdue",
    "vehicle_color",
    "vehicle_model",
    "vehicle_details",
  ])
    assert.equal(
      validateOperation("issue", { p_order: uuid, p_kind }).success,
      true,
      p_kind,
    );
  assert.equal(
    validateOperation("issue", { p_order: uuid, p_kind: "other" }).success,
    false,
  );
  assert.equal(
    validateOperation("issue", {
      p_order: uuid,
      p_kind: "other",
      p_public_message: "Please confirm your request.",
    }).success,
    true,
  );
  assert.equal(
    validateOperation("issue", { p_order: uuid, p_kind: "underpayment" })
      .success,
    false,
  );
  const partial = validateOperation("issue", {
    p_order: uuid,
    p_kind: "underpayment",
    p_received_cents: "12.00",
  });
  assert.ok(partial.success);
  assert.equal(partial.data.p_received_cents, 1200);
  assert.deepEqual(
    visibleFields("issue", { p_kind: "payer_request" }).map((f) => f.key),
    ["p_kind", "p_internal_note"],
  );
  assert.ok(
    visibleFields("issue", { p_kind: "underpayment" }).some(
      (f) => f.key === "p_received_cents",
    ),
  );
  assert.ok(
    visibleFields("issue", { p_kind: "other" }).some(
      (f) => f.key === "p_public_message",
    ),
  );
  const args = rpcArguments(
    "issue",
    {
      p_order: uuid,
      p_kind: "payer_request",
      p_received_cents: 1200,
      p_public_message: "Stale hidden value",
    },
    "test-key",
  );
  assert.equal(args.p_received_cents, undefined);
  assert.equal(args.p_public_message, undefined);
});
test("issue previews describe a precise remaining balance and never request duplicate missing payments", () => {
  assert.match(
    issuePreview("underpayment", 24, 1500, 1200),
    /Recibimos \$12.00.*\$15.00.*Quedan \$3.00/,
  );
  assert.match(
    issuePreview("payment_missing", 24, 1500),
    /No vuelvas a transferir/,
  );
  assert.match(issuePreview("vehicle_color", 24, 1500), /color/);
  assert.equal(issuePreview("underpayment", 24, 1500, 1700), "");
});
test("manual orders explain known business failures without exposing database details", () => {
  const cases = [
    ["Business is not accepting orders", "manualOrderBusinessNotAccepting"],
    ["Payment method unavailable", "manualOrderPaymentUnavailable"],
    ["Insufficient inventory", "manualOrderInsufficientInventory"],
    ["Kitchen wait limit reached", "manualOrderKitchenAtCapacity"],
    [
      "Selection quantity does not match combo group",
      "manualOrderSelectionQuantity",
    ],
    ["Repeated selections are not allowed", "manualOrderRepeatedSelections"],
    ["Combo unavailable", "manualOrderComboUnavailable"],
    ["Selected product unavailable", "manualOrderProductUnavailable"],
    ["Required consumable unavailable", "manualOrderProductUnavailable"],
  ];
  for (const [message, key] of cases) {
    assert.equal(manualOrderErrorKey({ code: "P0001", message }), key);
    assert.equal(
      manualOrderErrorKey({ code: "XX000", message }),
      "requestFailed",
    );
  }
  for (const message of [
    "private table constraint failed",
    "constructor",
    "__proto__",
  ])
    assert.equal(
      manualOrderErrorKey({ code: "P0001", message }),
      "requestFailed",
    );
});
test("changed manual quotes have a stable recovery identity independent of locale", () => {
  assert.equal(
    manualOrderErrorKey({
      code: "22023",
      message: "Quote changed; customer approval required",
    }),
    "manualOrderQuoteChanged",
  );
  assert.equal(
    manualOrderErrorKey({ code: "22023", message: "Other invalid input" }),
    "requestFailed",
  );
});
test("cancellation requires an explicit cause and manual review requires a specific reason", () => {
  const base = { p_order: uuid, p_no_show: false, p_reason: "" };
  assert.equal(validateOperation("cancel", base).success, false);
  for (const p_cause of ["customer_request", "business_issue"])
    assert.equal(
      validateOperation("cancel", { ...base, p_cause }).success,
      true,
    );
  assert.equal(
    validateOperation("cancel", { ...base, p_cause: "manual_review" }).success,
    false,
  );
  assert.equal(
    validateOperation("cancel", {
      ...base,
      p_cause: "manual_review",
      p_reason: "Repeated abusive requests require review",
    }).success,
    true,
  );
  assert.equal(
    validateOperation("cancel", { ...base, p_cause: "invented" }).success,
    false,
  );
});
test("refund exceptions require explanation without weakening money validation", () => {
  const base = { p_order: uuid, p_amount_cents: "7.50", p_reason: "" };
  assert.equal(validateOperation("refund", base).success, true);
  assert.equal(
    validateOperation("refund", { ...base, p_policy_exception: true }).success,
    false,
  );
  const parsed = validateOperation("refund", {
    ...base,
    p_policy_exception: true,
    p_reason: "Owner approved an exceptional full refund",
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    const args = rpcArguments("refund", parsed.data, "refund-exception-key");
    assert.equal(args.p_policy_exception, true);
    assert.equal(args.p_amount_cents, 750);
  }
  assert.equal(
    validateOperation("refund", { ...base, p_amount_cents: "0" }).success,
    false,
  );
});
test("payment review needs a cancellation cause only when cancelling", () => {
  const base = { p_order: uuid, p_reason: "Verified transfer" };
  assert.equal(
    validateOperation("review", { ...base, p_action: "accept" }).success,
    true,
  );
  assert.equal(
    validateOperation("review", { ...base, p_action: "cancel" }).success,
    false,
  );
  const parsed = validateOperation("review", {
    ...base,
    p_action: "cancel",
    p_cause: "business_issue",
  });
  assert.equal(parsed.success, true);
  if (parsed.success)
    assert.equal(
      rpcArguments("review", parsed.data, "review-cancel-key").p_cause,
      "business_issue",
    );
});
test("all image URL fields use the shared image control and explicit storage configuration", () => {
  const fields = Object.values(operations).flatMap((spec) => spec.fields);
  const images = fields.filter((field) =>
    /(?:image|logo)_url$/.test(field.key),
  );
  assert.deepEqual(images.map((field) => field.key).sort(), [
    "image_url",
    "logo_url",
  ]);
  for (const field of images) {
    assert.equal(field.kind, "image");
    assert.ok(field.image?.bucket);
    const markup = renderToStaticMarkup(
      createElement(ImageUpload, {
        spec: field,
        value: "https://example.com/existing.png",
        onChange: () => {},
      }),
    );
    assert.match(markup, /type="file"/);
    assert.match(markup, new RegExp(`data-field-path="${field.key}"`));
    assert.match(markup, /src="https:\/\/example.com\/existing.png"/);
    assert.doesNotMatch(markup, /type="url"/);
  }
  assert.equal(
    operations.brand.fields.find((field) => field.key === "instagram_url")
      ?.kind,
    "url",
  );
  assert.equal(
    images.find((field) => field.key === "logo_url")?.image?.fit,
    "contain",
  );
});
test("logo URLs retain URL validation and removal reaches public content as explicit null", () => {
  const url = "https://example.com/logo.png";
  for (const logo_url of ["", undefined, null, url]) {
    const parsed = validateOperation("brand", { logo_url });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      const args = rpcArguments("brand", parsed.data, "logo-change");
      assert.equal(
        record(record(args.p_patch).public_content).logo_url,
        logo_url === url ? url : null,
      );
    }
  }
  for (const logo_url of [
    "not-a-url",
    "javascript:alert(1)",
    "data:image/png;base64,a",
  ])
    assert.equal(validateOperation("brand", { logo_url }).success, false);
  assert.equal(
    validateOperation("brand", { instagram_url: "not-a-url" }).success,
    false,
  );
});
test("product image validation accepts supported formats within the size limit", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif"])
    assert.equal(imageError({ type, size: IMAGE_MAX_SIZE }), undefined);
  assert.match(
    imageError({ type: "image/svg+xml", size: 100 }) ?? "",
    /JPG, PNG/,
  );
  assert.match(imageError({ type: "text/plain", size: 100 }) ?? "", /JPG, PNG/);
  assert.match(imageError({ type: "image/png", size: 0 }) ?? "", /empty/);
  assert.match(
    imageError({
      type: "image/png",
      size: IMAGE_MAX_SIZE + 1,
    }) ?? "",
    /5 MB/,
  );
});
test("product image paths use the authenticated user and MIME-derived extension", () => {
  assert.equal(
    imagePath(uuid, "unique-image", "image/jpeg"),
    `${uuid}/unique-image.jpg`,
  );
  assert.equal(
    imagePath(uuid, "unique-image", "image/webp"),
    `${uuid}/unique-image.webp`,
  );
  assert.throws(() => imagePath(uuid, "unique-image", "image/svg+xml"));
});
test("product image removal explicitly sends SQL null instead of omitting the field", () => {
  for (const image_url of ["", undefined, null]) {
    const parsed = validateOperation("product", {
      category_id: uuid,
      sku: "IMAGE-TEST",
      name: "Product",
      unit_cost_cents: "0",
      sale_price_cents: "0",
      tax_rate_bps: "0",
      tax_inclusive: false,
      sort_order: 0,
      active: true,
      track_inventory: false,
      image_url,
    });
    assert.equal(parsed.success, true);
    if (parsed.success)
      assert.equal(
        record(rpcArguments("product", parsed.data, "image-remove").p_data)
          .image_url,
        null,
      );
  }
  const url = "https://example.com/product.png";
  assert.equal(
    record(rpcArguments("product", { image_url: url }, "image-keep").p_data)
      .image_url,
    url,
  );
});
test("product table shows its saved thumbnail without changing the product name", () => {
  const markup = renderToStaticMarkup(
    createElement(DataTable, {
      data: [
        {
          id: uuid,
          name: "Churro",
          image_url: "https://example.com/churro.png",
        },
      ],
      columns: [{ key: "name", label: "Product", kind: "product" }],
      filter: false,
    }),
  );
  assert.match(markup, /src="https:\/\/example.com\/churro.png"/);
  assert.match(markup, /alt=""/);
  assert.match(markup, />Churro<\/span>/);
});
test("non-table panels retain cards with headings, actions, and footers", () => {
  const markup = renderToStaticMarkup(
    createElement(Panel, {
      title: "Zelle",
      description: "Instructions are snapshotted on each new order.",
      actions: createElement("button", null, "Configure"),
      footer: createElement("span", null, "Payment settings"),
      children: createElement("p", null, "Recipient: Not configured"),
    }),
  );
  const titleId = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(titleId);
  assert.ok(markup.includes(`<h2 id="${titleId}">Zelle</h2>`));
  for (const slot of [
    "card",
    "card-header",
    "card-title",
    "card-description",
    "card-content",
    "card-footer",
  ])
    assert.match(markup, new RegExp(`data-slot="${slot}"`));
  assert.match(markup, /Instructions are snapshotted on each new order\./);
  assert.match(markup, /<button>Configure<\/button>/);
  assert.match(markup, /Recipient: Not configured/);
  assert.match(markup, /Payment settings/);
});
test("table panels preserve headings, actions, and footers without a card shell", () => {
  const markup = renderToStaticMarkup(
    createElement(TablePanel, {
      title: "Order history",
      description: "Payment, kitchen, and arrival are tracked independently.",
      actions: createElement("button", null, "Add order"),
      footer: createElement("a", { href: "/admin/orders" }, "View orders"),
      children: createElement("div", null, "Order records"),
    }),
  );
  const titleId = markup.match(/^<section aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(titleId);
  assert.ok(markup.includes(`<h2 id="${titleId}"`));
  assert.match(markup, /class="flex min-w-0 flex-col gap-4"/);
  assert.match(markup, /Order history<\/h2>/);
  assert.match(
    markup,
    /Payment, kitchen, and arrival are tracked independently\./,
  );
  assert.match(markup, /<button>Add order<\/button>/);
  assert.match(markup, /Order records/);
  assert.match(markup, /href="\/admin\/orders">View orders<\/a>/);
  assert.doesNotMatch(
    markup,
    /data-slot="card|\bborder\b|\brounded-|\b(?:p|px|py)-/,
  );
});
test("section tables keep one table frame for populated and empty states", () => {
  for (const data of [[{ id: "1", name: "Churro" }], []]) {
    const markup = renderToStaticMarkup(
      createElement(TablePanel, {
        title: "Products",
        children: createElement(DataTable, {
          data,
          columns: [{ key: "name", label: "Product" }],
          filter: false,
        }),
      }),
    );
    assert.doesNotMatch(markup, /data-slot="card/);
    assert.equal(
      markup.match(/class="overflow-hidden rounded-xl border"/g)?.length,
      1,
    );
    assert.match(markup, /<table\b/);
    assert.match(markup, data.length ? /Churro/ : /Nothing here yet/);
    assert.match(markup, /Previous/);
    assert.match(markup, /Next/);
  }
});
test("customer details keep the reference card but never wrap history tables in cards", () => {
  const markup = renderToStaticMarkup(
    createElement(CustomerDetail, {
      customer: {
        name: "Customer",
        metrics: {},
        usual_products: [],
        recent_orders: [],
      },
    }),
  );
  assert.equal(markup.match(/data-slot="card"/g)?.length, 5);
  assert.match(
    markup,
    /data-slot="card-title"[^>]*><h2[^>]*>Customer reference/,
  );
  assert.equal(markup.match(/<section aria-labelledby=/g)?.length, 2);
  assert.equal(markup.match(/<table\b/g)?.length, 2);
});
test("metrics retain their card presentation", () => {
  const markup = renderToStaticMarkup(
    createElement(Metric, {
      label: "Active orders",
      value: 3,
      hint: "Ready for pickup",
      currency: false,
    }),
  );
  assert.match(markup, /data-slot="card"/);
  assert.match(markup, /Active orders/);
  assert.match(markup, />3<\/p>/);
});
test("money converts decimal strings to exact cents", () => {
  assert.equal(parseMoney("15.25"), 1525);
  assert.equal(parseMoney("0.01"), 1);
  assert.equal(parseMoney("15"), 1500);
  assert.equal(parseMoney("0"), 0);
});
test("money rejects precision loss, negative values, and oversized amounts", () => {
  for (const v of ["1.001", "-1", "1e3", "", "NaN", "21474836.48"])
    assert.throws(() => parseMoney(v));
});
test("CSV guards formula injection and escapes quotes", () => {
  assert.equal(csvCell("=SUM(A1)"), `"'=SUM(A1)"`);
  assert.equal(csvCell('a"b'), '"a""b"');
  assert.equal(csvCell(-100), '"-100"');
  assert.equal(csvCell(" +1"), `"' +1"`);
});
test("negative numeric CSV values remain usable for financial calculations", () => {
  assert.equal(csvCell(-100), '"-100"');
});
test("California day boundaries respect summer and winter daylight offsets", () => {
  assert.equal(californiaMidnight("2026-07-04"), "2026-07-04T07:00:00.000Z");
  assert.equal(californiaMidnight("2026-12-04"), "2026-12-04T08:00:00.000Z");
  assert.equal(californiaMidnight("2026-03-08"), "2026-03-08T08:00:00.000Z");
  assert.equal(californiaMidnight("2026-11-01"), "2026-11-01T07:00:00.000Z");
});
test("next calendar date handles month and year boundaries", () => {
  assert.equal(nextDate("2026-12-31"), "2027-01-01");
  assert.equal(nextDate("2028-02-28"), "2028-02-29");
});
test("restricted staff cannot access finance or arbitrary modules", () => {
  assert.equal(canAccess("kitchen", "kitchen"), true);
  assert.equal(canAccess("kitchen", "finances"), false);
  assert.equal(canAccess("pickup", "orders"), false);
  assert.equal(canAccess("pickup", "pickups"), true);
  assert.equal(homeFor("kitchen"), "/admin/kitchen");
});
test("strict command schemas reject extra fields and invalid request shapes", () => {
  assert.equal(
    validateOperation("category", {
      p_id: uuid,
      p_name: "Sauces",
      p_slug: "sauces",
      p_sort_order: "0",
      sql: "drop table orders",
    }).success,
    false,
  );
  assert.equal(
    validateOperation("inventory", {
      p_product: uuid,
      p_delta: "1.5",
      p_kind: "restock",
      p_reason: "Test",
    }).success,
    false,
  );
});
test("verified payment converts dollars and does not allow a zero receipt", () => {
  const v = validateOperation("payment", {
    p_order: uuid,
    p_amount_cents: "15.00",
    p_declaration: "",
    p_payer_name: "",
    p_bank_date: "",
    p_bank_reference: "",
    p_acknowledge_duplicates: false,
  });
  assert.equal(v.success, true);
  if (v.success) assert.equal(v.data.p_amount_cents, 1500);
  assert.equal(
    validateOperation("payment", {
      p_order: uuid,
      p_amount_cents: "0",
      p_acknowledge_duplicates: false,
    }).success,
    false,
  );
});
test("product command maps catalog fields but cannot set inventory quantities", () => {
  const args = rpcArguments(
    "product",
    {
      p_id: uuid,
      name: "Cheese",
      ingredients: ["Wheat", "cheese"],
      allergens: ["Milk", "Wheat"],
    },
    "fixed-key",
  );
  assert.equal(args.p_id, uuid);
  assert.deepEqual(record(args.p_data).ingredients, ["Wheat", "cheese"]);
  assert.equal(record(args.p_data).archived_at, null);
  assert.equal("p_data" in args, true);
});
test("internal reserve configuration uses exact basis points", () => {
  const v = validateOperation("business", {
    name: "Churru",
    operating_mode: "closed",
    launch_ready: false,
    tax_reserve_bps: "8.75",
    pickup_instructions: "",
    p_reason: "Confirmed rate",
  });
  assert.equal(v.success, true);
  if (v.success) {
    assert.equal(v.data.tax_reserve_bps, 875);
    const args = rpcArguments("business", v.data, "key");
    assert.equal(record(args.p_patch).tax_reserve_bps, 875);
    assert.equal(record(args.p_patch).p_reason, undefined);
  }
});
test("manual cart validation rejects missing items and wrong product identities", () => {
  assert.equal(manualItemsSchema.safeParse([]).success, false);
  assert.equal(
    manualItemsSchema.safeParse([
      { combo_id: "x", quantity: 1, selections: [] },
    ]).success,
    false,
  );
});
test("unknown JSON values become safe empty UI projections", () => {
  assert.deepEqual(record(null), {});
  assert.deepEqual(rows(null), []);
  assert.deepEqual(record([]), {});
});

test("ETA input is converted from California wall time, not the server timezone", () => {
  assert.equal(
    californiaTimeToISO("2026-11-28T12:30"),
    "2026-11-28T20:30:00.000Z",
  );
  assert.equal(
    californiaTimeToISO("2026-07-04T12:30"),
    "2026-07-04T19:30:00.000Z",
  );
  assert.equal(californiaInput("2026-11-28T20:30:00.000Z"), "2026-11-28T12:30");
});
test("nonexistent California daylight-saving times are rejected", () => {
  assert.throws(() => californiaTimeToISO("2026-03-08T02:30"));
});

test("flat forms include every visible field once without requiring filler help", () => {
  for (const operation of Object.keys(operations) as Operation[]) {
    const values = { p_declaration: uuid };
    const fields = visibleFields(operation, values);
    const keys = fields.map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length, operation);
    assert.deepEqual(
      keys,
      operations[operation].fields
        .filter((field) => field.kind !== "hidden")
        .filter(
          (field) =>
            operation !== "issue" ||
            !["p_received_cents", "p_public_message"].includes(field.key),
        )
        .map((field) => field.key),
      operation,
    );
  }
});

test("overlay size follows form content without introducing sections or steps", () => {
  assert.equal(usesLongForm("product"), true);
  assert.equal(usesLongForm("category"), false);
  assert.equal(usesLongForm("payment"), false);
  assert.equal(usesLongForm("payment", { p_declaration: uuid }), true);
  assert.deepEqual(
    visibleFields("payment", {}).map((field) => field.key),
    ["p_amount_cents"],
  );
  assert.equal(
    visibleFields("advance", { p_target: "ready" }).some(
      (field) => field.key === "p_target",
    ),
    false,
  );
});

test("PostgreSQL legacy catalog UUIDs remain selectable without accepting malformed IDs", () => {
  const legacy = "10000000-0000-0000-0000-000000000001";
  const product = {
    category_id: legacy,
    sku: "OWN-SKU",
    name: "Own product",
    unit_cost_cents: "0",
    sale_price_cents: "0",
    tax_rate_bps: "0",
    tax_inclusive: false,
    sort_order: 0,
    active: true,
    track_inventory: true,
  };
  const parsed = validateOperation("product", product);
  assert.equal(parsed.success, true);
  if (parsed.success)
    assert.equal(
      rpcArguments("product", parsed.data, "create-product").p_id,
      null,
    );
  assert.equal(
    validateOperation("product", { ...product, category_id: "not-an-id" })
      .success,
    false,
  );
});

test("new categories and suppliers leave identity generation to PostgreSQL", () => {
  for (const [operation, values] of [
    [
      "category",
      {
        p_id: "",
        p_name: "Own category",
        p_slug: "own-category",
        p_sort_order: 0,
      },
    ],
    ["supplier", { p_name: "Own supplier", p_active: true }],
  ] as const) {
    const parsed = validateOperation(operation, values);
    assert.equal(parsed.success, true);
    if (parsed.success)
      assert.equal(
        rpcArguments(operation, parsed.data, "create-record").p_id,
        null,
      );
  }
});

test("blank, common and custom reasons are optional audit metadata", () => {
  for (const reason of [
    undefined,
    "",
    "Routine Update",
    "A specific operational note",
  ]) {
    const parsed = validateOperation("inventory", {
      p_product: uuid,
      p_kind: "restock",
      p_delta: "2",
      p_reason: reason,
    });
    assert.equal(parsed.success, true);
    if (parsed.success)
      assert.equal(
        rpcArguments("inventory", parsed.data, "restock-key").p_reason,
        reason || "",
      );
  }
  const args = rpcArguments(
    "business",
    { name: "Own business", p_reason: "Custom" },
    "business-key",
  );
  assert.equal(args.p_reason, "Custom");
  assert.equal("p_reason" in record(args.p_patch), false);
});

test("schedule exceptions allow no reason and no weekly opening windows", () => {
  const parsed = validateOperation("hours", {
    p_hours: [],
    p_exceptions: [{ local_date: "2026-12-25", closed: true, reason: "" }],
  });
  assert.equal(parsed.success, true);
});

test("combo group IDs are generated in the database and consumables are optional", () => {
  const parsed = validateOperation("combo", {
    name: "Own combo",
    slug: "own-combo",
    price_adjustment_bps: "0",
    active: false,
    sort_order: 0,
    p_groups: [
      {
        name: "Components",
        quantity: 1,
        allow_repeats: true,
        selection_mode: "customer",
        sort_order: 0,
        options: [{ product_id: uuid }],
      },
    ],
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    const args = rpcArguments("combo", parsed.data, "combo-key");
    assert.equal(args.p_id, null);
    assert.deepEqual(args.p_consumables, []);
    assert.equal(record((args.p_groups as unknown[])[0]).id, undefined);
  }
});

test("empty purchase lines and combo groups give actionable errors, not raw array limits", () => {
  for (const [operation, input, message] of [
    [
      "purchase",
      { p_date: "2026-11-28", p_items: [] },
      "Add at least one product to the purchase.",
    ],
    [
      "combo",
      {
        name: "Own combo",
        slug: "own-combo",
        price_adjustment_bps: "0",
        active: false,
        sort_order: 0,
        p_groups: [],
      },
      "Add at least one selection group and choose its products.",
    ],
  ] as const) {
    const result = validateOperation(operation, input);
    assert.equal(result.success, false);
    if (!result.success)
      assert.ok(result.error.issues.some((issue) => issue.message === message));
  }
});

test("nested validation retains each row and exact input instead of collapsing errors into the collection", () => {
  const parsed = validateOperation("combo", {
    name: "Test combo",
    slug: "test-combo",
    price_adjustment_bps: "0",
    active: false,
    sort_order: 0,
    p_groups: [
      {
        name: "",
        quantity: 0,
        allow_repeats: true,
        selection_mode: "customer",
        sort_order: 0,
        options: [],
      },
      {
        name: "Second",
        quantity: 1,
        allow_repeats: true,
        selection_mode: "fixed",
        sort_order: 1,
        options: [
          { product_id: uuid },
          { product_id: "a0000000-0000-4000-8000-000000000002" },
        ],
      },
    ],
  });
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const errors = operationErrors("combo", parsed.error.issues);
    for (const path of [
      "p_groups.0.name",
      "p_groups.0.quantity",
      "p_groups.0.options",
      "p_groups.1.options",
    ])
      assert.ok(errors[path], path);
    assert.equal(errors.p_groups, undefined);
  }
});

test("workflow prerequisites use toasts while invalid controls keep exact field errors", () => {
  const purchase = validateOperation("purchase", {
    p_date: "bad-date",
    p_items: [],
  });
  assert.equal(purchase.success, false);
  if (!purchase.success) {
    const feedback = operationFeedback("purchase", purchase.error.issues);
    assert.deepEqual(feedback.workflow, [
      "Add at least one product to the purchase.",
    ]);
    assert.equal(feedback.fields.p_items, undefined);
    assert.ok(feedback.fields.p_date);
  }
  assert.match(
    operationPrerequisite("product", { categories: [] }) ?? "",
    /Create a category/,
  );
  assert.match(
    operationPrerequisite("purchase", { products: [] }) ?? "",
    /Create products/,
  );

  assert.equal(
    operationPrerequisite("purchase", { products: [{}], suppliers: [] }),
    undefined,
  );
});

test("editable text and number fields have contextual placeholders without adding stored defaults", () => {
  for (const operation of Object.keys(operations) as Operation[]) {
    for (const field of visibleFields(operation, { p_declaration: uuid })) {
      if (
        [
          "boolean",
          "groups",
          "consumables",
          "purchase-items",
          "hours",
          "exceptions",
          "date",
          "datetime",
          "time",
        ].includes(field.kind ?? "")
      )
        continue;
      assert.ok(
        fieldPlaceholder(field),
        `${operation}.${field.key} needs a placeholder`,
      );
    }
  }
  const spec = { key: "sku", label: "SKU", kind: "text" as const };
  assert.equal(fieldPlaceholder(spec), "e.g. CH-001");
  assert.equal("default" in spec, false);
  assert.equal(
    fieldPlaceholder({ ...spec, placeholder: "Custom example" }),
    "Custom example",
  );
  assert.equal(
    fieldPlaceholder({ key: "date", label: "Date", kind: "date" }),
    undefined,
  );
});

test("numeric control types, steps and bounds match units used by validation", () => {
  assert.deepEqual(
    fieldInputAttributes({
      key: "quantity",
      label: "Quantity",
      kind: "integer",
      min: 1,
      max: 50,
    }),
    { type: "number", inputMode: "numeric", step: 1, min: 1, max: 50 },
  );
  const amount = fieldInputAttributes({
    key: "p_amount_cents",
    label: "Amount",
    kind: "money",
    min: 1,
  });
  assert.equal(amount.type, "number");
  assert.equal(amount.step, "0.01");
  assert.equal(amount.min, 0.01, "one cent must not become one dollar");
  assert.equal(
    fieldInputAttributes({ key: "rate", label: "Tax", kind: "percent" }).max,
    100,
  );
  assert.equal(
    fieldInputAttributes({ key: "p_delta", label: "Change", kind: "integer" })
      .min,
    -2147483647,
  );
  assert.equal(
    fieldInputAttributes({ key: "phone", label: "Phone", kind: "tel" }).type,
    "tel",
  );
  assert.equal(
    fieldInputAttributes({ key: "sku", label: "SKU", kind: "text" }).type,
    "text",
  );
});

test("numeric editing rejects text and exponent notation but preserves signed inventory changes", () => {
  const integer = {
    key: "quantity",
    label: "Quantity",
    kind: "integer" as const,
    min: 1,
  };
  for (const invalid of ["abc", "1e3", "1.5", "+1", "-2"])
    assert.equal(acceptsNumericInput(integer, invalid), false, invalid);
  assert.equal(acceptsNumericInput(integer, "10"), true);
  assert.equal(acceptsNumericInput(integer, ""), true);
  assert.equal(acceptsNumericInput({ ...integer, min: -100 }, "-2"), true);
  const money = { key: "amount", label: "Amount", kind: "money" as const };
  assert.equal(acceptsNumericInput(money, "12.50"), true);
  for (const invalid of ["abc", "1e3", "-1", "12,50"])
    assert.equal(acceptsNumericInput(money, invalid), false, invalid);
});

test("phone country metadata and normalization preserve calling codes and significant zeros", () => {
  assert.ok(phoneCountries.length > 200);
  assert.equal(
    phoneCountries.find((country) => country.value === "US")?.callingCode,
    "1",
  );
  assert.equal(
    phoneCountries.find((country) => country.value === "GB")?.callingCode,
    "44",
  );
  assert.equal(
    phoneCountries.find((country) => country.value === "US")?.flag,
    "🇺🇸",
  );
  assert.equal(internationalPhone("GB", "020 7946 0018"), "+442079460018");
  assert.equal(internationalPhone("IT", "02 36618 300"), "+390236618300");
  assert.equal(internationalPhone("US", ""), "");
  assert.deepEqual(phoneParts("+442079460018", "US"), {
    country: "GB",
    national: "2079460018",
  });
  assert.equal(
    phoneParts("+12025550123", "CA").country,
    "CA",
    "a shared calling code must not override an explicit country choice",
  );
});

test("ingredient and allergen chips validate and reach RPC data as arrays", () => {
  const product = {
    category_id: uuid,
    sku: "TAG-001",
    name: "Product with tags",
    unit_cost_cents: "1.00",
    sale_price_cents: "0.00",
    tax_rate_bps: "0.00",
    tax_inclusive: false,
    sort_order: 0,
    active: true,
    track_inventory: true,
    ingredients: ["Wheat", "Milk"],
    allergens: ["Wheat"],
  };
  const parsed = validateOperation("product", product);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    const data = record(
      rpcArguments("product", parsed.data, "tag-product").p_data,
    );
    assert.deepEqual(data.ingredients, ["Wheat", "Milk"]);
    assert.deepEqual(data.allergens, ["Wheat"]);
  }
  assert.equal(
    validateOperation("product", { ...product, ingredients: [], allergens: [] })
      .success,
    true,
  );
  const invalid = validateOperation("product", {
    ...product,
    ingredients: [""],
  });
  assert.equal(invalid.success, false);
  if (!invalid.success)
    assert.ok(
      operationFeedback("product", invalid.error.issues).fields.ingredients,
    );
});

test("segmented calendar values preserve local dates and minute-precision RPC wall times", () => {
  assert.equal(calendarInputValue(null), "");
  assert.equal(calendarInputValue(null, true), "");
  assert.equal(calendarInputValue(parseDate("2026-03-08")), "2026-03-08");
  const wallTime = calendarInputValue(parseDateTime("2026-11-28T13:45"), true);
  assert.equal(wallTime, "2026-11-28T13:45");
  assert.equal(californiaTimeToISO(wallTime), "2026-11-28T21:45:00.000Z");
  assert.throws(
    () =>
      californiaTimeToISO(
        calendarInputValue(parseDateTime("2026-03-08T02:30"), true),
      ),
    /does not exist/,
  );
});

test("chart cards retain their header, description, and empty state without sales", () => {
  for (const kind of ["hourly", "channel"] as const) {
    const markup = renderToStaticMarkup(
      createElement(ReportChartCard, {
        title: "Report chart",
        description: "Uses actual orders only.",
        data: [],
        kind,
      }),
    );
    for (const part of [
      "card",
      "card-header",
      "card-title",
      "card-description",
      "card-content",
    ])
      assert.match(markup, new RegExp(`data-slot="${part}"`));
    assert.match(markup, /role="region"/);
    assert.match(markup, /<h2[^>]*>Report chart<\/h2>/);
    assert.match(markup, /Uses actual orders only\./);
    assert.match(markup, /No activity yet/);
    assert.match(markup, /No sample sales are shown/);
  }
});

function renderToStaticMarkup(element: React.ReactNode) {
  return renderMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages,
      timeZone: "America/Los_Angeles",
      children: element,
    }),
  );
}

test("order inventory counts fixed products, consumables, repeated selections and identical combos together", async () => {
  const { cartDemand, stockShortages, canConfigureCombo, completeLine } =
    await import("../lib/admin/cart-inventory");
  const products = [
    { id: "churro", active: true, track_inventory: true, available: 5 },
    { id: "drink", active: true, track_inventory: true, available: 2 },
    { id: "box", active: true, track_inventory: true, available: 2 },
  ];
  const combo = {
    id: "combo",
    active: true,
    groups: [
      {
        id: "flavors",
        quantity: 2,
        selection_mode: "customer",
        allow_repeats: true,
        options: [{ product_id: "churro" }],
      },
      {
        id: "drink-group",
        quantity: 1,
        selection_mode: "fixed",
        options: [{ product_id: "drink" }],
      },
    ],
    consumables: [{ product_id: "box", quantity: 1 }],
  };
  const line = {
    id: "a",
    combo_id: "combo",
    quantity: 2,
    slots: { flavors: ["churro", "churro"] },
  };
  assert.deepEqual(cartDemand([line], [combo]), {
    churro: 4,
    drink: 2,
    box: 2,
  });
  assert.equal(completeLine(line, [combo], products), true);
  assert.deepEqual(stockShortages([line], [combo], products), []);
  assert.equal(canConfigureCombo(combo, 1, [line], [combo], products), false);
  const over = { ...line, quantity: 3 };
  assert.deepEqual(
    stockShortages([over], [combo], products)
      .map(([id]) => id)
      .sort(),
    ["box", "churro", "drink"],
  );
  assert.equal(canConfigureCombo(combo, 3, [], [combo], products), false);
  assert.equal(
    completeLine(
      { ...line, slots: { flavors: ["churro"] } },
      [combo],
      products,
    ),
    false,
  );
  assert.equal(
    completeLine(
      { ...line, slots: { ...line.slots, removed: ["churro"] } },
      [combo],
      products,
    ),
    false,
  );
});

test("sold-out, inactive, archived and unknown products never become selectable; explicitly untracked products do", async () => {
  const { availableUnits, canConfigureCombo } =
    await import("../lib/admin/cart-inventory");
  assert.equal(availableUnits(undefined), 0);
  assert.equal(availableUnits({ active: true, track_inventory: true }), 0);
  assert.equal(availableUnits({ active: true, available: -3 }), 0);
  assert.equal(
    availableUnits({ active: false, track_inventory: false, available: 100 }),
    0,
  );
  assert.equal(
    availableUnits({ active: true, archived_at: "2026-11-29", available: 100 }),
    0,
  );
  assert.equal(
    availableUnits({ active: true, track_inventory: false }),
    Infinity,
  );
  const combo = {
    id: "c",
    active: true,
    groups: [
      {
        id: "g",
        quantity: 2,
        selection_mode: "customer",
        allow_repeats: false,
        options: [{ product_id: "a" }, { product_id: "b" }],
      },
    ],
  };
  const products = [
    { id: "a", active: true, available: 100 },
    { id: "b", active: true, available: 0 },
  ];
  assert.equal(canConfigureCombo(combo, 1, [], [combo], products), false);
  assert.equal(
    canConfigureCombo(
      { ...combo, groups: [{ ...combo.groups[0], allow_repeats: true }] },
      1,
      [],
      [combo],
      products,
    ),
    true,
  );
  assert.equal(canConfigureCombo(combo, 0, [], [combo], products), false);
  assert.equal(canConfigureCombo(combo, 1.5, [], [combo], products), false);
});

test("draft order capacity respects cross-combo stock and the 50-combo checkout limit", async () => {
  const { canConfigureCombo, stockShortages } =
    await import("../lib/admin/cart-inventory");
  const groups = [
    {
      id: "g",
      quantity: 1,
      selection_mode: "customer",
      allow_repeats: true,
      options: [{ product_id: "p" }],
    },
  ];
  const combos = [
    { id: "a", active: true, groups },
    { id: "b", active: true, groups },
  ];
  const products = [{ id: "p", active: true, available: 2 }];
  const first = { id: "a", combo_id: "a", quantity: 2, slots: { g: ["p"] } };
  assert.equal(
    canConfigureCombo(combos[1], 1, [first], combos, products),
    false,
  );
  assert.deepEqual(
    stockShortages(
      [first, { ...first, id: "b", combo_id: "b", quantity: 1 }],
      combos,
      products,
    ),
    [["p", 3]],
  );
  assert.equal(
    canConfigureCombo(combos[0], 1, [{ ...first, quantity: 50 }], combos, [
      { ...products[0], track_inventory: false },
    ]),
    false,
  );
});

test("nested record editors validate with the command schema and retain exact parent error paths", async () => {
  const { validateCompositeRecord } = await import("../lib/admin/validation");
  const invalid = validateCompositeRecord("combo", "p_groups", 3, {
    name: "",
    quantity: 1,
    selection_mode: "fixed",
    allow_repeats: true,
    sort_order: 0,
    options: [],
  });
  assert.ok(invalid.some((i) => i.path.join(".") === "p_groups.3.name"));
  assert.ok(invalid.some((i) => i.path.join(".") === "p_groups.3.options"));
  const valid = validateCompositeRecord("combo", "p_groups", 0, {
    name: "Default drink",
    quantity: 1,
    selection_mode: "fixed",
    allow_repeats: true,
    sort_order: 0,
    options: [
      {
        product_id: "20000000-0000-0000-0000-000000000001",
      },
    ],
  });
  assert.deepEqual(valid, []);
});

test("product pricing has no combo/supplement inputs and preserves three-decimal tax rates", () => {
  const parsed = validateOperation("product", {
    category_id: uuid,
    sku: "PRICE-TEST",
    name: "Price test",
    unit_cost_cents: "1.50",
    sale_price_cents: "5.00",
    tax_rate_bps: "9.875",
    tax_inclusive: false,
    sort_order: 0,
    active: true,
    track_inventory: true,
  });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.sale_price_cents, 500);
    assert.equal(parsed.data.unit_cost_cents, 150);
    assert.equal(parsed.data.tax_rate_bps, 987.5);
    assert.equal(
      record(rpcArguments("product", parsed.data, "product-rate-test").p_data)
        .tax_rate_bps,
      987.5,
    );
  }
  assert.equal(
    fieldInputAttributes({ key: "tax_rate_bps", label: "Tax", kind: "percent" })
      .step,
    "0.001",
  );
  assert.equal(
    operationSpec("combo").fields.some((f) => f.key === "base_price_cents"),
    false,
  );
  assert.equal(
    operationSpec("product").fields.some((f) => f.key === "supplement_cents"),
    false,
  );
  assert.deepEqual(
    operationSpec("business")
      .fields.filter((f) => f.kind === "percent")
      .map((f) => f.key),
    ["tax_reserve_bps"],
  );
});

test("combo price adjustment accepts signed percentages without changing product prices", () => {
  const input = {
    name: "Duo combo",
    slug: "duo-combo",
    active: false,
    sort_order: 0,
    p_groups: [
      {
        name: "Churros",
        quantity: 4,
        allow_repeats: true,
        selection_mode: "customer",
        sort_order: 0,
        options: [{ product_id: uuid }],
      },
    ],
  };
  for (const [value, expected] of [
    ["-10", -1000],
    ["12.50", 1250],
    ["0", 0],
    ["-100", -10000],
    ["100", 10000],
  ] as const) {
    const parsed = validateOperation("combo", {
      ...input,
      price_adjustment_bps: value,
    });
    assert.equal(parsed.success, true, value);
    if (parsed.success)
      assert.equal(
        record(rpcArguments("combo", parsed.data, "signed-adjustment").p_data)
          .price_adjustment_bps,
        expected,
      );
  }
  for (const value of ["-100.01", "100.01", "-1.001", "NaN", "--10", "+10"]) {
    const parsed = validateOperation("combo", {
      ...input,
      price_adjustment_bps: value,
    });
    assert.equal(parsed.success, false, value);
  }
  const field = operationSpec("combo").fields.find(
    (f) => f.key === "price_adjustment_bps",
  )!;
  assert.equal(fieldInputAttributes(field).min, -100);
  assert.equal(fieldInputAttributes(field).max, 100);
  assert.equal(acceptsNumericInput(field, "-10.25"), true);
  assert.equal(acceptsNumericInput(field, "--10"), false);
  assert.equal(
    acceptsNumericInput(
      { key: "amount", label: "Money", kind: "money" },
      "-10",
    ),
    false,
  );
});

test("simple fields rely on labels and placeholders; risky fields retain guidance", () => {
  for (const key of [
    "name",
    "p_name",
    "p_kind",
    "email",
    "phone",
    "description",
    "p_internal_note",
    "p_amount_cents",
  ]) {
    assert.equal(fieldHelp({ key, label: key }), undefined, key);
  }
  assert.ok(fieldHelp({ key: "tax_reserve_bps", label: "Tax reserve" }));
  assert.ok(fieldHelp({ key: "p_policy_exception", label: "Exception" }));
  assert.equal(fieldHelp({ key: "sku", label: "SKU", help: "" }), undefined);
  for (const operation of [
    "issue",
    "product",
    "category",
    "supplier",
    "resolveIssue",
  ] as const)
    assert.equal(operationSpec(operation).description, "", operation);
  assert.match(
    operationSpec("issue").fields.find((f) => f.key === "p_received_cents")!
      .help!,
    /Verified.*Record payment/,
  );
});

test("form rows pair adjacent compact fields without leaving orphaned half-width controls", () => {
  const fields = visibleFields("category", {});
  assert.deepEqual(
    fieldRows(fields).map((row) => row.map((f) => f.key)),
    [["p_name", "p_slug"], ["p_sort_order"]],
  );
  assert.deepEqual(
    fieldRows(visibleFields("issue", {})).map((row) => row.map((f) => f.key)),
    [["p_kind"], ["p_internal_note"]],
  );
  assert.deepEqual(
    fieldRows(visibleFields("issue", { p_kind: "underpayment" })).map((row) =>
      row.map((f) => f.key),
    ),
    [["p_kind", "p_received_cents"], ["p_internal_note"]],
  );
  assert.deepEqual(
    fieldRows(visibleFields("payment", {})).map((row) => row.map((f) => f.key)),
    [["p_amount_cents"]],
  );
  for (const operation of Object.keys(operations) as Operation[]) {
    const visible = visibleFields(operation, {});
    const rows = fieldRows(visible);
    assert.deepEqual(rows.flat(), visible);
    assert.ok(rows.every((row) => row.length === 1 || row.length === 2));
  }
});

test("each order issue has a distinct icon independent of the translated label", () => {
  const options = operationSpec("issue").fields.find(
    (f) => f.key === "p_kind",
  )!.options!;
  const icons = options.map((option) =>
    selectIcon(option.value, "Tipo de incidencia"),
  );
  assert.equal(new Set(icons).size, options.length);
  for (const option of options)
    assert.equal(
      selectIcon(option.value, "Issue type"),
      selectIcon(option.value, "Tipo de incidencia"),
    );
});

test("form controls keep feedback with the input and omit empty descriptions", () => {
  const renderField = (key: string, error?: string) =>
    renderMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages,
        timeZone: "America/Los_Angeles",
        children: createElement(FormField, {
          spec: { key, label: key, required: true },
          value: "",
          onChange() {},
          error,
        }),
      }),
    );
  const simple = renderField("name");
  assert.doesNotMatch(simple, /data-slot="field-description"|aria-describedby/);
  assert.match(simple, /placeholder="e.g. Cheese churro"/);
  const error = renderField("name", "Name is required");
  assert.match(error, /aria-describedby="[^"]+-error"/);
  assert.match(error, /data-slot="field-content"/);
  assert.match(error, /Name is required/);
  assert.match(renderField("sku"), /data-slot="field-description"/);
});
