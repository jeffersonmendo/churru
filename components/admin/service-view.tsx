"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import { RefreshIcon } from "@hugeicons/core-free-icons";
import type { AdminData } from "@/lib/admin/data";
import { dollars, record } from "@/lib/admin/format";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PageHeading } from "./shared";
import { OperationDialog } from "./operation-dialog";
import { ManualOrder } from "./manual-order";
import { ServiceLiveStatus } from "./service-live-status";
import { KitchenCapacity, OrderBoard } from "./order-board";

export function ServiceView({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const business = record(data.configuration.business);
  return (
    <>
      <PageHeading
        title={t("sectionServiceTitle")}
        description={t("sectionServiceDescription")}
        actions={
          <>
            <Button
              variant="outline"
              disabled={refreshing}
              onClick={() => refresh(() => router.refresh())}
            >
              {refreshing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <HugeiconsIcon
                  icon={RefreshIcon}
                  data-icon="inline-start"
                  aria-hidden="true"
                />
              )}
              {t("refreshService")}
            </Button>
            <OperationDialog
              operation="business"
              initial={{
                ...business,
                tax_rate_bps:
                  business.tax_rate_bps === null
                    ? ""
                    : dollars(business.tax_rate_bps),
              }}
              label={t("manageService")}
            />
            <ManualOrder configuration={data.configuration} stayInWorkspace />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>{t("valueActiveOrders", { v0: data.records.length })}</span>
        <span>
          {t("valueCustomersWaiting", {
            v0: data.records.filter((o) => o.arrived_at).length,
          })}
        </span>
        <ServiceLiveStatus />
      </div>
      <KitchenCapacity
        orders={data.records}
        capacity={record(record(data.extra.kitchen).capacity)}
      />
      <OrderBoard orders={data.records} />
    </>
  );
}
