"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { type AdminData } from "@/lib/admin/data";
import {
  rows,
  record,
  text,
  number,
  dollars,
  businessDate,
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
import { ManualOrder } from "./manual-order";
import { Button } from "@/components/ui/button";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { KitchenCapacity, OrderBoard } from "./order-board";
import { OrderTableActions } from "./order-actions";

const orderColumns: Column[] = [
  { key: "order_number", label: "Order", kind: "order" },
  { key: "source", label: "Channel", kind: "label" },
  { key: "status", label: "Status", kind: "status" },
  { key: "kitchen_status", label: "Kitchen", kind: "status" },
  { key: "payment_status", label: "Payment", kind: "status" },
  { key: "total_cents", label: "Total", kind: "money" },
  { key: "created_at", label: "Created", kind: "date" },
];
export function OperationsView({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  const cfg = data.configuration;
  switch (data.section) {
    case "orders":
      return (
        <>
          <PageHeading
            title={t("sectionOrdersTitle")}
            description={t("sectionOrdersDescription")}
            actions={<ManualOrder configuration={cfg} />}
          />
          <ServerFilters
            from={data.from}
            until={data.until}
            search={data.search}
            status
          />
          <TablePanel
            title={t("orderHistory")}
            description={t("paymentKitchenAndArrivalAreTrackedIndependently")}
          >
            <DataTable
              data={data.records}
              columns={orderColumns}
              empty={t("noOrdersInThisPeriod")}
              actions={(order) => <OrderTableActions order={order} />}
            />
          </TablePanel>
          <ServerPagination
            page={data.page}
            count={data.records.length}
            batch={50}
          />
        </>
      );
    case "inventory":
      return (
        <>
          <PageHeading
            title={t("sectionInventoryTitle")}
            description={t("sectionInventoryDescription")}
            actions={
              <OperationDialog
                operation="inventory"
                configuration={cfg}
                variant="default"
              />
            }
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Metric
              label={t("availableUnits")}
              value={data.records.reduce((s, p) => s + number(p.available), 0)}
              hint={t("hintNotReservedOrCommitted")}
              currency={false}
            />
            <Metric
              label={t("reservedUnits")}
              value={data.records.reduce((s, p) => s + number(p.reserved), 0)}
              hint={t("hintWaitingForPaymentOrReview")}
              currency={false}
            />
            <Metric
              label={t("committedUnits")}
              value={data.records.reduce((s, p) => s + number(p.committed), 0)}
              hint={t("hintAcceptedNotYetInPreparation")}
              currency={false}
            />
          </div>
          <TablePanel
            title={t("stockBalances")}
            description={t("adjustmentsCannotRemoveUnitsHeldByAnOrder")}
          >
            <DataTable
              data={data.records}
              columns={[
                { key: "name", label: t("product") },
                { key: "sku", label: "SKU" },
                { key: "on_hand", label: t("onHand") },
                { key: "reserved", label: t("reserved") },
                { key: "committed", label: t("committed") },
                { key: "available", label: t("available") },
              ]}
              actions={(p) => (
                <OperationDialog
                  operation="inventory"
                  initial={{ p_product: p.product_id }}
                  configuration={cfg}
                  label={t("adjust")}
                />
              )}
            />
          </TablePanel>
          <TablePanel
            title={t("activeStockHolds")}
            description={t(
              "declaredPaymentsMustBeResolvedBeforeTheirInventoryIs",
            )}
          >
            <DataTable
              data={rows(data.extra.allocations)}
              columns={[
                { key: "order_number", label: t("order"), kind: "order" },
                { key: "product_id", label: t("productId") },
                { key: "quantity", label: t("units") },
                { key: "state", label: t("allocation"), kind: "status" },
                { key: "expires_at", label: t("unpaidExpiry"), kind: "date" },
                {
                  key: "review_due_at",
                  label: t("reviewDeadline"),
                  kind: "date",
                },
              ]}
              actions={(a) => (
                <OperationDialog
                  operation="extend"
                  initial={{ p_order: a.order_id }}
                  label={t("extend")}
                />
              )}
            />
          </TablePanel>
          <TablePanel title={t("recentInventoryMovements")}>
            <DataTable
              data={rows(data.extra.movements).map((m) => ({
                ...m,
                name: rows(cfg.products).find((p) => p.id === m.product_id)
                  ?.name,
              }))}
              columns={[
                { key: "name", label: t("product") },
                { key: "kind", label: t("movement"), kind: "status" },
                { key: "quantity", label: t("units") },
                { key: "on_hand_delta", label: t("physicalChange") },
                { key: "reason", label: t("reason") },
                { key: "created_at", label: t("recorded"), kind: "date" },
              ]}
            />
          </TablePanel>
        </>
      );
    case "production":
      return (
        <>
          <PageHeading
            title={t("sectionProductionTitle")}
            description={t("sectionProductionDescription")}
            actions={
              <>
                <OperationDialog operation="plan" configuration={cfg} />
                <OperationDialog
                  operation="production"
                  configuration={cfg}
                  variant="default"
                />
              </>
            }
          />
          <TablePanel title={t("productionPlans")}>
            <DataTable
              data={data.records.map((p) => ({
                ...p,
                name: rows(cfg.products).find((x) => x.id === p.product_id)
                  ?.name,
              }))}
              columns={[
                { key: "local_date", label: t("productionDate") },
                { key: "name", label: t("product") },
                { key: "planned_quantity", label: t("plannedUnits") },
                { key: "note", label: t("note") },
              ]}
              actions={(p) => (
                <OperationDialog
                  operation="production"
                  initial={{
                    p_product: p.product_id,
                    p_plan: p.id,
                    p_quantity: p.planned_quantity,
                  }}
                  configuration={cfg}
                  label={t("recordActual")}
                />
              )}
            />
          </TablePanel>
          <TablePanel
            title={t("actualProduction")}
            description={t("historicalQuantitiesAndCostsArePreserved")}
          >
            <DataTable
              data={rows(data.extra.runs).map((p) => ({
                ...p,
                name: rows(cfg.products).find((x) => x.id === p.product_id)
                  ?.name,
              }))}
              columns={[
                { key: "name", label: t("product") },
                { key: "quantity", label: t("producedUnits") },
                { key: "unit_cost_cents", label: t("unitCost"), kind: "money" },
                { key: "produced_at", label: t("recorded"), kind: "date" },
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
    case "kitchen":
      return <Kitchen data={data} />;
    case "pickups":
      return (
        <>
          <PageHeading
            title={t("sectionPickupsTitle")}
            description={t("sectionPickupsDescription")}
          />
          <TablePanel title={t("pickupQueue")}>
            <DataTable
              data={data.records}
              columns={[
                { key: "order_number", label: t("order") },
                { key: "kitchen_status", label: t("kitchen"), kind: "status" },
                { key: "vehicle_description", label: t("vehicle") },
                { key: "arrived_at", label: t("arrived"), kind: "date" },
                { key: "ready_at", label: t("readySince"), kind: "date" },
                {
                  key: "balance_due_cents",
                  label: t("outstanding"),
                  kind: "money",
                },
              ]}
              actions={(o) => (
                <>
                  {o.payment_method === "cash" &&
                    number(o.balance_due_cents) > 0 && (
                      <OperationDialog
                        operation="payment"
                        initial={{
                          p_order: o.order_id,
                          p_amount_cents: dollars(o.balance_due_cents),
                        }}
                        label={t("collectCash")}
                      />
                    )}
                  {o.kitchen_status === "ready" && (
                    <OperationDialog
                      operation="advance"
                      initial={{ p_order: o.order_id, p_target: "delivered" }}
                      label={t("markDelivered")}
                    />
                  )}
                </>
              )}
            />
          </TablePanel>
        </>
      );
    case "payments":
      return <Payments data={data} />;
    default:
      return null;
  }
}
function Kitchen({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  return (
    <>
      <PageHeading
        title={t("sectionKitchenTitle")}
        description={t("sectionKitchenDescription")}
      />
      <KitchenCapacity
        orders={data.records}
        capacity={record(data.extra.capacity)}
      />
      <OrderBoard
        orders={data.records}
        kitchenOnly
        canManageOrders={data.extra.can_manage_orders === true}
      />
    </>
  );
}
function Payments({ data }: { data: AdminData }) {
  const t = useTranslations("App");
  const isDeclaration = data.records.some((r) => r.declared_at !== undefined);
  const isIssue = data.records.some((r) => r.public_message !== undefined);
  const columns: Column[] = isDeclaration
    ? [
        { key: "order_id", label: t("orderId") },
        { key: "payer_name", label: t("declaredPayer") },
        { key: "amount_cents", label: t("declaredAmount"), kind: "money" },
        { key: "late", label: t("late"), kind: "boolean" },
        { key: "status", label: t("status"), kind: "status" },
        { key: "declared_at", label: t("declared"), kind: "date" },
      ]
    : isIssue
      ? [
          { key: "order_id", label: t("orderId") },
          { key: "kind", label: t("type"), kind: "status" },
          { key: "public_message", label: t("publicMessage") },
          { key: "created_at", label: t("reported"), kind: "date" },
          { key: "resolved_at", label: t("resolved"), kind: "date" },
        ]
      : [
          { key: "order_id", label: t("orderId") },
          { key: "amount_cents", label: t("amount"), kind: "money" },
          { key: "payer_name", label: t("verifiedPayer") },
          { key: "bank_date", label: t("bankDate") },
          { key: "bank_reference", label: t("bankReference") },
          { key: "reason", label: t("reason") },
        ];
  return (
    <>
      <PageHeading
        title={t("sectionPaymentsTitle")}
        description={t("sectionPaymentsDescription")}
      />
      <Alert>
        <AlertTitle>{t("verifyInYourBankFirst")}</AlertTitle>
        <AlertDescription>
          {t("compareTheActualPayerAmountAndCaliforniaBankDate")}{" "}
        </AlertDescription>
      </Alert>
      <ServerFilters
        view={[
          { value: "declarations", label: t("transferDeclarations") },
          { value: "payments", label: t("verifiedReceipts") },
          { value: "issues", label: t("paymentOrderIssues") },
          { value: "refunds", label: t("recordedRefunds") },
        ]}
      />
      <TablePanel title={t("paymentActivity")}>
        <DataTable
          data={data.records}
          columns={columns}
          actions={(p) => (
            <>
              <Button
                size="sm"
                variant="ghost"
                nativeButton={false}
                render={<Link href={`/admin/orders/${text(p.order_id)}`} />}
              >
                {t("viewOrder")}{" "}
              </Button>
              {isDeclaration && p.status === "pending" && (
                <OperationDialog
                  operation="payment"
                  initial={{
                    p_order: p.order_id,
                    p_declaration: p.id,
                    p_amount_cents: dollars(p.amount_cents),
                    p_payer_name: p.payer_name,
                    p_bank_date: businessDate(),
                  }}
                  label={t("verifyFunds")}
                />
              )}
              {isIssue && !p.resolved_at && (
                <OperationDialog
                  operation="resolveIssue"
                  initial={{ p_issue: p.id }}
                  label={t("resolve")}
                />
              )}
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
}
