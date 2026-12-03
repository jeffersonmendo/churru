"use client";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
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
type ReportChartProps = {
  data: unknown;
  kind?: "hourly" | "channel";
};

export function ReportChartCard({
  title,
  description,
  ...chart
}: ReportChartProps & { title: string; description: string }) {
  const id = useId();
  return (
    <Card
      className="min-w-0"
      role="region"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
    >
      <CardHeader>
        <CardTitle>
          <h2 id={`${id}-title`}>{title}</h2>
        </CardTitle>
        <CardDescription id={`${id}-description`}>
          {description}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ReportChart {...chart} />
      </CardContent>
    </Card>
  );
}

export function ReportChart({ data, kind = "hourly" }: ReportChartProps) {
  const { label } = useAdminFormat();
  const t = useTranslations("App");
  const entries = rows(data).map((r) => ({
    label: kind === "hourly" ? `${number(r.local_hour)}:00` : label(r.source),
    value:
      kind === "hourly" ? number(r.orders) : number(r.sales_ex_tax_cents) / 100,
  }));
  if (!entries.length)
    return (
      <Empty className="min-h-64">
        <EmptyHeader>
          <EmptyTitle>{t("noActivityYet")}</EmptyTitle>
          <EmptyDescription>
            {t("yourRealOrderDataWillAppearHereNoSample")}{" "}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ChartContainer
      config={{
        value: {
          label: kind === "hourly" ? t("orders") : t("salesUsd"),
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
