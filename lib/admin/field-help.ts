import { originalCopy, type Copy } from "@/i18n/copy";
import type { FieldSpec } from "./operations";

const descriptions: Record<string, string> = {
  sku: "Unique internal product code.",
  slug: "Use lowercase letters, numbers, and hyphens.",
  p_slug: "Use lowercase letters, numbers, and hyphens.",
  image_url: "JPG, PNG, WebP, or GIF. Up to 5 MB.",
  unit_cost_cents: "Cost per unit, not the selling price.",
  sale_price_cents: "Use 0 for a free component.",
  price_adjustment_bps:
    "Negative discounts; positive adds a markup. Applied before product taxes, rounded per unit.",
  price_adjustment_cents:
    "Negative subtracts; positive adds to each combo total after taxes. Product taxes stay unchanged.",
  allergens: "An empty list does not mean allergen-free.",
  sort_order: "Lower numbers appear first.",
  p_sort_order: "Lower numbers appear first.",
  archived_at: "Hides the item from new orders. Clear to unarchive.",
  p_plan: "Leave blank for unplanned production.",
  p_receipt_path: "Reference or URL only; no file upload.",
  p_declaration: "Links this receipt to the customer’s Zelle declaration.",
  p_acknowledge_duplicates:
    "Confirm only after verifying that matching transfers are separate payments.",
  p_public_message: "Visible to the customer.",
  p_cause: "Determines the refund policy.",
  p_policy_exception:
    "Owner approval and a specific reason are required. This does not transfer money.",
  p_minutes: "Between 1 and 1440 minutes from now.",
  p_ready_at: "Changes of at least five minutes notify the customer.",
  launch_ready:
    "Confirm after configuring catalog, costs, stock, tax, hours, and payments.",
  recovery_seconds: "Time before a basket can be reused.",
  reservation_minutes: "How long an unpaid order holds stock.",
  review_minutes: "Time before a pending payment review is escalated.",
  logo_url: "PNG or WebP supports transparency. Up to 5 MB.",
  p_hours: "California time. Opening and closing are manual.",
  p_exceptions: "Override weekly hours for specific dates.",
  p_groups: "Set the required quantity and allowed products per group.",
  p_consumables: "Supplies consumed per combo, not customer selections.",
  p_body:
    "Keep required placeholders such as {order_number}, {total}, and {tracking_url} intact.",
  p_provider_message_id: "Required when marking a notification as sent.",
  selection_mode:
    "Fixed components are included automatically; customers choose the other products.",
  allow_repeats: "Allows choosing the same product more than once.",
  opens_at: "Split overnight service into separate days.",
  tax_rate_bps:
    "Applicable sales tax for this product. Use 0 to add no tax; this setting does not determine legal taxability.",
  tax_reserve_bps:
    "Internal budgeting estimate on positive profit after recorded costs and expenses. Never charged to customers; not a tax payment or operating expense.",
  tax_inclusive:
    "Enable to include this product tax in its selling price. Otherwise tax is added to the selling price.",
  track_inventory:
    "Reserve and deduct stock for this product when orders are accepted and prepared.",
  operating_mode:
    "Controls whether customers can place orders; opening also requires completed launch setup.",
  tracking_starts_at:
    "Choose which order event starts the tracking-validity period.",
  queue_policy:
    "Choose the order timestamp used to prioritize the kitchen queue.",
};

export function fieldHelp(field: FieldSpec): string | undefined {
  if (field.help !== undefined) return field.help || undefined;
  return descriptions[field.key];
}

const placeholders: Record<string, string> = {
  name: "e.g. Cheese churro",
  p_name: "e.g. Drinks",
  sku: "e.g. CH-001",
  slug: "e.g. family-combo",
  p_slug: "e.g. drinks",
  description: "Describe what is included and what makes it different…",
  ingredients: "e.g. Wheat flour, milk, cheese",
  allergens: "e.g. Wheat, milk",
  instagram_url: "https://www.instagram.com/your-business",
  email: "supplier@example.com",
  phone: "+15551234567",
  p_reference: "e.g. INV-001",
  p_bank_reference: "e.g. Bank transaction reference",
  p_receipt_path: "https://example.com/receipt.pdf",
  note: "Add delivery or ordering details…",
  p_note: "Add context for this production plan…",
  p_description: "e.g. Equipment maintenance",
  p_payer_name: "e.g. Alex Smith",
  p_public_message: "Explain the issue and the customer's next step…",
  p_internal_note: "Add staff-only context…",
  p_resolution: "Describe what was checked and how it was resolved…",
  pickup_instructions: "e.g. Collect your order at the front counter",
  headline: "e.g. Freshly made, ready to share",
  contact: "e.g. hello@example.com or +15551234567",
  allergen_notice:
    "Describe confirmed allergen information and cross-contact risks…",
  cancellation_policy: "Explain when cancellations or refunds are available…",
  p_recipient: "e.g. Your registered business name",
  p_identifier: "payments@example.com",
  p_instructions: "Explain how customers should complete payment…",
  p_body: "Your order {order_number} is ready. {tracking_url}",
  p_provider_message_id: "Paste the verified provider message ID",
};

export function fieldPlaceholder(
  field: FieldSpec,
  copy: Copy = originalCopy,
): string | undefined {
  if (field.placeholder !== undefined) return copy(field.placeholder);
  if (
    [
      "boolean",
      "hidden",
      "groups",
      "consumables",
      "purchase-items",
      "hours",
      "exceptions",
      "date",
      "datetime",
      "time",
    ].includes(field.kind ?? "")
  )
    return undefined;
  if (field.kind === "tags")
    return copy("Add {v0}…", { v0: copy(field.label).toLowerCase() });
  if (field.kind === "reason") return copy("Choose a reason or write your own");
  if (field.kind === "select")
    return copy("Choose {v0}", { v0: copy(field.label).toLowerCase() });
  if (field.kind === "integer")
    return field.key === "p_delta"
      ? copy("e.g. 10 or -2")
      : String(Math.max(1, field.min ?? 1));
  if (field.kind === "money") return "0.00";
  if (field.kind === "percent") return copy("e.g. 8.75");
  if (field.kind === "uuid") return copy("Paste an existing record ID");
  return copy(
    placeholders[field.key] ??
      (field.kind === "textarea"
        ? "Add relevant details…"
        : copy("Enter {v0}", { v0: copy(field.label).toLowerCase() })),
  );
}
