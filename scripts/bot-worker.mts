// ESM entry point for the real-message notification worker.
import nextEnv from "@next/env";
import { setTimeout } from "node:timers/promises";
import { createBackend } from "../bot/backend";
import { createCloudSender } from "../bot/cloud";
import { deliverNotifications } from "../bot/notifications";

nextEnv.loadEnvConfig(process.cwd());
const backend = createBackend();
const send = createCloudSender();
const appUrl = process.env.NEXT_PUBLIC_APP_URL;
if (!appUrl)
  throw new Error(
    "Configure NEXT_PUBLIC_APP_URL before sending notifications.",
  );
let running = true;
process.once("SIGINT", () => {
  running = false;
});
process.once("SIGTERM", () => {
  running = false;
});
console.log(
  "WhatsApp notification worker started. This process sends real messages.",
);
do {
  try {
    const count = await deliverNotifications(backend, send, appUrl);
    if (!count && !process.argv.includes("--once")) await setTimeout(3000);
  } catch {
    console.error(
      "Notification worker failed; check RPC/provider configuration. No credentials or customer data logged.",
    );
    if (!process.argv.includes("--once")) await setTimeout(5000);
    else process.exitCode = 1;
  }
} while (running && !process.argv.includes("--once"));
