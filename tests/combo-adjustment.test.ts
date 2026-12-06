import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import es from "../messages/es.json";
import { parseSignedMoney, record } from "../lib/admin/format";
import { operationSpec } from "../lib/admin/operations";
import { rpcArguments, validateOperation } from "../lib/admin/validation";
import {
  fieldInputAttributes,
  acceptsNumericInput,
} from "../lib/admin/field-input";
import { ComboPriceAdjustment } from "../components/admin/combo-price-adjustment";
import { ComboAdjustmentLine } from "../components/admin/combo-adjustment-line";
import { priceSummary } from "../bot/presentation";

const values = {
  name: "Duo",
  slug: "duo",
  active: false,
  sort_order: 0,
  price_adjustment_bps: "0.00",
  p_groups: [
    {
      name: "Churros",
      quantity: 4,
      allow_repeats: true,
      selection_mode: "customer",
      sort_order: 0,
      options: [{ product_id: "20000000-0000-0000-0000-000000000001" }],
    },
  ],
};
const dollarField = operationSpec("combo").fields.find(
  (f) => f.key === "price_adjustment_cents",
)!;

test("signed dollar adjustments remain exact integer cents without percentage conversion", () => {
  for (const [amount, expected] of [
    ["-2", -200],
    ["2", 200],
    ["-3.25", -325],
    ["0", 0],
  ] as const) {
    assert.equal(parseSignedMoney(amount), expected);
    const parsed = validateOperation("combo", {
      ...values,
      price_adjustment_cents: amount,
    });
    assert.equal(parsed.success, true);
    if (!parsed.success) continue;
    const payload = record(
      rpcArguments("combo", parsed.data, "exact-dollars").p_data,
    );
    assert.equal(payload.price_adjustment_cents, expected);
    assert.equal(payload.price_adjustment_bps, 0);
    assert.equal("mode" in payload, false);
  }
});

test("invalid signed dollars cannot reach the combo RPC", () => {
  for (const amount of [
    "",
    "-",
    ".",
    "3.001",
    "--3",
    "+-3",
    "3e2",
    "NaN",
    "Infinity",
    "$3",
    "1,50",
    "21474836.48",
    "-21474836.48",
  ])
    assert.equal(
      validateOperation("combo", { ...values, price_adjustment_cents: amount })
        .success,
      false,
      amount,
    );
});

test("dollars and percentages are mutually exclusive and percent-only commands default to zero dollars", () => {
  assert.equal(
    validateOperation("combo", {
      ...values,
      price_adjustment_bps: "-10",
      price_adjustment_cents: "-2",
    }).success,
    false,
  );
  const percent = validateOperation("combo", {
    ...values,
    price_adjustment_bps: "-10",
  });
  assert.equal(percent.success, true);
  if (percent.success) {
    assert.equal(percent.data.price_adjustment_bps, -1000);
    assert.equal(percent.data.price_adjustment_cents, 0);
  }
});

test("signed input applies only to the configured dollar adjustment, not costs or other money", () => {
  assert.equal(fieldInputAttributes(dollarField).min, -21474836.47);
  assert.equal(acceptsNumericInput(dollarField, "-2.00"), true);
  assert.equal(acceptsNumericInput(dollarField, "--2"), false);
  assert.equal(
    acceptsNumericInput({ key: "cost", label: "Cost", kind: "money" }, "-2"),
    false,
  );
});

test("dollar editor renders both languages without a misleading percentage conversion", () => {
  for (const [locale, messages] of [
    ["en", en],
    ["es", es],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "America/Los_Angeles",
        children: createElement(ComboPriceAdjustment, {
          spec: dollarField,
          mode: "usd",
          value: "-2.00",
          onModeChange() {},
          onChange() {},
        }),
      }),
    );
    assert.ok(html.includes(messages.App.comboAdjustmentDollarLabel));
    assert.ok(html.includes(messages.App.comboAdjustmentDollarHelp));
    assert.match(html, /value="-2.00"/);
    assert.doesNotMatch(
      html,
      /Conversion base|Base de conversión|Percentage to save|Porcentaje que se guardará/,
    );
  }
});

test("receipt adjustment lines multiply by combo count, not product count", () => {
  const html = renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en,
      timeZone: "America/Los_Angeles",
      children: createElement(ComboAdjustmentLine, {
        cents: -200,
        quantity: 2,
      }),
    }),
  );
  assert.match(html, /Combo adjustment/);
  assert.match(html, /-\$4.00/);
  const summary = priceSummary([
    {
      name: "Duo",
      quantity: 2,
      unit_price_cents: 2800,
      price_adjustment_cents: -200,
      selections: [],
    },
  ]);
  assert.match(summary, /\$56.00/);
  assert.match(summary, /Ajuste del combo: -\$4.00/);
});
