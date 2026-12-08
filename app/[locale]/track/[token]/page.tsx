import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import type { Database } from "@/lib/database.types";
import { supabaseConfig } from "@/lib/supabase/config";
import { record } from "@/lib/admin/format";
import { TrackingView } from "@/components/admin/tracking-view";
import { Skeleton } from "@/components/ui/skeleton";
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    title: t("tracking"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}
async function Content({ params }: { params: Promise<{ token: string }> }) {
  const t = await getTranslations("App");
  await connection();
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(token)) notFound();
  const { url, key } = supabaseConfig();
  const client = createClient<Database, "api">(url, key, {
    db: { schema: "api" },
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
  const { data, error } = await client.rpc("get_order_tracking", {
    p_token: token,
  });
  if (error) {
    if (error.code === "P0002" || error.code === "P0001") notFound();
    throw new Error(t("orderTrackingIsTemporarilyUnavailable"));
  }
  return (
    <TrackingView order={record(data)} token={token} initialNow={Date.now()} />
  );
}
export default function TrackingPage(props: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div
          className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-5 sm:p-8"
          aria-busy="true"
        >
          <Skeleton className="h-12 w-36" />
          <Skeleton className="h-20 w-64" />
          <div className="flex flex-col gap-6">
            <Skeleton className="h-[32rem]" />
            <Skeleton className="h-96" />
          </div>
        </div>
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
