import { orderNumber as displayOrderNumber } from "../lib/order-number";
import { isOperationalIssue } from "../lib/order-issues";
import { label } from "./presentation";
import { money, type Order } from "./types";

export const payerCorrectionPrompt =
  "*Corrige el titular de la transferencia* 👤\n\nEscribe solo el nombre completo correcto.\n_Ejemplo: Jefferson López._\n_No hagas otra transferencia._";

const requests: Record<string, { title: string; prompt: string; acknowledgement: string }> = {
  payer_request: {
    title: "Corregir titular",
    prompt: payerCorrectionPrompt,
    acknowledgement: "✅ *Actualizamos el titular para revisión.*\n*NO vuelvas a transferir.*",
  },
  payer_mismatch: {
    title: "Corregir titular",
    prompt: payerCorrectionPrompt,
    acknowledgement: "✅ *Actualizamos el titular para revisión.*\n*NO vuelvas a transferir.*",
  },
  payment_missing: {
    title: "Datos de transferencia",
    prompt: "🔎 Envía el titular, el importe y la hora aproximada en un solo mensaje, separados por punto y coma.\n_Ejemplo: Alex Smith; $18.00; 9:30 p. m._\n*No vuelvas a transferir.*",
    acknowledgement: "🔎 Registramos los datos de tu transferencia para revisión. *No vuelvas a transferir.*",
  },
  vehicle_color: {
    title: "Corregir color",
    prompt: "🚗 Escribe solo el color correcto de tu vehículo.\n_Ejemplo: Blanco._",
    acknowledgement: "🚗 Actualizamos el color de tu vehículo. Gracias, así podremos identificarte mejor 🧡",
  },
  vehicle_model: {
    title: "Corregir modelo",
    prompt: "🚗 Escribe solo la marca y el modelo correctos de tu vehículo.\n_Ejemplo: Toyota Corolla._",
    acknowledgement: "🚗 Actualizamos la marca y el modelo de tu vehículo 🧡",
  },
  vehicle_details: {
    title: "Corregir vehículo",
    prompt: "🚗 Escribe solo la marca, el modelo y el color, en un mensaje.\n_Ejemplo: Toyota Corolla blanco._",
    acknowledgement: "🚗 Actualizamos los datos de tu vehículo para la entrega 🧡",
  },
};

export const isTextIssue = (kind: string) => Object.hasOwn(requests, kind);
export const issueActionTitle = (kind: string) =>
  kind === "underpayment" ? "Ya pagué el saldo" : requests[kind]?.title;
export const issueResponsePrompt = (kind: string, orderNumber: number) =>
  `${requests[kind]?.prompt ?? "Escribe el dato solicitado."}\n\n_Pedido #${displayOrderNumber(orderNumber)}_`;
export const issueAcknowledgement = (kind: string) =>
  requests[kind]?.acknowledgement ?? "✅ Registramos tu respuesta para revisión.";

/** An explicit format avoids silently accepting only a name as payment evidence. */
export function validPaymentSearchResponse(text: string) {
  const parts = text.trim().split(/[;\n]/).map((part) => part.trim());
  return parts.length === 3 && parts[0].length >= 3 && parts[0].length <= 120 &&
    /\p{L}/u.test(parts[0]) && /^\$?\s*\d+(?:[.,]\d{1,2})?$/.test(parts[1]) &&
    Number(parts[1].replace(/[$\s]/g, "").replace(",", ".")) > 0 &&
    /^(?:[01]?\d|2[0-3])(?::[0-5]\d)?(?:\s*[ap]\.?\s*m\.?)?$/i.test(parts[2]);
}

/** Manual closure describes the issue; financial claims require current ledger facts. */
export function issueResolutionText(kind: string | undefined, order: Order, reportedStage?: string) {
  const received = order.received_cents;
  const refunded = order.refunded_cents ?? 0;
  const verified = received !== undefined && received > 0 && received >= order.total_cents &&
    received - refunded >= order.total_cents &&
    ["paid", "overpaid", "partially_refunded"].includes(order.payment_status);
  const refund = refunded > 0
    ? `Reembolsos registrados para este pedido: *${money(refunded)}*.`
    : "Cualquier devolución se confirma por separado.";
  let body: string;
  switch (kind) {
    case "payer_request":
      body = "👤 Terminamos de revisar los datos del titular de tu transferencia. Gracias por ayudarnos con la información 🧡";
      break;
    case "payer_mismatch":
      body = "👤 Terminamos de revisar la diferencia en el nombre del titular de tu transferencia. Gracias por tu paciencia 🧡";
      break;
    case "payment_missing":
      body = verified
        ? "🔎 Ya localizamos y verificamos tu transferencia. Gracias por ayudarnos con los datos 🧡"
        : "🔎 Terminamos de revisar el reporte sobre tu transferencia. Gracias por ayudarnos con los datos 🧡\nEl cierre del reporte no confirma el pago. *No vuelvas a transferir mientras se revisa el ingreso.*";
      break;
    case "underpayment":
      body = verified
        ? "✅ Ya verificamos el saldo pendiente. Tu pago está completo 🧡"
        : `💰 Terminamos de revisar el reporte del pago incompleto. Gracias por tu paciencia 🧡${order.balance_due_cents !== undefined ? `\nSaldo pendiente registrado: *${money(order.balance_due_cents)}*.` : ""}\nEl cierre del reporte no confirma el pago del saldo.`;
      break;
    case "overpayment":
      body = `💰 Terminamos de revisar el importe recibido de más. Gracias por tu paciencia 🧡${received !== undefined ? `\nExcedente registrado: *${money(Math.max(received - order.total_cents, 0))}*.` : ""}\n${refund}`;
      break;
    case "possible_duplicate":
      body = `🔎 Terminamos de revisar el reporte de un posible pago duplicado. Gracias por tu paciencia 🧡\n${refund}`;
      break;
    case "late_payment":
      body = `⏳ Terminamos de revisar el pago reportado después de vencer la reserva.${verified ? " El pago está verificado." : " Este cierre no confirma el pago ni la disponibilidad."}\nGracias por tu paciencia 🧡`;
      break;
    case "review_overdue":
      body = `🔎 Terminamos de revisar el reporte sobre la demora en la verificación.${verified ? " Tu pago está verificado." : " Este cierre no confirma el pago."}\nGracias por esperar 🧡`;
      break;
    case "vehicle_color":
    case "vehicle_model":
    case "vehicle_details": {
      const subject = kind === "vehicle_color" ? "el color" : kind === "vehicle_model" ? "la marca y el modelo" : "los datos";
      body = `🚗 Terminamos de revisar ${subject} de tu vehículo. Gracias por ayudarnos a identificarte 🧡`;
      break;
    }
    case "order_delay": {
      const subject = ({ queued: "la espera antes de la preparación", preparing: "la demora en la preparación", packing: "la demora en el empaque", ready: "la demora en la entrega" } as Record<string, string>)[reportedStage ?? ""] ?? "la demora de tu pedido";
      body = `🧡 Ya atendimos el inconveniente relacionado con ${subject}. Gracias por tu paciencia.`;
      break;
    }
    case "preparation_issue":
      body = "🧡 Ya atendimos el inconveniente con la preparación de tu pedido. Gracias por tu paciencia.";
      break;
    case "packing_issue":
      body = "📦 Ya atendimos el inconveniente con el contenido o el empaque de tu pedido. Gracias por esperar 🧡";
      break;
    case "pickup_issue":
      body = "🧡 Ya atendimos el inconveniente con la recogida de tu pedido. Gracias por tu paciencia.";
      break;
    default:
      body = "🧡 Terminamos de revisar el problema que nos reportaste. Gracias por tu paciencia.";
  }
  const state = order.status === "confirmed" ? order.kitchen_status ?? order.status : order.status;
  const footer = isOperationalIssue(kind ?? "")
    ? `Estado del pedido: *${label(state)}*.`
    : `Estado del pedido: *${label(order.status)}*.\nPago: *${label(order.payment_status)}*.`;
  return `*Pedido #${displayOrderNumber(order.order_number)}*\n\n${body}\n\n${footer}`;
}
