import { z } from "zod";
import { webCartMessage } from "../cart-handoff";

export const itemSchema = z
  .object({
    combo_id: z.uuid(),
    quantity: z.number().int().min(1).max(50),
    selections: z
      .array(
        z
          .object({
            group_id: z.uuid(),
            product_id: z.uuid(),
            quantity: z.number().int().min(1).max(50),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
// Structural validation restores older bags without silently discarding them.
// Customer checkout applies the current shared order limit separately.
export const itemsSchema = z
  .array(itemSchema)
  .min(1)
  .max(50)
  .refine((items) => items.reduce((sum, item) => sum + item.quantity, 0) <= 50);
export type CartItem = z.infer<typeof itemSchema>;
export type Picks = Record<string, string[]>;

export function picksForItem(item: CartItem): Picks {
  const picks: Picks = {};
  for (const selection of item.selections) {
    picks[selection.group_id] = [
      ...(picks[selection.group_id] ?? []),
      ...Array<string>(selection.quantity).fill(selection.product_id),
    ];
  }
  return picks;
}
export interface Product {
  id: string;
  name: string;
  description: string;
  image_url: string | null;
  category_id: string;
  available: boolean;
  unit_total_cents: number | null;
}
export interface Group {
  id: string;
  name: string;
  quantity: number;
  allow_repeats: boolean;
  selection_mode: string;
  options: { product_id: string; unit_total_cents: number | null }[];
}
export interface Combo {
  id: string;
  name: string;
  description: string;
  slug: string;
  min_price_cents: number | null;
  available: boolean;
  groups: Group[];
}
export interface Catalog {
  business: {
    name: string;
    status: string;
    pickup_instructions: string;
    timezone: string;
    content?: { allergen_notice?: string; contact?: string };
  };
  categories?: { id: string; slug: string; name: string }[];
  products: Product[];
  combos: Combo[];
  hours: { weekday: number; opens_at: string; closes_at: string }[];
}
export interface CartQuote {
  subtotal_cents: number;
  tax_cents: number;
  price_adjustment_cents: number;
  total_cents: number;
  fingerprint: string;
}

/** Expose only the validated customer-facing amounts, never private quote costs. */
export function parseCartQuote(input: unknown): CartQuote | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const quote = input as Partial<CartQuote>;
  const {
    subtotal_cents,
    tax_cents,
    price_adjustment_cents,
    total_cents,
    fingerprint,
  } = quote;
  if (
    !nonnegativeCents(subtotal_cents) ||
    !nonnegativeCents(tax_cents) ||
    !nonnegativeCents(total_cents) ||
    typeof price_adjustment_cents !== "number" ||
    !Number.isSafeInteger(price_adjustment_cents) ||
    typeof fingerprint !== "string" ||
    !fingerprint.length ||
    fingerprint.length > 256
  )
    return null;
  if (subtotal_cents + tax_cents + price_adjustment_cents !== total_cents)
    return null;
  return {
    subtotal_cents,
    tax_cents,
    price_adjustment_cents,
    total_cents,
    fingerprint,
  };
}

function nonnegativeCents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** Each tap adds one unit or clears this flavor at its limit; overflow replaces the latest other unit. */
export function tapChoice(
  current: readonly string[],
  product: string,
  quantity: number,
  repeats: boolean,
): string[] {
  if (quantity < 1) return [];
  const selected = current.filter((id) => id === product).length;
  if (selected >= (repeats ? quantity : 1))
    return current.filter((id) => id !== product);
  const next = [...current];
  if (next.length >= quantity) {
    const replaceIndex = next.findLastIndex((id) => id !== product);
    if (replaceIndex !== -1) next.splice(replaceIndex, 1);
  }
  return [...next, product];
}
export function makeItem(combo: Combo, picks: Picks): CartItem {
  return {
    combo_id: combo.id,
    quantity: 1,
    selections: combo.groups.flatMap((group) => {
      const values =
        group.selection_mode === "fixed"
          ? Array<string>(group.quantity).fill(
              group.options[0]?.product_id ?? "",
            )
          : (picks[group.id] ?? []);
      return [...new Set(values)].filter(Boolean).map((product_id) => ({
        group_id: group.id,
        product_id,
        quantity: values.filter((p) => p === product_id).length,
      }));
    }),
  };
}
export function completePicks(combo: Combo, picks: Picks, products: Product[]) {
  return (
    combo.available &&
    combo.groups.every((group) => {
      const values =
        group.selection_mode === "fixed"
          ? Array<string>(group.quantity).fill(
              group.options[0]?.product_id ?? "",
            )
          : (picks[group.id] ?? []);
      return (
        values.length === group.quantity &&
        (group.allow_repeats || new Set(values).size === values.length) &&
        values.every(
          (id) =>
            group.options.some((o) => o.product_id === id) &&
            products.some((p) => p.id === id && p.available),
        )
      );
    })
  );
}
export function whatsappPhone(value: string | undefined) {
  const digits = (value ?? "").replace(/[\s()+-]/g, "");
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
export function handoffUrl(phone: string, token: string) {
  const recipient = whatsappPhone(phone);
  if (!recipient || !/^[A-Za-z0-9_-]{43,128}$/.test(token))
    throw new Error("Invalid handoff");
  // Skip wa.me: its redirect replaces four-byte UTF-8 emoji with U+FFFD.
  return `https://api.whatsapp.com/send/?phone=${recipient}&text=${encodeURIComponent(webCartMessage(token))}`;
}

/** Stable, display-only ordering: selectable products first, sold-out products last. */
export function availableOptionsFirst<T extends { product_id: string }>(
  options: readonly T[],
  products: readonly Pick<Product, "id" | "available">[],
): T[] {
  const available = new Set(
    products
      .filter((product) => product.available)
      .map((product) => product.id),
  );
  return [...options].sort(
    (left, right) =>
      Number(available.has(right.product_id)) -
      Number(available.has(left.product_id)),
  );
}
