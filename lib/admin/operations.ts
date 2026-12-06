import { originalCopy, type Copy } from "@/i18n/copy";
import { fieldHelp } from "./field-help";
import type { ImageBucket } from "./images";
import type { Database, Json } from "@/lib/database.types";
export type FieldKind =
  | "text"
  | "textarea"
  | "reason"
  | "email"
  | "tel"
  | "tags"
  | "url"
  | "image"
  | "integer"
  | "money"
  | "percent"
  | "boolean"
  | "select"
  | "date"
  | "datetime"
  | "time"
  | "uuid"
  | "hidden"
  | "groups"
  | "consumables"
  | "purchase-items"
  | "hours"
  | "exceptions";
export type Option = { value: string; label: string };
export type FieldSpec = {
  key: string;
  label: string;
  kind?: FieldKind;
  required?: boolean;
  options?: Option[];
  source?: "products" | "categories" | "suppliers";
  help?: string;
  placeholder?: string;
  default?: Json;
  min?: number;
  max?: number;
  image?: { bucket: ImageBucket; fit?: "cover" | "contain" };
};
export type OperationSpec = {
  title: string;
  description: string;
  rpc: keyof Database["api"]["Functions"];
  fields: FieldSpec[];
  confirm?: boolean;
  roles?: ("owner" | "admin" | "kitchen" | "pickup")[];
};
const f = (
  key: string,
  label: string,
  kind: FieldKind = "text",
  extra: Partial<FieldSpec> = {},
): FieldSpec => ({
  key,
  label,
  kind,
  required: true,
  help: fieldHelp({ key, label, kind }),
  ...extra,
});
const choose = (...values: string[]) =>
  values.map((v) => ({
    value: v,
    label: v.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()),
  }));
const reason = f("p_reason", "Reason", "reason", {
  required: false,
  options: choose(
    "routine_update",
    "correction",
    "customer_request",
    "stock_count",
    "damaged_product",
    "operational_change",
  ),
  help: "Choose a common reason, write your own, or leave it blank. Saved in the activity log.",
});
const order = f("p_order", "Order ID", "hidden");
const product = f("p_product", "Product", "select", { source: "products" });
const amount = f("p_amount_cents", "Amount (USD)", "money", { min: 1 });
const date = f("p_date", "Date", "date");
const quantity = f("p_quantity", "Quantity", "integer", { min: 1 });
export const operations = {
  category: {
    title: "Add category",
    description: "Organize your catalog without affecting historical orders.",
    rpc: "admin_save_category",
    fields: [
      f("p_id", "ID", "hidden", { required: false }),
      f("p_name", "Name"),
      f("p_slug", "URL slug"),
      f("p_sort_order", "Display order", "integer", { default: 0 }),
    ],
  },
  product: {
    title: "Save product",
    description:
      "Changes apply to future purchases. Accepted orders retain their original details.",
    rpc: "admin_save_product",
    fields: [
      f("p_id", "ID", "hidden", { required: false }),
      f("category_id", "Category", "select", { source: "categories" }),
      f("sku", "SKU"),
      f("name", "Name", "text", { placeholder: "e.g. Cheese churro" }),
      f("description", "Description", "textarea", { required: false }),
      f("image_url", "Product image", "image", {
        required: false,
        image: { bucket: "product-images" },
      }),
      f("unit_cost_cents", "Unit cost (USD)", "money", { default: "0.00" }),
      f("sale_price_cents", "Selling price (USD)", "money"),
      f("tax_rate_bps", "Product tax rate (%)", "percent", { default: "0.00" }),
      f("tax_inclusive", "Tax included in selling price", "boolean", {
        default: false,
      }),
      f("ingredients", "Ingredients", "tags", {
        required: false,
      }),
      f("allergens", "Allergens", "tags", {
        required: false,
      }),
      f("sort_order", "Display order", "integer", { default: 0 }),
      f("active", "Available in the catalog", "boolean", { default: true }),
      f("track_inventory", "Track inventory", "boolean", { default: true }),
      f("archived_at", "Archive date", "datetime", {
        required: false,
      }),
    ],
  },
  combo: {
    title: "Save combo",
    description:
      "Define exact selection quantities and real components. Changes never rewrite existing orders.",
    rpc: "admin_save_combo",
    fields: [
      f("p_id", "ID", "hidden", { required: false }),
      f("name", "Name", "text", { placeholder: "e.g. Family combo" }),
      f("slug", "URL slug"),
      f("description", "Description", "textarea", { required: false }),
      f("price_adjustment_bps", "Combo price adjustment (%)", "percent", {
        default: "0.00",
        min: -100,
        max: 100,
      }),
      f("price_adjustment_cents", "Combo price adjustment (USD)", "money", {
        default: "0.00",
        min: -2147483647,
      }),
      f("active", "Active", "boolean", { default: false }),
      f("sort_order", "Display order", "integer", { default: 0 }),
      f("archived_at", "Archive date", "datetime", {
        required: false,
      }),
      f("p_groups", "Selection groups", "groups"),
      f("p_consumables", "Required consumables", "consumables", {
        required: false,
        default: [],
      }),
    ],
  },
  inventory: {
    title: "Adjust inventory",
    description: "Every adjustment is recorded. Held units cannot be removed.",
    rpc: "admin_adjust_inventory",
    fields: [
      product,
      f("p_kind", "Movement", "select", {
        options: choose("restock", "adjustment", "waste", "internal_use"),
      }),
      f("p_delta", "Unit change", "integer", {
        help: "Positive adds stock. Negative removes stock. Waste/internal use must be negative.",
      }),
      f("p_unit_cost_cents", "Cost per added unit (USD)", "money", {
        required: false,
      }),
      reason,
    ],
  },
  plan: {
    title: "Plan production",
    description:
      "A plan does not add inventory. Record actual production separately.",
    rpc: "admin_plan_production",
    fields: [
      date,
      product,
      f("p_quantity", "Planned quantity", "integer", { min: 0 }),
      f("p_note", "Note", "textarea", { required: false }),
    ],
  },
  production: {
    title: "Record production",
    description: "Adds the actual completed units and records their cost.",
    rpc: "admin_record_production",
    fields: [
      product,
      quantity,
      f("p_unit_cost_cents", "Cost per unit (USD)", "money"),
      f("p_plan", "Plan ID (optional)", "uuid", { required: false }),
    ],
  },
  supplier: {
    title: "Save supplier",
    description: "Keep your supplier details in one place.",
    rpc: "admin_save_supplier",
    fields: [
      f("p_id", "ID", "hidden", { required: false }),
      f("p_name", "Supplier name", "text", {
        placeholder: "e.g. Local supplier",
      }),
      f("email", "Email", "email", { required: false }),
      f("phone", "Phone", "tel", { required: false }),
      f("note", "Notes", "textarea", { required: false }),
      f("p_active", "Active", "boolean", { default: true }),
    ],
  },
  purchase: {
    title: "Record inventory purchase",
    description:
      "Restocks inventory and captures purchase cost. Do not also enter it as an operating expense.",
    rpc: "admin_record_purchase",
    fields: [
      f("p_supplier", "Supplier", "select", {
        source: "suppliers",
        required: false,
      }),
      date,
      f("p_reference", "Reference", "text", { required: false }),
      f("p_receipt_path", "Receipt reference / URL", "text", {
        required: false,
      }),
      f("p_items", "Purchase items", "purchase-items"),
    ],
  },
  expense: {
    title: "Record operating expense",
    description:
      "Do not duplicate inventory purchases or costs already included in product unit costs.",
    rpc: "admin_record_expense",
    fields: [
      f("p_category", "Category", "select", {
        options: choose(
          "ingredients",
          "oil",
          "gas",
          "maintenance",
          "permits",
          "insurance",
          "infrastructure",
          "other",
        ),
      }),
      f("p_description", "Description"),
      amount,
      date,
      f("p_receipt_path", "Receipt reference / URL", "text", {
        required: false,
      }),
    ],
  },
  payment: {
    title: "Verify received payment",
    description:
      "Check the actual funds in your bank before recording a Zelle receipt. Cash must equal the outstanding balance.",
    rpc: "admin_record_payment",
    confirm: true,
    roles: ["owner", "admin", "pickup"],
    fields: [
      order,
      amount,
      f("p_declaration", "Declaration ID (Zelle)", "uuid", { required: false }),
      f("p_payer_name", "Verified payer name", "text", { required: false }),
      f("p_bank_date", "Bank date", "date", { required: false }),
      f("p_bank_reference", "Bank reference", "text", { required: false }),
      f(
        "p_acknowledge_duplicates",
        "I checked the bank and confirm any matching transfer is legitimate",
        "boolean",
        { default: false },
      ),
    ],
  },
  declareZelle: {
    title: "Record customer transfer declaration",
    description:
      "Record what the customer reported. This does not verify the money or confirm the order.",
    rpc: "admin_record_zelle_declaration",
    fields: [
      order,
      f("p_payer_name", "Transfer sender", "text", {
        help: "Uses the saved customer name. Change it only if someone else sent this transfer; the change applies to this transfer only.",
      }),
      {
        ...amount,
        label: "Transfer amount",
        help: "Only change this amount if the customer transferred a different amount.",
      },
    ],
  },
  refund: {
    title: "Record completed refund",
    description:
      "Record only a refund already completed outside Churru. Standard cancellation limits apply; an exception requires owner approval and a specific reason. This does not transfer money.",
    rpc: "admin_record_refund",
    confirm: true,
    fields: [
      order,
      amount,
      {
        ...reason,
        options: choose(
          "customer_request",
          "business_issue",
          "overpayment_return",
          "duplicate_payment",
          "owner_approved_exception",
          "manual_review",
          "other",
        ),
      },
      f("p_reference", "Bank reference", "text", { required: false }),
      f("p_policy_exception", "Owner-approved policy exception", "boolean", {
        default: false,
        required: false,
      }),
    ],
  },
  review: {
    title: "Resolve payment review",
    description:
      "Verify funds and stock before accepting. A cancellation may still require a separate refund.",
    rpc: "admin_resolve_payment_review",
    confirm: true,
    fields: [
      order,
      f("p_action", "Resolution", "select", {
        options: choose("accept", "cancel"),
      }),
      f("p_cause", "Cancellation cause", "select", {
        required: false,
        options: [
          {
            value: "customer_request",
            label: "Customer cancellation / no-show",
          },
          { value: "business_issue", label: "Business problem" },
          { value: "manual_review", label: "Abuse / other manual review" },
        ],
        help: "Required only when cancelling the payment review. This determines the refund policy; accepting keeps the order active.",
      }),
      reason,
    ],
  },
  issue: {
    title: "Report order issue",
    description:
      "Select the issue and send the generated instructions. Internal notes stay private.",
    rpc: "admin_report_issue",
    fields: [
      order,
      f("p_kind", "Issue type", "select", {
        options: choose(
          "payment_missing",
          "payer_request",
          "payer_mismatch",
          "underpayment",
          "overpayment",
          "possible_duplicate",
          "late_payment",
          "review_overdue",
          "vehicle_color",
          "vehicle_model",
          "vehicle_details",
          "other",
        ),
      }),
      f("p_received_cents", "Total bank amount received (USD)", "money", {
        required: false,
        min: 1,
        help: "Confirm the cumulative amount actually received today from the declared payer. This records verified funds, not a customer claim. For another bank date or a different payer, use Record payment first.",
      }),
      f("p_public_message", "Customer-facing message", "textarea", {
        required: false,
      }),
      f("p_internal_note", "Internal note", "textarea", { required: false }),
    ],
  },
  resolveIssue: {
    title: "Resolve issue",
    description: "Keep a clear record of how the issue was resolved.",
    rpc: "admin_resolve_issue",
    fields: [
      f("p_issue", "Issue ID", "hidden"),
      f("p_resolution", "Resolution", "textarea"),
    ],
  },
  cancel: {
    title: "Cancel order",
    description:
      "Customer cancellation: 50% refundable before preparation, no standard refund after it starts. Business problems: 100%. Abuse or other cases need manual review. Cancellation never transfers money.",
    rpc: "admin_cancel_order",
    confirm: true,
    fields: [
      order,
      f("p_cause", "Cancellation cause", "select", {
        options: [
          {
            value: "customer_request",
            label: "Customer cancellation / no-show",
          },
          { value: "business_issue", label: "Business problem" },
          { value: "manual_review", label: "Abuse / other manual review" },
        ],
      }),
      {
        ...reason,
        options: choose(
          "customer_changed_mind",
          "customer_unavailable",
          "stock_unavailable",
          "equipment_failure",
          "service_issue",
          "suspected_abuse",
          "other",
        ),
      },
      f("p_no_show", "Mark as not collected", "boolean", { default: false }),
    ],
  },
  extend: {
    title: "Extend reservation",
    description:
      "Extend an active unpaid hold or its administrative payment-review deadline.",
    rpc: "admin_extend_reservation",
    fields: [
      order,
      f("p_minutes", "Minutes from now", "integer", {
        min: 1,
        max: 1440,
        default: 10,
      }),
      reason,
    ],
  },
  revoke: {
    title: "Revoke tracking link",
    description:
      "The existing customer link will immediately stop showing the order.",
    rpc: "admin_revoke_tracking",
    confirm: true,
    fields: [order, reason],
  },
  advance: {
    title: "Update kitchen stage",
    description:
      "Only the next valid stage is accepted. Delivery requires verified payment.",
    rpc: "admin_advance_order",
    roles: ["owner", "admin", "kitchen", "pickup"],
    fields: [
      order,
      f("p_target", "Stage", "select", {
        options: choose("preparing", "packing", "ready", "delivered"),
      }),
    ],
  },
  eta: {
    title: "Update preparation estimate",
    description: "Changes of at least five minutes create a customer update.",
    rpc: "admin_set_eta",
    roles: ["owner", "admin", "kitchen"],
    fields: [order, f("p_ready_at", "Expected ready time", "datetime"), reason],
  },
  customer: {
    title: "Edit customer",
    description:
      "Update the customer name or block new orders. Existing orders and payment records are preserved.",
    rpc: "admin_save_customer",
    fields: [
      f("p_customer", "Customer", "hidden"),
      f("p_name", "Customer name", "text", { required: false, max: 120 }),
      f("p_blocked", "Block new orders", "boolean", {
        default: false,
        help: "Prevents new orders from this phone number. Existing orders are not cancelled.",
      }),
    ],
  },
  manualCash: {
    title: "Accept manual cash order",
    description:
      "Confirm the customer has agreed to this order. Payment is collected during pickup.",
    rpc: "admin_accept_manual_cash",
    fields: [order, reason],
  },
  business: {
    title: "Business operation",
    description:
      "Open only after the menu, tax, hours, costs, stock and payment details are ready.",
    rpc: "admin_configure_business",
    fields: [
      f("name", "Business name", "text", {
        placeholder: "e.g. Your business name",
      }),
      f("operating_mode", "Operation", "select", {
        options: choose("open", "paused", "closed", "sold_out"),
      }),
      f("launch_ready", "Launch setup is complete", "boolean", {
        default: false,
      }),
      f("tax_reserve_bps", "Internal tax reserve (%)", "percent", {
        default: "20.00",
      }),
      f("pickup_instructions", "Pickup instructions", "textarea", {
        required: false,
      }),
      reason,
    ],
  },
  kitchenSettings: {
    title: "Kitchen capacity",
    description:
      "Use measured capacity and safe cooking times for your actual equipment.",
    rpc: "admin_configure_business",
    fields: [
      f("basket_count", "Number of baskets", "integer", { min: 1, max: 20 }),
      f("basket_capacity", "Churros per basket", "integer", {
        min: 1,
        max: 100,
      }),
      f("cook_seconds", "Cooking time (seconds)", "integer", {
        min: 1,
        max: 7200,
      }),
      f("recovery_seconds", "Recovery time (seconds)", "integer", {
        min: 0,
        max: 3600,
      }),
      f("pack_seconds", "Packing time (seconds)", "integer", {
        min: 0,
        max: 3600,
      }),
      f("max_wait_minutes", "Maximum wait (minutes)", "integer", {
        min: 1,
        max: 480,
      }),
      reason,
    ],
  },
  policies: {
    title: "Reservation & tracking policies",
    description:
      "These settings apply to new orders; existing order snapshots remain unchanged.",
    rpc: "admin_configure_business",
    fields: [
      f("reservation_minutes", "Unpaid reservation (minutes)", "integer", {
        min: 1,
        max: 120,
      }),
      f("review_minutes", "Review escalation (minutes)", "integer", {
        min: 1,
        max: 1440,
      }),
      f("tracking_hours", "Tracking validity (hours)", "integer", {
        min: 1,
        max: 168,
      }),
      f("tracking_starts_at", "Tracking starts", "select", {
        options: choose("created_at", "completed_at"),
      }),
      f("queue_policy", "Kitchen priority", "select", {
        options: choose("accepted_at", "created_at"),
      }),
      reason,
    ],
  },
  brand: {
    title: "Website & brand",
    description:
      "Public information only. Never put credentials or private data in these fields.",
    rpc: "admin_configure_business",
    fields: [
      f("headline", "Homepage headline", "text", { required: false }),
      f("description", "Homepage description", "textarea", { required: false }),
      f("logo_url", "Logo", "image", {
        required: false,
        image: { bucket: "brand-images", fit: "contain" },
      }),
      f("contact", "Public contact", "text", { required: false }),
      f("instagram_url", "Instagram URL", "url", { required: false }),
      f("allergen_notice", "Allergen notice", "textarea", { required: false }),
      f("cancellation_policy", "Cancellation & refund policy", "textarea", {
        required: false,
      }),
      reason,
    ],
  },
  paymentSettings: {
    title: "Payment method settings",
    description:
      "Existing orders keep their original payment instructions. Never store bank passwords here.",
    rpc: "admin_configure_payment",
    fields: [
      f("p_method", "Method", "select", { options: choose("zelle", "cash") }),
      f("p_enabled", "Enabled", "boolean", { default: false }),
      f("p_recipient", "Recipient", "text", { required: false }),
      f("p_identifier", "Zelle email / identifier", "text", {
        required: false,
      }),
      f("p_instructions", "Payment instructions", "textarea", {
        required: false,
      }),
      reason,
    ],
  },
  hours: {
    title: "Business hours",
    description:
      "Publish expected hours in California time. Date exceptions override weekly hours. Opening and closing are manual, not controlled by the clock.",
    rpc: "admin_set_hours",
    fields: [
      f("p_hours", "Weekly hours", "hours"),
      f("p_exceptions", "Date exceptions", "exceptions", {
        required: false,
        default: [],
      }),
      reason,
    ],
  },
  template: {
    title: "Transactional message",
    description:
      "Editable text is not a paid WhatsApp template. Keep {order_number}, {total}, and {tracking_url} placeholders when needed.",
    rpc: "admin_set_message_template",
    fields: [
      f("p_event_type", "Event", "select", {
        options: choose(
          "received",
          "confirmed",
          "payment_declared",
          "payment_verified",
          "payment_method_changed",
          "payer_corrected",
          "preparing",
          "packing",
          "ready",
          "customer_arrived",
          "delivered",
          "eta_updated",
          "issue_reported",
          "issue_resolved",
          "cancelled",
          "expired",
          "no_show",
          "refund_recorded",
        ),
      }),
      f("p_body", "Message", "textarea"),
      f("p_enabled", "Enabled", "boolean", { default: true }),
    ],
  },
  notification: {
    title: "Reconcile delivery outcome",
    description:
      "Check the provider before retrying an uncertain message to avoid sending it twice.",
    rpc: "admin_resolve_notification",
    confirm: true,
    fields: [
      f("p_notification", "Notification ID", "hidden"),
      f("p_action", "Resolution", "select", {
        options: choose("retry", "sent", "skip"),
      }),
      f("p_provider_message_id", "Provider message ID", "text", {
        required: false,
      }),
      reason,
    ],
  },
} satisfies Record<string, OperationSpec>;
export type Operation = keyof typeof operations;
export function operationSpec(
  name: Operation,
  copy: Copy = originalCopy,
): OperationSpec {
  const spec: OperationSpec = operations[name];
  if (copy === originalCopy) return spec;
  return {
    ...spec,
    title: copy(spec.title),
    description: copy(spec.description),
    fields: spec.fields.map((field) => localizeField(field, copy)),
  };
}

export function localizeField(field: FieldSpec, copy: Copy): FieldSpec {
  return {
    ...field,
    label: copy(field.label),
    help: field.help ? copy(field.help) : undefined,
    placeholder: field.placeholder ? copy(field.placeholder) : undefined,
    options: field.options?.map((option) => ({
      ...option,
      label: copy(option.label),
    })),
  };
}
