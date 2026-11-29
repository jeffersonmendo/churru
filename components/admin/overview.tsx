"use client";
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
  const settings = record(data.configuration.business);
  const effective = record(data.extra.business);
  const today = record(data.extra.today);
  const ready = [
    {
      name: "Complete menu",
      detail: "An active combo with configured groups and options.",
      done: rows(data.configuration.combos).some((c) => c.active),
    },
    {
      name: "Opening hours",
      detail: "Weekly windows or date exceptions in California time.",
      done: rows(data.configuration.hours).length > 0,
    },
    {
      name: "Payment methods",
      detail: "At least one enabled payment method.",
      done: rows(data.configuration.payment_methods).some((m) => m.enabled),
    },
    {
      name: "Tax confirmed",
      detail: "An explicit rate, including zero when applicable.",
      done:
        settings.tax_rate_bps !== null && settings.tax_rate_bps !== undefined,
    },
    {
      name: "Launch approved",
      detail: "Owner confirms the operation is ready to trade.",
      done: settings.launch_ready === true,
    },
  ];
  const cols: Column[] = [
    { key: "order_number", label: "Order", kind: "order" },
    { key: "status", label: "Order status", kind: "status" },
    { key: "kitchen_status", label: "Kitchen", kind: "status" },
    { key: "total_cents", label: "Total", kind: "money" },
    { key: "created_at", label: "Received", kind: "date" },
  ];
  return (
    <>
      <PageHeading
        title="A little clarity. A better day."
        description="Your daily operation, all in one place."
        actions={
          <>
            <OperationDialog
              operation="inventory"
              configuration={data.configuration}
              label="Adjust stock"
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
              label="Manage service"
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
            ? "Service follows your configured hours and live availability."
            : "Your workspace is ready. Finish setup before accepting orders."}
        </span>
      </div>
      {!settings.launch_ready && (
        <Alert>
          <AlertTitle>A few things before your first order</AlertTitle>
          <AlertDescription>
            Confirm sauces, costs, inventory, taxes, hours, and payment details.
            The business stays closed until you explicitly approve launch.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Metric
          label="Today's net sales"
          value={today.sales_ex_tax_cents}
          hint="Delivered orders, before tax"
        />
        <Metric
          label="Money received"
          value={today.cash_received_cents}
          hint="Verified Zelle and collected cash"
        />
        <Metric
          label="Active orders"
          value={data.extra.active_orders}
          hint={`${number(data.extra.ready_for_pickup)} ready for pickup`}
          currency={false}
        />
        <Metric
          label="Estimated profit"
          value={today.net_profit_estimate_cents}
          hint="After recorded costs, losses, and expenses"
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
        <ReportChartCard
          title="Today's order flow"
          description="Order volume by hour · California time"
          data={today.hourly_demand}
        />
        <Panel
          title={
            ready.every((i) => i.done)
              ? "At a glance"
              : "Your opening checklist"
          }
          description={
            ready.every((i) => i.done)
              ? "The details that need your attention."
              : `${ready.filter((i) => i.done).length} of ${ready.length} foundations configured`
          }
          footer={
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href="/admin/settings" />}
            >
              Open business settings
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
          label="Payments to verify"
          value={data.extra.payments_to_verify}
          hint="Check received funds in your bank"
          currency={false}
        />
        <Metric
          label="Customers waiting"
          value={data.extra.customers_waiting}
          hint="Arrival recorded, delivery outstanding"
          currency={false}
        />
        <Metric
          label="Open issues"
          value={data.extra.open_issues}
          hint="Payment and operational follow-up"
          currency={false}
        />
      </div>
      <TablePanel
        title="Recent orders"
        description="The latest activity from your shared order system."
        actions={
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href="/admin/orders" />}
          >
            View orders
          </Button>
        }
      >
        <DataTable
          data={data.records}
          columns={cols}
          filter={false}
          empty="Your first order starts here"
          description="Orders from WhatsApp and manual entry will appear here when created."
        />
      </TablePanel>
    </>
  );
}
