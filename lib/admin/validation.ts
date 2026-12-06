import { originalCopy, type Copy } from "@/i18n/copy";
import { z } from "zod";
import { parseMoney, parseSignedMoney, californiaTimeToISO } from "./format";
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
const signedCents = z
  .union([z.string(), z.number().transform(String)])
  .transform((value, ctx) => {
    try {
      return parseSignedMoney(value);
    } catch {
      ctx.addIssue({
        code: "custom",
        message:
          "Enter a dollar amount with at most two decimal places, such as -2.00 or 2.00.",
      });
      return z.NEVER;
    }
  });
// Product sales-tax rates need thousandths of a percent (e.g. 9.875%).
// Store fractional basis points without binary multiplication artifacts.
const productTaxRate = z
  .union([z.string(), z.number().transform(String)])
  .transform((value, ctx) => {
    const match = /^(\d{1,3})(?:\.(\d{1,3}))?$/.exec(value.trim());
    if (!match) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a percentage with at most three decimal places.",
      });
      return z.NEVER;
    }
    return (
      (Number(match[1]) * 1000 + Number((match[2] ?? "").padEnd(3, "0"))) / 10
    );
  })
  .pipe(z.number().min(0).max(10000));
const comboAdjustment = z
  .union([z.string(), z.number().transform(String)])
  .transform((value, ctx) => {
    const trimmed = value.trim();
    try {
      return parseSignedMoney(trimmed);
    } catch {
      ctx.addIssue({
        code: "custom",
        message:
          "Enter a percentage between -100 and 100 with at most two decimal places.",
      });
      return z.NEVER;
    }
  })
  .pipe(z.number().int().min(-10000).max(10000));
const option = z
  .object({
    product_id: z.guid("Choose a valid record."),
  })
  .strict();
const group = z
  .object({
    id: z.guid("Choose a valid record.").nullish(),
    name: z.string().trim().min(1).max(120),
    quantity: z.number().int().min(1).max(100),
    allow_repeats: z.boolean(),
    selection_mode: z.enum(["customer", "fixed"]),
    sort_order: z.number().int(),
    options: z
      .array(option)
      .min(1, "Choose at least one product for this group.")
      .max(100),
  })
  .refine((g) => g.selection_mode !== "fixed" || g.options.length === 1, {
    message: "Fixed groups need exactly one option.",
    path: ["options"],
  });
export const manualItemsSchema = z
  .array(
    z.object({
      combo_id: z.guid("Choose a valid record."),
      quantity: z.number().int().min(1).max(50),
      selections: z
        .array(
          z.object({
            group_id: z.guid("Choose a valid record."),
            product_id: z.guid("Choose a valid record."),
            quantity: z.number().int().min(1).max(100),
          }),
        )
        .max(300),
    }),
  )
  .min(1)
  .max(50);
function fieldSchema(field: FieldSpec): z.ZodType {
  let schema: z.ZodType;
  switch (field.kind) {
    case "hidden":
    case "uuid":
      schema = z.guid("Choose a valid record.");
      break;
    case "integer":
      schema = integer(field.min, field.max);
      break;
    case "money":
      schema = ((field.min ?? 0) < 0 ? signedCents : cents).pipe(
        z.number().min(field.min ?? 0),
      );
      break;
    case "percent":
      schema =
        field.key === "tax_rate_bps"
          ? productTaxRate
          : field.key === "price_adjustment_bps"
            ? comboAdjustment
            : cents.pipe(z.number().min(0).max(10000));
      break;
    case "boolean":
      schema = z.boolean();
      break;
    case "date":
      schema = z.iso.date("Enter a valid date.");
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
      schema = z
        .string()
        .regex(/^\d{2}:\d{2}(:\d{2})?$/, "Enter a time in HH:MM format.");
      break;
    case "email":
      schema = z.email("Enter a valid email address.");
      break;
    case "url":
    case "image":
      schema = z.url().refine((value) => {
        // Refinements can also run after a failed URL check; never throw from validation.
        try {
          return ["http:", "https:"].includes(new URL(value).protocol);
        } catch {
          return false;
        }
      }, "Use an HTTP or HTTPS URL.");
      break;
    case "tags":
      schema = z.array(z.string().trim().min(1).max(120)).max(100);
      break;
    case "reason":
      schema = z.string().trim().max(500);
      break;
    case "select":
      schema = field.source
        ? z.guid("Choose a valid record.")
        : z
            .string()
            .refine(
              (v) => Boolean(field.options?.some((o) => o.value === v)),
              "Choose a valid option.",
            );
      break;
    case "groups":
      schema = z
        .array(group)
        .min(1, "Add at least one selection group and choose its products.")
        .max(20);
      break;
    case "consumables":
      schema = z
        .array(
          z.object({
            product_id: z.guid("Choose a valid record."),
            quantity: z.number().int().min(1).max(100),
          }),
        )
        .max(100);
      break;
    case "purchase-items":
      schema = z
        .array(
          z.object({
            product_id: z.guid("Choose a valid record."),
            quantity: z.number().int().min(1).max(100000),
            unit_cost_cents: cents,
          }),
        )
        .min(1, "Add at least one product to the purchase.")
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
            reason: z.string().trim().max(500).optional().default(""),
          }),
        )
        .max(366);
      break;
    default:
      schema = z
        .string()
        .trim()
        .min(1)
        .max(field.max ?? (field.kind === "textarea" ? 4000 : 500));
  }
  if (!field.required)
    return z.preprocess(
      (v) => (v === "" || v === null ? undefined : v),
      schema.optional(),
    );
  return schema;
}
/** Validate a repeatable record with the same schema used by the final command. */
export function validateCompositeRecord(
  operation: Operation,
  name: string,
  index: number,
  value: unknown,
) {
  const field = operationSpec(operation).fields.find((f) => f.key === name);
  if (!field) throw new Error("Unknown composite field");
  const result = fieldSchema(field).safeParse([value]);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({
    ...issue,
    path: [name, index, ...issue.path.slice(1)],
  }));
}

export function validateOperation(name: Operation, input: unknown) {
  const shape: Record<string, z.ZodType> = {};
  for (const field of operationSpec(name).fields)
    shape[field.key] =
      name === "combo" && field.key === "price_adjustment_cents"
        ? fieldSchema(field).optional().default(0)
        : fieldSchema(field);
  return z
    .object(shape)
    .strict()
    .superRefine((data, ctx) => {
      if (name === "issue") {
        if (
          data.p_kind === "other" &&
          !String(data.p_public_message ?? "").trim()
        )
          ctx.addIssue({
            code: "custom",
            path: ["p_public_message"],
            message: "Enter the customer's next step.",
          });
        if (
          ["underpayment", "overpayment"].includes(String(data.p_kind)) &&
          data.p_received_cents == null
        )
          ctx.addIssue({
            code: "custom",
            path: ["p_received_cents"],
            message: "Enter the amount actually received.",
          });
      }
      if (
        name === "combo" &&
        data.price_adjustment_bps !== 0 &&
        data.price_adjustment_cents !== 0
      )
        ctx.addIssue({
          code: "custom",
          path: ["price_adjustment_cents"],
          message: "Choose dollars or percentage, not both.",
        });
      if (
        ((name === "refund" && data.p_policy_exception === true) ||
          ((name === "cancel" ||
            (name === "review" && data.p_action === "cancel")) &&
            data.p_cause === "manual_review")) &&
        !String(data.p_reason ?? "").trim()
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["p_reason"],
          message: "Enter a specific reason for this decision.",
        });
      }
      if (name === "review" && data.p_action === "cancel" && !data.p_cause) {
        ctx.addIssue({
          code: "custom",
          path: ["p_cause"],
          message: "Choose a cancellation cause.",
        });
      }
    })
    .safeParse(input);
}
/** Keep validation actionable and retain the first failing row instead of overwriting it. */
export function operationErrors(
  name: Operation,
  issues: z.core.$ZodIssue[],
  copy: Copy = originalCopy,
) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = operationSpec(name).fields.find(
      (field) => field.key === String(issue.path[0]),
    );
    const key =
      field?.kind === "tags" ? String(issue.path[0]) : issue.path.join(".");
    if (errors[key]) continue;
    const label = copy(field?.label ?? "Field");
    const row =
      typeof issue.path[1] === "number"
        ? copy("Item {v0}: ", { v0: issue.path[1] + 1 })
        : "";
    const nested = issue.path
      .slice(2)
      .filter((part) => typeof part === "string")
      .join(" · ")
      .replaceAll("_", " ");
    let message = copy(issue.message);
    if (issue.code === "invalid_type") message = copy("Complete this field.");
    if (issue.code === "invalid_union")
      message = copy(
        "Enter a valid number in the format described below the field.",
      );
    if (issue.code === "too_small" && issue.origin === "string")
      message = copy("Enter a value.");
    if (issue.code === "too_small" && issue.origin === "number")
      message = copy("Enter a value of at least {v0}.", {
        v0: String(
          field?.kind === "percent"
            ? Number(issue.minimum) / 100
            : issue.minimum,
        ),
      });
    if (issue.code === "too_big")
      message = copy("Use no more than {v0}{v1}.", {
        v0: String(
          field?.kind === "percent"
            ? Number(issue.maximum) / 100
            : issue.maximum,
        ),
        v1: issue.origin === "string" ? copy(" characters") : "",
      });
    errors[key] = `${label}: ${row}${nested ? `${nested}: ` : ""}${message}`;
  }
  return errors;
}
/** Missing collections are workflow prerequisites, not invalid individual inputs. */
export function operationFeedback(
  name: Operation,
  issues: z.core.$ZodIssue[],
  copy: Copy = originalCopy,
) {
  const workflow = issues.filter(
    (issue) =>
      issue.path.length === 1 &&
      issue.code === "too_small" &&
      issue.origin === "array",
  );
  return {
    fields: operationErrors(
      name,
      issues.filter((issue) => !workflow.includes(issue)),
      copy,
    ),
    workflow: workflow.map((issue) => copy(issue.message)),
  };
}
export function rpcArguments(
  name: Operation,
  values: Record<string, unknown>,
  key: string,
) {
  const data = { ...values };
  // Explicit null removes a saved image instead of silently omitting an optional field.
  for (const field of operationSpec(name).fields)
    if (field.kind === "image") data[field.key] = data[field.key] ?? null;
  const args: Record<string, unknown> = { p_key: key };
  if (name === "product" || name === "combo") {
    args.p_id = data.p_id ?? null;
    delete data.p_id;
    if (name === "combo") {
      args.p_groups = data.p_groups;
      args.p_consumables = data.p_consumables ?? [];
      delete data.p_groups;
      delete data.p_consumables;
    }
    if (name === "product") {
      for (const key of ["ingredients", "allergens"])
        data[key] = Array.isArray(data[key]) ? data[key] : [];
    }
    data.archived_at = data.archived_at ?? null;
    args.p_data = data;
  } else if (
    ["business", "kitchenSettings", "policies", "brand"].includes(name)
  ) {
    args.p_reason = data.p_reason;
    delete data.p_reason;
    args.p_patch = name === "brand" ? { public_content: data } : data;
  } else if (name === "supplier") {
    args.p_id = data.p_id ?? null;
    args.p_name = data.p_name;
    args.p_active = data.p_active;
    args.p_contact = {
      email: data.email ?? "",
      phone: data.phone ?? "",
      note: data.note ?? "",
    };
  } else Object.assign(args, data);
  if (operationSpec(name).fields.some((field) => field.key === "p_id"))
    args.p_id = values.p_id ?? null;
  if (operationSpec(name).fields.some((field) => field.key === "p_reason"))
    args.p_reason = values.p_reason ?? "";
  if (name === "paymentSettings")
    for (const k of ["p_recipient", "p_identifier", "p_instructions"])
      args[k] = data[k] ?? "";
  if (name === "purchase") args.p_supplier = data.p_supplier ?? null;
  if (name === "issue") {
    args.p_public_message =
      data.p_kind === "other" ? data.p_public_message : undefined;
    args.p_received_cents = ["underpayment", "overpayment"].includes(
      String(data.p_kind),
    )
      ? data.p_received_cents
      : undefined;
  }
  if (name === "customer") args.p_name = data.p_name ?? "";
  return args;
}
