"use client";

import { useTranslations } from "next-intl";
import { useAdminLiveState } from "./live-updates";

export function ServiceLiveStatus() {
  const t = useTranslations("App");
  const state = useAdminLiveState();
  return (
    <span
      role="status"
      aria-label={t("liveConnection")}
      data-live-state={state}
    >
      {state === "live"
        ? t("liveConnected")
        : state === "connecting"
          ? t("liveConnecting")
          : t("liveReconnecting")}
    </span>
  );
}
