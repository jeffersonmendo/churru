"use client";

import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAdminLiveState } from "./live-updates";

export function ServiceLiveStatus() {
  const state = useAdminLiveState();
  return <ServiceConnectionNotice state={state} />;
}

export function ServiceConnectionNotice({
  state,
}: {
  state: ReturnType<typeof useAdminLiveState>;
}) {
  const t = useTranslations("App");
  if (state !== "reconnecting") return null;

  return (
    <Alert
      role="status"
      aria-label={t("liveConnection")}
      data-live-state={state}
    >
      <AlertTitle>{t("liveConnection")}</AlertTitle>
      <AlertDescription>{t("liveReconnecting")}</AlertDescription>
    </Alert>
  );
}
