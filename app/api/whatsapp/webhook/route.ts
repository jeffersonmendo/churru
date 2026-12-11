import { createBackend } from "@/bot/backend";
import {
  createCloudSender,
  deliveryReports,
  DeliveryError,
  equalSecret,
  parseWebhook,
  posterReceipts,
  validSignature,
} from "@/bot/cloud";
import { processMessage, TurnBusy } from "@/bot/service";
import { scheduleNotifications } from "@/bot/notification-kick";
import {
  deliverAfterPoster,
  sendConversationReply,
} from "@/bot/conversation-delivery";

export const maxDuration = 60;

export function GET(request: Request) {
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!token) return new Response("Webhook not configured", { status: 503 });
  const params = new URL(request.url).searchParams;
  if (
    params.get("hub.mode") !== "subscribe" ||
    !equalSecret(params.get("hub.verify_token") ?? "", token)
  )
    return new Response("Forbidden", { status: 403 });
  const challenge = params.get("hub.challenge");
  return challenge
    ? new Response(challenge, { headers: { "Cache-Control": "no-store" } })
    : new Response("Missing challenge", { status: 400 });
}

export async function POST(request: Request) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!secret || !phoneId)
    return new Response("Webhook not configured", { status: 503 });
  // Bound actual streamed bytes; Content-Length alone is untrusted.
  const reader = request.body?.getReader();
  if (!reader) return new Response("Missing body", { status: 400 });
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 1_048_576) {
      await reader.cancel();
      return new Response("Payload too large", { status: 413 });
    }
    chunks.push(value);
  }
  const raw = Buffer.concat(chunks);
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"), secret))
    return new Response("Invalid signature", { status: 401 });
  let inputs;
  let receipts;
  try {
    const body = JSON.parse(raw.toString("utf8"));
    inputs = parseWebhook(body, phoneId);
    receipts = posterReceipts(body, phoneId);
    for (const report of deliveryReports(body, phoneId))
      console.info(
        `WhatsApp delivery status: ${report.status}; error_codes=${report.errorCodes.join(",") || "none"}`,
      );
  } catch {
    return new Response("Invalid payload", { status: 400 });
  }
  if (!inputs.length && !receipts.length) return Response.json({ received: true });
  try {
    const backend = createBackend();
    const sender = createCloudSender();
    for (const receipt of receipts)
      await deliverAfterPoster(backend, sender, receipt);
    scheduleNotifications();
    for (const input of inputs) {
      const replies = await processMessage(backend, input);
      for (const reply of replies) {
        try {
          await sendConversationReply(
            sender,
            input.phone,
            reply,
            Date.parse(input.timestamp) + 86_400_000,
          );
        } catch (error) {
          // The turn is committed. Reprocessing would duplicate orders/replies.
          // Do not log tokens, customer text, phones or provider response bodies.
          console.error(
            error instanceof DeliveryError
              ? error.message
              : "Bot reply delivery failed; use CONTINUAR or reconcile in provider logs.",
          );
          break;
        }
      }
    }
    return Response.json({ received: true });
  } catch (error) {
    console.error(
      error instanceof TurnBusy
        ? "Bot turn busy; provider should retry."
        : "Bot processing failed; provider should retry.",
    );
    return new Response("Please retry", {
      status: 503,
      headers: { "Retry-After": "120" },
    });
  }
}
