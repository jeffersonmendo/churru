"use client";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import Link from "next/link";
import { statusTone } from "@/lib/admin/status";
import { Badge } from "@/components/ui/badge";
import { record, text } from "@/lib/admin/format";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

export function BusinessStatus({
  initialStatus,
  canManage,
}: {
  initialStatus: string | null;
  canManage: boolean;
}) {
  const { label } = useAdminFormat();
  const t = useTranslations("App");
  const [status, setStatus] = useState(initialStatus);

  useEffect(() => {
    const client = createSupabaseBrowser();
    let active = true;
    async function refresh() {
      if (document.visibilityState !== "visible") return;
      try {
        const result = await client.rpc("get_menu");
        if (active)
          setStatus(
            result.error
              ? null
              : text(record(record(result.data).business).status, "") || null,
          );
      } catch {
        if (active) setStatus(null);
      }
    }
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("churru:admin-changed", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("churru:admin-changed", refresh);
    };
  }, []);

  return (
    <span role="status" aria-label={t("businessStatus")}>
      <Badge
        variant={statusTone(status)}
        render={canManage ? <Link href="/admin/settings" /> : undefined}
        title={status ? label(status) : t("statusUnavailable")}
      >
        {status === null ? t("statusUnavailable") : label(status)}
      </Badge>
    </span>
  );
}
