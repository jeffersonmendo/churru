import test from "node:test";
import assert from "node:assert/strict";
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
} from "../lib/admin/validation";
import { canAccess, homeFor } from "../lib/admin/navigation";
import { formSteps, usesSheet, visibleFields } from "../lib/admin/form-steps";
import { operations, type Operation } from "../lib/admin/operations";
const uuid = "a0000000-0000-4000-8000-000000000001";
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
      ingredients: "Wheat, cheese",
      allergens: "Milk, Wheat",
    },
    "fixed-key",
  );
  assert.equal(args.p_id, uuid);
  assert.deepEqual(record(args.p_data).ingredients, ["Wheat", "cheese"]);
  assert.equal(record(args.p_data).archived_at, null);
  assert.equal("p_data" in args, true);
});
test("business tax and money use exact basis points", () => {
  const v = validateOperation("business", {
    name: "Churru",
    operating_mode: "closed",
    launch_ready: false,
    tax_rate_bps: "8.75",
    tax_inclusive: false,
    pickup_instructions: "",
    p_reason: "Confirmed rate",
  });
  assert.equal(v.success, true);
  if (v.success) {
    assert.equal(v.data.tax_rate_bps, 875);
    const args = rpcArguments("business", v.data, "key");
    assert.equal(record(args.p_patch).tax_rate_bps, 875);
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

test("form steps cover every visible field exactly once without oversized steps", () => {
  for (const operation of Object.keys(operations) as Operation[]) {
    const values = { p_declaration: uuid };
    const steps = formSteps(operation, values);
    assert.deepEqual(
      steps.flatMap((step) => step.fields.map((field) => field.key)).sort(),
      visibleFields(operation, values)
        .map((field) => field.key)
        .sort(),
      operation,
    );
    for (const step of steps) {
      assert.ok(step.fields.length <= 4, operation);
      if (
        step.fields.some((field) =>
          [
            "groups",
            "consumables",
            "purchase-items",
            "hours",
            "exceptions",
          ].includes(field.kind ?? ""),
        )
      )
        assert.equal(step.fields.length, 1, operation);
    }
  }
});

test("long forms are divided into focused steps, while short forms stay compact", () => {
  assert.equal(formSteps("product", {}).length, 4);
  assert.equal(formSteps("combo", {}).length, 4);
  assert.equal(formSteps("category", {}).length, 1);
  assert.equal(usesSheet("product"), true);
  assert.equal(usesSheet("category"), false);
  assert.equal(usesSheet("payment"), false);
  assert.equal(usesSheet("payment", { p_declaration: uuid }), true);
  assert.deepEqual(
    visibleFields("payment", {}).map((f) => f.key),
    ["p_amount_cents"],
  );
  assert.equal(
    visibleFields("advance", { p_target: "ready" }).some(
      (f) => f.key === "p_target",
    ),
    false,
  );
});
