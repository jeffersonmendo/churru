import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import { optionPriceIncrease, selectionAmounts } from "../lib/pricing";
import { pricedLineSelections } from "../lib/admin/cart-inventory";
import { SelectionPrice } from "../components/admin/selection-price";
import { priceSummary } from "../bot/presentation";

test("unit-price comparisons use priced alternatives and preserve adjusted increases", () => {
  assert.equal(optionPriceIncrease(800, [500, 800]), 300);
  assert.equal(optionPriceIncrease(720, [450, 720]), 270);
  assert.equal(optionPriceIncrease(800, [null, undefined, 500, 800]), 300);
  assert.equal(optionPriceIncrease(0, [0, 500]), 0);
  assert.equal(optionPriceIncrease(undefined, [500]), null);
  assert.equal(optionPriceIncrease(500, [null]), null);
});

test("invoice amounts multiply product quantities and combo counts without inventing missing prices", () => {
  assert.deepEqual(selectionAmounts(600, 2, 3), {
    quantity: 6,
    unitTotal: 600,
    total: 3600,
  });
  assert.deepEqual(selectionAmounts(0, 2, 1), {
    quantity: 2,
    unitTotal: 0,
    total: 0,
  });
  for (const invalid of [undefined, null, "600", -100, 1.5])
    assert.equal(selectionAmounts(invalid, 2, 1), null);
});

test("draft invoices use combo-priced options, not product costs or standalone prices", () => {
  const line = {
    id: "line",
    combo_id: "combo",
    quantity: 2,
    slots: { churros: ["cheese", "cheese"] },
  };
  const combo = {
    groups: [
      {
        id: "churros",
        quantity: 2,
        selection_mode: "customer",
        options: [
          { product_id: "cheese", unit_total_cents: 600 },
          { product_id: "other", unit_total_cents: 500 },
        ],
      },
      {
        id: "sauces",
        quantity: 2,
        selection_mode: "fixed",
        options: [{ product_id: "sauce", unit_total_cents: 0 }],
      },
    ],
  };
  const products = [
    {
      id: "cheese",
      name: "Cheese",
      unit_cost_cents: 99999,
      unit_total_cents: 1,
    },
    { id: "sauce", name: "Sauce" },
  ];
  const selected = pricedLineSelections(line, combo, products);
  assert.deepEqual(
    selected.map((s) => [
      s.name,
      s.quantity,
      s.unit_total_cents,
      s.price_difference_cents,
    ]),
    [
      ["Cheese", 2, 600, 100],
      ["Sauce", 2, 0, 0],
    ],
  );
  assert.equal(
    selected.reduce(
      (sum, s) =>
        sum +
        selectionAmounts(s.unit_total_cents, s.quantity, line.quantity)!.total,
      0,
    ),
    2400,
  );
  assert.ok(!JSON.stringify(selected).includes("unit_cost"));
});

test("receipt UI shows quantity, final unit price, extended amount and option increase", () => {
  const html = renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en,
      timeZone: "America/Los_Angeles",
      children: createElement(SelectionPrice, {
        unitTotal: 800,
        units: 1,
        combos: 2,
        increase: 300,
      }),
    }),
  );
  assert.match(html, /2 × \$8\.00/);
  assert.match(html, /\$16\.00/);
  assert.match(html, /\+\$3\.00 per unit/);
  assert.doesNotMatch(html, /Price not configured/);
});

test("WhatsApp receipt lists real itemized totals and preserves combo quantities", () => {
  const summary = priceSummary([
    {
      name: "Duo",
      quantity: 2,
      unit_price_cents: 1800,
      selections: [
        {
          group_id: "churros",
          product_id: "cheese",
          quantity: 2,
          name: "Cheese",
          unit_total_cents: 500,
        },
        {
          group_id: "drinks",
          product_id: "maltin",
          quantity: 1,
          name: "Maltín Polar",
          unit_total_cents: 800,
          price_difference_cents: 300,
        },
      ],
    },
  ]);
  assert.match(summary, /4 × Cheese · \$5\.00 c\/u = \$20\.00/);
  assert.match(summary, /2 × Maltín Polar · \$8\.00 c\/u = \$16\.00/);
  assert.match(summary, /\+\$3\.00\/unidad/);
  assert.match(summary, /\$36\.00/);
  assert.doesNotMatch(summary, /cost|reserve|unit_cost/);
});
