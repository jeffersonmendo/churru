"use client";
import { orderNumber } from "@/lib/order-number";

import { SelectionPrice } from "./selection-price";
import { ComboAdjustmentLine } from "./combo-adjustment-line";
import { TrackingFeedback } from "./tracking-feedback";

import Image from "next/image";
import { Fredoka } from "next/font/google";
import { cn } from "@/lib/utils";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Invoice01Icon,
  CheckmarkCircle02Icon,
  ChefHatIcon,
  PackageIcon,
  ShoppingBag01Icon,
  Clock01Icon,
  Location01Icon,
  Shield01Icon,
  CreditCardIcon,
  InformationCircleIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { createSupabaseBrowser } from "@/lib/supabase/browser";
import { rows, text, number, type Row } from "@/lib/admin/format";
import {
  trackingProgress,
  trackingEstimate,
  trackingTime,
} from "@/lib/admin/tracking";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";

const brandFont = Fredoka({
  subsets: ["latin"],
  weight: "600",
  display: "swap",
});

const stageIconColors = {
  received: "bg-warning text-background",
  confirmed: "bg-info text-background",
  preparing: "bg-primary text-background",
  packing: "bg-packing text-background",
  ready: "bg-success text-background",
  delivered: "bg-success text-background",
};

const stageIcons = {
  received: Invoice01Icon,
  confirmed: CheckmarkCircle02Icon,
  preparing: ChefHatIcon,
  packing: PackageIcon,
  ready: ShoppingBag01Icon,
  delivered: CheckmarkCircle02Icon,
};
const paymentKeys = {
  paid: "paymentComplete",
  unpaid: "paymentPending",
  review: "paymentReview",
  partial: "paymentPartial",
  refunded: "paymentRefunded",
  partially_refunded: "paymentPartiallyRefunded",
  overpaid: "paymentOverpaid",
} as const;

function TrackingProductImage({ selection }: { selection: Row }) {
  const src = text(selection.image_url, "");
  const [failed, setFailed] = useState("");
  return (
    <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted">
      {src && src !== failed ? (
        <Image
          src={src}
          alt=""
          width={64}
          height={64}
          unoptimized
          className="size-full object-cover"
          onError={() => setFailed(src)}
        />
      ) : (
        <HugeiconsIcon
          icon={PackageIcon}
          className="size-6 text-muted-foreground"
          aria-hidden="true"
        />
      )}
    </div>
  );
}

export function TrackingView({
  order: o,
  token,
  initialNow,
}: {
  order: Row;
  token: string;
  initialNow: number;
}) {
  const t = useTranslations("Tracking");
  const locale = useLocale();
  const { money, label } = useAdminFormat();
  const router = useRouter();
  const [now, setNow] = useState(initialNow);
  const topic = text(o.realtime_topic, "");
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      router.refresh();
    };
    const client = createSupabaseBrowser();
    const channel = topic
      ? client
          .channel(topic, { config: { private: false } })
          .on("broadcast", { event: "changed" }, refresh)
          .subscribe((status) => {
            if (status === "SUBSCRIBED") refresh();
          })
      : null;
    const timer = setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      if (channel) void client.removeChannel(channel);
    };
  }, [router, topic]);

  const progress = trackingProgress(o);
  const estimate = trackingEstimate(o, now);
  const stage = progress.stages[progress.current]?.stage ?? "received";
  const state = progress.terminal
    ? (text(o.status) as "cancelled" | "expired" | "no_show")
    : o.status === "payment_review"
      ? "review"
      : stage;
  const items = rows(o.items);
  const paymentKey =
    paymentKeys[text(o.payment_status) as keyof typeof paymentKeys] ??
    "paymentPending";
  const paid = ["paid", "overpaid"].includes(text(o.payment_status));

  return (
    <div data-tracking className="min-h-dvh bg-background text-foreground">
      <main className="flex w-full flex-col gap-7 py-5 sm:py-8">
        <div className="flex flex-col gap-6">
          <section
            className="flex flex-col gap-6"
            aria-labelledby="tracking-status-title"
          >
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-5 sm:px-8">
              <div className="mb-7 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2" aria-label="Churru">
                  <Image
                    src="/logo.svg"
                    alt=""
                    width={40}
                    height={40}
                    className="-m-3 size-12"
                    preload
                  />
                  <span
                    className={cn(
                      brandFont.className,
                      "text-2xl font-semibold tracking-tight text-foreground",
                    )}
                  >
                    Churru
                  </span>
                </div>
                <p
                  className="shrink-0 text-sm font-medium text-muted-foreground"
                  aria-label={t("orderNumber", {
                    number: orderNumber(o.order_number),
                  })}
                >
                  #{orderNumber(o.order_number)}
                </p>
              </div>

              <h1
                id="tracking-status-title"
                className="text-2xl font-semibold tracking-tight sm:text-2xl"
              >
                {t(`${state}Title`)}
              </h1>

              <p className="mt-2 max-w-lg text-base leading-relaxed text-muted-foreground">
                {t(`${state}Description`)}
              </p>
            </div>
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-5 sm:px-8">
              {estimate.kind !== "none" && (
                <div
                  className="my-3 py-2"
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {estimate.kind === "minutes" ? (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {t("minutesRemaining")}
                      </p>
                      <p className="my-2 flex items-baseline gap-2">
                        <span className="text-6xl font-semibold tracking-tighter tabular-nums">
                          ~{estimate.minutes}
                        </span>
                        <span className="text-xl font-medium">
                          {t("minutes")}
                        </span>
                      </p>
                      <p className="flex items-center gap-2 text-sm font-medium">
                        <HugeiconsIcon
                          icon={Clock01Icon}
                          className="size-4"
                          aria-hidden="true"
                        />
                        {t("readyAround", {
                          time: trackingTime(
                            o.estimated_ready_at,
                            locale,
                            true,
                          ),
                        })}
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {t("estimateNote")}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="flex items-center gap-2 text-lg font-semibold">
                        <HugeiconsIcon
                          icon={Clock01Icon}
                          className="size-5 shrink-0"
                          aria-hidden="true"
                        />
                        {t(
                          estimate.kind === "delayed"
                            ? "estimateDelayed"
                            : "estimatePending",
                        )}
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {t(
                          estimate.kind === "delayed"
                            ? "estimateDelayedNote"
                            : "estimatePendingNote",
                        )}
                      </p>
                    </>
                  )}
                </div>
              )}
              {o.delivered_at && state === "delivered" && (
                <p className="text-sm text-muted-foreground">
                  {trackingTime(o.delivered_at, locale, true)}
                </p>
              )}
            </div>
            <section
              className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-5 sm:px-8"
              aria-labelledby="tracking-progress-title"
            >
              <Separator className="my-4" />
              <h2
                id="tracking-progress-title"
                className="mb-5 text-base font-medium"
              >
                {t("progress")}
              </h2>
              <ol
                className="m-0 flex w-full list-none flex-col p-0 sm:flex-row"
                aria-label={t("progress")}
              >
                {progress.stages.map((step, index) => (
                  <li
                    className={cn(
                      "relative flex min-h-16 items-start gap-3 text-foreground before:absolute before:top-8 before:bottom-1 before:left-[0.9375rem] before:w-px before:bg-border last:min-h-0 last:before:hidden sm:min-h-0 sm:min-w-0 sm:flex-1 sm:flex-col sm:items-start sm:gap-3 sm:text-left sm:before:top-[0.9375rem] sm:before:bottom-auto sm:before:left-9 sm:before:h-px sm:before:w-[calc(100%-2.5rem)] sm:last:w-8 sm:last:flex-none sm:last:items-end sm:last:text-right sm:last:[&>div:last-child]:w-max",
                      step.done && "before:bg-foreground/30",
                    )}
                    key={step.stage}
                    data-state={
                      step.current ? "current" : step.done ? "done" : "pending"
                    }
                    aria-current={step.current ? "step" : undefined}
                  >
                    <div
                      data-step-icon
                      className={cn(
                        "relative flex size-8 shrink-0 items-center justify-center rounded-full",
                        step.current
                          ? stageIconColors[step.stage]
                          : step.done
                            ? "bg-foreground text-background"
                            : "bg-muted text-muted-foreground",
                      )}
                      aria-hidden="true"
                    >
                      <HugeiconsIcon
                        icon={stageIcons[step.stage]}
                        className="size-4"
                      />
                    </div>
                    <div
                      className={cn(
                        "flex flex-col gap-1 pt-0.5",
                        index > 0 &&
                          index < progress.stages.length - 1 &&
                          "sm:w-full sm:-translate-x-[calc(50%-1rem)] sm:text-center",
                      )}
                    >
                      <p className="text-sm font-medium leading-snug">
                        {t(step.stage)}
                      </p>
                      <span className="sr-only">
                        {step.current
                          ? t("stepCurrent")
                          : step.done
                            ? t("stepDone")
                            : t("upNext")}
                      </span>
                      {step.at ? (
                        <time
                          dateTime={step.at}
                          title={trackingTime(step.at, locale, true)}
                          className="text-sm text-muted-foreground"
                        >
                          {trackingTime(step.at, locale)}
                        </time>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {step.current
                            ? t("stepCurrent")
                            : !step.done
                              ? t("upNext")
                              : ""}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </section>

          <div className="mx-auto flex mt-6 w-full max-w-3xl flex-col gap-6 px-5 sm:px-8">
            <section
              className="flex min-w-0 flex-col gap-6"
              aria-labelledby="tracking-selection-title"
            >
              <div className="flex flex-col gap-1">
                <h2
                  id="tracking-selection-title"
                  className="text-base font-medium"
                >
                  {t("yourSelection")}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t("selectionNote")}
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <ul className="flex flex-col gap-6">
                  {items.map((item, index) => (
                    <li key={index} className="flex flex-col gap-4">
                      <div className="flex items-start justify-between gap-4 text-base font-medium">
                        <h3>
                          {number(item.quantity)} × {text(item.name)}
                        </h3>
                        <span className="shrink-0 tabular-nums">
                          {money(
                            number(item.unit_price_cents) *
                              number(item.quantity),
                          )}
                        </span>
                      </div>
                      <ul className="flex flex-col gap-3">
                        {rows(item.selections).map(
                          (selection, selectionIndex) => (
                            <li
                              key={selectionIndex}
                              className="flex items-center gap-3"
                            >
                              <TrackingProductImage selection={selection} />
                              <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <p className="text-base leading-snug">
                                  {text(selection.name)}
                                </p>
                                <SelectionPrice
                                  unitTotal={selection.unit_total_cents}
                                  units={number(selection.quantity)}
                                  combos={number(item.quantity)}
                                  increase={selection.price_difference_cents}
                                />
                              </div>
                            </li>
                          ),
                        )}
                      </ul>
                      <ComboAdjustmentLine
                        cents={item.price_adjustment_cents}
                        quantity={number(item.quantity)}
                      />
                    </li>
                  ))}
                </ul>
                <Separator className="my-3" />
                <dl className="flex flex-col gap-3 text-sm">
                  {number(o.tax_cents) > 0 && (
                    <>
                      <div className="flex justify-between gap-4 text-muted-foreground">
                        <dt>{t("subtotal")}</dt>
                        <dd className="tabular-nums">
                          {money(o.subtotal_cents)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 text-muted-foreground">
                        <dt>{t("tax")}</dt>
                        <dd className="tabular-nums">{money(o.tax_cents)}</dd>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between gap-4 text-lg font-semibold">
                    <dt>{t("total")}</dt>
                    <dd className="tabular-nums">{money(o.total_cents)}</dd>
                  </div>
                </dl>
                <Separator className="my-3" />
                <div className="flex items-center gap-2 text-sm font-medium">
                  <HugeiconsIcon
                    icon={paid ? Tick02Icon : CreditCardIcon}
                    className="size-5 shrink-0"
                    aria-hidden="true"
                  />
                  {t(paymentKey)}
                </div>
                <dl className="flex flex-col gap-3 text-sm text-muted-foreground">
                  <div className="flex justify-between gap-4">
                    <dt>{t("payment")}</dt>
                    <dd className="flex items-center gap-2">
                      {o.payment_method === "zelle" ? (
                        <Image
                          src="/zelle-logo.png"
                          alt={label(o.payment_method)}
                          width={52}
                          height={24}
                          unoptimized
                          className="h-5 w-auto"
                        />
                      ) : (
                        label(o.payment_method)
                      )}
                    </dd>
                  </div>
                  {number(o.balance_due_cents) > 0 && (
                    <div className="flex justify-between gap-4">
                      <dt>{t("balanceDue")}</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {money(o.balance_due_cents)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            </section>

            {!progress.terminal &&
              state !== "delivered" &&
              o.pickup_instructions && (
                <Alert role="note">
                  <HugeiconsIcon icon={Location01Icon} aria-hidden="true" />
                  <AlertTitle>{t("pickupInstructions")}</AlertTitle>
                  <AlertDescription>
                    <p className="whitespace-pre-line leading-relaxed">
                      {text(o.pickup_instructions)}
                    </p>
                  </AlertDescription>
                </Alert>
              )}
            {!progress.terminal && state !== "delivered" && o.arrived_at && (
              <Alert role="note">
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  aria-hidden="true"
                />
                <AlertTitle>{t("arrivalRecorded")}</AlertTitle>
                <AlertDescription>{t("arrivalNote")}</AlertDescription>
              </Alert>
            )}
            {rows(o.issues)
              .filter((issue) => !issue.resolved_at && issue.message)
              .map((issue, index) => (
                <Alert key={index}>
                  <HugeiconsIcon
                    icon={InformationCircleIcon}
                    aria-hidden="true"
                  />
                  <AlertTitle>{t("orderUpdate")}</AlertTitle>
                  <AlertDescription>{text(issue.message)}</AlertDescription>
                </Alert>
              ))}
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl px-5 sm:px-8">
          <TrackingFeedback order={o} token={token} now={now} />
        </div>

        <footer className="mx-auto flex w-full max-w-3xl flex-col items-center gap-3 px-5 py-4 text-center text-sm text-muted-foreground sm:px-8">
          <p className="flex items-center justify-center gap-2">
            <HugeiconsIcon
              icon={Shield01Icon}
              className="size-4 shrink-0"
              aria-hidden="true"
            />
            {t("privateLink")}
          </p>
          <p>{t("footer")}</p>
        </footer>
      </main>
    </div>
  );
}
