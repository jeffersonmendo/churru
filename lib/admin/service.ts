import { number, record, rows, text, type Row } from "./format";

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
