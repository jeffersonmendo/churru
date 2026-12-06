import { optionPriceIncrease } from "../pricing";
import { number, rows, text, type Row } from "./format";

export type CartLine = {
  id: string;
  combo_id: string;
  quantity: number;
  slots: Record<string, string[]>;
};

export function availableUnits(product: Row | undefined): number {
  if (!product?.active || product.archived_at) return 0;
  if (product.track_inventory === false) return Infinity;
  // Missing stock is never interpreted as unlimited inventory.
  return Math.max(0, number(product.available));
}

export function cartDemand(lines: CartLine[], combos: Row[]) {
  const demand: Record<string, number> = {};
  const add = (id: string, quantity: number) => {
    if (id) demand[id] = (demand[id] ?? 0) + quantity;
  };
  for (const line of lines) {
    const combo = combos.find((c) => c.id === line.combo_id);
    for (const group of rows(combo?.groups)) {
      if (group.selection_mode === "fixed") {
        add(
          text(rows(group.options)[0]?.product_id, ""),
          number(group.quantity) * line.quantity,
        );
      } else {
        for (const id of line.slots[text(group.id)] ?? [])
          add(id, line.quantity);
      }
    }
    for (const item of rows(combo?.consumables)) {
      add(text(item.product_id), number(item.quantity) * line.quantity);
    }
  }
  return demand;
}

export function stockShortages(
  lines: CartLine[],
  combos: Row[],
  products: Row[],
) {
  return Object.entries(cartDemand(lines, combos)).filter(
    ([id, quantity]) =>
      quantity > availableUnits(products.find((p) => p.id === id)),
  );
}

export function completeLine(line: CartLine, combos: Row[], products: Row[]) {
  const combo = combos.find(
    (c) => c.id === line.combo_id && c.active && !c.archived_at,
  );
  if (
    !combo ||
    !Number.isInteger(line.quantity) ||
    line.quantity < 1 ||
    line.quantity > 50 ||
    !rows(combo.groups).length
  )
    return false;
  const customerGroups = rows(combo.groups).filter(
    (g) => g.selection_mode === "customer",
  );
  if (
    Object.keys(line.slots).some(
      (id) => !customerGroups.some((g) => g.id === id),
    )
  )
    return false;
  return rows(combo.groups).every((group) => {
    const options = rows(group.options).map((o) => text(o.product_id));
    const selected =
      group.selection_mode === "fixed"
        ? [options[0]]
        : (line.slots[text(group.id)] ?? []);
    return (
      (group.selection_mode === "fixed"
        ? options.length === 1
        : selected.length === number(group.quantity)) &&
      (group.selection_mode === "fixed" ||
        group.allow_repeats ||
        new Set(selected).size === selected.length) &&
      selected.every(
        (id) =>
          options.includes(id) &&
          availableUnits(products.find((p) => p.id === id)) > 0,
      )
    );
  });
}

/** Capacity includes automatic components and other combos already in the draft order. */
export function canConfigureCombo(
  combo: Row,
  quantity: number,
  others: CartLine[],
  combos: Row[],
  products: Row[],
) {
  if (
    !combo.active ||
    combo.archived_at ||
    !rows(combo.groups).length ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 50
  )
    return false;
  if (others.reduce((total, line) => total + line.quantity, quantity) > 50)
    return false;
  const demand = cartDemand(others, combos);
  const remaining = (id: string) =>
    Math.max(
      0,
      availableUnits(products.find((p) => p.id === id)) - (demand[id] ?? 0),
    );
  const fixed: CartLine = {
    id: "",
    combo_id: text(combo.id),
    quantity,
    slots: {},
  };
  if (stockShortages([...others, fixed], combos, products).length) return false;
  return rows(combo.groups)
    .filter((g) => g.selection_mode !== "fixed")
    .every((group) => {
      const capacity = rows(group.options).reduce((sum, option) => {
        const units = Math.floor(remaining(text(option.product_id)) / quantity);
        return (
          sum +
          Math.min(units, group.allow_repeats ? number(group.quantity) : 1)
        );
      }, 0);
      return capacity >= number(group.quantity);
    });
}

/** Build a display-only draft receipt from the latest server-priced combo options. */
export function pricedLineSelections(
  line: CartLine,
  combo: Row | undefined,
  products: Row[],
): Row[] {
  return rows(combo?.groups).flatMap((group) => {
    const options = rows(group.options);
    const ids: string[] =
      group.selection_mode === "fixed"
        ? Array(number(group.quantity)).fill(text(options[0]?.product_id))
        : (line.slots[text(group.id)] ?? []);
    const counts: Record<string, number> = {};
    for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
    return Object.entries(counts).map(([id, quantity]) => {
      const unitTotal = options.find(
        (o) => o.product_id === id,
      )?.unit_total_cents;
      return {
        name: products.find((p) => p.id === id)?.name,
        quantity,
        unit_total_cents: unitTotal,
        price_difference_cents: optionPriceIncrease(
          unitTotal,
          options.map((o) => o.unit_total_cents),
        ),
      };
    });
  });
}
