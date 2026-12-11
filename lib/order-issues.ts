import { orderNumber as displayOrderNumber } from "./order-number";
export const operationalIssueKinds = ["order_delay", "preparation_issue", "packing_issue", "pickup_issue"] as const;
export const isOperationalIssue = (kind: string) => operationalIssueKinds.some((value) => value === kind);

/** The stage is existing order truth, not another issue workflow state. */
export function operationalIssueMessage(kind: string, stage?: string) {
  if (kind === "order_delay") return ({
    queued: "Tu pedido está tardando más de lo previsto antes de entrar en preparación. Te avisaremos cuando avance. Gracias por tu paciencia 🧡",
    preparing: "La preparación de tu pedido está tardando más de lo previsto. Te avisaremos cuando avance. Gracias por tu paciencia 🧡",
    packing: "El empaque de tu pedido está tardando más de lo previsto. Te avisaremos cuando esté listo para recoger. Gracias por tu paciencia 🧡",
    ready: "La entrega de tu pedido está tardando más de lo previsto. Estamos revisando la recogida. Gracias por esperar 🧡",
  } as Record<string, string>)[stage ?? ""];
  return ({
    preparation_issue: "Estamos revisando un inconveniente con la preparación de tu pedido. Te avisaremos al resolverlo. Gracias por tu paciencia 🧡",
    packing_issue: "Detectamos un inconveniente al revisar el contenido o el empaque de tu pedido. Lo estamos revisando antes de entregártelo. Gracias por tu paciencia 🧡",
    pickup_issue: "Estamos revisando un inconveniente con la recogida de tu pedido. Te avisaremos al resolverlo. Gracias por esperar 🧡",
  } as Record<string, string>)[kind];
}

/** Customer-facing Spanish copy; backend RPC remains authoritative for balances. */
const messages: Record<string, string> = {
  payer_request:
    "Escribe solo el nombre completo correcto del titular. Ejemplo: Jefferson López. No hagas otra transferencia.",
  payer_mismatch:
    "El titular indicado no coincide con la transferencia. Escribe solo el nombre completo correcto. Ejemplo: Jefferson López. No hagas otra transferencia.",
  payment_missing:
    "No hemos localizado tu transferencia. Envía el titular, el importe y la hora aproximada en un solo mensaje, separados por punto y coma. Ejemplo: Alex Smith; $18.00; 9:30 p. m. No vuelvas a transferir.",
  possible_duplicate:
    "Detectamos un posible pago duplicado. El equipo comprobará las transferencias y cualquier devolución que corresponda. No vuelvas a transferir; este aviso no confirma un reembolso.",
  late_payment:
    "Tu pago fue reportado después del vencimiento de la reserva. El equipo revisará el ingreso y la disponibilidad antes de confirmar el pedido. No vuelvas a transferir.",
  review_overdue:
    "La verificación de tu pago está tardando más de lo previsto. El equipo debe comprobar el ingreso antes de confirmar el pedido. No vuelvas a transferir.",
  vehicle_color:
    "Escribe solo el color correcto de tu vehículo. Ejemplo: Blanco.",
  vehicle_model:
    "Escribe solo la marca y el modelo correctos de tu vehículo. Ejemplo: Toyota Corolla.",
  vehicle_details:
    "Escribe solo la marca, el modelo y el color, en un mensaje. Ejemplo: Toyota Corolla blanco.",
};
export function issuePreview(
  kind: string,
  orderNumber: unknown,
  totalCents: number,
  receivedCents?: number,
  stage?: string,
): string {
  const dollars = (value: number) => `$${(value / 100).toFixed(2)}`;
  let body = messages[kind] ?? operationalIssueMessage(kind, stage);
  if (kind === "underpayment" || kind === "overpayment") {
    if (
      receivedCents == null ||
      !Number.isSafeInteger(receivedCents) ||
      receivedCents <= 0 ||
      (kind === "underpayment"
        ? receivedCents >= totalCents
        : receivedCents <= totalCents)
    )
      return "";
    body =
      kind === "underpayment"
        ? `Recibimos ${dollars(receivedCents)} de los ${dollars(totalCents)} de tu pedido. Quedan ${dollars(totalCents - receivedCents)} pendientes. Transfiere únicamente ese saldo al mismo destinatario y pulsa «Ya pagué el saldo» después de completar la transferencia. El pedido se confirmará después de verificar el pago completo.`
        : `Recibimos ${dollars(receivedCents)} para tu pedido de ${dollars(totalCents)}. El excedente es ${dollars(receivedCents - totalCents)}. El equipo revisará cómo devolverlo. No vuelvas a transferir; este aviso no confirma un reembolso.`;
  }
  return body ? `⚠️ *Pedido #${displayOrderNumber(orderNumber)}*\n\n${body}` : "";
}
