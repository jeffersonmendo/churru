import test from "node:test";
import assert from "node:assert/strict";
import { bagAgeMinutes, shouldConfirmBagAddition } from "../lib/storefront/bag";

const now = Date.UTC(2026, 11, 11, 12);

test("nonempty bags need confirmation at 30 minutes, not before", () => {
  assert.equal(shouldConfirmBagAddition(2, now, now), false);
  assert.equal(shouldConfirmBagAddition(2, now - 30 * 60_000 + 1, now), false);
  assert.equal(shouldConfirmBagAddition(2, now - 30 * 60_000, now), true);
  assert.equal(shouldConfirmBagAddition(2, now - 24 * 60 * 60_000, now), true);
  assert.equal(bagAgeMinutes(now - 45 * 60_000, now), 45);
});

test("legacy and invalid timestamps never silently make an existing bag fresh", () => {
  for (const value of [
    null,
    undefined,
    "123",
    0,
    -1,
    NaN,
    Infinity,
    now + 1,
    {},
  ]) {
    assert.equal(bagAgeMinutes(value, now), null);
    assert.equal(shouldConfirmBagAddition(3, value, now), true);
    assert.equal(shouldConfirmBagAddition(0, value, now), false);
  }
});

test("empty bags never interrupt additions, even with an old timestamp", () => {
  assert.equal(shouldConfirmBagAddition(0, now - 45 * 60_000, now), false);
});
