import { operationSpec, type FieldSpec, type Operation } from "./operations";
const compositeKinds = new Set([
  "groups",
  "consumables",
  "purchase-items",
  "hours",
  "exceptions",
]);
export function visibleFields(
  operation: Operation,
  values: Record<string, unknown>,
): FieldSpec[] {
  return operationSpec(operation)
    .fields.filter((field) => field.kind !== "hidden")
    .filter(
      (field) =>
        operation !== "payment" ||
        values.p_declaration ||
        field.key === "p_amount_cents",
    )
    .filter(
      (field) =>
        operation !== "advance" || field.key !== "p_target" || !values.p_target,
    );
}
export function usesSheet(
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
  components: unknown[] = [],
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
    if (operation === "batch") {
      if (!components.length)
        return "There are no queued components to cook. Confirm an order before starting a batch.";
    } else if (empty("products"))
      return "Create products in Products before configuring a combo or recording a purchase.";
  }
}
