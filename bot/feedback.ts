import { orderNumber as displayOrderNumber } from "../lib/order-number";
import type { Reply } from "./types";
import { posters } from "./posters";

/** Scoped IDs remain usable without replacing an unfinished ordering prompt. */
export function feedbackPrompt(
  orderId: string,
  orderNumber: number,
  dimension: "experience" | "taste",
): Reply {
  return {
    ...(dimension === "experience" ? { introImage: posters.rating } : {}),
    text:
      dimension === "experience"
        ? `🧡 *¿Cómo fue tu experiencia con el pedido #${displayOrderNumber(orderNumber)}?*\n\nElige una carita para calificarnos del 1 al 5. Después te preguntaremos por el sabor de los churros.`
        : `😋 *¿Qué tan ricos te parecieron los churros del pedido #${displayOrderNumber(orderNumber)}?*\n\nElige una carita del 1 al 5.`,
    choices: [
      "😞 1 · Muy mala",
      "🙁 2 · Mala",
      "😐 3 · Regular",
      "🙂 4 · Buena",
      "😍 5 · Excelente",
    ].map((title, index) => ({
      id: `rate:${orderId}:${dimension}:${index + 1}`,
      value: `rate:${orderId}:${dimension}:${index + 1}`,
      title,
    })),
  };
}
