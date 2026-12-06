import { rows, text, type Row } from "./format";

export const trackingStages = [
  "received",
  "confirmed",
  "preparing",
  "packing",
  "ready",
  "delivered",
] as const;
export type TrackingStage = (typeof trackingStages)[number];

const stageDates: Record<TrackingStage, string> = {
  received: "created_at",
  confirmed: "accepted_at",
  preparing: "preparation_started_at",
  packing: "packing_at",
  ready: "ready_at",
  delivered: "delivered_at",
};

function timestamp(value: unknown) {
  return typeof value === "string" ? Date.parse(value) : NaN;
}

export function trackingProgress(order: Row) {
  const terminal = ["cancelled", "expired", "no_show"].includes(
    text(order.status),
  );
  const kitchen = trackingStages.indexOf(order.kitchen_status as TrackingStage);
  const current = terminal
    ? -1
    : order.status === "completed" || order.kitchen_status === "delivered"
      ? 5
      : kitchen >= 2
        ? kitchen
        : order.status === "confirmed"
          ? 1
          : 0;
  const events = rows(order.events);
  const stages = trackingStages.map((stage, index) => {
    const event = events.find((event) => event.type === stage);
    const date = order[stageDates[stage]] ?? event?.created_at;
    const at = Number.isFinite(timestamp(date)) ? text(date) : undefined;
    return {
      stage,
      at,
      done: terminal ? Boolean(at) : index < current,
      current: index === current,
    };
  });
  return { terminal, current, stages };
}

export function trackingEstimate(order: Row, now: number) {
  if (
    order.status !== "confirmed" ||
    !["queued", "preparing", "packing"].includes(text(order.kitchen_status))
  )
    return { kind: "none" } as const;
  const ready = timestamp(order.estimated_ready_at);
  if (!Number.isFinite(ready)) return { kind: "pending" } as const;
  const minutes = Math.ceil((ready - now) / 60000);
  return minutes > 0
    ? ({ kind: "minutes", minutes } as const)
    : ({ kind: "delayed" } as const);
}

export function trackingTime(
  value: unknown,
  locale: string,
  includeDate = false,
) {
  const date = timestamp(value);
  if (!Number.isFinite(date)) return "—";
  return (
    new Intl.DateTimeFormat(locale, {
      timeZone: "America/Los_Angeles",
      ...(includeDate ? ({ month: "short", day: "numeric" } as const) : {}),
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })
      .formatToParts(date)
      .map((part) =>
        part.type === "dayPeriod"
          ? part.value.replace(/[.\s]/g, "").toUpperCase()
          : part.value,
      )
      .join("")
      // Node and browsers can use different ICU spaces before AM/PM.
      .replace(/[\u00a0\u202f]/g, " ")
  );
}
