import { operationSpec, type FieldSpec, type Operation } from "./operations";
import { reportableIssueKinds } from "./service";
import { record } from "./format";
const compositeKinds = new Set([
  "groups",
  "consumables",
  "purchase-items",
  "hours",
  "exceptions",
]);

/** Pair compact fields; never leave an unpaired control at half width. */
export function fieldRows(fields: FieldSpec[]): FieldSpec[][] {
  const result: FieldSpec[][] = [];
  let pending: FieldSpec | undefined;
  for (const field of fields) {
    const full =
      compositeKinds.has(field.kind ?? "") ||
      ["textarea", "reason", "boolean", "url", "tags", "image"].includes(
        field.kind ?? "",
      ) ||
      field.key === "price_adjustment_bps";
    if (full) {
      if (pending) result.push([pending]);
      pending = undefined;
      result.push([field]);
    } else if (pending) {
      result.push([pending, field]);
      pending = undefined;
    } else pending = field;
  }
  if (pending) result.push([pending]);
  return result;
}
export function visibleFields(
  operation: Operation,
  values: Record<string, unknown>,
): FieldSpec[] {
  return operationSpec(operation)
    .fields.filter((field) => field.kind !== "hidden")
    .filter(
      (field) =>
        operation !== "issue" ||
        ((field.key !== "p_public_message" || values.p_kind === "other") &&
          (field.key !== "p_received_cents" ||
            ["underpayment", "overpayment"].includes(String(values.p_kind)))),
    )
    .filter(
      (field) =>
        operation !== "payment" ||
        values.p_declaration ||
        field.key === "p_amount_cents",
    )
    .filter(
      (field) =>
        operation !== "advance" || field.key !== "p_target" || !values.p_target,
    )
    .map((field) =>
      operation === "issue" && field.key === "p_kind"
        ? {
            ...field,
            options: field.options?.filter((option) =>
              reportableIssueKinds(record(values.issue_order)).includes(
                option.value,
              ),
            ),
          }
        : field,
    )
    .map((field) =>
      operation === "issue" &&
      ["p_public_message", "p_received_cents"].includes(field.key)
        ? { ...field, required: true }
        : field,
    );
}
export function usesLongForm(
  operation: Operation,
  values: Record<string, unknown> = {},
) {
  const fields = visibleFields(operation, values);
  return (
    fields.length > 4 ||
    fields.some((field) => compositeKinds.has(field.kind ?? ""))
  );
}

/** Explain the next action when a required catalog or queue does not exist yet. */
export function operationPrerequisite(
  operation: Operation,
  configuration: Record<string, unknown>,
): string | undefined {
  const fields = operationSpec(operation).fields;
  const empty = (key: string) =>
    !Array.isArray(configuration[key]) || configuration[key].length === 0;
  for (const field of fields) {
    if (!field.required || !field.source || !empty(field.source)) continue;
    if (field.source === "categories")
      return "Create a category in Products before saving a product.";
    if (field.source === "products")
      return "Create a product in Products before recording this operation.";
  }
  if (
    fields.some(
      (field) => field.kind === "groups" || field.kind === "purchase-items",
    )
  ) {
    if (empty("products"))
      return "Create products in Products before configuring a combo or recording a purchase.";
  }
}
