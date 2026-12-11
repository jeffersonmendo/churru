"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { getOrderDrawer } from "@/app/admin/actions";
import { number, record, rows, text, type Row } from "@/lib/admin/format";
import { orderNumber } from "@/lib/order-number";
import { isOperationalIssue } from "@/lib/order-issues";
import { serviceIssueFocus } from "@/lib/admin/service";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import { OperationDialog, OperationForm } from "./operation-dialog";
import { OrderPrimaryAction } from "./order-actions";
import {
  OrderWorkflowContext,
  type OrderWorkflowStep,
} from "./order-workflow-context";
import { StatusBadge } from "./data-table";
import { ProductThumbnail } from "./product-thumbnail";
import { ComboAdjustmentLine } from "./combo-adjustment-line";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Facts({ entries }: { entries: [string, ReactNode][] }) {
  return (
    <dl className="flex flex-col gap-2">
      {entries
        .filter(([, value]) => value != null && value !== "" && value !== "—")
        .map(([name, value]) => (
          <div
            key={name}
            className="flex flex-wrap justify-between gap-x-4 gap-y-1"
          >
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 break-words text-right">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function OrderDrawer({
  order: base,
  kitchenOnly,
  canManageOrders,
  onClose,
}: {
  order: Row;
  kitchenOnly: boolean;
  canManageOrders: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("App");
  const { money, dateTime, label } = useAdminFormat();
  const id = text(base.id ?? base.order_id);
  const restricted = kitchenOnly && !canManageOrders;
  const [order, setOrder] = useState<Row | null>(null);
  const [step, setStep] = useState<OrderWorkflowStep | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const load = useCallback(async () => {
    setError("");
    try {
      const result = await getOrderDrawer(id);
      if (!mounted.current) return;
      if (result.ok) setOrder(record(result.data));
      else {
        setOrder(null);
        setError(result.error ?? t("requestFailed"));
      }
    } catch {
      if (mounted.current) {
        setOrder(null);
        setError(t("connectionInterrupted"));
      }
    }
  }, [id, t]);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);
  const o = order ?? base;
  const customer = record(o.customer);
  const focus = serviceIssueFocus(o);
  const active = ["awaiting_payment", "payment_review", "confirmed"].includes(
    text(o.status),
  );
  const issues = rows(o.issues);
  const title = t("orderValue", { v0: orderNumber(o.order_number) });
  return (
    <OrderWorkflowContext value={{ order: o, begin: setStep }}>
      <FormOverlay
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        pending={pending}
        long
        title={step ? step.label : title}
        description={
          step
            ? title
            : restricted
              ? text(customer.name, label(o.kitchen_status))
              : text(customer.name, text(customer.whatsapp_phone))
        }
      >
        {step && order ? (
          <OperationForm
            key={`${step.operation}:${text(step.initial.p_issue, "")}`}
            operation={step.operation}
            initial={step.initial}
            configuration={{}}
            onClose={() => {
              setStep(null);
              void load();
            }}
            onPendingChange={setPending}
            workflow={{ order: o, label: step.label }}
            onSuccess={onClose}
          />
        ) : (
          <>
            <FormOverlayBody>
              <div className="flex flex-col gap-6" data-order-drawer={id}>
                {!order && !error && (
                  <div
                    className="flex flex-col gap-4"
                    role="status"
                    aria-label={t("orderLoading")}
                  >
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                )}
                {error && (
                  <Alert variant="destructive" role="alert">
                    <AlertDescription>
                      {error}
                      <Button variant="outline" onClick={load}>
                        {t("orderRetry")}
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}
                {order && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge
                        value={
                          o.status === "confirmed" ? o.kitchen_status : o.status
                        }
                      />
                      {!restricted && <StatusBadge value={o.payment_status} />}
                      {o.arrived_at && (
                        <Badge variant="success">{t("customerArrived")}</Badge>
                      )}
                    </div>
                    {!restricted && issues.some((i) => !i.resolved_at) && (
                      <Section title={t("orderActiveReports")}>
                        {issues
                          .filter((i) => !i.resolved_at)
                          .map((issue) => (
                            <Alert
                              key={text(issue.id)}
                              data-drawer-issue={text(issue.id)}
                            >
                              <AlertTitle>{label(issue.kind)}</AlertTitle>
                              <AlertDescription>
                                {focus?.issue.id === issue.id && (
                                  <strong>
                                    {focus.mode === "wait"
                                      ? t("issueWaitingCustomer")
                                      : issue.responded_at
                                        ? t("issueCustomerResponded")
                                        : t("issueReviewNeeded")}
                                  </strong>
                                )}
                                {issue.public_message && (
                                  <p className="whitespace-pre-line break-words">
                                    {text(issue.public_message)}
                                  </p>
                                )}
                                {issue.internal_note && (
                                  <p className="whitespace-pre-line break-words">
                                    {t("internalNote")}:{" "}
                                    {text(issue.internal_note)}
                                  </p>
                                )}
                                {issue.customer_response && (
                                  <p className="whitespace-pre-line break-words">
                                    {t("customerMessage")}:{" "}
                                    {issue.customer_response === "payment_sent"
                                      ? t("issueSupplementReported")
                                      : text(issue.customer_response)}
                                  </p>
                                )}
                                {issue.responded_at && (
                                  <p>{dateTime(issue.responded_at)}</p>
                                )}
                                {isOperationalIssue(text(issue.kind)) && (
                                  <p>
                                    {t(`issueInstruction_${text(issue.kind)}`)}
                                  </p>
                                )}
                                {(focus?.issue.id !== issue.id ||
                                  focus.mode !== "resolve") && (
                                  <OperationDialog
                                    operation="resolveIssue"
                                    initial={{ p_issue: issue.id }}
                                    label={t("resolveIssue")}
                                  />
                                )}
                              </AlertDescription>
                            </Alert>
                          ))}
                      </Section>
                    )}
                    <Section title={t("orderContents")}>
                      {rows(o.items).length > 0 && (
                        <ul className="flex flex-col gap-3">
                          {rows(o.items).map((item) => (
                            <li
                              key={text(item.id)}
                              className="flex flex-col gap-1"
                            >
                              <div className="flex justify-between gap-3">
                                <strong>
                                  {number(item.quantity)} ×{" "}
                                  {text(item.combo_name)}
                                </strong>
                                {!restricted && (
                                  <span>
                                    {money(
                                      number(item.unit_price_cents) *
                                        number(item.quantity),
                                    )}
                                  </span>
                                )}
                              </div>
                              {rows(item.selections).length > 0 && (
                                <p className="text-sm text-muted-foreground">
                                  {rows(item.selections)
                                    .map(
                                      (s) =>
                                        `${number(s.quantity)} × ${text(s.name)}`,
                                    )
                                    .join(" · ")}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      <ul className="flex flex-col gap-3">
                        {rows(o.components).map((c) => (
                          <li
                            key={text(c.id)}
                            className="flex items-center gap-3"
                          >
                            <ProductThumbnail
                              product={{ ...c, name: c.product_name ?? c.name }}
                            />
                            <span className="min-w-0 flex-1 break-words">
                              {text(c.product_name ?? c.name)}
                            </span>
                            <Badge variant="outline">
                              ×{number(c.quantity)}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                      {!restricted && (
                        <>
                          <Separator />
                          <Facts
                            entries={[
                              [t("subtotal"), money(o.subtotal_cents)],
                              [t("tax"), money(o.tax_cents)],
                            ]}
                          />
                          <ComboAdjustmentLine
                            cents={o.price_adjustment_cents}
                          />
                          <Facts
                            entries={[
                              [
                                t("total"),
                                <strong key="total">
                                  {money(o.total_cents)}
                                </strong>,
                              ],
                            ]}
                          />
                        </>
                      )}
                    </Section>
                    {!restricted && (
                      <>
                        <Section title={t("paymentRecords")}>
                          <Facts
                            entries={[
                              [t("method"), label(o.payment_method)],
                              [
                                t("actualReceivedFunds"),
                                money(o.received_cents),
                              ],
                              [
                                t("outstandingPayment"),
                                <strong key="balance">
                                  {money(o.balance_due_cents)}
                                </strong>,
                              ],
                              ...(number(o.refunded_cents) > 0
                                ? [
                                    [t("refund"), money(o.refunded_cents)] as [
                                      string,
                                      ReactNode,
                                    ],
                                  ]
                                : []),
                            ]}
                          />
                          {rows(o.declarations)
                            .filter((d) => d.status === "pending")
                            .map((d) => (
                              <Alert key={text(d.id)}>
                                <AlertTitle>
                                  {t("cardPaymentReview")}
                                </AlertTitle>
                                <AlertDescription>
                                  <p>
                                    {text(d.payer_name)} ·{" "}
                                    {money(d.amount_cents)}
                                  </p>
                                  <p>{dateTime(d.declared_at)}</p>
                                  {d.late && (
                                    <strong>
                                      {t("lateTransferReviewRequired")}
                                    </strong>
                                  )}
                                </AlertDescription>
                              </Alert>
                            ))}
                        </Section>
                        <Section title={t("orderCustomerPickup")}>
                          <Facts
                            entries={[
                              [t("orderCustomerName"), text(customer.name)],
                              [
                                t("orderCustomerPhone"),
                                text(customer.whatsapp_phone),
                              ],
                              [t("vehicle"), text(o.vehicle_description)],
                              [
                                t("customerArrival"),
                                o.arrived_at ? dateTime(o.arrived_at) : null,
                              ],
                            ]}
                          />
                          <div className="flex flex-wrap gap-2">
                            {record(o.tracking).token &&
                              !record(o.tracking).revoked_at && (
                                <Button
                                  variant="outline"
                                  nativeButton={false}
                                  render={
                                    <Link
                                      href={`/admin/orders/${id}/tracking`}
                                      target="_blank"
                                      rel="noreferrer"
                                    />
                                  }
                                >
                                  {t("openTracking")}
                                </Button>
                              )}
                            <Button
                              variant="outline"
                              nativeButton={false}
                              render={<Link href={`/admin/orders/${id}`} />}
                            >
                              {t("viewOrder")}
                            </Button>
                          </div>
                        </Section>
                      </>
                    )}
                    <Section title={t("orderTimes")}>
                      <Facts
                        entries={[
                          [t("orderTimeReceived"), dateTime(o.created_at)],
                          [t("orderTimeAccepted"), dateTime(o.accepted_at)],
                          [
                            t("orderTimePreparing"),
                            dateTime(o.preparation_started_at),
                          ],
                          [t("orderTimePacking"), dateTime(o.packing_at)],
                          [t("orderTimeReady"), dateTime(o.ready_at)],
                          [t("estimatedReady"), dateTime(o.estimated_ready_at)],
                          [t("orderTimeDelivered"), dateTime(o.delivered_at)],
                        ]}
                      />
                    </Section>
                    {!restricted && (
                      <>
                        <details className="flex flex-col gap-3">
                          <summary className="cursor-pointer font-medium">
                            {t("orderTimeline")}
                          </summary>
                          <div className="mt-4 flex flex-col gap-4">
                            {rows(o.events).map((e) => (
                              <div key={text(e.id)}>
                                <p className="font-medium">
                                  {label(e.event_type)}
                                </p>
                                {e.public_message && (
                                  <p className="whitespace-pre-line break-words">
                                    {text(e.public_message)}
                                  </p>
                                )}
                                <p className="text-xs text-muted-foreground">
                                  {dateTime(e.created_at)}
                                </p>
                              </div>
                            ))}
                            {rows(o.receipts).map((r) => (
                              <div key={text(r.id)}>
                                <p>
                                  {t("actualReceivedFunds")}:{" "}
                                  {money(r.amount_cents)} · {label(r.method)}
                                </p>
                                <Facts
                                  entries={[
                                    [t("verifiedPayer"), text(r.payer_name)],
                                    [t("bankDate"), text(r.bank_date)],
                                    [
                                      t("bankReference"),
                                      text(r.bank_reference),
                                    ],
                                    [t("verified"), dateTime(r.verified_at)],
                                  ]}
                                />
                              </div>
                            ))}
                            {rows(o.refunds).map((r) => (
                              <div key={text(r.id)}>
                                <p>
                                  {t("refund")}: {money(r.amount_cents)}
                                </p>
                                <p>
                                  {text(r.reason, "")} ·{" "}
                                  {dateTime(r.created_at)}
                                </p>
                              </div>
                            ))}
                            {issues
                              .filter((i) => i.resolved_at)
                              .map((i) => (
                                <div key={text(i.id)}>
                                  <p>
                                    {label(i.kind)} · {t("orderReportResolved")}
                                  </p>
                                  <p className="whitespace-pre-line break-words">
                                    {text(i.resolution, "")}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {dateTime(i.resolved_at)}
                                  </p>
                                </div>
                              ))}
                          </div>
                        </details>
                        {active && (
                          <Section title={t("orderControls")}>
                            <div className="flex flex-wrap gap-2">
                              <OperationDialog
                                operation="issue"
                                initial={{
                                  p_order: id,
                                  order_number: o.order_number,
                                  total_cents: o.total_cents,
                                  issue_order: o,
                                }}
                                label={t("reportIssue")}
                              />
                              {o.status === "confirmed" &&
                                o.kitchen_status !== "ready" && (
                                  <OperationDialog
                                    operation="eta"
                                    initial={{ p_order: id }}
                                    label={t("adjustEta")}
                                  />
                                )}
                              {o.status !== "payment_review" && (
                                <OperationDialog
                                  operation="cancel"
                                  initial={{ p_order: id }}
                                  label={t("cancelMarkNotCollected")}
                                  variant="destructive"
                                />
                              )}
                            </div>
                          </Section>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </FormOverlayBody>
            {order && (
              <FormOverlayFooter>
                <div className="flex w-full flex-col gap-2">
                  <OrderPrimaryAction
                    order={o}
                    kitchenOnly={restricted}
                    className="min-h-12 w-full whitespace-normal"
                  />
                </div>
              </FormOverlayFooter>
            )}
          </>
        )}
      </FormOverlay>
    </OrderWorkflowContext>
  );
}
