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
export const metadata: Metadata = {
  title: "Order tracking · Churru",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
async function Content({ params }: { params: Promise<{ token: string }> }) {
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
    throw new Error("Order tracking is temporarily unavailable.");
  }
  return <TrackingView order={record(data)} />;
}
export default function TrackingPage(props: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl p-8">
          <Skeleton className="h-96" />
        </div>
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
