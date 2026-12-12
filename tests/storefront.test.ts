import test from "node:test";
import { heroFrame } from "../lib/storefront/hero";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  tapChoice,
  makeItem,
  completePicks,
  itemsSchema,
  availableOptionsFirst,
  handoffUrl,
  whatsappPhone,
  parseCartQuote,
  picksForItem,
  type Combo,
  type Product,
} from "../lib/storefront/cart";
import { flavorShowcase } from "../lib/storefront/showcase";
import { storefrontCopy } from "../lib/storefront/copy";
import { webCartMessage, webCartReference } from "../lib/cart-handoff";
import { comboCount, validOrderQuantities } from "../lib/order-limits";
const combo: Combo = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "Personal",
  description: "",
  slug: "personal",
  available: true,
  min_price_cents: 1500,
  groups: [
    {
      id: "20000000-0000-4000-8000-000000000001",
      name: "Churros",
      quantity: 2,
      allow_repeats: true,
      selection_mode: "customer",
      options: [
        {
          product_id: "30000000-0000-4000-8000-000000000001",
          unit_total_cents: 600,
        },
        {
          product_id: "30000000-0000-4000-8000-000000000002",
          unit_total_cents: 600,
        },
      ],
    },
  ],
};
const [a, b] = combo.groups[0].options.map((o) => o.product_id);
test("public quotes preserve server taxes and signed adjustments without exposing private costs", () => {
  for (const [
    subtotal_cents,
    tax_cents,
    price_adjustment_cents,
    total_cents,
  ] of [
    [1250, 250, 0, 1500],
    [1500, 300, 0, 1800],
    [1500, 0, 0, 1500],
    [1500, 300, -300, 1500],
    [1500, 300, 200, 2000],
  ]) {
    const quote = {
      subtotal_cents,
      tax_cents,
      price_adjustment_cents,
      total_cents,
      fingerprint: "approved",
    };
    assert.deepEqual(
      parseCartQuote({
        ...quote,
        cost_cents: 500,
        components: [{ cost_cents: 500 }],
      }),
      quote,
    );
  }
});
test("public quotes reject missing, inconsistent and invalid tax amounts", () => {
  const quote = {
    subtotal_cents: 1500,
    tax_cents: 300,
    price_adjustment_cents: 0,
    total_cents: 1800,
    fingerprint: "approved",
  };
  for (const invalid of [
    null,
    [],
    {},
    { ...quote, tax_cents: undefined },
    { ...quote, subtotal_cents: "1500" },
    { ...quote, tax_cents: -1 },
    { ...quote, tax_cents: 3.5 },
    { ...quote, tax_cents: NaN },
    { ...quote, total_cents: 2100 },
    { ...quote, price_adjustment_cents: undefined },
    { ...quote, price_adjustment_cents: Infinity },
    { ...quote, fingerprint: "" },
  ])
    assert.equal(parseCartQuote(invalid), null);
});
const group = combo.groups[0].id;
const products: Product[] = [a, b].map((id) => ({
  id,
  name: id,
  category_id: "churros",
  description: "",
  image_url: null,
  available: true,
  unit_total_cents: 600,
}));
test("card taps fill two slots, repeat flavors and replace the last slot for a third flavor", () => {
  let selected = tapChoice([], a, 2, true);
  assert.deepEqual(selected, [a]);
  selected = tapChoice(selected, b, 2, true);
  assert.deepEqual(selected, [a, b]);
  selected = tapChoice(selected, "third", 2, true);
  assert.deepEqual(selected, [a, "third"]);
  selected = tapChoice(selected, a, 2, true);
  assert.deepEqual(selected, [a, a]);
  assert.deepEqual(tapChoice([a], b, 1, true), [b]);
  assert.deepEqual(tapChoice([a], a, 2, false), []);
});
test("editing restores independent picks without changing the saved combo or its quantity", () => {
  const item = makeItem(combo, { [group]: [a, a] });
  item.quantity = 3;
  const before = structuredClone(item);
  const picks = picksForItem(item);
  assert.deepEqual(picks, { [group]: [a, a] });
  picks[group] = tapChoice(picks[group], b, 2, true);
  const updated = { ...makeItem(combo, picks), quantity: item.quantity };
  assert.deepEqual(item, before);
  assert.equal(updated.quantity, 3);
  assert.deepEqual(
    updated.selections.map((selection) => selection.product_id),
    [a, b],
  );
});
test("repeated cards compact to RPC quantities and unavailable products cannot complete a combo", () => {
  const picks = { [group]: [a, a] };
  assert.ok(completePicks(combo, picks, products));
  const item = makeItem(combo, picks);
  assert.equal(item.selections.length, 1);
  assert.equal(item.selections[0].quantity, 2);
  assert.ok(itemsSchema.safeParse([item]).success);
  assert.equal(
    completePicks(combo, picks, [{ ...products[0], available: false }]),
    false,
  );
  assert.equal(completePicks(combo, { [group]: [a] }, products), false);
  assert.equal(
    completePicks(combo, { [group]: [a, "missing"] }, products),
    false,
  );
  assert.equal(
    itemsSchema.safeParse([{ ...item, quantity: 51 }]).success,
    false,
  );
  assert.equal(
    itemsSchema.safeParse([{ ...item, total_cents: 1 }]).success,
    false,
  );
});
test("WhatsApp handoff uses a separate secure reference, not the Meta phone resource ID or an order number", () => {
  const token = "a".repeat(43);
  const url = new URL(handoffUrl("15551234567", token));
  assert.equal(url.hostname, "api.whatsapp.com");
  assert.equal(url.pathname, "/send/");
  assert.equal(url.searchParams.get("phone"), "15551234567");
  assert.equal(url.searchParams.get("text"), webCartMessage(token));
  assert.ok(url.searchParams.get("text")!.includes("🧡"));
  assert.ok(handoffUrl("15551234567", token).includes("%F0%9F%A7%A1"));
  assert.ok(!url.searchParams.get("text")!.includes("\uFFFD"));
  assert.match(
    url.searchParams.get("text")!,
    /Ya armé mi bolsa en la web y quiero continuar con el pago/,
  );
  assert.equal(whatsappPhone("+1 (555) 123-4567"), "15551234567");
  assert.equal(whatsappPhone("https://evil.test"), null);
  assert.throws(() => handoffUrl("15551234567", "12345"));
});
test("web references accept friendly messages and old links without confusing payment navigation", () => {
  const token = "a".repeat(43);
  for (const message of [
    webCartMessage(token),
    `Continuar ${token}`,
    `CHURRU:${token}`,
    `Mi pedido desde la web\nReferencia: CHURRU:${token}`,
  ])
    assert.equal(webCartReference(message), token);
  for (const message of [
    "Continuar al pago",
    "Continuar",
    "CHURRU:invalid",
    `${webCartMessage(token)}\nReferencia: CHURRU:${"b".repeat(43)}`,
  ])
    assert.equal(webCartReference(message), null);
});
test("storefront copy is bilingual with matching keys and no poster asset references in UI", () => {
  assert.deepEqual(
    Object.keys(storefrontCopy("es")).sort(),
    Object.keys(storefrontCopy("en")).sort(),
  );
  for (const file of ["landing.tsx", "combo-builder.tsx", "shared.tsx"])
    assert.doesNotMatch(
      readFileSync(
        new URL(`../components/storefront/${file}`, import.meta.url),
        "utf8",
      ),
      /\/poster-/,
    );
});

test("flavor artwork shows three churros, four drinks and three sauces using distinct individual assets", () => {
  const assets = [];
  for (const [category, count] of [
    ["churros", 3],
    ["drinks", 4],
    ["sauces", 3],
  ] as const) {
    const cards = flavorShowcase(category, "es");
    assert.equal(cards.length, count);
    for (const card of cards) {
      assert.doesNotMatch(card.image, /poster-/);
      assert.ok(card.name);
      assert.ok(
        readFileSync(new URL(`../public${card.image}`, import.meta.url))
          .length > 0,
      );
      assets.push(card.image);
    }
  }
  assert.equal(new Set(assets).size, 10);
  assert.deepEqual(flavorShowcase("unknown", "es"), []);
});

test("hero swaps both flavor and position while preserving two distinct churros, two distinct sauces and a drink", () => {
  for (let cycle = 0; cycle < 60; cycle++) {
    const current = heroFrame(cycle, "es");
    const next = heroFrame(cycle + 1, "es");
    assert.equal(current.length, 5);
    assert.equal(new Set(current.map((product) => product.position)).size, 5);
    for (const [category, expected] of [
      ["churros", 2],
      ["sauces", 2],
      ["drinks", 1],
    ] as const) {
      const items = current.filter((product) => product.category === category);
      assert.equal(items.length, expected);
      assert.equal(
        new Set(items.map((product) => product.image)).size,
        expected,
      );
    }
    current.forEach((product, index) => {
      assert.equal(product.id, next[index].id);
      assert.notEqual(product.position, next[index].position);
      assert.notEqual(product.image, next[index].image);
    });
  }
  assert.deepEqual(heroFrame(0, "es"), heroFrame(60, "es"));
});

test("switching both units from the first flavor to the second never locks in the original first choice", () => {
  let selected: string[] = [];
  for (const [product, expected] of [
    [a, [a]],
    [b, [a, b]],
    [a, [a, a]],
    [b, [a, b]],
    [b, [b, b]],
    [a, [b, a]],
    [a, [a, a]],
  ] as [string, string[]][]) {
    selected = tapChoice(selected, product, 2, true);
    assert.deepEqual(selected, expected);
  }
});
test("either flavor in a mixed full group can become both units with one tap", () => {
  assert.deepEqual(tapChoice([a, b], a, 2, true), [a, a]);
  assert.deepEqual(tapChoice([a, b], b, 2, true), [b, b]);
  assert.deepEqual(tapChoice([a, b], "third", 2, true), [a, "third"]);
});
test("a fully repeated flavor, drink or non-repeatable selection can be deselected", () => {
  assert.deepEqual(tapChoice([a, a], a, 2, true), []);
  assert.deepEqual(tapChoice([a], a, 1, true), []);
  assert.deepEqual(tapChoice([a, b], a, 2, false), [b]);
  assert.deepEqual(tapChoice([a], a, 2, false), []);
});

test("each repeated-card tap adds exactly one unit, removes only the latest other unit and clears at its limit", () => {
  const start = Object.freeze([a, a]);
  const mixed = tapChoice(start, b, 2, true);
  assert.deepEqual(mixed, [a, b]);
  assert.deepEqual(start, [a, a]);
  const repeated = tapChoice(mixed, b, 2, true);
  assert.deepEqual(repeated, [b, b]);
  assert.deepEqual(tapChoice(repeated, b, 2, true), []);
  assert.deepEqual(tapChoice([a, b, a], b, 3, true), [a, b, b]);
});

test("the bag uses a drawer on every viewport and totals never render a dash placeholder", () => {
  const source = readFileSync(
    new URL("../components/storefront/combo-builder.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /from "@\/components\/ui\/drawer"/);
  assert.doesNotMatch(source, /<Sheet|ui\/sheet/);
  assert.match(source, /swipeDirection=\{isMobile \? "down" : "right"\}/);
  assert.match(source, /showSwipeHandle=\{isMobile\}/);
  assert.doesNotMatch(source, /t\.addAnother/);
  assert.match(source, /scroll-fade overflow-y-auto p-4/);
  assert.doesNotMatch(source, /"—"/);
  assert.match(source, /displayQuote/);
});

test("the clear-bag action is icon-only beside checkout and clears the stale handoff", () => {
  const source = readFileSync(
    new URL("../components/storefront/combo-builder.tsx", import.meta.url),
    "utf8",
  );
  const footer = source.slice(
    source.indexOf('<DrawerFooter className="store-bag-footer">'),
  );
  assert.match(footer, /data-bag-actions/);
  assert.match(footer, /aria-label=\{t\.clearBag\}/);
  assert.match(footer, /updateBag\(\[\]\)/);
  assert.match(footer, /icon=\{Delete02Icon\}/);
  assert.doesNotMatch(footer, />\s*\{t\.clearBag\}/);
  assert.equal(storefrontCopy("es").clearBag, "Vaciar bolsa");
  assert.equal(storefrontCopy("en").clearBag, "Clear bag");
});

test("structural cart restoration keeps valid older bags available for removal or correction", () => {
  const item = makeItem(combo, { [group]: [a, a] });
  assert.ok(itemsSchema.safeParse([{ ...item, quantity: 50 }]).success);
  assert.equal(
    itemsSchema.safeParse([{ ...item, quantity: 51 }]).success,
    false,
  );
  assert.equal(
    itemsSchema.safeParse([
      { ...item, quantity: 30 },
      { ...item, quantity: 21 },
    ]).success,
    false,
  );
});

test("web checkout caps physical combos at five without dropping legacy bags", () => {
  const item = makeItem(combo, { [group]: [a, a] });
  assert.ok(validOrderQuantities([{ ...item, quantity: 5 }]));
  assert.ok(validOrderQuantities([{ ...item, quantity: 4 }, item]));
  assert.equal(comboCount([{ ...item, quantity: 4 }, item]), 5);
  assert.equal(validOrderQuantities([{ ...item, quantity: 4 }, { ...item, quantity: 2 }]), false);
  assert.equal(validOrderQuantities([{ ...item, quantity: 6 }]), false);
  assert.ok(itemsSchema.safeParse([{ ...item, quantity: 6 }]).success, "Old bags remain visible, not silently discarded");
  const source = readFileSync(new URL("../app/storefront/actions.ts", import.meta.url), "utf8");
  assert.ok(source.indexOf("validOrderQuantities(parsed.data.items)") < source.indexOf('rpc("create_cart"'));
  assert.match(storefrontCopy("es").max, /5 combos/);
});

test("display ordering puts sold-out products last without mutating catalog order or selections", () => {
  const options = [
    { product_id: "sold-a", price: 1 },
    { product_id: "ready-a", price: 2 },
    { product_id: "sold-b", price: 3 },
    { product_id: "ready-b", price: 4 },
  ];
  const before = JSON.stringify(options);
  const sorted = availableOptionsFirst(options, [
    { id: "sold-a", available: false },
    { id: "ready-a", available: true },
    { id: "sold-b", available: false },
    { id: "ready-b", available: true },
  ]);
  assert.deepEqual(
    sorted.map((option) => option.product_id),
    ["ready-a", "ready-b", "sold-a", "sold-b"],
  );
  assert.equal(JSON.stringify(options), before);
  assert.equal(sorted[0], options[1]);
});
