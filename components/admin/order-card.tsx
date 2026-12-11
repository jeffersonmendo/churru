"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon } from "@hugeicons/core-free-icons";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { number, record, text, type Row } from "@/lib/admin/format";
import { orderNumber } from "@/lib/order-number";
import { statusTone } from "@/lib/admin/status";
import {
  orderCardComponents,
  orderCardPresentation,
  serviceIssueFocus,
  pendingDeclarations,
} from "@/lib/admin/service";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { ProductThumbnail } from "./product-thumbnail";

export function OrderStageTime({ order }: { order: Row }) {
  const t = useTranslations("App");
  const { dateTime } = useAdminFormat();
  const { lane, clock } = orderCardPresentation(order);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!clock || !Number.isFinite(Date.parse(clock)))
    return (
      <Badge variant="secondary" data-stage-time={lane}>
        —
      </Badge>
    );
  const minutes =
    now === null
      ? null
      : Math.max(0, Math.floor((now - Date.parse(clock)) / 60_000));
  return (
    <Badge
      variant={statusTone(lane === "confirmation" ? "payment_review" : lane)}
      data-stage-time={lane}
      title={dateTime(clock)}
      aria-label={
        minutes === null
          ? dateTime(clock)
          : t("cardStageTime", { stage: t(`cardStage_${lane}`), minutes })
      }
    >
      {minutes === null ? "—" : t("cardElapsedMinutes", { minutes })}
    </Badge>
  );
}

export function OrderCard({
  order: o,
  kitchenOnly,
  onOpen,
}: {
  order: Row;
  kitchenOnly: boolean;
  onOpen: () => void;
}) {
  const t = useTranslations("App");
  const { money, label } = useAdminFormat();
  const customer = record(o.customer);
  const view = orderCardPresentation(o);
  const focus = serviceIssueFocus(o);
  const title = t("orderValue", { v0: orderNumber(o.order_number) });
  return (
    <Card
      size="sm"
      className="order-card relative min-w-0 shrink-0"
      data-order-id={text(o.id ?? o.order_id)}
      data-card-stage={view.lane}
      data-tone={statusTone(
        view.lane === "confirmation" ? "payment_review" : view.lane,
      )}
    >
      <CardHeader className="grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3">
        <CardTitle>
          <h3>{title}</h3>
        </CardTitle>
        <div className="col-start-2 row-span-2 row-start-1">
          <OrderStageTime order={o} />
        </div>
        <CardDescription className="col-start-1 row-start-2 min-w-0 break-words">
          {text(customer.name, t("orderUnnamedCustomer"))}
        </CardDescription>
      </CardHeader>
      {(view.products ||
        (view.payment && !kitchenOnly) ||
        (view.lane === "ready" && !kitchenOnly) ||
        focus) && (
        <CardContent>
          {view.payment && !kitchenOnly && (
            <div className="flex flex-col gap-1" data-card-payment>
              <div className="flex items-center justify-between gap-2">
                <span>{label(o.payment_method)}</span>
                <strong>{money(o.total_cents)}</strong>
              </div>
              {view.lane === "confirmation" ? (
                <p className="text-sm text-muted-foreground">
                  {pendingDeclarations(o).length
                    ? t("cardPaymentReview")
                    : o.payment_method === "cash"
                      ? t("cardCashConfirmation")
                      : o.status === "payment_review"
                        ? t("cardPaymentReview")
                        : t("cardPaymentWaiting")}
                </p>
              ) : number(o.balance_due_cents) > 0 ? (
                <strong>
                  {t("cardBalanceDue", { amount: money(o.balance_due_cents) })}
                </strong>
              ) : (
                <p className="text-sm text-muted-foreground">{t("cardPaid")}</p>
              )}
            </div>
          )}
          {view.products && (
            <ul className="flex flex-col gap-2" aria-label={t("orderContents")}>
              {orderCardComponents(o).map((c) => (
                <li
                  key={text(c.id)}
                  className="flex items-center gap-3"
                  data-product-category={text(c.category ?? c.category_slug)}
                >
                  <ProductThumbnail
                    product={{ ...c, name: c.name ?? c.product_name }}
                  />
                  <span className="min-w-0 flex-1 break-words text-sm">
                    {text(c.name ?? c.product_name)}
                  </span>
                  <Badge variant="outline">×{number(c.quantity)}</Badge>
                </li>
              ))}
            </ul>
          )}
          {view.lane === "ready" && !kitchenOnly && (
            <>
              {o.vehicle_description && (
                <p className="text-sm">{text(o.vehicle_description)}</p>
              )}
              {o.arrived_at && (
                <Badge variant="success">{t("customerArrived")}</Badge>
              )}
            </>
          )}
          {focus && (
            <Alert data-issue-focus={text(focus.issue.kind)}>
              <HugeiconsIcon icon={Alert02Icon} aria-hidden="true" />
              <AlertTitle>
                {label(focus.issue.kind)} ·{" "}
                {focus.mode === "wait"
                  ? t("issueWaitingCustomer")
                  : focus.issue.responded_at
                    ? t("issueCustomerResponded")
                    : t("issueReviewNeeded")}
              </AlertTitle>
            </Alert>
          )}
        </CardContent>
      )}
      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-xl focus-visible:outline-none"
        aria-label={t("openOrderDrawer", {
          number: orderNumber(o.order_number),
        })}
        aria-haspopup="dialog"
        onClick={onOpen}
      />
    </Card>
  );
}
