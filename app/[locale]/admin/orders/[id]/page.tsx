import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireSection } from "@/lib/admin/auth";
import { record } from "@/lib/admin/format";
import { OrderDetail } from "@/components/admin/order-detail";
import { Skeleton } from "@/components/ui/skeleton";
async function Content({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations("App");
  const { client } = await requireSection("orders");
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const { data, error } = await client.rpc("admin_get_order", { p_order: id });
  if (error) {
    if (error.code === "P0002") notFound();
    throw new Error(t("unableToLoadThisOrder"));
  }
  return <OrderDetail order={record(data)} />;
}
export default function OrderPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Content {...props} />
    </Suspense>
  );
}

export const instant = false;
