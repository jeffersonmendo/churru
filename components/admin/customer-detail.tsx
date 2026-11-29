"use client";
import Link from "next/link";
import {
  record,
  rows,
  text,
  money,
  dateTime,
  type Row,
} from "@/lib/admin/format";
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
export function CustomerDetail({ customer: c }: { customer: Row }) {
  const m = record(c.metrics);
  return (
    <>
      <Button
        variant="ghost"
        className="self-start"
        nativeButton={false}
        render={<Link href="/admin/customers" />}
      >
        Back to customers
      </Button>
      <PageHeading
        title={text(c.name, text(c.whatsapp_phone))}
        description={`${text(c.whatsapp_phone)} · first seen ${dateTime(c.created_at)}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Completed orders"
          value={m.completed_orders}
          currency={false}
          hint="Delivered purchase history"
        />
        <Metric
          label="Historical spend"
          value={m.total_spend_cents}
          hint="Order totals, before later refund adjustments"
        />
        <Metric
          label="Average ticket"
          value={m.average_ticket_cents}
          hint="Completed orders"
        />
        <Metric
          label="Orders not collected"
          value={c.no_shows}
          hint="Historical no-show records"
          currency={false}
        />
      </div>
      <Panel
        title="Customer reference"
        description="Verified payer information is private and never shown on public tracking."
      >
        <ItemGroup>
          {[
            ["First purchase", dateTime(m.first_purchase_at)],
            ["Last purchase", dateTime(m.last_purchase_at)],
            ["Last payment method", text(c.last_payment_method)],
            ["Last verified Zelle payer", text(c.last_verified_payer)],
            ["Cancellations", text(c.cancellations)],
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
      <TablePanel title="Usual products">
        <DataTable
          data={rows(c.usual_products)}
          columns={[
            { key: "product_name", label: "Product" },
            { key: "units", label: "Historical units" },
          ]}
        />
      </TablePanel>
      <TablePanel
        title="Recent order history"
        description="Up to 50 most recent orders."
      >
        <DataTable
          data={rows(c.recent_orders)}
          columns={[
            { key: "order_number", label: "Order", kind: "order" },
            { key: "status", label: "Status", kind: "status" },
            { key: "total_cents", label: "Total", kind: "money" },
            { key: "payment_method", label: "Method" },
            { key: "created_at", label: "Placed", kind: "date" },
          ]}
        />
      </TablePanel>
    </>
  );
}
