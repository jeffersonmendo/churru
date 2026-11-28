import { z } from "zod";
import { parseMoney, californiaTimeToISO } from "./format";
import { operationSpec, type Operation, type FieldSpec } from "./operations";
const integer = (min = -2147483647, max = 2147483647) =>
  z
    .union([
      z.number(),
      z
        .string()
        .regex(/^-?\d+$/, "Enter a whole number.")
        .transform(Number),
    ])
    .pipe(z.number().int().min(min).max(max));
const cents = z
  .union([z.string(), z.number().transform(String)])
  .transform((value, ctx) => {
    try {
      return parseMoney(value);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : "Invalid amount",
      });
      return z.NEVER;
    }
  });
const option = z.object({
  product_id: z.uuid(),
  supplement_cents: z.preprocess(
    (v) => (v === "" ? null : v),
    z
      .union([z.number().int().min(0), cents])
      .nullable()
      .optional(),
  ),
});
const group = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(120),
    quantity: z.number().int().min(1).max(100),
    allow_repeats: z.boolean(),
    selection_mode: z.enum(["customer", "fixed"]),
    sort_order: z.number().int(),
    options: z.array(option).min(1).max(100),
  })
  .refine(
    (g) => g.selection_mode !== "fixed" || g.options.length === 1,
    "Fixed groups need exactly one option.",
  );
export const manualItemsSchema = z
  .array(
    z.object({
      combo_id: z.uuid(),
      quantity: z.number().int().min(1).max(50),
      selections: z
        .array(
          z.object({
            group_id: z.uuid(),
            product_id: z.uuid(),
            quantity: z.number().int().min(1).max(100),
          }),
        )
        .max(300),
    }),
  )
  .min(1)
  .max(50);
function fieldSchema(field: FieldSpec, operation: Operation): z.ZodType {
  let schema: z.ZodType;
  switch (field.kind) {
    case "hidden":
    case "uuid":
      schema = z.uuid();
      break;
    case "integer":
      schema = integer(field.min, field.max);
      break;
    case "money":
      schema = cents.pipe(z.number().min(field.min ?? 0));
      break;
    case "percent":
      schema = cents.pipe(z.number().min(0).max(10000));
      break;
    case "boolean":
      schema = z.boolean();
      break;
    case "date":
      schema = z.iso.date();
      break;
    case "datetime":
      schema = z.string().transform((value, ctx) => {
        try {
          return californiaTimeToISO(value);
        } catch (error) {
          ctx.addIssue({
            code: "custom",
            message: error instanceof Error ? error.message : "Invalid time",
          });
          return z.NEVER;
        }
      });
      break;
    case "time":
      schema = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);
      break;
    case "email":
      schema = z.email();
      break;
    case "url":
      schema = z
        .url()
        .refine(
          (v) => ["http:", "https:"].includes(new URL(v).protocol),
          "Use an HTTP or HTTPS URL.",
        );
      break;
    case "select":
      schema = field.source
        ? z.uuid()
        : z
            .string()
            .refine(
              (v) => Boolean(field.options?.some((o) => o.value === v)),
              "Choose a valid option.",
            );
      break;
    case "groups":
      schema = z.array(group).min(1).max(20);
      break;
    case "consumables":
      schema = z
        .array(
          z.object({
            product_id: z.uuid(),
            quantity: z.number().int().min(1).max(100),
          }),
        )
        .max(100);
      break;
    case "purchase-items":
      schema =
        operation === "batch"
          ? z
              .array(
                z.object({
                  component_id: z.uuid(),
                  quantity: z.number().int().min(1).max(100),
                }),
              )
              .min(1)
              .max(100)
          : z
              .array(
                z.object({
                  product_id: z.uuid(),
                  quantity: z.number().int().min(1).max(100000),
                  unit_cost_cents: cents,
                }),
              )
              .min(1)
              .max(100);
      break;
    case "hours":
      schema = z
        .array(
          z.object({
            weekday: z.number().int().min(0).max(6),
            opens_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
            closes_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
          }),
        )
        .max(28);
      break;
    case "exceptions":
      schema = z
        .array(
          z.object({
            local_date: z.iso.date(),
            closed: z.boolean(),
            opens_at: z.string().nullable().optional(),
            closes_at: z.string().nullable().optional(),
            reason: z.string().trim().min(1).max(500),
          }),
        )
        .max(366);
      break;
    default:
      schema = z
        .string()
        .trim()
        .min(1)
        .max(field.kind === "textarea" ? 4000 : 500);
  }
  if (!field.required)
    return z.preprocess(
      (v) => (v === "" || v === null ? undefined : v),
      schema.optional(),
    );
  return schema;
}
export function validateOperation(name: Operation, input: unknown) {
  const shape: Record<string, z.ZodType> = {};
  for (const field of operationSpec(name).fields)
    shape[field.key] = fieldSchema(field, name);
  return z.object(shape).strict().safeParse(input);
}
export function rpcArguments(
  name: Operation,
  values: Record<string, unknown>,
  key: string,
) {
  const data = { ...values };
  const args: Record<string, unknown> = { p_key: key };
  if (name === "product" || name === "combo") {
    args.p_id = data.p_id;
    delete data.p_id;
    if (name === "combo") {
      args.p_groups = data.p_groups;
      args.p_consumables = data.p_consumables ?? [];
      delete data.p_groups;
      delete data.p_consumables;
    }
    if (name === "product")
      for (const k of ["ingredients", "allergens"])
        data[k] =
          typeof data[k] === "string"
            ? (data[k] as string)
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : [];
    data.archived_at = data.archived_at ?? null;
    args.p_data = data;
  } else if (
    ["business", "kitchenSettings", "policies", "brand"].includes(name)
  ) {
    args.p_reason = data.p_reason;
    delete data.p_reason;
    args.p_patch = name === "brand" ? { public_content: data } : data;
  } else if (name === "supplier") {
    args.p_id = data.p_id;
    args.p_name = data.p_name;
    args.p_active = data.p_active;
    args.p_contact = {
      email: data.email ?? "",
      phone: data.phone ?? "",
      note: data.note ?? "",
    };
  } else Object.assign(args, data);
  if (name === "paymentSettings")
    for (const k of ["p_recipient", "p_identifier", "p_instructions"])
      args[k] = data[k] ?? "";
  if (name === "purchase") args.p_supplier = data.p_supplier ?? null;
  return args;
}
