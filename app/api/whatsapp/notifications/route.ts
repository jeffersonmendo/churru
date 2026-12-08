import { handleNotificationRequest } from "@/bot/notification-endpoint";
import { runNotifications } from "@/bot/notification-runtime";

export const maxDuration = 120;

export async function GET(request: Request) {
  return handleNotificationRequest(request, {
    secret: process.env.CRON_SECRET,
    run: runNotifications,
  });
}
