import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { buildPersonalComboFlow } from "../drafts/whatsapp/personal-combo-flow";
import type { Menu } from "../bot/types";

function catalog(): Menu {
  const categories = ["churros", "drinks", "sauces"].map((id) => ({ id, slug: id, name: id }));
  const products = [
    { id: "cheese", name: "Churro de queso", category_id: "churros", available: false, unit_total_cents: 600 },
    { id: "guava", name: "Churro de bocadillo con queso", category_id: "churros", available: true, unit_total_cents: 600 },
    { id: "coke", name: "Coca-Cola", category_id: "drinks", available: true, unit_total_cents: 100 },
    { id: "malt", name: "Maltín Polar", category_id: "drinks", available: true, unit_total_cents: 400 },
    { id: "guasacaca", name: "Guasacaca", category_id: "sauces", available: true, unit_total_cents: 100 },
    { id: "pink", name: "Salsa rosada", category_id: "sauces", available: true, unit_total_cents: 100 },
  ];
  return {
    business: { name: "Churru", status: "open", pickup_instructions: "", timezone: "UTC", estimated_ready_at: "" },
    hours: [], payment_methods: ["cash", "zelle"], categories, products,
    combos: [{
      id: "personal", name: "Combo Personal", available: true, min_price_cents: 1500, price_adjustment_bps: 0,
      groups: categories.map(({ id }) => ({
        id, name: id, quantity: id === "drinks" ? 1 : 2, allow_repeats: true, selection_mode: "customer",
        options: products.filter((product) => product.category_id === id).map((product) => ({
          product_id: product.id, unit_total_cents: product.unit_total_cents,
        })),
      })),
    }],
  };
}

function nodes(value: unknown): Record<string, unknown>[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(nodes);
  return [value as Record<string, unknown>, ...Object.values(value).flatMap(nodes)];
}

test("personal-combo draft requests exactly two churros, one drink and two sauces with repeatable slots", () => {
  const flow = buildPersonalComboFlow(catalog());
  assert.deepEqual(flow.screens.map((screen) => screen.id), ["CHURROS", "DRINK", "SAUCES", "REVIEW"]);
  const inputs = nodes(flow).filter((node) => node.type === "Dropdown");
  assert.deepEqual(inputs.map((node) => node.name), ["churro_1", "churro_2", "drink", "sauce_1", "sauce_2"]);
  assert.ok(inputs.every((node) => node.required === true));
  const optionIds = (node: Record<string, unknown>) => (node["data-source"] as { id: string }[]).map((item) => item.id);
  assert.deepEqual(optionIds(inputs[0]), optionIds(inputs[1]));
  assert.deepEqual(optionIds(inputs[3]), optionIds(inputs[4]));
  const soldOut = (inputs[0]["data-source"] as Record<string, unknown>[]).find((item) => item.id === "cheese")!;
  assert.equal(soldOut.enabled, false);
  assert.equal(soldOut.metadata, "Agotado");
});

test("personal-combo review carries all selections and clearly cannot place or charge an order", () => {
  const flow = buildPersonalComboFlow(catalog());
  const complete = nodes(flow).find((node) => node.name === "complete")!;
  assert.deepEqual(complete.payload, {
    draft_only: true, combo_id: "personal",
    churro_1: "${screen.CHURROS.form.churro_1}", churro_2: "${screen.CHURROS.form.churro_2}",
    drink: "${screen.DRINK.form.drink}",
    sauce_1: "${screen.SAUCES.form.sauce_1}", sauce_2: "${screen.SAUCES.form.sauce_2}",
  });
  assert.doesNotMatch(JSON.stringify(flow), /endpoint_uri|data_exchange|bot_create_order|payer|vehicle/);
  assert.match(JSON.stringify(flow), /No se creará un pedido ni se realizará ningún cobro/);
  assert.equal(nodes(flow).filter((node) => node.type === "TextBody" && String(node.text).includes("_label}")).length, 5);
});

test("personal-combo draft refuses incompatible catalogs instead of inventing stock or changing selection rules", () => {
  for (const change of ["missing", "duplicate", "quantity", "no_repeats", "sold_out"]) {
    const menu = catalog();
    if (change === "missing") menu.combos = [];
    if (change === "duplicate") menu.combos.push(structuredClone(menu.combos[0]));
    if (change === "quantity") menu.combos[0].groups[0].quantity = 3;
    if (change === "no_repeats") menu.combos[0].groups[0].allow_repeats = false;
    if (change === "sold_out") menu.products.forEach((product) => { if (product.category_id === "churros") product.available = false; });
    assert.throws(() => buildPersonalComboFlow(menu));
  }
});

test("personal-combo creation script rejects publication and remains outside the bot runtime", () => {
  for (const args of [["--publish"], ["--create-draft", "--publish"]]) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/whatsapp-personal-combo-flow.mts", ...args], {
      cwd: new URL("../", import.meta.url), encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Publishing and sending are not supported/);
  }
  for (const file of readdirSync(new URL("../bot/", import.meta.url)).filter((name) => name.endsWith(".ts")))
    assert.doesNotMatch(readFileSync(new URL(`../bot/${file}`, import.meta.url), "utf8"), /personal-combo-flow/);
});
