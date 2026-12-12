import { money, type Menu, type Order, type Quote } from "./types";

export function selectionTitle(
  category: string | undefined,
  groupName: string,
  slot: number,
  quantity: number,
) {
  const noun =
    category === "churros"
      ? "churro"
      : category === "drinks"
        ? "bebida"
        : category === "sauces"
          ? "salsa"
          : null;
  if (!noun)
    return `Elige una opción de ${plain(groupName)}${quantity > 1 ? ` (${slot} de ${quantity})` : ""}`;
  if (quantity === 1) return `Elige tu ${noun}`;
  const ordinals =
    noun === "churro"
      ? ["primer", "segundo", "tercer", "cuarto", "quinto"]
      : ["primera", "segunda", "tercera", "cuarta", "quinta"];
  return ordinals[slot - 1]
    ? `Elige tu ${ordinals[slot - 1]} ${noun}`
    : `Elige tu ${noun} (${slot} de ${quantity})`;
}

export const labels: Record<string, string> = {
  open: "Abierto",
  closed: "Cerrado",
  paused: "Pedidos pausados",
  sold_out: "Agotado",
  temporarily_unavailable: "Disponibilidad temporalmente reservada",
  awaiting_payment: "Pendiente de pago",
  payment_review: "Pago en revisión",
  confirmed: "Confirmado",
  completed: "Entregado",
  expired: "Reserva vencida",
  cancelled: "Cancelado",
  no_show: "No retirado",
  queued: "En cola",
  preparing: "Preparando",
  packing: "Empacando",
  ready: "Listo para recoger",
  delivered: "Entregado",
  not_queued: "Todavía no entra a cocina",
  unpaid: "Pendiente",
  pending: "Pendiente",
  review: "En revisión",
  paid: "Pagado",
  partial: "Pago parcial",
  overpaid: "Pago de más",
  refunded: "Reembolsado",
  partially_refunded: "Reembolso parcial",
  cash: "Efectivo",
  zelle: "Zelle",
};
export const label = (value: string) => labels[value] ?? "Por consultar";
// Prevent customer/catalog text from opening formatting spans in WhatsApp.
export const plain = (value: string) => value.replace(/[*_~`]/g, "").trim();

/** Short picker labels only; receipts and stored product names stay unchanged. */
export function selectionProductName(name: string, category?: string) {
  const full = plain(name);
  if (category !== "churros") return full;
  const flavor = full.replace(/^churros?\s+(?:de\s+)?/i, "").trim();
  return flavor
    ? flavor.charAt(0).toLocaleUpperCase("es") + flavor.slice(1)
    : full;
}

export const time = (date: string, zone: string) => {
  if (!Number.isFinite(Date.parse(date))) return "por confirmar";
  return new Date(date).toLocaleTimeString("es-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "2-digit",
  });
};
export const readyForArrival = (order: Order) =>
  order.status === "confirmed" &&
  order.kitchen_status === "ready" &&
  !order.arrived_at;

export function trackingUrl(token: string, appUrl: string) {
  const origin = new URL(appUrl);
  if (
    origin.username ||
    origin.password ||
    !["http:", "https:"].includes(origin.protocol)
  )
    throw new Error("Configure a valid public application origin.");
  if (!/^[\w-]{43,128}$/.test(token))
    throw new Error("Invalid tracking token.");
  const url = new URL(`/track/${token}`, origin);
  url.searchParams.set("lang", "es");
  return url.toString();
}

/** Keep the receipt about the order; product prices are disclosed before selection. */
export function priceSummary(items: Quote["items"]) {
  return items
    .map((item) => {
      const lines = item.selections.map((s) => {
        const quantity = s.quantity * item.quantity;
        return `• ${quantity > 1 ? `${quantity} × ` : ""}${plain(s.name)}`;
      });
      const adjustment = (item.price_adjustment_cents ?? 0) * item.quantity;
      if (adjustment)
        lines.push(
          `• Ajuste del combo: ${adjustment > 0 ? "+" : ""}${money(adjustment)}`,
        );
      return `*${item.quantity > 1 ? `${item.quantity} × ` : ""}${plain(item.name)}* — ${money(item.unit_price_cents * item.quantity)}${lines.length ? `\n${lines.join("\n")}` : ""}`;
    })
    .join("\n\n");
}

/** Merge split shifts per weekday, then share schedules across matching days. */
export function businessHours(hours: Menu["hours"]) {
  const days = [
    "Domingo",
    "Lunes",
    "Martes",
    "Miércoles",
    "Jueves",
    "Viernes",
    "Sábado",
  ];
  const schedules = new Map<string, string[]>();
  for (let weekday = 0; weekday < days.length; weekday++) {
    const shifts = [
      ...new Set(
        hours
          .filter((h) => h.weekday === weekday)
          .map((h) => `${h.opens_at.slice(0, 5)}–${h.closes_at.slice(0, 5)}`),
      ),
    ]
      .sort()
      .join(" y ");
    if (!shifts) continue;
    schedules.set(shifts, [...(schedules.get(shifts) ?? []), days[weekday]]);
  }
  return [...schedules]
    .map(([shifts, names]) => `• ${names.join(", ")}: ${shifts}`)
    .join("\n");
}
