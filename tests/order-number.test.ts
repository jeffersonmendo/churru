import test from "node:test";
import assert from "node:assert/strict";
import { orderNumber } from "../lib/order-number";

test("public order numbers have at least five digits without changing identity or wrapping", () => {
  for (const [value, expected] of [
    [1, "00001"],
    [42, "00042"],
    [9999, "09999"],
    [10000, "10000"],
    [99999, "99999"],
    [100000, "100000"],
    ["42", "00042"],
    [null, "—"],
    [-1, "—"],
    [1.5, "—"],
    ["uuid", "—"],
  ] as const)
    assert.equal(orderNumber(value), expected);
});
