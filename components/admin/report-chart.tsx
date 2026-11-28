"use client";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { rows, number, text } from "@/lib/admin/format";
export function ReportChart({
  data,
  kind = "hourly",
}: {
  data: unknown;
  kind?: "hourly" | "channel";
}) {
  const entries = rows(data).map((r) => ({
    label: kind === "hourly" ? `${number(r.local_hour)}:00` : text(r.source),
    value:
      kind === "hourly" ? number(r.orders) : number(r.sales_ex_tax_cents) / 100,
  }));
  if (!entries.length)
    return (
      <Empty className="min-h-64">
        <EmptyHeader>
          <EmptyTitle>No activity yet</EmptyTitle>
          <EmptyDescription>
            Your real order data will appear here. No sample sales are shown.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ChartContainer
      config={{
        value: {
          label: kind === "hourly" ? "Orders" : "Sales (USD)",
          color: "var(--primary)",
        },
      }}
      className="h-72 w-full"
    >
      <BarChart
        accessibilityLayer
        data={entries}
        margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} />
        <YAxis
          tickLine={false}
          axisLine={false}
          allowDecimals={kind !== "hourly"}
          width={45}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="value" fill="var(--color-value)" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}
