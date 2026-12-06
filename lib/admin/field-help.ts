import { originalCopy, type Copy } from "@/i18n/copy";
import type { FieldSpec } from "./operations";

const descriptions: Record<string, string> = {
  name: "Use a clear name that staff and customers can recognize.",
  p_name: "Use a recognizable name so staff can find this record later.",
  category_id:
    "Choose a category you created. Create one from Products if the list is empty.",
  sku: "A unique internal product code, used to identify stock and purchases.",
  slug: "A unique URL identifier using lowercase letters, numbers, and hyphens.",
  p_slug:
    "A unique category identifier using lowercase letters, numbers, and hyphens.",
  description: "Describe what customers need to know about this item.",
  image_url:
    "Choose a JPG, PNG, WebP, or GIF image up to 5 MB. Changes apply when you save the product.",
  unit_cost_cents: "Your cost for one unit in USD, not its selling price.",
  p_unit_cost_cents: "The cost of one unit in USD. Enter dollars, not cents.",
  sale_price_cents:
    "Selling price per unit. Combo totals are calculated from the selected products and quantities. Use 0 for an intentionally free component.",
  tax_rate_bps:
    "Applicable sales tax for this product. Use 0 to add no tax; this setting does not determine legal taxability.",
  tax_reserve_bps:
    "Internal budgeting estimate on positive profit after recorded costs and expenses. Never charged to customers; not a tax payment or operating expense.",
  price_adjustment_bps:
    "Use a negative percentage for a discount, a positive percentage for a markup, or 0 for no adjustment. Applies to selected product selling prices before their taxes, rounded per unit. Product costs and stock quantities do not change.",
  price_adjustment_cents:
    "Enter a negative amount to subtract exactly that many dollars from each combo total after product taxes, or a positive amount to add it. For example, -2 changes $30 to $28. This is not converted to a percentage and does not change product taxes, costs, or inventory quantities.",
  ingredients: "Type a confirmed ingredient and press Enter to add its tag.",
  allergens:
    "Type a confirmed allergen and press Enter. An empty list does not mean allergen-free.",
  sort_order: "Lower numbers appear first in the catalog.",
  p_sort_order: "Lower numbers appear first when categories are listed.",
  active:
    "Allow this item in new purchases. Existing order snapshots stay unchanged.",
  track_inventory:
    "Reserve and deduct stock for this product when orders are accepted and prepared.",
  archived_at:
    "Set an archive date to hide this item from new purchases; clear it to unarchive.",
  p_product:
    "Choose an existing product. Create products in the catalog before recording stock operations.",
  p_kind:
    "Choose the movement or issue type that matches what actually happened.",
  p_quantity:
    "Enter the number of units, not the number of packages or batches.",
  p_date: "The business date for this record.",
  p_note:
    "Optional context for staff; this does not change inventory quantities.",
  p_plan:
    "Link an existing production plan by its ID, or leave blank for unplanned production.",
  email: "An email address staff can use to contact this supplier.",
  phone: "Include the country code when the phone number is international.",
  note: "Internal supplier notes, such as delivery arrangements or ordering details.",
  p_active:
    "Keep this supplier available for new purchases without changing past records.",
  p_supplier:
    "Choose an existing supplier, or leave blank if this purchase has no supplier record.",
  p_reference:
    "Optional external reference, such as an invoice or bank transaction number.",
  p_receipt_path:
    "Optional receipt location or URL. This field does not upload a file.",
  p_items:
    "Add real products or order components and their quantities before saving.",
  p_category:
    "Classify the operating expense. Inventory purchases are recorded separately.",
  p_description:
    "Describe the expense so it can be understood during a later review.",
  p_amount_cents:
    "Enter the actual amount in USD, using at most two decimal places.",
  p_declaration:
    "The existing customer declaration linked to this Zelle payment.",
  p_payer_name:
    "Use the payer name shown on the transfer or reported by the customer for a declaration.",
  p_bank_date: "The date shown by the bank; it cannot be in the future.",
  p_bank_reference:
    "The bank's reference for the verified transfer, if one is available.",
  p_acknowledge_duplicates:
    "Select only after checking that matching transfers are separate legitimate payments.",
  p_action:
    "Choose the outcome after checking the current order or delivery status.",
  p_public_message:
    "Explain the issue clearly. The customer can see this message.",
  p_internal_note:
    "Staff-only context. This note is never shown on the customer tracking page.",
  p_resolution: "Describe what was checked and how the issue was resolved.",
  p_no_show: "Use only when the customer did not collect the order.",
  p_cause:
    "Choose who caused the cancellation. Business problems are fully refundable; abuse and other cases require a specific reason and owner refund review.",
  p_policy_exception:
    "Only the owner may approve an exception or a manually reviewed refund. Enter a specific reason and the amount actually refunded; this never sends money.",
  p_minutes: "Extend the deadline from now; enter between 1 and 1440 minutes.",
  p_target: "Only the next valid kitchen stage can be applied.",
  p_ready_at:
    "A future estimated ready time. Significant changes notify the customer.",
  operating_mode:
    "Controls whether customers can place orders; opening also requires completed launch setup.",
  launch_ready:
    "Confirm only after catalog, costs, stock, tax, hours, and payments are configured.",
  tax_inclusive:
    "Enable to include this product tax in its selling price. Otherwise tax is added to the selling price.",
  pickup_instructions:
    "Customer-facing directions for finding and collecting an order.",
  basket_count:
    "The number of physical baskets available for concurrent cooking.",
  basket_capacity:
    "The safe number of churros that fit in one basket at the same time.",
  cook_seconds: "Measured cooking duration for churros, in seconds.",
  recovery_seconds:
    "Recovery time before a completed basket can be used again, in seconds.",
  pack_seconds: "Estimated time to pack an order, in seconds.",
  max_wait_minutes:
    "The maximum estimated wait allowed for new orders, in minutes.",
  reservation_minutes:
    "How long a new unpaid order keeps its stock reservation.",
  review_minutes:
    "How long a declared payment can remain in review before escalation.",
  tracking_hours: "How long the customer's tracking link remains valid.",
  tracking_starts_at:
    "Choose which order event starts the tracking-validity period.",
  queue_policy:
    "Choose the order timestamp used to prioritize the kitchen queue.",
  headline: "The main heading shown on the public homepage.",
  logo_url:
    "Choose a JPG, PNG, WebP, or GIF logo up to 5 MB. Transparent PNG or WebP preserves your logo's background. Changes apply when you save.",
  contact:
    "Public contact details customers may use. Do not include private credentials.",
  instagram_url:
    "The full HTTP or HTTPS URL of the business's Instagram profile.",
  allergen_notice:
    "The general allergen notice displayed to customers; confirm its wording before publishing.",
  cancellation_policy:
    "Explain your cancellation and refund terms to customers.",
  p_method:
    "Choose the payment method to configure; existing orders keep their payment instructions.",
  p_enabled:
    "Allow this payment method or message template to be used for new events.",
  p_recipient:
    "The actual recipient name customers should verify before sending a Zelle payment.",
  p_identifier:
    "Your real Zelle email address or recipient identifier; never enter a bank password.",
  p_instructions:
    "Customer-facing payment steps. Never include credentials or private banking data.",
  p_hours:
    "Publish expected service windows in California time. Open and close the business manually; the clock does not stop sales.",
  p_exceptions:
    "Optional date-specific closures or opening windows that override weekly hours.",
  p_groups:
    "Define what each combo includes and the products allowed in every group.",
  p_consumables:
    "Optional packaging or supplies consumed per combo; these are not customer selections.",
  p_event_type: "Choose the transactional event that uses this message.",
  p_body:
    "Keep required placeholders such as {order_number}, {total}, and {tracking_url} intact.",
  p_provider_message_id:
    "The provider's verified message ID; required when marking a notification as sent.",
  quantity: "The required number of units for this group or line.",
  selection_mode:
    "Customer selects allows choices; Fixed component requires exactly one allowed product.",
  allow_repeats:
    "Allow the same product to fill more than one selection in this group.",
  weekday: "The weekday this opening window applies to.",
  local_date:
    "The date whose schedule will override the weekly opening windows.",
  closed:
    "Close for the entire date; otherwise provide an opening and closing time.",
  opens_at:
    "Opening time. Split overnight service into separate dates or days.",
  closes_at: "Closing time; it must be later than the opening time.",
  product_id: "Choose an existing catalog product for this line.",
};

export function fieldHelp(field: FieldSpec): string | undefined {
  if (field.help) return field.help;
  if (field.kind === "reason")
    return "Choose a common reason, write your own, or leave blank. This is optional audit context.";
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
