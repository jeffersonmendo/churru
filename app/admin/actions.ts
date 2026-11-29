"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/admin/auth";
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
export type CommandResult = {
  ok: boolean;
  error?: string;
  errors?: Record<string, string>;
  data?: Json;
};
export async function executeOperation(
  name: Operation,
  key: string,
  input: unknown,
): Promise<CommandResult> {
  const staff = await requireStaff();
  if (!Object.prototype.hasOwnProperty.call(operations, name))
    return { ok: false, error: "Unknown operation." };
  const spec = operationSpec(name);
  if (!(spec.roles ?? ["owner", "admin"]).includes(staff.role))
    return { ok: false, error: "You do not have permission for this action." };
  if (!z.string().min(8).max(200).safeParse(key).success)
    return { ok: false, error: "Invalid request key." };
  const parsed = validateOperation(name, input);
  if (!parsed.success) {
    const feedback = operationFeedback(name, parsed.error.issues);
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
      error:
        result.error.code === "23514"
          ? "This change violates a business rule. Check quantities, required configuration, and protected stock."
          : result.error.message,
    };
  revalidatePath("/admin", "layout");
  return { ok: true, data: result.data };
}
export async function quoteManualOrder(items: unknown): Promise<CommandResult> {
  const { client, role } = await requireStaff();
  if (!["owner", "admin"].includes(role))
    return {
      ok: false,
      error: "Only administrators can create manual orders.",
    };
  const input = manualItemsSchema.safeParse(items);
  if (!input.success)
    return { ok: false, error: "Complete the combo selections." };
  const result = await client.rpc("quote_cart", { p_items: input.data });
  return result.error
    ? { ok: false, error: result.error.message }
    : { ok: true, data: result.data };
}
export async function createManualOrder(
  key: string,
  input: unknown,
): Promise<CommandResult> {
  const { client, role } = await requireStaff();
  if (!["owner", "admin"].includes(role))
    return {
      ok: false,
      error: "Only administrators can create manual orders.",
    };
  const parsed = z
    .object({
      p_phone: z.string().regex(/^\+[1-9][0-9]{7,14}$/),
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
      error: "Check the phone, payment method, and approved quote.",
    };
  const result = await client.rpc("admin_create_manual_order", {
    p_key: key,
    ...parsed.data,
  });
  if (result.error) return { ok: false, error: result.error.message };
  revalidatePath("/admin", "layout");
  return { ok: true, data: result.data };
}
