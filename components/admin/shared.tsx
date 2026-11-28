"use client";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Choice } from "./controls";
import { money, number } from "@/lib/admin/format";
export function PageHeading({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Churru workspace
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground md:text-base">
          {description}
        </p>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
export function Panel({
  title,
  description,
  children,
  footer,
  actions,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle>{title}</CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {actions}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
      {footer && <CardFooter>{footer}</CardFooter>}
    </Card>
  );
}
export function Metric({
  label,
  value,
  hint,
  currency = true,
}: {
  label: string;
  value: unknown;
  hint: string;
  currency?: boolean;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold tabular-nums tracking-tight">
          {currency
            ? money(value)
            : new Intl.NumberFormat("en-US").format(number(value))}
        </p>
      </CardContent>
      <CardFooter>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardFooter>
    </Card>
  );
}
export function ServerFilters({
  from,
  until,
  search,
  status = false,
  view,
}: {
  from?: string;
  until?: string;
  search?: string;
  status?: boolean;
  view?: { value: string; label: string }[];
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [values, setValues] = useState({
    from: from ?? "",
    until: until ?? "",
    search: search ?? "",
    status: params.get("status") ?? "all",
    view: params.get("view") ?? view?.[0]?.value ?? "",
  });
  const set = (key: string, value: string) =>
    setValues((v) => ({ ...v, [key]: value }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const query = new URLSearchParams();
        for (const [k, v] of Object.entries(values))
          if (v && v !== "all") query.set(k, v);
        router.push(`${path}?${query}`);
      }}
    >
      <FieldGroup className="flex-row flex-wrap items-end gap-3">
        {from && (
          <>
            <Field className="w-auto">
              <FieldLabel htmlFor="filter-from">From (California)</FieldLabel>
              <Input
                id="filter-from"
                type="date"
                value={values.from}
                onChange={(e) => set("from", e.target.value)}
              />
            </Field>
            <Field className="w-auto">
              <FieldLabel htmlFor="filter-until">Through</FieldLabel>
              <Input
                id="filter-until"
                type="date"
                value={values.until}
                onChange={(e) => set("until", e.target.value)}
              />
            </Field>
          </>
        )}
        {search !== undefined && !view && (
          <Field className="w-auto min-w-40">
            <FieldLabel htmlFor="filter-search">Search all records</FieldLabel>
            <Input
              id="filter-search"
              value={values.search}
              onChange={(e) => set("search", e.target.value)}
              placeholder="Phone, name, or order #"
            />
          </Field>
        )}
        {status && (
          <Field className="w-auto min-w-40">
            <FieldLabel>Status</FieldLabel>
            <Choice
              label="Order status"
              value={values.status}
              options={[
                "all",
                "awaiting_payment",
                "payment_review",
                "confirmed",
                "completed",
                "cancelled",
                "expired",
                "no_show",
              ].map((value) => ({ value, label: value.replaceAll("_", " ") }))}
              onChange={(v) => set("status", v)}
            />
          </Field>
        )}
        {view && (
          <Field className="w-auto min-w-40">
            <FieldLabel>View</FieldLabel>
            <Choice
              label="Record view"
              value={values.view}
              options={view}
              onChange={(v) => set("view", v)}
            />
          </Field>
        )}
        <Button variant="outline" type="submit">
          Apply filters
        </Button>
      </FieldGroup>
    </form>
  );
}
export function ServerPagination({
  page,
  count,
  batch,
}: {
  page: number;
  count: number;
  batch: number;
}) {
  const path = usePathname();
  const params = useSearchParams();
  function url(p: number) {
    const q = new URLSearchParams(params);
    q.set("page", String(p));
    return `${path}?${q}`;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <span>
        Database batch {page + 1} · up to {batch} records. Filters and CSV apply
        to this batch.
      </span>
      <div className="flex gap-2">
        {page > 0 && (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={url(page - 1)} />}
          >
            Newer batch
          </Button>
        )}
        {count === batch && (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={url(page + 1)} />}
          >
            Older batch
          </Button>
        )}
      </div>
    </div>
  );
}
