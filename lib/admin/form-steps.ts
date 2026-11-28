import { operationSpec, type FieldSpec, type Operation } from "./operations";
export type FormStep = { title: string; fields: FieldSpec[] };
const compositeKinds = new Set([
  "groups",
  "consumables",
  "purchase-items",
  "hours",
  "exceptions",
]);
const layouts: Partial<Record<Operation, { title: string; keys: string[] }[]>> =
  {
    product: [
      {
        title: "Product details",
        keys: ["category_id", "sku", "name", "description"],
      },
      {
        title: "Image & pricing",
        keys: ["image_url", "unit_cost_cents", "supplement_cents"],
      },
      { title: "Ingredients & allergens", keys: ["ingredients", "allergens"] },
      {
        title: "Availability",
        keys: ["sort_order", "active", "track_inventory", "archived_at"],
      },
    ],
    combo: [
      { title: "Combo details", keys: ["name", "slug", "description"] },
      {
        title: "Pricing & availability",
        keys: ["base_price_cents", "active", "sort_order", "archived_at"],
      },
      { title: "Selection groups", keys: ["p_groups"] },
      { title: "Required consumables", keys: ["p_consumables"] },
    ],
    business: [
      { title: "Business details", keys: ["name", "pickup_instructions"] },
      {
        title: "Service & taxes",
        keys: [
          "operating_mode",
          "launch_ready",
          "tax_rate_bps",
          "tax_inclusive",
        ],
      },
      { title: "Reason for this change", keys: ["p_reason"] },
    ],
    payment: [
      {
        title: "Received funds",
        keys: [
          "p_amount_cents",
          "p_declaration",
          "p_payer_name",
          "p_bank_date",
        ],
      },
      {
        title: "Bank reference & review",
        keys: ["p_bank_reference", "p_acknowledge_duplicates"],
      },
    ],
    kitchenSettings: [
      {
        title: "Equipment capacity",
        keys: ["basket_count", "basket_capacity"],
      },
      {
        title: "Preparation times",
        keys: ["cook_seconds", "recovery_seconds", "pack_seconds"],
      },
      { title: "Wait limit & reason", keys: ["max_wait_minutes", "p_reason"] },
    ],
    policies: [
      {
        title: "Payment deadlines",
        keys: ["reservation_minutes", "review_minutes"],
      },
      {
        title: "Tracking & priority",
        keys: ["tracking_hours", "tracking_starts_at", "queue_policy"],
      },
      { title: "Reason for this change", keys: ["p_reason"] },
    ],
  };
export function visibleFields(
  operation: Operation,
  values: Record<string, unknown>,
): FieldSpec[] {
  return operationSpec(operation)
    .fields.filter((f) => f.kind !== "hidden")
    .filter(
      (f) =>
        operation !== "payment" ||
        values.p_declaration ||
        f.key === "p_amount_cents",
    )
    .filter(
      (f) =>
        operation !== "advance" || f.key !== "p_target" || !values.p_target,
    );
}
export function formSteps(
  operation: Operation,
  values: Record<string, unknown>,
): FormStep[] {
  const fields = visibleFields(operation, values);
  const layout = layouts[operation];
  if (layout)
    return layout
      .map((step) => ({
        title: step.title,
        fields: step.keys.flatMap((key) => fields.filter((f) => f.key === key)),
      }))
      .filter((step) => step.fields.length > 0);
  if (
    fields.length <= 4 &&
    !fields.some((f) => compositeKinds.has(f.kind ?? ""))
  )
    return [{ title: operationSpec(operation).title, fields }];
  const steps: FormStep[] = [];
  let chunk: FieldSpec[] = [];
  const flush = () => {
    if (chunk.length) {
      steps.push({ title: chunk[0].label, fields: chunk });
      chunk = [];
    }
  };
  for (const field of fields) {
    if (compositeKinds.has(field.kind ?? "")) {
      flush();
      steps.push({ title: field.label, fields: [field] });
    } else {
      chunk.push(field);
      if (chunk.length === 4) flush();
    }
  }
  flush();
  return steps.length
    ? steps
    : [{ title: operationSpec(operation).title, fields: [] }];
}
export function usesSheet(
  operation: Operation,
  values: Record<string, unknown> = {},
) {
  return (
    visibleFields(operation, values).length > 4 ||
    visibleFields(operation, values).some((f) =>
      compositeKinds.has(f.kind ?? ""),
    )
  );
}
