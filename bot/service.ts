import { randomBytes } from "node:crypto";
import { advance } from "./engine";
import { MAX_ORDER_COMBOS } from "../lib/order-limits";
import {
  json,
  RpcError,
  type Backend,
  type Context,
  type Inbound,
  type Pending,
  type Reply,
  type Snapshot,
  type Turn,
} from "./types";

export class TurnBusy extends Error {}

const recoverable = new Set([
  "Business is not accepting orders",
  "Payment method unavailable",
  "Insufficient inventory",
  "Kitchen wait limit reached",
  "Combo unavailable",
  "Selected product unavailable",
  "Required consumable unavailable",
  "Repeated selections are not allowed",
  "Customer is blocked",
  "Cash order cannot be accepted",
  "A declaration is already pending",
  "Zelle declaration is not allowed",
  "Payment method requires administrative review",
  "Order is not awaiting pickup",
  "Declaration unavailable",
  "Issue unavailable",
  "Invalid payment search response",
  "Feedback unavailable",
  "Invalid payer name",
  "Experience rating required",
]);

/** CAS acquires a durable per-customer lease before business side effects.
 * Interrupted turns retain their input + random tracking token for stable replay.
 * Checkpoint BEFORE HTTP send: ambiguous replies are never automatically resent.
 */
export async function processMessage(
  backend: Backend,
  input: Inbound,
): Promise<Reply[]> {
  const receipt = (await backend.rpc("bot_receive_message", {
    p_provider_id: input.id,
    p_phone: input.phone,
    p_received_at: input.timestamp,
    p_payload: json({ text: input.text, action: !!input.action,
      ...(input.vehicleForm ? { vehicleForm: input.vehicleForm } : {}),
    }),
  })) as { processed: boolean };
  if (receipt.processed) return [];
  const replies: Reply[] = [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = (await backend.rpc("bot_customer_context", {
      p_phone: input.phone,
    })) as unknown as Snapshot;
    let pending = snapshot.session.context.pending;
    if (pending && pending.until > Date.now())
      throw new TurnBusy("Customer turn is already processing.");
    if (!pending) {
      // Receipt must be checked AFTER reading the session version. Otherwise a
      // concurrent copy can finish between the first receipt and this snapshot,
      // causing this copy to replay the turn with a new tracking-token payload.
      const latest = (await backend.rpc("bot_receive_message", {
        p_provider_id: input.id,
        p_phone: input.phone,
        p_received_at: input.timestamp,
      })) as { processed: boolean };
      if (latest.processed) return replies;
      if (Date.parse(snapshot.session.expires_at) <= Date.now()) {
        snapshot.session.state = "welcome";
        snapshot.session.context = {};
        snapshot.session.human_requested = false;
      }
      pending = {
        input,
        token: randomBytes(32).toString("base64url"),
        until: 0,
      };
    }
    const claimed: Pending = { ...pending, until: Date.now() + 120_000 };
    let version: number;
    try {
      const claim = (await backend.rpc("bot_save_session", {
        p_phone: input.phone,
        p_expected_version: snapshot.session.version,
        p_state: snapshot.session.state,
        p_context: json({ ...snapshot.session.context, pending: claimed }),
        p_human_requested: false,
      })) as { version: number };
      version = claim.version;
    } catch (error) {
      if (error instanceof RpcError && error.code === "40001")
        throw new TurnBusy("Concurrent customer turn.");
      throw error;
    }
    let turn: Turn;
    // Use the original provider timestamp, not delivery/retry time.
    const deadline = Date.parse(snapshot.customer.last_inbound_at) + 86_400_000;
    const base = structuredClone(snapshot.session.context);
    delete base.pending;
    if (
      deadline <= Date.now() ||
      Date.parse(pending.input.timestamp) < Date.parse(base.lastTimestamp ?? "")
    )
      turn = { state: snapshot.session.state, context: base, replies: [] };
    else {
      try {
        turn = await advance(backend, pending.input, snapshot, pending.token);
      } catch (error) {
        if (!(error instanceof RpcError)) throw error;
        let context: Context = base;
        let state = snapshot.session.state;
        let text: string;
        if (
          error.code === "22023" &&
          error.message === "Quote changed; customer approval required"
        ) {
          text =
            "⚠️ *Los precios o las opciones cambiaron.*\nRevisa tu pedido para aprobar un nuevo total. *No se creó un pedido.*";
          state = "welcome";
          delete context.quote;
        } else if (error.message === "Customer order exceeds 5 combos") {
          text = `⚠️ Puedes pedir hasta ${MAX_ORDER_COMBOS} combos en este pedido. Revisa y edita las cantidades; no se creó un pedido.`;
          state = "review";
          delete context.quote;
        } else if (recoverable.has(error.message)) {
          text = [
            "Insufficient inventory",
            "Combo unavailable",
            "Selected product unavailable",
            "Required consumable unavailable",
          ].includes(error.message)
            ? "😔 *Cambió la disponibilidad de un producto.*\nTu bolsa se conserva. Revísala para elegir otra opción antes de continuar."
            : [
                  "A declaration is already pending",
                  "Zelle declaration is not allowed",
                  "Payment method requires administrative review",
                ].includes(error.message)
              ? "🔎 *El pago o el método necesita revisión.*\nConsulta el estado de tu pedido. *No vuelvas a transferir.*"
              : "ℹ️ *El estado del pedido o la disponibilidad cambió.*\nNo completamos esa acción. Consulta tu pedido antes de intentarlo de nuevo o de realizar un pago.";
        } else {
          // Unexpected DB/network errors keep the pending turn for provider retry.
          throw error;
        }
        const nonce = randomBytes(6).toString("hex");
        const reply: Reply = {
          text,
          choices: [
            ...(context.items?.length
              ? [
                  {
                    id: `recover:${pending.input.id}:bag`,
                    value: "bag",
                    title: "Revisar pedido",
                  },
                ]
              : []),
            {
              id: `recover:${pending.input.id}:orders`,
              value: "orders",
              title: "Ver pedido activo",
            },
          ],
        };
        // Bound provider IDs before using them in native button identifiers.
        reply.choices!.forEach((choice, index) => {
          choice.id = `${nonce}:recover:${index}`;
        });
        context = { ...context, prompt: reply };
        turn = { state, context, replies: [reply] };
      }
    }
    turn.context.lastTimestamp = new Date(
      Math.max(
        Date.parse(base.lastTimestamp ?? pending.input.timestamp),
        Date.parse(pending.input.timestamp),
      ),
    ).toISOString();
    await backend.rpc("bot_save_session", {
      p_phone: input.phone,
      p_expected_version: version,
      p_state: turn.state,
      p_context: json(turn.context),
      p_human_requested: false,
      p_processed_message: pending.input.id,
    });
    replies.push(...turn.replies);
    if (pending.input.id === input.id) return replies;
    // Finish an interrupted older turn before processing a newer message.
  }
  throw new TurnBusy("Customer turn recovery exceeded the bound.");
}
