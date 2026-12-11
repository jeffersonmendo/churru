import { createHash } from "node:crypto";
import { DeliveryError, type createCloudSender } from "./cloud";
import { TurnBusy } from "./service";
import { posters } from "./posters";
import { json, type Backend, type Reply, type Snapshot } from "./types";

type Sender = ReturnType<typeof createCloudSender>;

function posterKey(reply: Reply) {
  // Explicit tuples survive JSONB key reordering without putting customer text
  // or choices into provider callback metadata.
  const key = JSON.stringify([
    reply.text,
    reply.introImage,
    reply.choices?.map((choice) => [
      choice.id,
      choice.title,
      choice.value,
      choice.description ?? null,
    ]),
  ]);
  return `selection-poster:${createHash("sha256").update(key).digest("hex")}`;
}

export function sendConversationReply(
  send: Sender,
  phone: string,
  reply: Reply,
  deadline: number,
) {
  if (
    reply.introImage &&
    [posters.churros, posters.drinks, posters.sauces].some(
      (path) => path === reply.introImage,
    ) &&
    reply.choices?.length &&
    !reply.urlButton
  )
    return send(
      phone,
      { text: "", image: reply.introImage },
      deadline,
      posterKey(reply),
    );
  return send(phone, reply, deadline);
}

/** Called only after verifying the webhook signature and business phone ID. */
export async function deliverAfterPoster(
  backend: Backend,
  send: Sender,
  receipt: { phone: string; callbackData: string },
) {
  const snapshot = (await backend.rpc("bot_customer_context", {
    p_phone: receipt.phone,
  })) as unknown as Snapshot;
  const { session, customer } = snapshot;
  const prompt = session.context.prompt;
  if (
    session.state !== "selection" ||
    !prompt?.introImage ||
    posterKey(prompt) !== receipt.callbackData ||
    customer.blocked ||
    Date.parse(session.expires_at) <= Date.now()
  ) return;
  // Never overwrite an inbound turn's durable lease. A 503 asks Meta to retry.
  if (session.context.pending) throw new TurnBusy("Customer turn is processing.");
  const deadline = Date.parse(customer.last_inbound_at) + 86_400_000;
  if (!Number.isFinite(deadline) || deadline <= Date.now()) return;
  const reply = { ...prompt };
  delete reply.introImage;
  // Consume through the existing session CAS BEFORE HTTP, as for inbound turns.
  // Duplicate delivered/read callbacks cannot send the selector twice, even
  // across instances. Stale callbacks cannot resurrect a previous selection.
  await backend.rpc("bot_save_session", {
    p_phone: receipt.phone,
    p_expected_version: session.version,
    p_state: session.state,
    p_context: json({ ...session.context, prompt: reply }),
    p_human_requested: session.human_requested,
  });
  try {
    await send(receipt.phone, reply, deadline);
  } catch (error) {
    // The checkpoint committed. Never replay an ambiguous send automatically;
    // CONTINUAR recovers the saved selector without repeating the poster.
    console.error(
      error instanceof DeliveryError
        ? error.message
        : "Bot selector delivery failed; use CONTINUAR or reconcile in provider logs.",
    );
  }
}
