"use client";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { type AdminData } from "@/lib/admin/data";
import {
  rows,
  text,
  record,
  number,
  money,
  dateTime,
  type Row,
} from "@/lib/admin/format";
import {
  PageHeading,
  TablePanel,
  Metric,
  ServerFilters,
  ServerPagination,
} from "./shared";
import { DataTable, type Column } from "./data-table";
import { OperationDialog } from "./operation-dialog";
import { ReportChartCard } from "./report-chart";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { CustomerActions } from "./customer-actions";

export function BusinessView({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  const cfg = { ...data.configuration, suppliers: data.extra.suppliers };
  switch (data.section) {
    case "customers":
      return (
        <>
          <PageHeading
            title={t("sectionCustomersTitle")}
            description={t("sectionCustomersDescription")}
          />
          <ServerFilters search={data.search} />
          <TablePanel title={t("customers")}>
            <DataTable
              data={data.records.map((customer) => ({
                ...customer,
                customer_status: customer.blocked ? "blocked" : "active",
              }))}
              actions={(customer) => <CustomerActions customer={customer} />}
              columns={[
                { key: "whatsapp_phone", label: "WhatsApp", kind: "customer" },
                { key: "name", label: t("name") },
                { key: "customer_status", label: t("status"), kind: "status" },
                { key: "completed_orders", label: t("completedOrders") },
                {
                  key: "total_spend_cents",
                  label: t("historicalSpend"),
                  kind: "money",
                },
                {
                  key: "last_payment_method",
                  label: t("lastMethod"),
                  kind: "label",
                },
                { key: "created_at", label: t("firstSeen"), kind: "date" },
              ]}
            />
          </TablePanel>
          <ServerPagination
            page={data.page}
            count={data.records.length}
            batch={50}
          />
        </>
      );
    case "analytics":
    case "finances":
      return <Reports data={data} />;
    case "purchases":
      return (
        <>
          <PageHeading
            title={t("sectionPurchasesTitle")}
            description={t("sectionPurchasesDescription")}
            actions={
              <>
                <OperationDialog
                  operation="supplier"
                  label={t("addSupplier")}
                />
                <OperationDialog
                  operation="purchase"
                  configuration={cfg}
                  variant="default"
                />
              </>
            }
          />
          <ServerFilters
            view={[
              { value: "purchases", label: t("purchases") },
              { value: "suppliers", label: t("suppliers") },
            ]}
          />
          <TablePanel title={t("purchasingRecords")}>
            <DataTable
              data={data.records.map((p) => ({
                ...p,
                supplier_name: rows(data.extra.suppliers).find(
                  (s) => s.id === p.supplier_id,
                )?.name,
                contact_email: record(p.contact).email,
                purchase_total: rows(data.extra.items)
                  .filter((i) => i.purchase_id === p.id)
                  .reduce(
                    (s, i) =>
                      s + number(i.quantity) * number(i.unit_cost_cents),
                    0,
                  ),
              }))}
              columns={
                data.records.some((p) => p.contact !== undefined)
                  ? [
                      { key: "name", label: t("supplier") },
                      { key: "contact_email", label: t("contactEmail") },
                      { key: "active", label: t("active"), kind: "boolean" },
                    ]
                  : [
                      { key: "supplier_name", label: t("supplier") },
                      { key: "purchased_on", label: t("purchaseDate") },
                      { key: "reference", label: t("reference") },
                      {
                        key: "purchase_total",
                        label: t("loadedLineTotal"),
                        kind: "money",
                      },
                      { key: "receipt_path", label: t("receiptReference") },
                    ]
              }
              actions={(p) =>
                p.contact !== undefined ? (
                  <OperationDialog
                    operation="supplier"
                    initial={{
                      p_id: p.id,
                      p_name: p.name,
                      p_active: p.active,
                      email: record(p.contact).email,
                      phone: record(p.contact).phone,
                      note: record(p.contact).note,
                    }}
                    label={t("editSupplier")}
                  />
                ) : null
              }
            />
          </TablePanel>
          <TablePanel
            title={t("loadedPurchaseLines")}
            description={t("eachLineRetainsItsOriginalCostAndQuantity")}
          >
            <DataTable
              data={rows(data.extra.items).map((i) => ({
                ...i,
                product_name: rows(data.configuration.products).find(
                  (p) => p.id === i.product_id,
                )?.name,
              }))}
              columns={[
                { key: "purchase_id", label: t("purchaseId") },
                { key: "product_name", label: t("product") },
                { key: "quantity", label: t("quantity") },
                { key: "unit_cost_cents", label: t("unitCost"), kind: "money" },
              ]}
            />
          </TablePanel>
          <ServerPagination
            page={data.page}
            count={data.records.length}
            batch={100}
          />
        </>
      );
    case "notifications":
      return (
        <>
          <PageHeading
            title={t("sectionNotificationsTitle")}
            description={t("sectionNotificationsDescription")}
          />
          <Alert>
            <AlertTitle>{t("theOutboxDoesNotSendMessagesByItself")}</AlertTitle>
            <AlertDescription>
              {t("theWhatsappSenderStillNeedsToBeConnectedAn")}{" "}
            </AlertDescription>
          </Alert>
          <TablePanel title={t("notificationDelivery")}>
            <DataTable
              data={data.records}
              columns={[
                { key: "order_id", label: t("orderId") },
                { key: "status", label: t("delivery"), kind: "status" },
                { key: "attempts", label: t("attempts") },
                { key: "provider_message_id", label: t("providerMessageId") },
                { key: "last_error", label: t("lastResult") },
                { key: "created_at", label: t("created"), kind: "date" },
                { key: "sent_at", label: t("sent"), kind: "date" },
              ]}
              actions={(n) => (
                <>
                  {["uncertain", "failed"].includes(text(n.status)) && (
                    <OperationDialog
                      operation="notification"
                      initial={{ p_notification: n.id }}
                      label={t("reconcile")}
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    nativeButton={false}
                    render={<Link href={`/admin/orders/${text(n.order_id)}`} />}
                  >
                    {t("viewOrder")}{" "}
                  </Button>
                </>
              )}
            />
          </TablePanel>
          <ServerPagination
            page={data.page}
            count={data.records.length}
            batch={100}
          />
        </>
      );
    case "audit":
      return (
        <>
          <PageHeading
            title={t("sectionAuditTitle")}
            description={t("sectionAuditDescription")}
          />
          <TablePanel title={t("activityLog")}>
            <DataTable
              data={data.records.map((a) => ({
                ...a,
                reason:
                  record(a.details).reason ?? record(a.details).p_reason ?? "—",
              }))}
              columns={[
                { key: "created_at", label: t("when"), kind: "date" },
                { key: "operation", label: t("action") },
                { key: "actor_id", label: t("staffId") },
                { key: "actor_role", label: t("authRole") },
                { key: "entity_id", label: t("entity") },
                { key: "reason", label: t("reason") },
              ]}
            />
          </TablePanel>
          <ServerPagination
            page={data.page}
            count={data.records.length}
            batch={100}
          />
        </>
      );
    default:
      return null;
  }
}
function Reports({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  const r = data.extra;
  const financial = data.section === "finances";
  const reportRows = [
    {
      metric: t("deliveredSalesExcludingTax"),
      value: number(r.sales_ex_tax_cents),
    },
    {
      metric: t("saleRefundsExcludingTax"),
      value: -number(r.sale_refunds_ex_tax_cents),
    },
    {
      metric: t("costOfDeliveredOrders"),
      value: -number(r.cost_of_sales_cents),
    },
    {
      metric: t("wasteAndInternalUse"),
      value: -number(r.waste_and_internal_use_cents),
    },
    {
      metric: t("operatingExpenses"),
      value: -number(r.operating_expenses_cents),
    },
    {
      metric: t("estimatedNetProfit"),
      value: number(r.net_profit_estimate_cents),
    },
    {
      metric: t("estimatedTaxReserve"),
      value: number(r.tax_reserve_estimate_cents),
    },
    {
      metric: t("availableAfterReserve"),
      value: number(r.available_after_reserve_cents),
    },
    { metric: t("actualFundsReceived"), value: number(r.cash_received_cents) },
    { metric: t("refundsPaid"), value: number(r.refunds_paid_cents) },
    { metric: t("taxOnDeliveredSales"), value: number(r.tax_on_sales_cents) },
  ];
  return (
    <>
      <PageHeading
        title={
          financial ? t("sectionFinancesTitle") : t("sectionAnalyticsTitle")
        }
        description={
          financial
            ? t("sectionFinancesDescription")
            : t("sectionAnalyticsDescription")
        }
        actions={
          financial ? (
            <OperationDialog operation="expense" variant="default" />
          ) : undefined
        }
      />
      <ServerFilters from={data.from} until={data.until} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label={t("deliveredSales")}
          value={r.sales_ex_tax_cents}
          hint={t("hintExcludesCollectedTaxes")}
        />
        <Metric
          label={financial ? t("estimatedNetProfit") : t("averageTicket")}
          value={
            financial
              ? r.net_profit_estimate_cents
              : r.average_ticket_ex_tax_cents
          }
          hint={
            financial
              ? t("afterRecordedCostsAndExpenses")
              : t("deliveredOrdersBeforeTax")
          }
        />
        <Metric
          label={financial ? t("actualFundsReceived") : t("completedOrders")}
          value={financial ? r.cash_received_cents : r.completed_orders}
          hint={
            financial
              ? t("includesPaymentsOnUncompletedOrders")
              : t("inTheSelectedCaliforniaDateRange")
          }
          currency={financial}
        />
        <Metric
          label={financial ? t("recordedLosses") : t("returningBuyers")}
          value={financial ? r.waste_and_internal_use_cents : r.repeat_buyers}
          hint={
            financial
              ? t("wasteInternalUseAndPreparedCancellations")
              : t("atLeastOneEarlierCompletedPurchase")
          }
          currency={financial}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <ReportChartCard
          title={t("orderVolumeByHour")}
          description={t(
            "californiaLocalTimeVolumeIsNotGuaranteedFutureDemand",
          )}
          data={r.hourly_demand}
        />
        <ReportChartCard
          title={t("salesByChannel")}
          description={t("deliveredOrderRevenueExcludingTaxes")}
          data={r.sales_by_channel}
          kind="channel"
        />
      </div>
      {financial ? (
        <>
          <Alert>
            <AlertTitle>{t("managementEstimatesNotTaxAccounting")}</AlertTitle>
            <AlertDescription>
              {t("inventoryPurchasesAreNotAlsoCountedAsOperatingExpenses")}{" "}
            </AlertDescription>
          </Alert>
          <TablePanel
            title={t("financialSummary")}
            description={t("csvExportIncludesTheSelectedReportPeriod")}
          >
            <DataTable
              data={reportRows}
              columns={[
                { key: "metric", label: t("metric") },
                { key: "value", label: t("amount"), kind: "money" },
              ]}
              exportName={`churru-finances-${data.from}-${data.until}`}
            />
          </TablePanel>
          <TablePanel
            title={t("operatingExpenseHistory")}
            description={t(
              "thisPaginatedHistoryIsSeparateFromTheSelectedReport",
            )}
          >
            <DataTable
              data={data.records}
              columns={[
                { key: "spent_on", label: t("date") },
                { key: "category", label: t("category") },
                { key: "description", label: t("description") },
                { key: "amount_cents", label: t("expense"), kind: "money" },
                { key: "receipt_path", label: t("receiptReference") },
              ]}
            />
          </TablePanel>
          <ServerPagination
            page={data.page}
            count={data.records.length}
            batch={100}
          />
        </>
      ) : (
        <>
          <TablePanel
            title={t("productPerformance")}
            description={t(
              "actualUnitsSoldAndHistoricalComponentCostsComboRevenue",
            )}
          >
            <DataTable
              data={rows(r.products)}
              columns={[
                { key: "product_name", label: t("product") },
                { key: "units", label: t("unitsSold") },
                {
                  key: "cost_cents",
                  label: t("historicalCost"),
                  kind: "money",
                },
              ]}
              exportName={`churru-products-${data.from}-${data.until}`}
            />
          </TablePanel>
          <div className="grid gap-5 xl:grid-cols-2">
            <TablePanel
              title={t("purchaseFunnel")}
              description={t(
                "unavailableDemandIsAnObservableSignalNotAGuaranteed",
              )}
            >
              <DataTable
                data={rows(r.funnel)}
                columns={[
                  { key: "kind", label: t("event") },
                  { key: "events", label: t("count") },
                ]}
                filter={false}
              />
            </TablePanel>
            <TablePanel
              title={t("serviceTiming")}
              description={t("averagesAcrossCompletedOrdersInThisDateRange")}
            >
              <DataTable
                data={Object.entries(record(r.timings)).map(([key, value]) => ({
                  metric: key.replaceAll("_", " "),
                  minutes:
                    value === null
                      ? t("notMeasured")
                      : (number(value) / 60).toFixed(1),
                }))}
                columns={[
                  { key: "metric", label: t("timing") },
                  { key: "minutes", label: t("minutes") },
                ]}
                filter={false}
              />
            </TablePanel>
          </div>
        </>
      )}
    </>
  );
}
