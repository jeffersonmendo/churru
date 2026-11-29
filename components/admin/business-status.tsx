"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { label, record, text } from "@/lib/admin/format";
import { createSupabaseBrowser } from "@/lib/supabase/browser";

export function BusinessStatus({
  initialStatus,
  canManage,
}: {
  initialStatus: string | null;
  canManage: boolean;
}) {
  const [status, setStatus] = useState(initialStatus);

  useEffect(() => {
    const client = createSupabaseBrowser();
    let active = true;
    async function refresh() {
      if (document.visibilityState !== "visible") return;
      try {
        const result = await client.rpc("get_menu");
        if (active)
          setStatus(result.error
            ? null
            : text(record(record(result.data).business).status, "") || null);
      } catch {
        if (active) setStatus(null);
      }
    }
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <span role="status" aria-label="Business status">
      <Badge
        variant={status === null ? "secondary" : status === "open" ? "success" : "destructive"}
        render={canManage ? <Link href="/admin/settings" /> : undefined}
        title={status ? label(status) : "Status unavailable"}
      >
        {status === null ? "Status unavailable" : status === "open" ? "Open" : "Closed"}
      </Badge>
    </span>
  );
}
