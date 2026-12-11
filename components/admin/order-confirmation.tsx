"use client";

import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { number, record, rows, text, type Row } from "@/lib/admin/format";
import { orderNumber } from "@/lib/order-number";
import type { Operation } from "@/lib/admin/operations";
import { StatusBadge } from "./data-table";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function OrderConfirmation({
  order,
  operation,
  input,
}: {
  order: Row;
  operation: Operation;
  input: Record<string, unknown>;
}) {
  const t = useTranslations("App");
  const { label, money } = useAdminFormat();
  const stage =
    order.status === "confirmed" ? order.kitchen_status : order.status;
  const issue = rows(order.issues).find((i) => i.id === input.p_issue);
  const next =
    operation === "advance"
      ? input.p_target
      : operation === "manualCash"
        ? "queued"
        : null;
  return (
    <>
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">
          {t("orderValue", { v0: orderNumber(order.order_number) })}
        </h3>
        {record(order.customer).name && (
          <p>{text(record(order.customer).name)}</p>
        )}
      </div>
      {next ? (
        <>
          <div
            className="flex flex-wrap items-center gap-3"
            aria-label={t("orderTransition")}
          >
            <StatusBadge value={stage} />
            <span aria-hidden="true">→</span>
            <StatusBadge value={next} />
          </div>
          <p>{t(`orderCheck_${text(next)}`)}</p>
          <Alert>
            <AlertDescription>{t("orderStageIrreversible")}</AlertDescription>
          </Alert>
        </>
      ) : operation === "resolveIssue" ? (
        <>
          <h3 className="font-medium">{label(issue?.kind)}</h3>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="warning">{t("orderReportOpen")}</Badge>
            <span aria-hidden="true">→</span>
            <Badge variant="success">{t("orderReportResolved")}</Badge>
          </div>
          <p>{t("orderReportKeepsStage", { stage: label(stage) })}</p>
          {input.p_resolution ? (
            <p className="whitespace-pre-line break-words">
              {text(input.p_resolution)}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <StatusBadge value={stage} />
          {input.p_amount_cents != null && (
            <p>
              {t("orderActionAmount", {
                amount: money(Math.round(Number(input.p_amount_cents) * 100)),
              })}
            </p>
          )}
          {input.p_payer_name ? (
            <p>{t("orderActionPayer", { payer: text(input.p_payer_name) })}</p>
          ) : null}
          {operation === "payment" && (
            <Alert>
              <AlertDescription>
                {order.payment_method === "cash"
                  ? t("orderConfirmCashReceived")
                  : t("orderConfirmBankVerified")}
              </AlertDescription>
            </Alert>
          )}
          {operation === "review" && <p>{label(input.p_action)}</p>}
          {operation === "cancel" && (
            <Alert>
              <AlertDescription>
                {t("cancellationDoesNotSendMoneyRecordARefundOnly")}
              </AlertDescription>
            </Alert>
          )}
          {operation === "issue" && <p>{label(input.p_kind)}</p>}
          <p>{t("orderActionRecorded")}</p>
        </>
      )}
      {operation === "advance" &&
        input.p_target === "delivered" &&
        number(order.balance_due_cents) > 0 && (
          <Alert variant="destructive">
            <AlertDescription>{t("collectBeforeDelivery")}</AlertDescription>
          </Alert>
        )}
    </>
  );
}
