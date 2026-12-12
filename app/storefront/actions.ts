"use server";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  itemsSchema,
  handoffUrl,
  whatsappPhone,
  parseCartQuote,
  type CartQuote,
} from "@/lib/storefront/cart";
import { publicClient, getCatalog } from "@/lib/storefront/server";
import type { Json } from "@/lib/database.types";
import { validOrderQuantities } from "@/lib/order-limits";

export async function quoteStorefrontCart(
  input: unknown,
): Promise<{ ok: true; quote: CartQuote } | { ok: false }> {
  const items = itemsSchema.safeParse(input);
  if (!items.success) return { ok: false };
  try {
    const { data, error } = await publicClient().rpc("quote_cart", {
      p_items: items.data as Json,
    });
    const quote = parseCartQuote(data);
    if (error || !quote) return { ok: false };
    return { ok: true, quote };
  } catch {
    return { ok: false };
  }
}
export async function prepareWhatsApp(
  input: unknown,
): Promise<
  | { ok: true; url: string; expiresAt: string }
  | {
      ok: false;
      reason: "unavailable" | "changed" | "contact" | "invalid" | "limit";
    }
> {
  const parsed = z
    .object({
      items: itemsSchema,
      fingerprint: z.string().min(1).max(256),
      token: z
        .string()
        .regex(/^[A-Za-z0-9_-]{43}$/)
        .optional(),
    })
    .strict()
    .safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  if (!validOrderQuantities(parsed.data.items))
    return { ok: false, reason: "limit" };
  const phone = whatsappPhone(process.env.WHATSAPP_ORDER_PHONE);
  if (!phone) return { ok: false, reason: "contact" };
  const catalog = await getCatalog();
  if (catalog?.business.status !== "open")
    return { ok: false, reason: "unavailable" };
  const quoted = await quoteStorefrontCart(parsed.data.items);
  if (!quoted.ok) return { ok: false, reason: "unavailable" };
  if (quoted.quote.fingerprint !== parsed.data.fingerprint)
    return { ok: false, reason: "changed" };
  try {
    const token = parsed.data.token ?? randomBytes(32).toString("base64url");
    const { data, error } = await publicClient().rpc("create_cart", {
      p_token: token,
      p_items: parsed.data.items as Json,
    });
    if (error) return { ok: false, reason: "unavailable" };
    const saved = data as { expires_at: string };
    return {
      ok: true,
      url: handoffUrl(phone, token),
      expiresAt: saved.expires_at,
    };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export async function refreshStorefrontCatalog() {
  return getCatalog();
}
