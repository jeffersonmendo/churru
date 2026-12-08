import { createBackend } from "./backend";
import { createCloudSender } from "./cloud";
import {
  createNotificationDispatcher,
  type NotificationDispatcher,
} from "./notification-dispatcher";

const key = Symbol.for("churru.notification-dispatcher.v1");
const state = globalThis as typeof globalThis & {
  [key]?: NotificationDispatcher;
};

export function notificationsConfigured(
  env: Readonly<Record<string, string | undefined>> = process.env,
) {
  return (
    env.WHATSAPP_NOTIFICATIONS_ENABLED !== "false" &&
    env.NEXT_PHASE !== "phase-production-build" &&
    (!env.VERCEL_ENV || env.VERCEL_ENV === "production") &&
    Boolean(
      env.NEXT_PUBLIC_SUPABASE_URL &&
      env.SUPABASE_SECRET_KEY &&
      env.NEXT_PUBLIC_APP_URL &&
      env.WHATSAPP_ACCESS_TOKEN &&
      env.WHATSAPP_PHONE_NUMBER_ID &&
      env.WHATSAPP_API_VERSION,
    )
  );
}

function dispatcher() {
  if (!notificationsConfigured()) return null;
  if (!state[key]) {
    state[key] = createNotificationDispatcher({
      backend: createBackend(),
      send: createCloudSender(),
      appUrl: process.env.NEXT_PUBLIC_APP_URL!,
      onError: () => {
        console.error(
          "Notification dispatch failed; pending messages remain in the outbox. Check RPC/provider configuration.",
        );
      },
    });
  }
  return state[key];
}

export function startNotificationRuntime() {
  // Request-scoped Vercel instances must never own a permanent timer.
  if (!notificationsConfigured()) return;
  if (process.env.VERCEL === "1") {
    if ((process.env.CRON_SECRET?.length ?? 0) < 32)
      console.warn(
        "Delayed WhatsApp notifications on Vercel require CRON_SECRET and a scheduler calling /api/whatsapp/notifications. No persistent timer is started.",
      );
    return;
  }
  try {
    dispatcher()?.start();
  } catch {
    console.error(
      "Notification startup failed; check sender configuration. The application remains available and outbox records are preserved.",
    );
  }
}

export async function runNotifications() {
  const current = dispatcher();
  return current ? current.flush() : null;
}

export async function runNotificationsSafely() {
  try {
    await runNotifications();
  } catch {
    // The domain command already committed. Do not report a failed order action
    // or expose provider details just because a notification could not be sent.
    console.error(
      "Notification dispatch failed after a committed action; inspect the outbox before retrying sends.",
    );
  }
}
