"use client";
import Link from "next/link";
import { type AdminData } from "@/lib/admin/data";
import {
  rows,
  record,
  text,
  number,
  dollars,
  businessDate,
  money,
  dateTime,
  type Row,
} from "@/lib/admin/format";
import {
  PageHeading,
  Panel,
  TablePanel,
  Metric,
  ServerFilters,
  ServerPagination,
} from "./shared";
import { DataTable, StatusBadge, type Column } from "./data-table";
import { OperationDialog } from "./operation-dialog";
import { ManualOrder } from "./manual-order";
import { localDatetime } from "./catalog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
const orderColumns: Column[] = [
  { key: "order_number", label: "Order", kind: "order" },
  { key: "source", label: "Channel" },
  { key: "status", label: "Status", kind: "status" },
  { key: "kitchen_status", label: "Kitchen", kind: "status" },
  { key: "payment_status", label: "Payment", kind: "status" },
  { key: "total_cents", label: "Total", kind: "money" },
  { key: "created_at", label: "Created", kind: "date" },
];
export function OperationsView({ data }: { data: AdminData }) {
  const cfg = data.configuration;
  switch (data.section) {
    case "orders":
      return (
        <>
          <PageHeading
            title="Every order. Nothing missed."
            description="Manage reservations, payments, preparation, and collection."
            actions={<ManualOrder configuration={cfg} />}
          />
          <ServerFilters
            from={data.from}
            until={data.until}
            search={data.search}
            status
          />
          <TablePanel
            title="Order history"
            description="Payment, kitchen, and arrival are tracked independently."
          >
            <DataTable
              data={data.records}
              columns={orderColumns}
              empty="No orders in this period"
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
            title="Know exactly what's available."
            description="Stock shared by the website, WhatsApp, and your kitchen."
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
              label="Available units"
              value={data.records.reduce((s, p) => s + number(p.available), 0)}
              hint="Not reserved or committed"
              currency={false}
            />
            <Metric
              label="Reserved units"
              value={data.records.reduce((s, p) => s + number(p.reserved), 0)}
              hint="Waiting for payment or review"
              currency={false}
            />
            <Metric
              label="Committed units"
              value={data.records.reduce((s, p) => s + number(p.committed), 0)}
              hint="Accepted, not yet in preparation"
              currency={false}
            />
          </div>
          <TablePanel
            title="Stock balances"
            description="Adjustments cannot remove units held by an order."
          >
            <DataTable
              data={data.records}
              columns={[
                { key: "name", label: "Product" },
                { key: "sku", label: "SKU" },
                { key: "on_hand", label: "On hand" },
                { key: "reserved", label: "Reserved" },
                { key: "committed", label: "Committed" },
                { key: "available", label: "Available" },
              ]}
              actions={(p) => (
                <OperationDialog
                  operation="inventory"
                  initial={{ p_product: p.product_id }}
                  configuration={cfg}
                  label="Adjust"
                />
              )}
            />
          </TablePanel>
          <TablePanel
            title="Active stock holds"
            description="Declared payments must be resolved before their inventory is released."
          >
            <DataTable
              data={rows(data.extra.allocations)}
              columns={[
                { key: "order_number", label: "Order", kind: "order" },
                { key: "product_id", label: "Product ID" },
                { key: "quantity", label: "Units" },
                { key: "state", label: "Allocation", kind: "status" },
                { key: "expires_at", label: "Unpaid expiry", kind: "date" },
                {
                  key: "review_due_at",
                  label: "Review deadline",
                  kind: "date",
                },
              ]}
              actions={(a) => (
                <OperationDialog
                  operation="extend"
                  initial={{ p_order: a.order_id }}
                  label="Extend"
                />
              )}
            />
          </TablePanel>
          <TablePanel title="Recent inventory movements">
            <DataTable
              data={rows(data.extra.movements).map((m) => ({
                ...m,
                name: rows(cfg.products).find((p) => p.id === m.product_id)
                  ?.name,
              }))}
              columns={[
                { key: "name", label: "Product" },
                { key: "kind", label: "Movement", kind: "status" },
                { key: "quantity", label: "Units" },
                { key: "on_hand_delta", label: "Physical change" },
                { key: "reason", label: "Reason" },
                { key: "created_at", label: "Recorded", kind: "date" },
              ]}
            />
          </TablePanel>
        </>
      );
    case "production":
      return (
        <>
          <PageHeading
            title="Plan thoughtfully. Make it fresh."
            description="Production plans guide the day. Only recorded actual production adds stock."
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
          <TablePanel title="Production plans">
            <DataTable
              data={data.records.map((p) => ({
                ...p,
                name: rows(cfg.products).find((x) => x.id === p.product_id)
                  ?.name,
              }))}
              columns={[
                { key: "local_date", label: "Production date" },
                { key: "name", label: "Product" },
                { key: "planned_quantity", label: "Planned units" },
                { key: "note", label: "Note" },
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
                  label="Record actual"
                />
              )}
            />
          </TablePanel>
          <TablePanel
            title="Actual production"
            description="Historical quantities and costs are preserved."
          >
            <DataTable
              data={rows(data.extra.runs).map((p) => ({
                ...p,
                name: rows(cfg.products).find((x) => x.id === p.product_id)
                  ?.name,
              }))}
              columns={[
                { key: "name", label: "Product" },
                { key: "quantity", label: "Produced units" },
                { key: "unit_cost_cents", label: "Unit cost", kind: "money" },
                { key: "produced_at", label: "Recorded", kind: "date" },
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
            title="A smooth handoff."
            description="Ready orders, arriving customers, and exact balances to collect."
          />
          <TablePanel title="Pickup queue">
            <DataTable
              data={data.records}
              columns={[
                { key: "order_number", label: "Order" },
                { key: "kitchen_status", label: "Kitchen", kind: "status" },
                { key: "vehicle_description", label: "Vehicle" },
                { key: "arrived_at", label: "Arrived", kind: "date" },
                { key: "ready_at", label: "Ready since", kind: "date" },
                {
                  key: "balance_due_cents",
                  label: "Outstanding",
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
                        label="Collect cash"
                      />
                    )}
                  {o.kitchen_status === "ready" && (
                    <OperationDialog
                      operation="advance"
                      initial={{ p_order: o.order_id, p_target: "delivered" }}
                      label="Mark delivered"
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
  const capacity = record(data.extra.capacity);
  const components = data.records.flatMap((o) =>
    rows(o.components)
      .filter((c) => c.category === "churros")
      .map((c) => ({ ...c, order_number: o.order_number })),
  );
  return (
    <>
      <PageHeading
        title="Freshly made, one batch at a time."
        description="Accepted orders only. Unverified transfers never block this queue."
        actions={
          <OperationDialog
            operation="batch"
            components={components}
            variant="default"
          />
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <Metric
          label="Orders in the kitchen"
          value={data.records.length}
          hint="Ordered by the configured queue policy"
          currency={false}
        />
        <Metric
          label="Cooking capacity"
          value={
            number(capacity.basket_count) * number(capacity.basket_capacity)
          }
          hint={`${number(capacity.basket_count)} baskets × ${number(capacity.basket_capacity)} churros`}
          currency={false}
        />
        <Metric
          label="Active batches"
          value={rows(data.extra.batches).length}
          hint="Complete each batch before packing"
          currency={false}
        />
      </div>
      {rows(data.extra.batches).length > 0 && (
        <Panel title="On the heat">
          <div className="flex flex-wrap gap-4">
            {rows(data.extra.batches).map((b) => (
              <Card key={text(b.id)} className="min-w-60">
                <CardHeader>
                  <CardTitle>Basket {number(b.basket_number)}</CardTitle>
                  <CardDescription>
                    Expected {dateTime(b.expected_done_at)}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {rows(b.items).reduce(
                    (sum, i) => sum + number(i.quantity),
                    0,
                  )}{" "}
                  churros cooking
                </CardContent>
                <CardFooter>
                  <OperationDialog
                    operation="completeBatch"
                    initial={{ p_batch: b.id }}
                    label="Complete batch"
                  />
                </CardFooter>
              </Card>
            ))}
          </div>
        </Panel>
      )}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {data.records.map((o) => {
          const stage = text(o.kitchen_status);
          const target =
            stage === "queued"
              ? "preparing"
              : stage === "preparing"
                ? "packing"
                : stage === "packing"
                  ? "ready"
                  : null;
          return (
            <Card key={text(o.order_id)}>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>Order #{text(o.order_number)}</CardTitle>
                  <StatusBadge value={o.kitchen_status} />
                </div>
                <CardDescription>
                  Accepted {dateTime(o.accepted_at)}
                  {o.arrived ? " · Customer has arrived" : ""}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-3">
                  {rows(o.components).map((c) => (
                    <li key={text(c.id)} className="flex justify-between gap-3">
                      <span>{text(c.name)}</span>
                      <Badge variant="outline">×{number(c.quantity)}</Badge>
                    </li>
                  ))}
                </ul>
                <Separator className="my-4" />
                <p className="text-sm text-muted-foreground">
                  Ready estimate: {dateTime(o.estimated_ready_at)}
                </p>
              </CardContent>
              <CardFooter className="flex flex-wrap gap-2">
                {target && (
                  <OperationDialog
                    operation="advance"
                    initial={{ p_order: o.order_id, p_target: target }}
                    label={`Mark ${target}`}
                    variant="default"
                  />
                )}
                <OperationDialog
                  operation="eta"
                  initial={{
                    p_order: o.order_id,
                    p_ready_at: o.estimated_ready_at
                      ? localDatetime(text(o.estimated_ready_at))
                      : "",
                  }}
                  label="Adjust ETA"
                />
              </CardFooter>
            </Card>
          );
        })}
      </div>
      {!data.records.length && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>A clear kitchen</EmptyTitle>
            <EmptyDescription>
              Accepted cash orders and verified Zelle orders will join the queue
              here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  );
}
function Payments({ data }: { data: AdminData }) {
  const isDeclaration = data.records.some((r) => r.declared_at !== undefined);
  const isIssue = data.records.some((r) => r.public_message !== undefined);
  const columns: Column[] = isDeclaration
    ? [
        { key: "order_id", label: "Order ID" },
        { key: "payer_name", label: "Declared payer" },
        { key: "amount_cents", label: "Declared amount", kind: "money" },
        { key: "late", label: "Late", kind: "boolean" },
        { key: "status", label: "Status", kind: "status" },
        { key: "declared_at", label: "Declared", kind: "date" },
      ]
    : isIssue
      ? [
          { key: "order_id", label: "Order ID" },
          { key: "kind", label: "Type", kind: "status" },
          { key: "public_message", label: "Public message" },
          { key: "created_at", label: "Reported", kind: "date" },
          { key: "resolved_at", label: "Resolved", kind: "date" },
        ]
      : [
          { key: "order_id", label: "Order ID" },
          { key: "amount_cents", label: "Amount", kind: "money" },
          { key: "payer_name", label: "Verified payer" },
          { key: "bank_date", label: "Bank date" },
          { key: "bank_reference", label: "Bank reference" },
          { key: "reason", label: "Reason" },
        ];
  return (
    <>
      <PageHeading
        title="Real funds. Clear records."
        description="A customer declaration is not a verified bank receipt."
      />
      <Alert>
        <AlertTitle>Verify in your bank first</AlertTitle>
        <AlertDescription>
          Compare the actual payer, amount, and California bank date. Matching
          transfers trigger a warning, not an automatic rejection. Never ask a
          customer to pay again without checking the previous transfer.
        </AlertDescription>
      </Alert>
      <ServerFilters
        view={[
          { value: "declarations", label: "Transfer declarations" },
          { value: "payments", label: "Verified receipts" },
          { value: "issues", label: "Payment & order issues" },
          { value: "refunds", label: "Recorded refunds" },
        ]}
      />
      <TablePanel title="Payment activity">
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
                View order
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
                  label="Verify funds"
                />
              )}
              {isIssue && !p.resolved_at && (
                <OperationDialog
                  operation="resolveIssue"
                  initial={{ p_issue: p.id }}
                  label="Resolve"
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
