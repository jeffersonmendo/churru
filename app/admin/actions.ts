"use server";
import { getActionTranslations as getTranslations } from "@/i18n/server";
import { createCopy } from "@/i18n/copy";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/admin/auth";
import {
  manualOrderErrorKey,
  operationErrorKey,
} from "@/lib/admin/order-errors";
import {
  operations,
  operationSpec,
  type Operation,
} from "@/lib/admin/operations";
import {
  validateOperation,
  rpcArguments,
  manualItemsSchema,
  operationFeedback,
} from "@/lib/admin/validation";
import type { Json } from "@/lib/database.types";
import { scheduleNotifications } from "@/bot/notification-kick";
export type CommandResult = {
  ok: boolean;
  error?: string;
  errors?: Record<string, string>;
  errorCode?: "quote_changed";
  data?: Json;
};

export async function getOrderDrawer(orderId: string): Promise<CommandResult> {
  const t = await getTranslations("App");
  const { client, role } = await requireStaff();
  if (!z.uuid().safeParse(orderId).success)
    return { ok: false, error: t("requestFailed") };
  // Restricted staff must use their existing redacted RPC, never admin_get_order.
  const result =
    role === "kitchen"
      ? await client.rpc("admin_get_kitchen")
      : role === "pickup"
        ? await client.rpc("admin_get_pickups")
        : await client.rpc("admin_get_order", { p_order: orderId });
  if (result.error) return { ok: false, error: t("requestFailed") };
  const { record, rows } = await import("@/lib/admin/format");
  const data =
    role === "kitchen"
      ? rows(record(result.data).queue).find(
          (o) => (o.id ?? o.order_id) === orderId,
        )
      : role === "pickup"
        ? rows(result.data).find((o) => (o.id ?? o.order_id) === orderId)
        : result.data;
  if (!data) return { ok: false, error: t("requestFailed") };
  return { ok: true, data: data as Json };
}
// Read through existing authorized RPCs; no inventory or privileged data is exposed publicly.
export async function getManualOrderCatalog(): Promise<CommandResult> {
  const t = await getTranslations("App");
  const { client, role } = await requireStaff();
  if (!["owner", "admin"].includes(role))
    return { ok: false, error: t("onlyAdministratorsCanCreateManualOrders") };
  const [configuration, inventory] = await Promise.all([
    client.rpc("admin_get_configuration"),
    client.rpc("admin_get_inventory", { p_limit: 1 }),
  ]);
  if (configuration.error || inventory.error)
    return { ok: false, error: t("inventoryLoadFailed") };
  const { record, rows, number } = await import("@/lib/admin/format");
  const catalog = record(configuration.data);
  const balances = rows(record(inventory.data).balances);
  return {
    ok: true,
    data: {
      ...catalog,
      products: rows(catalog.products).map((p) => ({
        ...p,
        available: number(
          balances.find((s) => s.product_id === p.id)?.available,
        ),
      })),
    },
  };
}
export async function executeOperation(
  name: Operation,
  key: string,
  input: unknown,
): Promise<CommandResult> {
  const t = await getTranslations("App");
  const staff = await requireStaff();
  if (!Object.prototype.hasOwnProperty.call(operations, name))
    return { ok: false, error: t("unknownOperation") };
  const spec = operationSpec(name);
  if (!(spec.roles ?? ["owner", "admin"]).includes(staff.role))
    return { ok: false, error: t("youDoNotHavePermissionForThisAction") };
  if (!z.string().min(8).max(200).safeParse(key).success)
    return { ok: false, error: t("invalidRequestKey") };
  const parsed = validateOperation(name, input);
  if (!parsed.success) {
    const feedback = operationFeedback(
      name,
      parsed.error.issues,
      createCopy(t),
    );
    return {
      ok: false,
      error: feedback.workflow[0],
      errors: Object.keys(feedback.fields).length ? feedback.fields : undefined,
    };
  }
  // A closed operation registry and strict Zod schemas are the runtime boundary.
  // The generated RPC types cannot express nullable function args or this
  // discriminated registry; the only assertion stays here after validation.
  const result = await staff.client.rpc(
    spec.rpc,
    rpcArguments(name, parsed.data, key) as never,
  );
  if (result.error)
    return {
      ok: false,
      error: t(operationErrorKey(result.error)),
    };
  revalidatePath("/[locale]/admin", "layout");
  scheduleNotifications();
  return { ok: true, data: result.data };
}
export async function quoteManualOrder(items: unknown): Promise<CommandResult> {
  const t = await getTranslations("App");
  const { client, role } = await requireStaff();
  if (!["owner", "admin"].includes(role))
    return {
      ok: false,
      error: t("onlyAdministratorsCanCreateManualOrders"),
    };
  const input = manualItemsSchema.safeParse(items);
  if (!input.success)
    return { ok: false, error: t("completeTheComboSelections") };
  const result = await client.rpc("quote_cart", { p_items: input.data });
  if (result.error) {
    const messageKey = manualOrderErrorKey(result.error);
    if (messageKey === "requestFailed")
      console.error("Manual order quote failed", { code: result.error.code });
    return { ok: false, error: t(messageKey) };
  }
  return { ok: true, data: result.data };
}
export async function createManualOrder(
  key: string,
  input: unknown,
): Promise<CommandResult> {
  const t = await getTranslations("App");
  const { client, role } = await requireStaff();
  if (!["owner", "admin"].includes(role))
    return {
      ok: false,
      error: t("onlyAdministratorsCanCreateManualOrders"),
    };
  const parsed = z
    .object({
      p_phone: z.string().regex(/^\+[1-9][0-9]{7,14}$/),
      p_customer_name: z.string().trim().max(120).optional(),
      p_items: manualItemsSchema,
      p_quote_fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      p_payment_method: z.enum(["cash", "zelle"]),
      p_tracking_token: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
    })
    .strict()
    .safeParse(input);
  if (!parsed.success || !z.string().min(8).max(200).safeParse(key).success)
    return {
      ok: false,
      error: t("checkThePhonePaymentMethodAndApprovedQuote"),
    };
  const result = await client.rpc("admin_create_manual_order", {
    p_key: key,
    ...parsed.data,
  });
  if (result.error) {
    const messageKey = manualOrderErrorKey(result.error);
    if (messageKey === "requestFailed")
      console.error("Manual order creation failed", {
        code: result.error.code,
      });
    return {
      ok: false,
      error: t(messageKey),
      errorCode:
        messageKey === "manualOrderQuoteChanged" ? "quote_changed" : undefined,
    };
  }
  revalidatePath("/[locale]/admin", "layout");
  scheduleNotifications();
  return { ok: true, data: result.data };
}

export async function findManualCustomer(
  phone: string,
): Promise<CommandResult> {
  const t = await getTranslations("App");
  const { client, role } = await requireStaff();
  if (!["owner", "admin"].includes(role))
    return { ok: false, error: t("youDoNotHavePermissionForThisAction") };
  if (
    !z
      .string()
      .regex(/^\+[1-9][0-9]{7,14}$/)
      .safeParse(phone).success
  )
    return { ok: false, error: t("invalidCustomerPhone") };
  const result = await client.rpc("admin_find_customer", { p_phone: phone });
  return result.error
    ? { ok: false, error: t("customerLookupFailed") }
    : { ok: true, data: result.data };
}
