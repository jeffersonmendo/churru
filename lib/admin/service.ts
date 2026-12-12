import { number, record, rows, text, type Row } from "./format";
import { isTextIssue } from "../../bot/issues";
import { isOperationalIssue } from "../order-issues";

/** Match the backend's stage restrictions; this only controls presentation. */
export function reportableIssueKinds(order: Row) {
  const kinds = ["other"];
  if (
    order.payment_method === "zelle" &&
    ["awaiting_payment", "payment_review", "expired"].includes(
      text(order.status),
    )
  ) {
    kinds.unshift(
      "payment_missing",
      "underpayment",
      "overpayment",
      "possible_duplicate",
      "late_payment",
      "review_overdue",
    );
    if (pendingDeclarations(order).length)
      kinds.unshift("payer_request", "payer_mismatch");
  }
  if (order.status === "confirmed") {
    if (["queued", "preparing"].includes(text(order.kitchen_status)))
      kinds.unshift("order_delay", "preparation_issue");
    if (order.kitchen_status === "packing")
      kinds.unshift("order_delay", "packing_issue");
    if (order.kitchen_status === "ready")
      kinds.unshift(
        "vehicle_color",
        "vehicle_model",
        "vehicle_details",
        "order_delay",
        "pickup_issue",
      );
  }
  return kinds;
}

/** Sum repeated products in the supplied display scope, never historical or stock rows. */
export function orderCardComponents(order: Row) {
  const products = new Map<string, Row>();
  const components: Row[] = [];
  for (const component of rows(order.components)) {
    if ((component.category ?? component.category_slug) === "packaging")
      continue;
    const productId = text(component.product_id, "");
    const existing = productId ? products.get(productId) : undefined;
    if (existing) {
      existing.quantity =
        number(existing.quantity) + number(component.quantity);
    } else {
      const summary = { ...component };
      components.push(summary);
      if (productId) products.set(productId, summary);
    }
  }
  const rank = (component: Row) => {
    const category = text(component.category ?? component.category_slug);
    return ["churros", "drinks", "sauces"].indexOf(category);
  };
  return components.sort(
    (a, b) => (rank(a) < 0 ? 3 : rank(a)) - (rank(b) < 0 ? 3 : rank(b)),
  );
}

/** Each physical combo gets its own block, even when its choices match another. */
export function orderComboGroups(order: Row) {
  return rows(order.items).flatMap((item, index) => {
    const quantity = number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) return [];
    const itemId = text(item.id, String(index));
    const linked = rows(order.components).filter(
      (component) => component.order_item_id === item.id && item.id != null,
    );
    const components = orderCardComponents({
      components: linked.length
        ? linked.map((component) => ({
            ...component,
            quantity: number(component.quantity) / quantity,
          }))
        : rows(item.selections),
    });
    return Array.from({ length: quantity }, (_, unit) => ({
      id: `${itemId}:${unit}`,
      name: text(item.combo_name ?? item.name),
      quantity: 1,
      unitPriceCents: number(item.unit_price_cents),
      components,
    }));
  });
}

/** One derived focus and one operational action, not a second workflow state. */
export function serviceIssueFocus(order: Row) {
  const beforeAcceptance = [
    "awaiting_payment",
    "payment_review",
    "expired",
  ].includes(text(order.status));
  const atPickup =
    order.status === "confirmed" && order.kitchen_status === "ready";
  const candidates = rows(order.issues)
    .filter((issue) => !issue.resolved_at)
    .flatMap((issue) => {
      const kind = text(issue.kind);
      const vehicle = kind.startsWith("vehicle_");
      if (
        kind !== "other" &&
        !(isOperationalIssue(kind)
          ? order.status === "confirmed"
          : vehicle
            ? atPickup
            : beforeAcceptance)
      )
        return [];
      const waiting =
        (isTextIssue(kind) && !issue.responded_at) ||
        (kind === "underpayment" &&
          !issue.responded_at &&
          !pendingDeclarations(order).length);
      const mode = waiting
        ? ("wait" as const)
        : vehicle || isOperationalIssue(kind) || kind === "other"
          ? ("resolve" as const)
          : ("workflow" as const);
      return [{ issue, mode }];
    });
  const rank = { wait: 0, resolve: 1, workflow: 2 };
  return candidates.sort((a, b) => rank[a.mode] - rank[b.mode])[0];
}

export const serviceLanes = [
  {
    key: "confirmation",
    name: "Needs confirmation",
    description: "Check transfers or accept cash orders.",
    status: "payment_review",
  },
  {
    key: "queued",
    name: "In queue",
    description: "Accepted orders, in kitchen queue order.",
    status: "queued",
  },
  {
    key: "preparing",
    name: "Preparing",
    description: "Cook the products in this order.",
    status: "preparing",
  },
  {
    key: "packing",
    name: "Packing",
    description: "Pack and check the order before pickup.",
    status: "packing",
  },
  {
    key: "ready",
    name: "Ready for pickup",
    description: "Collect any balance before handing over.",
    status: "ready",
  },
] as const;
export type ServiceLane = (typeof serviceLanes)[number]["key"];

export function orderCardPresentation(order: Row) {
  const lane = serviceLane(order);
  const clock =
    lane === "ready"
      ? order.ready_at
      : lane === "packing"
        ? order.packing_at
        : lane === "preparing"
          ? order.preparation_started_at
          : lane === "queued"
            ? order.accepted_at
            : order.created_at;
  return {
    lane,
    products: lane === "preparing" || lane === "packing",
    payment: lane === "confirmation" || lane === "ready",
    customer: lane !== null,
    clock: text(clock, ""),
  };
}

export function serviceLane(order: Row): ServiceLane | null {
  if (["awaiting_payment", "payment_review"].includes(text(order.status)))
    return "confirmation";
  if (order.status !== "confirmed") return null;
  const stage = order.kitchen_status;
  return stage === "queued" ||
    stage === "preparing" ||
    stage === "packing" ||
    stage === "ready"
    ? stage
    : null;
}

export function serviceStageAction(order: Row) {
  if (order.status !== "confirmed") return null;
  switch (order.kitchen_status) {
    case "queued":
      return { target: "preparing", label: "Start preparing", disabled: false };
    case "preparing":
      return { target: "packing", label: "Start packing", disabled: false };
    case "packing":
      return { target: "ready", label: "Ready for pickup", disabled: false };
    case "ready":
      return {
        target: "delivered",
        label: "Mark delivered",
        disabled: number(order.balance_due_cents) > 0,
      };
    default:
      return null;
  }
}

/** New declarations start from the configured customer, not an earlier transfer's sender. */
export function declarationPayerName(order: Row) {
  return text(record(order.customer).name, "");
}

export function pendingDeclarations(order: Row) {
  return rows(order.declarations).filter(
    (d) => !d.status || d.status === "pending",
  );
}

/** Prefer the server balance; a fully covered order must never fall back to its total. */
export function declarationAmount(order: Row) {
  return typeof order.balance_due_cents === "number" &&
    Number.isFinite(order.balance_due_cents)
    ? Math.max(0, order.balance_due_cents)
    : Math.max(0, number(order.total_cents) - number(order.received_cents));
}

export function transferAction(order: Row) {
  if (
    order.payment_method !== "zelle" ||
    !["awaiting_payment", "payment_review", "expired"].includes(
      text(order.status),
    )
  )
    return null;
  if (pendingDeclarations(order).length) return "verify";
  if (declarationAmount(order) > 0) return "declare";
  return order.status === "payment_review" ? "review" : null;
}

export function kitchenLoad(orders: Row[], capacity: Row) {
  const units = (stage: string) =>
    orders
      .filter((o) => o.status === "confirmed" && o.kitchen_status === stage)
      .reduce(
        (sum, o) =>
          sum +
          rows(o.components)
            .filter(
              (c) => c.category === "churros" || c.category_slug === "churros",
            )
            .reduce((total, c) => total + number(c.quantity), 0),
        0,
      );
  return {
    preparing: units("preparing"),
    queued: units("queued"),
    capacity: number(capacity.basket_count) * number(capacity.basket_capacity),
  };
}
