"use client";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from "@/components/ui/input-group";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon, FilterHorizontalIcon } from "@hugeicons/core-free-icons";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Choice } from "./controls";
import { DateInput } from "./date-input";
import { number } from "@/lib/admin/format";
export function PageHeading({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-normal tracking-tight">{title}</h1>
        {description && (
          <p className="text-sm text-muted-foreground md:text-base">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
type PanelProps = {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  actions?: ReactNode;
};
export function Panel({
  title,
  description,
  children,
  footer,
  actions,
}: PanelProps) {
  const titleId = useId();
  return (
    <Card role="region" aria-labelledby={titleId} className="min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle>
              <h2 id={titleId}>{title}</h2>
            </CardTitle>
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          )}
        </div>
      </CardHeader>
      <CardContent className="min-w-0">{children}</CardContent>
      {footer && <CardFooter className="flex-wrap gap-2">{footer}</CardFooter>}
    </Card>
  );
}
export function TablePanel({
  title,
  description,
  children,
  footer,
  actions,
}: PanelProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2
            id={titleId}
            className="font-heading text-base leading-normal font-medium"
          >
            {title}
          </h2>
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-3">{children}</div>
      {footer && (
        <div className="flex flex-wrap items-center gap-2">{footer}</div>
      )}
    </section>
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
  const locale = useLocale();
  const { money } = useAdminFormat();
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-medium tabular-nums tracking-tight">
          {currency
            ? money(value)
            : new Intl.NumberFormat(locale).format(number(value))}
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
  const t = useTranslations("App");
  const { label: statusLabel } = useAdminFormat();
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
              <FieldLabel id="filter-from-label">{t("from")}</FieldLabel>
              <DateInput
                id="filter-from"
                label={t("from")}
                labelledBy="filter-from-label"
                value={values.from}
                onChange={(value) => set("from", value)}
              />
            </Field>
            <Field className="w-auto">
              <FieldLabel id="filter-until-label">{t("through")}</FieldLabel>
              <DateInput
                id="filter-until"
                label={t("through")}
                labelledBy="filter-until-label"
                value={values.until}
                onChange={(value) => set("until", value)}
              />
            </Field>
          </>
        )}
        {search !== undefined && !view && (
          <Field className="w-auto min-w-40">
            <FieldLabel htmlFor="filter-search">
              {t("searchAllRecords")}
            </FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="filter-search"
                type="search"
                value={values.search}
                onChange={(e) => set("search", e.target.value)}
                placeholder={t("phoneNameOrOrder")}
              />
              <InputGroupAddon align="inline-start">
                <HugeiconsIcon icon={Search01Icon} aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </Field>
        )}
        {status && (
          <Field className="w-auto min-w-40">
            <FieldLabel htmlFor="filter-status">{t("status")}</FieldLabel>
            <Choice
              id="filter-status"
              label={t("orderStatus")}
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
              ].map((value) => ({
                value,
                label: value === "all" ? t("allStatuses") : statusLabel(value),
              }))}
              onChange={(v) => set("status", v)}
            />
          </Field>
        )}
        {view && (
          <Field className="w-auto min-w-40">
            <FieldLabel htmlFor="filter-view">{t("view")}</FieldLabel>
            <Choice
              id="filter-view"
              label={t("recordView")}
              value={values.view}
              options={view}
              onChange={(v) => set("view", v)}
            />
          </Field>
        )}
        <Button variant="outline" type="submit">
          <HugeiconsIcon
            icon={FilterHorizontalIcon}
            data-icon="inline-start"
            aria-hidden="true"
          />
          {t("applyFilters")}{" "}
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
  const t = useTranslations("App");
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
        {t("databaseBatchValueUpToValueRecordsFiltersAnd", {
          v0: page + 1,
          v1: batch,
        })}
      </span>
      <div className="flex gap-2">
        {page > 0 && (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={url(page - 1)} />}
          >
            {t("newerBatch")}{" "}
          </Button>
        )}
        {count === batch && (
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href={url(page + 1)} />}
          >
            {t("olderBatch")}{" "}
          </Button>
        )}
      </div>
    </div>
  );
}
