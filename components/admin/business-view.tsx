"use client";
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
export function BusinessView({ data }: { data: AdminData }) {
  const cfg = { ...data.configuration, suppliers: data.extra.suppliers };
  switch (data.section) {
    case "customers":
      return (
        <>
          <PageHeading
            title="The people behind every order."
            description="Recognized by WhatsApp number. No customer accounts or promotional campaigns."
          />
          <ServerFilters search={data.search} />
          <TablePanel title="Customers">
            <DataTable
              data={data.records}
              columns={[
                { key: "whatsapp_phone", label: "WhatsApp", kind: "customer" },
                { key: "name", label: "Name" },
                { key: "completed_orders", label: "Completed orders" },
                {
                  key: "total_spend_cents",
                  label: "Historical spend",
                  kind: "money",
                },
                { key: "last_payment_method", label: "Last method" },
                { key: "created_at", label: "First seen", kind: "date" },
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
            title="Stock up with confidence."
            description="Supplier purchases add inventory. They are not a second operating expense."
            actions={
              <>
                <OperationDialog operation="supplier" label="Add supplier" />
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
              { value: "purchases", label: "Purchases" },
              { value: "suppliers", label: "Suppliers" },
            ]}
          />
          <TablePanel title="Purchasing records">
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
                      { key: "name", label: "Supplier" },
                      { key: "contact_email", label: "Contact email" },
                      { key: "active", label: "Active", kind: "boolean" },
                    ]
                  : [
                      { key: "supplier_name", label: "Supplier" },
                      { key: "purchased_on", label: "Purchase date" },
                      { key: "reference", label: "Reference" },
                      {
                        key: "purchase_total",
                        label: "Loaded line total",
                        kind: "money",
                      },
                      { key: "receipt_path", label: "Receipt reference" },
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
                    label="Edit supplier"
                  />
                ) : null
              }
            />
          </TablePanel>
          <TablePanel
            title="Loaded purchase lines"
            description="Each line retains its original cost and quantity."
          >
            <DataTable
              data={rows(data.extra.items).map((i) => ({
                ...i,
                product_name: rows(data.configuration.products).find(
                  (p) => p.id === i.product_id,
                )?.name,
              }))}
              columns={[
                { key: "purchase_id", label: "Purchase ID" },
                { key: "product_name", label: "Product" },
                { key: "quantity", label: "Quantity" },
                { key: "unit_cost_cents", label: "Unit cost", kind: "money" },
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
            title="Keep customers in the loop."
            description="Transactional updates, safely delivered within the messaging window."
          />
          <Alert>
            <AlertTitle>The outbox does not send messages by itself</AlertTitle>
            <AlertDescription>
              The WhatsApp sender still needs to be connected. An uncertain
              outcome is never automatically resent: reconcile it with the
              provider before retrying.
            </AlertDescription>
          </Alert>
          <TablePanel title="Notification delivery">
            <DataTable
              data={data.records}
              columns={[
                { key: "order_id", label: "Order ID" },
                { key: "status", label: "Delivery", kind: "status" },
                { key: "attempts", label: "Attempts" },
                { key: "provider_message_id", label: "Provider message ID" },
                { key: "last_error", label: "Last result" },
                { key: "created_at", label: "Created", kind: "date" },
                { key: "sent_at", label: "Sent", kind: "date" },
              ]}
              actions={(n) => (
                <>
                  {["uncertain", "failed"].includes(text(n.status)) && (
                    <OperationDialog
                      operation="notification"
                      initial={{ p_notification: n.id }}
                      label="Reconcile"
                    />
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    nativeButton={false}
                    render={<Link href={`/admin/orders/${text(n.order_id)}`} />}
                  >
                    View order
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
            title="A clear trail of every change."
            description="Sensitive changes keep their date, actor, and reason. This history is read-only."
          />
          <TablePanel title="Activity log">
            <DataTable
              data={data.records.map((a) => ({
                ...a,
                reason:
                  record(a.details).reason ?? record(a.details).p_reason ?? "—",
              }))}
              columns={[
                { key: "created_at", label: "When", kind: "date" },
                { key: "operation", label: "Action" },
                { key: "actor_id", label: "Staff ID" },
                { key: "actor_role", label: "Auth role" },
                { key: "entity_id", label: "Entity" },
                { key: "reason", label: "Reason" },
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
  const r = data.extra;
  const financial = data.section === "finances";
  const reportRows = [
    {
      metric: "Delivered sales, excluding tax",
      value: number(r.sales_ex_tax_cents),
    },
    {
      metric: "Sale refunds, excluding tax",
      value: -number(r.sale_refunds_ex_tax_cents),
    },
    {
      metric: "Cost of delivered orders",
      value: -number(r.cost_of_sales_cents),
    },
    {
      metric: "Waste and internal use",
      value: -number(r.waste_and_internal_use_cents),
    },
    {
      metric: "Operating expenses",
      value: -number(r.operating_expenses_cents),
    },
    {
      metric: "Estimated net profit",
      value: number(r.net_profit_estimate_cents),
    },
    { metric: "Actual funds received", value: number(r.cash_received_cents) },
    { metric: "Refunds paid", value: number(r.refunds_paid_cents) },
    { metric: "Tax on delivered sales", value: number(r.tax_on_sales_cents) },
  ];
  return (
    <>
      <PageHeading
        title={
          financial
            ? "Know where the business stands."
            : "Less guessing. More understanding."
        }
        description={
          financial
            ? "Revenue and collections are different. These reports keep them separate."
            : "Use real sales and observable demand to guide the next batch."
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
          label="Delivered sales"
          value={r.sales_ex_tax_cents}
          hint="Excludes collected taxes"
        />
        <Metric
          label={financial ? "Estimated net profit" : "Average ticket"}
          value={
            financial
              ? r.net_profit_estimate_cents
              : r.average_ticket_ex_tax_cents
          }
          hint={
            financial
              ? "After recorded costs and expenses"
              : "Delivered orders, before tax"
          }
        />
        <Metric
          label={financial ? "Actual funds received" : "Completed orders"}
          value={financial ? r.cash_received_cents : r.completed_orders}
          hint={
            financial
              ? "Includes payments on uncompleted orders"
              : "In the selected California date range"
          }
          currency={financial}
        />
        <Metric
          label={financial ? "Recorded losses" : "Returning buyers"}
          value={financial ? r.waste_and_internal_use_cents : r.repeat_buyers}
          hint={
            financial
              ? "Waste, internal use, and prepared cancellations"
              : "At least one earlier completed purchase"
          }
          currency={financial}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <ReportChartCard
          title="Order volume by hour"
          description="California local time. Volume is not guaranteed future demand."
          data={r.hourly_demand}
        />
        <ReportChartCard
          title="Sales by channel"
          description="Delivered order revenue, excluding taxes."
          data={r.sales_by_channel}
          kind="channel"
        />
      </div>
      {financial ? (
        <>
          <Alert>
            <AlertTitle>Management estimates, not tax accounting</AlertTitle>
            <AlertDescription>
              Inventory purchases are not also counted as operating expenses.
              Avoid including the same operating cost both in unit costs and
              expenses. Taxes collected are not your revenue.
            </AlertDescription>
          </Alert>
          <TablePanel
            title="Financial summary"
            description="CSV export includes the selected report period."
          >
            <DataTable
              data={reportRows}
              columns={[
                { key: "metric", label: "Metric" },
                { key: "value", label: "Amount", kind: "money" },
              ]}
              exportName={`churru-finances-${data.from}-${data.until}`}
            />
          </TablePanel>
          <TablePanel
            title="Operating expense history"
            description="This paginated history is separate from the selected report period."
          >
            <DataTable
              data={data.records}
              columns={[
                { key: "spent_on", label: "Date" },
                { key: "category", label: "Category" },
                { key: "description", label: "Description" },
                { key: "amount_cents", label: "Expense", kind: "money" },
                { key: "receipt_path", label: "Receipt reference" },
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
            title="Product performance"
            description="Actual units sold and historical component costs. Combo revenue is not arbitrarily allocated to individual products."
          >
            <DataTable
              data={rows(r.products)}
              columns={[
                { key: "product_name", label: "Product" },
                { key: "units", label: "Units sold" },
                { key: "cost_cents", label: "Historical cost", kind: "money" },
              ]}
              exportName={`churru-products-${data.from}-${data.until}`}
            />
          </TablePanel>
          <div className="grid gap-5 xl:grid-cols-2">
            <TablePanel
              title="Purchase funnel"
              description="Unavailable demand is an observable signal, not a guaranteed lost sale."
            >
              <DataTable
                data={rows(r.funnel)}
                columns={[
                  { key: "kind", label: "Event" },
                  { key: "events", label: "Count" },
                ]}
                filter={false}
              />
            </TablePanel>
            <TablePanel
              title="Service timing"
              description="Averages across completed orders in this date range."
            >
              <DataTable
                data={Object.entries(record(r.timings)).map(([key, value]) => ({
                  metric: key.replaceAll("_", " "),
                  minutes:
                    value === null
                      ? "Not measured"
                      : (number(value) / 60).toFixed(1),
                }))}
                columns={[
                  { key: "metric", label: "Timing" },
                  { key: "minutes", label: "Minutes" },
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
