"use client";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { record, rows, text, type Row } from "@/lib/admin/format";
import { PageHeading, Panel, TablePanel, Metric } from "./shared";
import { DataTable } from "./data-table";
import { Button } from "@/components/ui/button";
import {
  ItemGroup,
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import type { ReactNode } from "react";

export function CustomerDetail({
  customer: c,
  actions,
}: {
  customer: Row;
  actions?: ReactNode;
}) {
  const { dateTime } = useAdminFormat();
  const t = useTranslations("App");
  const m = record(c.metrics);
  return (
    <>
      <Button
        variant="ghost"
        className="self-start"
        nativeButton={false}
        render={<Link href="/admin/customers" />}
      >
        {t("backToCustomers")}{" "}
      </Button>
      <PageHeading
        title={text(c.name, text(c.whatsapp_phone))}
        actions={actions}
        description={`${text(c.whatsapp_phone)} · first seen ${dateTime(c.created_at)}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label={t("completedOrders")}
          value={m.completed_orders}
          currency={false}
          hint={t("hintDeliveredPurchaseHistory")}
        />
        <Metric
          label={t("historicalSpend")}
          value={m.total_spend_cents}
          hint={t("hintOrderTotalsBeforeLaterRefundAdjustments")}
        />
        <Metric
          label={t("averageTicket")}
          value={m.average_ticket_cents}
          hint={t("completedOrders")}
        />
        <Metric
          label={t("ordersNotCollected")}
          value={c.no_shows}
          hint={t("hintHistoricalNoShowRecords")}
          currency={false}
        />
      </div>
      <Panel
        title={t("customerReference")}
        description={t("verifiedPayerInformationIsPrivateAndNeverShownOn")}
      >
        <ItemGroup>
          {[
            [t("firstPurchase"), dateTime(m.first_purchase_at)],
            [t("lastPurchase"), dateTime(m.last_purchase_at)],
            [t("lastPaymentMethod"), text(c.last_payment_method)],
            [t("lastVerifiedZellePayer"), text(c.last_verified_payer)],
            [t("cancellations"), text(c.cancellations)],
          ].map(([name, value]) => (
            <Item key={name}>
              <ItemContent>
                <ItemTitle>{name}</ItemTitle>
                <ItemDescription>{value}</ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </Panel>
      <TablePanel title={t("usualProducts")}>
        <DataTable
          data={rows(c.usual_products)}
          columns={[
            { key: "product_name", label: t("product") },
            { key: "units", label: t("historicalUnits") },
          ]}
        />
      </TablePanel>
      <TablePanel
        title={t("recentOrderHistory")}
        description={t("upTo50MostRecentOrders")}
      >
        <DataTable
          data={rows(c.recent_orders)}
          actions={(order) => (
            <>
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/admin/orders/${text(order.id)}`} />}
              >
                {t("viewOrder")}
              </Button>
              <Button
                variant="ghost"
                nativeButton={false}
                render={
                  <Link
                    href={`/admin/orders/${text(order.id)}/tracking`}
                    target="_blank"
                    rel="noreferrer"
                  />
                }
              >
                {t("openTracking")}
              </Button>
            </>
          )}
          columns={[
            { key: "order_number", label: t("order"), kind: "order" },
            { key: "status", label: t("status"), kind: "status" },
            { key: "total_cents", label: t("total"), kind: "money" },
            { key: "payment_method", label: t("method"), kind: "label" },
            { key: "created_at", label: t("placed"), kind: "date" },
          ]}
        />
      </TablePanel>
    </>
  );
}
