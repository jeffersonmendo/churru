"use client";

import { useTranslations } from "next-intl";
import { number, type Row } from "@/lib/admin/format";
import { kitchenLoad, serviceLane } from "@/lib/admin/service";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function ServiceSummary({
  orders,
  capacity,
}: {
  orders: Row[];
  capacity: Row;
}) {
  const t = useTranslations("App");
  const load = kitchenLoad(orders, capacity);

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-service-summary>
      <Card size="sm" className="min-w-0">
        <CardHeader>
          <CardDescription>{t("needsConfirmation")}</CardDescription>
          <CardTitle>
            {
              orders.filter((order) => serviceLane(order) === "confirmation")
                .length
            }
          </CardTitle>
        </CardHeader>
      </Card>
      <Card size="sm" className="min-w-0">
        <CardHeader>
          <CardDescription>{t("customersWaiting")}</CardDescription>
          <CardTitle>
            {orders.filter((order) => order.arrived_at).length}
          </CardTitle>
        </CardHeader>
      </Card>
      <Card size="sm" className="min-w-0">
        <CardHeader>
          <CardDescription>{t("kitchenLoad")}</CardDescription>
          <CardTitle
            aria-label={t("preparingLoad", {
              v0: load.preparing,
              v1: load.capacity,
            })}
            title={t("simultaneousCapacity", {
              v0: load.capacity,
              v1: number(capacity.basket_count),
              v2: number(capacity.basket_capacity),
            })}
          >
            {load.preparing} / {load.capacity}
          </CardTitle>
        </CardHeader>
      </Card>
      <Card size="sm" className="min-w-0">
        <CardHeader>
          <CardDescription>{t("churrosInQueue")}</CardDescription>
          <CardTitle>{load.queued}</CardTitle>
        </CardHeader>
      </Card>
    </div>
  );
}
