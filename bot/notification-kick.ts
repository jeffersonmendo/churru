import { after } from "next/server";
import {
  notificationsConfigured,
  runNotificationsSafely,
} from "./notification-runtime";

/** Call only in an authenticated action or a verified webhook, after commit. */
export function scheduleNotifications() {
  if (notificationsConfigured()) after(runNotificationsSafely);
}
