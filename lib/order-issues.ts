/** Customer-facing Spanish copy; backend RPC remains authoritative for balances. */
const messages: Record<string, string> = {
  payer_request:
    "Escribe nuevamente el nombre completo del titular de la cuenta desde la que hiciste la transferencia. No vuelvas a transferir.",
  payer_mismatch:
    "El titular indicado no coincide con la transferencia. Revisa y escribe el nombre completo correcto del titular. No vuelvas a transferir.",
  payment_missing:
    "No hemos localizado tu transferencia. Confirma el nombre completo del titular, el importe y la hora aproximada del pago. No vuelvas a transferir.",
  possible_duplicate:
    "Detectamos un posible pago duplicado. El equipo comprobará las transferencias y cualquier devolución que corresponda. No vuelvas a transferir; este aviso no confirma un reembolso.",
  late_payment:
    "Tu pago fue reportado después del vencimiento de la reserva. El equipo revisará el ingreso y la disponibilidad antes de confirmar el pedido. No vuelvas a transferir.",
  review_overdue:
    "La verificación de tu pago está tardando más de lo previsto. El equipo debe comprobar el ingreso antes de confirmar el pedido. No vuelvas a transferir.",
  vehicle_color:
    "Escribe nuevamente el color de tu vehículo para que podamos identificarte al entregar el pedido.",
  vehicle_model:
    "Escribe nuevamente la marca y el modelo de tu vehículo para que podamos identificarte al entregar el pedido.",
  vehicle_details:
    "Escribe nuevamente el color, la marca y el modelo de tu vehículo para que podamos identificarte al entregar el pedido.",
};
export function issuePreview(
  kind: string,
  orderNumber: unknown,
  totalCents: number,
  receivedCents?: number,
): string {
  const dollars = (value: number) => `$${(value / 100).toFixed(2)}`;
  let body = messages[kind];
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
  return body ? `⚠️ *Pedido #${orderNumber ?? ""}*\n\n${body}` : "";
}
