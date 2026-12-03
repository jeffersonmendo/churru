"use client";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CheckmarkCircle02Icon,
  AlertCircleIcon,
} from "@hugeicons/core-free-icons";
import { type AdminData } from "@/lib/admin/data";
import { record, rows, text, number } from "@/lib/admin/format";
import { PageHeading, Panel, TablePanel, Metric } from "./shared";
import { OperationDialog } from "./operation-dialog";
import { ReportChartCard } from "./report-chart";
import { DataTable, type Column } from "./data-table";
import {
  ItemGroup,
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemMedia,
} from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { dollars } from "@/lib/admin/format";
export function Overview({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  const settings = record(data.configuration.business);
  const effective = record(data.extra.business);
  const today = record(data.extra.today);
  const ready = [
    {
      name: t("completeMenu"),
      detail: t("anActiveComboWithConfiguredGroupsAndOptions"),
      done: rows(data.configuration.combos).some((c) => c.active),
    },
    {
      name: t("openingHours"),
      detail: t("weeklyWindowsOrDateExceptionsInCaliforniaTime"),
      done: rows(data.configuration.hours).length > 0,
    },
    {
      name: t("paymentMethods"),
      detail: t("atLeastOneEnabledPaymentMethod"),
      done: rows(data.configuration.payment_methods).some((m) => m.enabled),
    },
    {
      name: t("taxConfirmed"),
      detail: t("anExplicitRateIncludingZeroWhenApplicable"),
      done:
        settings.tax_rate_bps !== null && settings.tax_rate_bps !== undefined,
    },
    {
      name: t("launchApproved"),
      detail: t("ownerConfirmsTheOperationIsReadyToTrade"),
      done: settings.launch_ready === true,
    },
  ];
  const cols: Column[] = [
    { key: "order_number", label: t("order"), kind: "order" },
    { key: "status", label: t("orderStatus"), kind: "status" },
    { key: "kitchen_status", label: t("kitchen"), kind: "status" },
    { key: "total_cents", label: t("total"), kind: "money" },
    { key: "created_at", label: t("received"), kind: "date" },
  ];
  return (
    <>
      <PageHeading
        title={t("sectionOverviewTitle")}
        description={t("sectionOverviewDescription")}
        actions={
          <>
            <OperationDialog
              operation="inventory"
              configuration={data.configuration}
              label={t("adjustStock")}
            />
            <OperationDialog
              operation="business"
              initial={{
                ...settings,
                tax_rate_bps:
                  settings.tax_rate_bps === null
                    ? ""
                    : dollars(settings.tax_rate_bps),
              }}
              label={t("manageService")}
              variant="default"
            />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant={effective.status === "open" ? "default" : "secondary"}>
          {text(effective.status, "closed").replaceAll("_", " ")}
        </Badge>
        <span className="text-sm text-muted-foreground">
          {settings.launch_ready
            ? t("serviceFollowsYourConfiguredHoursAndLiveAvailability")
            : t("yourWorkspaceIsReadyFinishSetupBeforeAcceptingOrders")}
        </span>
      </div>
      {!settings.launch_ready && (
        <Alert>
          <AlertTitle>{t("aFewThingsBeforeYourFirstOrder")}</AlertTitle>
          <AlertDescription>
            {t("confirmSaucesCostsInventoryTaxesHoursAndPaymentDetails")}{" "}
          </AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Metric
          label={t("todaySNetSales")}
          value={today.sales_ex_tax_cents}
          hint={t("deliveredOrdersBeforeTax")}
        />
        <Metric
          label={t("moneyReceived")}
          value={today.cash_received_cents}
          hint={t("hintVerifiedZelleAndCollectedCash")}
        />
        <Metric
          label={t("activeOrders")}
          value={data.extra.active_orders}
          hint={`${number(data.extra.ready_for_pickup)} ready for pickup`}
          currency={false}
        />
        <Metric
          label={t("estimatedProfit")}
          value={today.net_profit_estimate_cents}
          hint={t("hintAfterRecordedCostsLossesAndExpenses")}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
        <ReportChartCard
          title={t("todaySOrderFlow")}
          description={t("orderVolumeByHourCaliforniaTime")}
          data={today.hourly_demand}
        />
        <Panel
          title={
            ready.every((i) => i.done)
              ? t("atAGlance")
              : t("yourOpeningChecklist")
          }
          description={
            ready.every((i) => i.done)
              ? t("theDetailsThatNeedYourAttention")
              : `${ready.filter((i) => i.done).length} of ${ready.length} foundations configured`
          }
          footer={
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href="/admin/settings" />}
            >
              {t("openBusinessSettings")}{" "}
            </Button>
          }
        >
          <ItemGroup>
            {ready.map((item) => (
              <Item key={item.name} size="sm">
                <ItemMedia>
                  <HugeiconsIcon
                    icon={item.done ? CheckmarkCircle02Icon : AlertCircleIcon}
                    className={
                      item.done ? "text-primary" : "text-muted-foreground"
                    }
                  />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{item.name}</ItemTitle>
                  <ItemDescription>{item.detail}</ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </Panel>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric
          label={t("paymentsToVerify")}
          value={data.extra.payments_to_verify}
          hint={t("hintCheckReceivedFundsInYourBank")}
          currency={false}
        />
        <Metric
          label={t("customersWaiting")}
          value={data.extra.customers_waiting}
          hint={t("hintArrivalRecordedDeliveryOutstanding")}
          currency={false}
        />
        <Metric
          label={t("openIssues")}
          value={data.extra.open_issues}
          hint={t("hintPaymentAndOperationalFollowUp")}
          currency={false}
        />
      </div>
      <TablePanel
        title={t("recentOrders")}
        description={t("theLatestActivityFromYourSharedOrderSystem")}
        actions={
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/admin/orders" />}
          >
            {t("viewOrders")}{" "}
          </Button>
        }
      >
        <DataTable
          data={data.records}
          columns={cols}
          filter={false}
          empty={t("yourFirstOrderStartsHere")}
          description={t("ordersFromWhatsappAndManualEntryWillAppearHere")}
        />
      </TablePanel>
    </>
  );
}
