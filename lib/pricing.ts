/** Presentation-only arithmetic on server-priced integer cents, never catalog costs. */
export function optionPriceIncrease(
  unitTotal: unknown,
  alternatives: readonly unknown[],
) {
  if (
    typeof unitTotal !== "number" ||
    !Number.isSafeInteger(unitTotal) ||
    unitTotal < 0
  )
    return null;
  const prices = alternatives.filter(
    (v): v is number =>
      typeof v === "number" && Number.isSafeInteger(v) && v >= 0,
  );
  return prices.length ? unitTotal - Math.min(...prices) : null;
}

export function selectionAmounts(
  unitTotal: unknown,
  units: unknown,
  combos: unknown,
) {
  if (
    typeof unitTotal !== "number" ||
    !Number.isSafeInteger(unitTotal) ||
    unitTotal < 0 ||
    typeof units !== "number" ||
    !Number.isSafeInteger(units) ||
    units < 1 ||
    typeof combos !== "number" ||
    !Number.isSafeInteger(combos) ||
    combos < 1
  )
    return null;
  const quantity = units * combos;
  const total = unitTotal * quantity;
  return Number.isSafeInteger(total) && Number.isSafeInteger(quantity)
    ? { quantity, unitTotal, total }
    : null;
}
