import test from "node:test";
import assert from "node:assert/strict";
import {
  comboCount,
  lineQuantityLimit,
  validOrderQuantities,
} from "../lib/order-limits";

test("quantities, not rows or unique flavors, determine the five-combo limit", () => {
  assert.equal(comboCount([{ quantity: 4 }, { quantity: 1 }]), 5);
  assert.ok(validOrderQuantities([{ quantity: 5 }]));
  assert.ok(
    validOrderQuantities([{ quantity: 2 }, { quantity: 2 }, { quantity: 1 }]),
  );
  assert.equal(validOrderQuantities([{ quantity: 4 }, { quantity: 2 }]), false);
  assert.equal(validOrderQuantities([{ quantity: 6 }]), false);
  for (const quantity of [0, -1, 1.5, NaN, Infinity])
    assert.equal(validOrderQuantities([{ quantity }]), false);
});

test("editing excludes the original quantity before calculating remaining capacity", () => {
  assert.equal(lineQuantityLimit([{ quantity: 4 }, { quantity: 1 }], 0), 4);
  assert.equal(
    lineQuantityLimit([{ quantity: 2 }, { quantity: 2 }, { quantity: 1 }], 2),
    1,
  );
  assert.equal(
    lineQuantityLimit([{ quantity: 3 }, { quantity: 2 }, { quantity: 1 }], 2),
    0,
  );
});
