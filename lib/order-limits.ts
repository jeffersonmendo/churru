export const MAX_ORDER_COMBOS = 5;

type QuantityLine = { quantity: number };

/** A line with quantity four consumes four places, not one. */
export function comboCount(items: readonly QuantityLine[]) {
  return items.reduce((total, item) => total + item.quantity, 0);
}

export function lineQuantityLimit(
  items: readonly QuantityLine[],
  index: number,
) {
  const other = items.reduce(
    (total, item, position) => total + (position === index ? 0 : item.quantity),
    0,
  );
  return Math.max(0, MAX_ORDER_COMBOS - other);
}

export function validOrderQuantities(items: readonly QuantityLine[]) {
  return (
    items.length > 0 &&
    comboCount(items) <= MAX_ORDER_COMBOS &&
    items.every(
      (item) =>
        Number.isInteger(item.quantity) &&
        item.quantity >= 1 &&
        item.quantity <= MAX_ORDER_COMBOS,
    )
  );
}
