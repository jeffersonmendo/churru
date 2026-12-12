import { orderNumber as displayOrderNumber } from "../lib/order-number";
import { DeliveryError } from "./cloud";
import defaults from "./message-defaults.json";
import { label, readyForArrival, time, trackingUrl } from "./presentation";
import { money, type Backend, type Reply, type Snapshot } from "./types";
import { posters } from "./posters";
import { isTextIssue, issueResolutionText } from "./issues";
import { configuredVehicleFlowId, isVehicleIssue } from "./vehicle-flow";

interface Notification {
  notification_id: string;
  lease_token: string;
  order_id: string;
  order_number: number;
  phone: string;
  event_type: string;
  message: string;
  details?: { issue_id?: string; kind?: string; stage?: string };
  template: string | null;
  messaging_deadline: string;
}
export type Sender = (
  phone: string,
  reply: Reply,
  deadline: number,
) => Promise<string>;
const withoutTrackingButton = new Set([
  "received",
  "payment_declared",
  "payment_method_changed",
  "payer_corrected",
  "expired",
  "feedback_requested",
  "preparing",
  "packing",
  "ready",
  "delivered",
]);

export async function deliverNotifications(
  backend: Backend,
  send: Sender,
  appUrl: string,
) {
  // One lease at a time; the sender rechecks the deadline before EACH HTTP send.
  const notifications = (await backend.rpc("worker_claim_notifications", {
    p_limit: 1,
  })) as unknown as Notification[];
  for (const notification of notifications) {
    const args = {
      p_notification: notification.notification_id,
      p_lease_token: notification.lease_token,
    };
    let providerId: string;
    try {
      const snapshot = (await backend.rpc("bot_customer_context", {
        p_phone: notification.phone,
      })) as unknown as Snapshot;
      const order = snapshot.orders.find((o) => o.id === notification.order_id);
      if (snapshot.customer.blocked)
        throw new DeliveryError(
          false,
          "Customer is blocked; no send attempted.",
        );
      if (!order)
        throw new DeliveryError(
          false,
          "Order context unavailable; manual review required.",
        );
      if (
        notification.event_type === "feedback_requested" &&
        (order.feedback?.taste != null || !order.tracking_token)
      )
        throw new DeliveryError(
          false,
          "Feedback completed or tracking unavailable; no send attempted.",
        );
      const deadline = Date.parse(notification.messaging_deadline);
      if (!Number.isFinite(deadline) || deadline <= Date.now())
        throw new DeliveryError(
          false,
          "Messaging window expired; no send attempted.",
        );
      const token = order.tracking_token;
      const accepted =
        !!order.accepted_at ||
        ["queued", "preparing", "packing", "ready", "delivered"].includes(
          order.kitchen_status,
        );
      const tracking =
        token && accepted && !withoutTrackingButton.has(notification.event_type)
          ? trackingUrl(token, appUrl)
          : "";
      const menu = (await backend.rpc(
        "get_menu",
        undefined as never,
      )) as unknown as import("./types").Menu;
      const values: Record<string, string> = {
        order_number: displayOrderNumber(notification.order_number),
        total: money(order.total_cents),
        ready_time: time(order.estimated_ready_at, menu.business.timezone),
        kitchen_status: label(order.kitchen_status),
        payment_summary:
          order.payment_method === "cash"
            ? "Pago en efectivo al recoger"
            : order.payment_status === "paid"
              ? "Pago Zelle verificado"
              : `Zelle · ${label(order.payment_status)}`,
        pickup_instructions:
          menu.business.pickup_instructions ||
          "Consulta la ubicación con el equipo desde Información.",
      };
      const fallback =
        defaults[notification.event_type as keyof typeof defaults];
      const feedback =
        notification.event_type === "feedback_requested"
          ? {
              text: `🧡 *¿Cómo estuvo tu pedido #${displayOrderNumber(order.order_number)}?*\n\nCuéntanos qué te pareció la experiencia y el sabor de tus churros. Tu opinión nos ayuda a mejorar.`,
              image: posters.rating,
              urlButton: {
                title: "Calificar mi pedido",
                url: `${trackingUrl(order.tracking_token!, appUrl)}#rating`,
              },
            }
          : undefined;
      const issue =
        notification.event_type === "issue_reported" &&
        notification.details?.issue_id
          ? order.issues?.find((i) => i.id === notification.details?.issue_id)
          : undefined;
      if (
        notification.event_type === "issue_reported" &&
        notification.details?.issue_id &&
        (!issue || issue.resolved_at || issue.responded_at)
      )
        throw new DeliveryError(false, "Issue superseded; no send attempted.");
      if (!notification.template && !fallback && !feedback)
        throw new DeliveryError(
          false,
          "Unknown notification event; manual review required.",
        );
      const body =
        notification.event_type === "ready" && order.arrived_at
          ? defaults.customer_arrived
          : (notification.template ?? fallback);
      let text =
        feedback?.text ??
        (notification.event_type === "issue_resolved"
          ? issueResolutionText(notification.details?.kind, order, notification.details?.stage)
          : notification.event_type === "issue_reported" && (issue?.public_message || notification.message)
          ? (issue?.public_message || notification.message)
          : body.replace(
              /\{([a-z_]+)\}/gi,
              (placeholder, key: string) => values[key] ?? placeholder,
            ));
      if (
        !feedback &&
        notification.event_type !== "issue_reported" &&
        /\{[a-z_]+\}/i.test(text)
      )
        throw new DeliveryError(
          false,
          "Unknown template placeholder; manual review required.",
        );
      if (
        notification.event_type === "received" &&
        order.payment_method === "zelle"
      )
        text +=
          "\nPulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.";
      providerId = await send(
        notification.phone,
        {
          text,
          ...(feedback
            ? { image: feedback.image, urlButton: feedback.urlButton }
            : {}),
          ...(issue?.kind === "underpayment"
            ? {
                choices: [
                  {
                    id: `issue_paid:${issue.id}`,
                    value: `issue_paid:${issue.id}`,
                    title: "Ya pagué el saldo",
                  },
                ],
              }
            : {}),
          ...(configuredVehicleFlowId() && issue && isVehicleIssue(issue.kind)
            ? { choices: [{ id: `issue:${issue.id}`, value: `issue:${issue.id}`, title: "Corregir vehículo" }] }
            : {}),
          ...(notification.event_type === "ready" && readyForArrival(order)
            ? { image: posters.pickup }
            : notification.event_type === "delivered"
              ? { image: posters.thanks }
              : {}),
          ...(tracking && !(issue && (isTextIssue(issue.kind) || issue.kind === "underpayment"))
            ? { urlButton: { title: "Ver mi pedido", url: tracking } }
            : {}),
          ...(notification.event_type === "ready" && readyForArrival(order)
            ? {
                choices: [
                  {
                    id: `arrive:${order.id}`,
                    value: "arrive",
                    title: "Ya llegué",
                  },
                ],
              }
            : {}),
        },
        deadline,
      );
    } catch (error) {
      await backend.rpc("worker_finish_notification", {
        ...args,
        p_error:
          error instanceof DeliveryError
            ? error.message
            : "Notification processing failed; reconcile before retry.",
        p_retry_safe: error instanceof DeliveryError && error.retrySafe,
      });
      continue;
    }
    // Acknowledgement errors must not be treated as retry-safe provider rejection.
    await backend.rpc("worker_finish_notification", {
      ...args,
      p_provider_message_id: providerId,
    });
  }
  return notifications.length;
}
