import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { posterUrl } from "./posters";
import type { Inbound, Reply } from "./types";
import { configuredVehicleFlowId, vehicleScreens, vehicleSubmissionSchema } from "./vehicle-flow";

export function validSignature(
  raw: Uint8Array,
  signature: string | null,
  secret: string,
): boolean {
  if (!/^sha256=[a-f0-9]{64}$/.test(signature ?? "")) return false;
  const actual = Buffer.from(signature!.slice(7), "hex");
  const expected = createHmac("sha256", secret).update(raw).digest();
  return timingSafeEqual(actual, expected);
}
export function equalSecret(left: string, right: string): boolean {
  const a = Buffer.from(left),
    b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

const messageSchema = z.object({
  id: z.string().min(1).max(240),
  from: z.string().regex(/^[1-9]\d{7,14}$/),
  timestamp: z.string().regex(/^\d{1,12}$/),
  type: z.string(),
  text: z.object({ body: z.string().max(4096) }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ id: z.string().max(256) }).optional(),
      list_reply: z.object({ id: z.string().max(256) }).optional(),
      nfm_reply: z.object({ response_json: z.string().max(4096) }).optional(),
    })
    .optional(),
});
const webhookSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          field: z.string(),
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }),
            messages: z.array(z.unknown()).optional(),
            statuses: z.array(z.unknown()).optional(),
          }),
        }),
      ),
    }),
  ),
});

export function parseWebhook(body: unknown, phoneNumberId: string): Inbound[] {
  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) throw new Error("Invalid WhatsApp webhook.");
  const inputs: Inbound[] = [];
  for (const entry of parsed.data.entry)
    for (const change of entry.changes) {
      if (
        change.field !== "messages" ||
        change.value.metadata.phone_number_id !== phoneNumberId
      )
        continue;
      for (const raw of change.value.messages ?? []) {
        const result = messageSchema.safeParse(raw);
        if (!result.success) continue;
        const message = result.data;
        const formResponse = message.type === "interactive" ? message.interactive?.nfm_reply : undefined;
        let vehicleForm: Inbound["vehicleForm"];
        if (formResponse) {
          try {
            const form = vehicleSubmissionSchema.safeParse(JSON.parse(formResponse.response_json));
            if (form.success) vehicleForm = form.data;
          } catch { /* Invalid structured replies never become ordinary chat text. */ }
        }
        const action =
          message.type === "interactive" && !formResponse
            ? (message.interactive?.button_reply?.id ??
              message.interactive?.list_reply?.id)
            : undefined;
        const timestamp = new Date(Number(message.timestamp) * 1000);
        if (
          !Number.isFinite(timestamp.getTime()) ||
          timestamp.getTime() > Date.now() + 60_000
        )
          continue;
        inputs.push({
          id: message.id,
          phone: `+${message.from}`,
          timestamp: timestamp.toISOString(),
          text:
            action ??
            (message.type === "text" ? (message.text?.body ?? "") : ""),
          action: !!action || !!formResponse,
          ...(vehicleForm ? { vehicleForm } : {}),
        });
      }
    }
  return inputs;
}

export class DeliveryError extends Error {
  constructor(
    public retrySafe: boolean,
    message: string,
  ) {
    super(message);
  }
}

/** Provider outcomes without message IDs, phones, text or raw error details. */
export function deliveryReports(body: unknown, phoneNumberId: string) {
  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) return [];
  const schema = z.object({
    status: z.enum(["sent", "delivered", "read", "failed", "deleted"]),
    errors: z.array(z.object({ code: z.number().int() })).optional(),
  });
  return parsed.data.entry.flatMap((entry) =>
    entry.changes.flatMap((change) => {
      if (
        change.field !== "messages" ||
        change.value.metadata.phone_number_id !== phoneNumberId
      )
        return [];
      return (change.value.statuses ?? []).flatMap((raw) => {
        const result = schema.safeParse(raw);
        return result.success
          ? [
              {
                status: result.data.status,
                errorCodes: (result.data.errors ?? []).map(
                  (error) => error.code,
                ),
              },
            ]
          : [];
      });
    }),
  );
}

/** Internal routing metadata only; never include this data in delivery logs. */
export function posterReceipts(body: unknown, phoneNumberId: string) {
  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) return [];
  const schema = z.object({
    status: z.enum(["delivered", "read"]),
    recipient_id: z.string().regex(/^[1-9]\d{7,14}$/),
    biz_opaque_callback_data: z.string().regex(/^selection-poster:[a-f0-9]{64}$/),
  });
  return parsed.data.entry.flatMap((entry) =>
    entry.changes.flatMap((change) => {
      if (
        change.field !== "messages" ||
        change.value.metadata.phone_number_id !== phoneNumberId
      ) return [];
      return (change.value.statuses ?? []).flatMap((raw) => {
        const result = schema.safeParse(raw);
        return result.success
          ? [{
              phone: `+${result.data.recipient_id}`,
              callbackData: result.data.biz_opaque_callback_data,
            }]
          : [];
      });
    }),
  );
}
const cut = (text: string, length: number) =>
  Array.from(text).slice(0, length).join("");
export function messagePayloads(
  phone: string,
  reply: Reply,
  appUrl?: string,
): Record<string, unknown>[] {
  const base = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: phone.replace(/^\+/, ""),
  };
  const chars = Array.from(reply.text);
  const payloads: Record<string, unknown>[] = [];
  if (reply.vehicleForm) {
    const flowId = configuredVehicleFlowId();
    if (!flowId) throw new Error("Configure a published WHATSAPP_VEHICLE_FLOW_ID before sending vehicle forms.");
    return [{
      ...base,
      type: "interactive",
      interactive: {
        type: "flow",
        body: { text: reply.text },
        action: {
          name: "flow",
          parameters: {
            flow_message_version: "3",
            flow_id: flowId,
            mode: "published",
            flow_token: reply.vehicleForm.token,
            flow_cta: reply.vehicleForm.mode === "arrival" ? "Registrar vehículo" : "Corregir vehículo",
            flow_action: "navigate",
            flow_action_payload: {
              screen: vehicleScreens[reply.vehicleForm.mode],
              data: {
                need_color: reply.vehicleForm.mode !== "vehicle_model",
                need_identity: reply.vehicleForm.mode !== "vehicle_color",
                submit_label: reply.vehicleForm.mode === "arrival" ? "Registrar llegada" : "Guardar cambios",
              },
            },
          },
        },
      },
    }];
  }
  // Explicit standalone introductions precede native list prompts.
  if (reply.introImage)
    payloads.push({
      ...base,
      type: "image",
      image: { link: posterUrl(reply.introImage, appUrl ?? "") },
    });
  // Native lists have text-only headers. Keep the prompt and choices together,
  // rather than sending a poster followed by a detached selector.
  const usesList = !reply.urlButton && (reply.choices?.length ?? 0) > 3;
  const image =
    reply.image && !usesList
      ? { link: posterUrl(reply.image, appUrl ?? "") }
      : undefined;
  const imageHeader = image ? { header: { type: "image", image } } : {};
  if (reply.urlButton) {
    // URL actions and reply buttons are different interactive message types.
    // Never repeat the complete notification when both actions are needed.
    const url = new URL(reply.urlButton.url);
    if (!["https:", "http:"].includes(url.protocol))
      throw new Error("Invalid message URL.");
    let body = reply.text;
    if (chars.length > 1024) {
      payloads.push(...messagePayloads(phone, { text: reply.text }));
      body = "Consulta los detalles de tu pedido 👇";
    }
    payloads.push({
      ...base,
      type: "interactive",
      interactive: {
        type: "cta_url",
        ...imageHeader,
        body: { text: body },
        action: {
          name: "cta_url",
          parameters: {
            display_text: cut(reply.urlButton.title, 20),
            url: url.toString(),
          },
        },
      },
    });
    if (reply.choices?.length)
      payloads.push(
        ...messagePayloads(phone, {
          text: "🚗 Cuando estés en el lugar de recogida, avísanos aquí.",
          choices: reply.choices,
        }),
      );
    return payloads;
  }
  if (!reply.choices?.length) {
    if (image) {
      payloads.push({
        ...base,
        type: "image",
        image: {
          ...image,
          ...(reply.text && chars.length <= 1024
            ? { caption: reply.text }
            : {}),
        },
      });
      if (chars.length <= 1024) return payloads;
    }
    for (let i = 0; i < chars.length; i += 4000)
      payloads.push({
        ...base,
        type: "text",
        text: { body: chars.slice(i, i + 4000).join(""), preview_url: false },
      });
    return payloads;
  }
  let body = reply.text;
  if (chars.length > 1024) {
    payloads.push(...messagePayloads(phone, { text: reply.text }));
    body = "Selecciona una opción para continuar.";
  }
  if (reply.choices.length <= 3)
    return [
      ...payloads,
      {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          ...imageHeader,
          body: { text: body },
          action: {
            buttons: reply.choices.map((c) => ({
              type: "reply",
              reply: { id: c.id, title: cut(c.title, 20) },
            })),
          },
        },
      },
    ];
  for (let i = 0; i < reply.choices.length; i += 10)
    payloads.push({
      ...base,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: i ? "Más opciones:" : body },
        action: {
          button: "Ver opciones",
          sections: [
            {
              rows: reply.choices.slice(i, i + 10).map((c) => ({
                id: c.id,
                title: cut(c.title, 24),
                ...(c.description
                  ? { description: cut(c.description, 72) }
                  : Array.from(c.title).length > 24
                    ? { description: cut(c.title, 72) }
                    : {}),
              })),
            },
          ],
        },
      },
    });
  return payloads;
}

export function createCloudSender() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const version = process.env.WHATSAPP_API_VERSION;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (
    !accessToken ||
    !/^\d+$/.test(phoneId ?? "") ||
    !/^v\d+\.\d+$/.test(version ?? "")
  )
    throw new Error(
      "Configure WhatsApp access token, phone number ID and explicit Graph API version.",
    );
  return async (
    phone: string,
    reply: Reply,
    deadline: number,
    callbackData?: string,
  ): Promise<string> => {
    let providerId = "";
    let accepted = false;
    for (const payload of messagePayloads(phone, reply, appUrl)) {
      if (deadline <= Date.now())
        throw new DeliveryError(
          false,
          "Messaging window expired; no send attempted.",
        );
      let response: Response;
      try {
        response = await fetch(
          `https://graph.facebook.com/${version}/${phoneId}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              ...payload,
              ...(callbackData ? { biz_opaque_callback_data: callbackData } : {}),
            }),
            signal: AbortSignal.timeout(15_000),
          },
        );
      } catch {
        throw new DeliveryError(
          false,
          "Provider delivery outcome unknown; reconcile before retry.",
        );
      }
      // Only an explicit Graph rejection without earlier accepted chunks is retry-safe.
      if (!response.ok) {
        let code: number | undefined;
        try {
          const body = (await response.json()) as {
            error?: { code?: unknown };
          };
          if (
            typeof body.error?.code === "number" &&
            Number.isSafeInteger(body.error.code)
          )
            code = body.error.code;
        } catch {
          /* Raw provider errors may contain private data; never log them. */
        }
        throw new DeliveryError(
          !accepted && response.status >= 400 && response.status < 500,
          `WhatsApp rejected send (HTTP ${response.status}${code === undefined ? "" : `, code ${code}`}).`,
        );
      }
      accepted = true;
      try {
        const data = (await response.json()) as { messages?: { id: string }[] };
        providerId = data.messages?.[0]?.id ?? "";
      } catch {
        throw new DeliveryError(
          false,
          "Provider response unreadable; delivery outcome unknown.",
        );
      }
      if (!providerId)
        throw new DeliveryError(
          false,
          "Provider returned no message ID; delivery outcome unknown.",
        );
    }
    return providerId;
  };
}
