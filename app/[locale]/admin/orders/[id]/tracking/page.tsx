import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireSection } from "@/lib/admin/auth";
import { record, text } from "@/lib/admin/format";

async function Tracking({ params }: { params: Promise<{ id: string }> }) {
  const { client } = await requireSection("orders");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const { data, error } = await client.rpc("admin_get_order", { p_order: id });
  if (error) {
    if (error.code === "P0002") notFound();
    throw new Error("Unable to load order tracking.");
  }
  const tracking = record(record(data).tracking);
  if (
    !tracking.token ||
    tracking.revoked_at ||
    (tracking.expires_at && Date.parse(text(tracking.expires_at)) <= Date.now())
  )
    notFound();
  return redirect(`/track/${encodeURIComponent(text(tracking.token))}`);
}
export default function OrderTrackingPage(props: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense>
      <Tracking {...props} />
    </Suspense>
  );
}
export const instant = false;
