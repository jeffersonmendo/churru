// ESM entry point for the local-only interactive console.
import nextEnv from "@next/env";
import { createInterface } from "node:readline/promises";
import { randomUUID } from "node:crypto";
import { createBackend } from "../bot/backend";
import { processMessage } from "../bot/service";
import type { Reply } from "../bot/types";
import { vehicleSubmissionSchema } from "../bot/vehicle-flow";

nextEnv.loadEnvConfig(process.cwd());
const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid")
  .hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(host))
  throw new Error("The chat console only supports a local Supabase database.");
const phone = process.argv[2] ?? "+15550000999";
if (!/^\+[1-9]\d{7,14}$/.test(phone))
  throw new Error("Provide a valid E.164 test phone number.");
const backend = createBackend();
console.log(
  "Local bot console — no WhatsApp messages are sent. Orders DO write to your local database.",
);
console.log(
  `Test customer: ${phone}. Type a choice number, INICIO, PEDIDOS, RETOMAR, or /exit.\n`,
);
const terminal = createInterface({
  input: process.stdin,
  output: process.stdout,
});
let prompt: Reply | undefined;
async function submit(text: string) {
  const choice = prompt?.choices?.find((_, i) => text === String(i + 1));
  const vehicleForm = prompt?.vehicleForm && text.startsWith("/vehicle ")
    ? vehicleSubmissionSchema.parse({
        ...JSON.parse(text.slice(9)), flow_token: prompt.vehicleForm.token,
      })
    : undefined;
  const replies = await processMessage(backend, {
    id: `console:${randomUUID()}`,
    phone,
    timestamp: new Date().toISOString(),
    text: vehicleForm ? "" : choice?.id ?? text,
    action: !!choice || !!vehicleForm,
    ...(vehicleForm ? { vehicleForm } : {}),
  });
  for (const reply of replies) {
    if (reply.introImage) console.log(`\n  [Image] ${reply.introImage}`);
    if (reply.image) console.log(`\n  [Image] ${reply.image}`);
    console.log(`\nChurru: ${reply.text}`);
    if (reply.vehicleForm)
      console.log('  [Vehicle form] /vehicle {"color":"white","brand":"toyota","model":"Corolla"}');
    reply.choices?.forEach((choice, i) =>
      console.log(
        `  ${i + 1}. ${choice.title}${choice.description ? ` — ${choice.description}` : ""}`,
      ),
    );
    if (reply.urlButton)
      console.log(`  [${reply.urlButton.title}] ${reply.urlButton.url}`);
    prompt = reply;
  }
}
try {
  await submit("CONTINUAR");
  while (true) {
    const text = (await terminal.question("\nYou: ")).trim();
    if (text === "/exit") break;
    if (!text) continue;
    try {
      await submit(text);
    } catch {
      console.error(
        "Could not process the turn. Check Supabase; an interrupted turn can be recovered after two minutes.",
      );
    }
  }
} finally {
  terminal.close();
}
