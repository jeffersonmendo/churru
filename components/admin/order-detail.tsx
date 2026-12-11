"use client";
import { orderNumber } from "@/lib/order-number";

import { useCopy } from "@/i18n/use-copy";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  record,
  rows,
  text,
  number,
  dollars,
  businessDate,
  type Row,
} from "@/lib/admin/format";
import { PageHeading, Panel, TablePanel, Metric } from "./shared";
import { OperationDialog } from "./operation-dialog";
import { DataTable, StatusBadge } from "./data-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import {
  ItemGroup,
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import { Separator } from "@/components/ui/separator";
import { toast } from "@/components/ui/toast";
import { OrderTableActions } from "./order-actions";
import {
  declarationPayerName,
  declarationAmount,
  transferAction,
} from "@/lib/admin/service";
import { ProductThumbnail } from "./product-thumbnail";
import { ComboAdjustmentLine } from "./combo-adjustment-line";

export function OrderDetail({ order: o }: { order: Row }) {
  const { money, dateTime, label } = useAdminFormat();
  const t = useTranslations("App");
  const copy = useCopy();
  const customer = record(o.customer);
  const token = record(o.tracking);
  const refundPolicy = record(o.refund_policy);
  const active = ["awaiting_payment", "payment_review", "confirmed"].includes(
    text(o.status),
  );
  return (
    <>
      <Button
        variant="ghost"
        className="self-start"
        nativeButton={false}
        render={<Link href="/admin/orders" />}
      >
        {t("backToOrders")}{" "}
      </Button>
      <PageHeading
        title={t("orderValue", { v0: orderNumber(o.order_number) })}
        description={t("receivedDetails", {
          phone: text(customer.whatsapp_phone),
          source: label(o.source),
          date: dateTime(o.created_at),
        })}
        actions={<OrderTableActions order={o} />}
      />
      <div className="flex flex-wrap gap-2">
        <StatusBadge value={o.status} />
        <StatusBadge value={o.kitchen_status} />
        <StatusBadge value={o.payment_status} />
        <Badge variant="outline">{text(o.payment_method)}</Badge>
        {o.arrived_at && <Badge>{t("customerArrived")}</Badge>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label={t("orderTotal")}
          value={o.total_cents}
          hint={t("taxIncluded", { amount: money(o.tax_cents) })}
        />
        <Metric
          label={t("actualReceivedFunds")}
          value={o.received_cents}
          hint={t("refundedAmount", { amount: money(o.refunded_cents) })}
        />
        <Metric
          label={t("outstandingPayment")}
          value={o.balance_due_cents}
          hint={t("hintRequiredFundsNotYetVerified")}
        />
        <Metric
          label={t("historicalComponentCost")}
          value={o.cost_cents}
          hint={t("hintAcceptedCostSnapshotNotTodaySCatalog")}
        />
      </div>
      {o.status === "payment_review" && (
        <Alert>
          <AlertTitle>{t("paymentNeedsAdministrativeReview")}</AlertTitle>
          <AlertDescription>
            {t("checkTheBankResolvePendingDeclarationsAndConfirmStock")}{" "}
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
        <Panel
          title={t("orderContents")}
          description={t("namesAndPricesArePreservedExactlyAsAccepted")}
        >
          <ItemGroup>
            {rows(o.components).map((c) => (
              <Item key={text(c.id)}>
                <ProductThumbnail product={{ ...c, name: c.product_name }} />
                <ItemContent>
                  <ItemTitle>
                    {number(c.quantity)} × {text(c.product_name)}
                  </ItemTitle>
                </ItemContent>
              </Item>
            ))}
            {rows(o.items).map((i) => (
              <Item key={text(i.id)}>
                <ItemContent>
                  <ItemTitle>
                    {number(i.quantity)} × {text(i.combo_name)}
                    <span className="ml-auto">
                      {money(number(i.unit_price_cents) * number(i.quantity))}
                    </span>
                  </ItemTitle>
                  <ItemDescription>
                    {rows(i.selections)
                      .map((s) => `${number(s.quantity)} × ${text(s.name)}`)
                      .join(" · ")}
                  </ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
          <Separator className="my-4" />
          <div className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between">
              <span>{t("subtotal")}</span>
              <span>{money(o.subtotal_cents)}</span>
            </div>
            <div className="flex justify-between">
              <span>{t("tax")}</span>
              <span>{money(o.tax_cents)}</span>
            </div>
            <ComboAdjustmentLine cents={o.price_adjustment_cents} />
            <div className="flex justify-between font-medium">
              <span>{t("total")}</span>
              <span>{money(o.total_cents)}</span>
            </div>
          </div>
        </Panel>
        <Panel
          title={t("pickupTracking")}
          description={t("theCustomerLinkContainsAPrivateBearerToken")}
        >
          <ItemGroup>
            {[
              [t("readyEstimate2"), dateTime(o.estimated_ready_at)],
              [t("customerArrival"), dateTime(o.arrived_at)],
              [t("vehicle"), text(o.vehicle_description)],
              [
                t("unpaidReservationExpiry"),
                dateTime(o.reservation_expires_at),
              ],
              [t("reviewDeadline"), dateTime(o.review_due_at)],
              [
                t("trackingExpiry"),
                o.tracking_expires_at
                  ? dateTime(o.tracking_expires_at)
                  : t("afterOrderCompletion"),
              ],
            ].map(([name, value]) => (
              <Item key={name} size="sm">
                <ItemContent>
                  <ItemTitle>{name}</ItemTitle>
                  <ItemDescription>{value}</ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
          <div className="mt-4 flex flex-wrap gap-2">
            {token.token && !token.revoked_at && (
              <>
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={
                    <Link
                      href={`/track/${text(token.token)}`}
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                >
                  {t("openTracking")}{" "}
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `${location.origin}/track/${text(token.token)}`,
                      );
                      toast.add({
                        title: t("privateLinkCopied"),
                        type: "success",
                      });
                    } catch {
                      toast.add({
                        title: t("unableToCopyTheLink"),
                        type: "error",
                      });
                    }
                  }}
                >
                  {t("copyLink")}{" "}
                </Button>
                <OperationDialog
                  operation="revoke"
                  initial={{ p_order: o.id }}
                  label={t("revokeLink")}
                />
              </>
            )}
            {token.revoked_at && (
              <Badge variant="destructive">{t("trackingRevoked")}</Badge>
            )}
          </div>
        </Panel>
      </div>
      {!active &&
        number(o.received_cents) > 0 &&
        Object.keys(refundPolicy).length > 0 && (
          <Alert>
            <AlertTitle>{t("cancellationRefundReview")}</AlertTitle>
            <AlertDescription>
              {refundPolicy.manual_review
                ? t("anOwnerMustReviewAndExplainThisRefundBefore")
                : t(
                    "standardRefundableAmountRemainingValueOverpaymentsRemainRefundable",
                    { v0: money(refundPolicy.remaining_cents) },
                  )}{" "}
              {t("cancellationDoesNotSendMoneyRecordARefundOnly")}{" "}
            </AlertDescription>
          </Alert>
        )}
      <TablePanel
        title={t("paymentRecords")}
        description={t(
          "verifiedReceiptsAreImmutableCorrectionsAndRefundsAreSeparate",
        )}
        actions={
          <>
            {transferAction(o) === "declare" && (
              <OperationDialog
                operation="declareZelle"
                initial={{
                  p_order: o.id,
                  p_amount_cents: dollars(declarationAmount(o)),
                  p_payer_name: declarationPayerName(o),
                }}
                label={t("recordCustomerDeclaration")}
              />
            )}
            {o.payment_method === "cash" &&
              number(o.balance_due_cents) > 0 &&
              o.status === "confirmed" && (
                <OperationDialog
                  operation="payment"
                  initial={{
                    p_order: o.id,
                    p_amount_cents: dollars(o.balance_due_cents),
                  }}
                  label={t("collectExactCash")}
                />
              )}
            {number(o.net_received_cents) > 0 && (
              <OperationDialog
                operation="refund"
                initial={{
                  p_order: o.id,
                  p_amount_cents:
                    number(refundPolicy.remaining_cents) > 0
                      ? dollars(refundPolicy.remaining_cents)
                      : "",
                }}
                label={t("recordRefund")}
              />
            )}
          </>
        }
      >
        <DataTable
          data={rows(o.declarations)}
          columns={[
            { key: "payer_name", label: t("declaredPayer") },
            { key: "amount_cents", label: t("declaredAmount"), kind: "money" },
            { key: "late", label: t("late"), kind: "boolean" },
            { key: "status", label: t("review"), kind: "status" },
            { key: "declared_at", label: t("declared"), kind: "date" },
          ]}
          actions={(d) =>
            d.status === "pending" ? (
              <OperationDialog
                operation="payment"
                initial={{
                  p_order: o.id,
                  p_declaration: d.id,
                  p_amount_cents: dollars(d.amount_cents),
                  p_payer_name: d.payer_name,
                  p_bank_date: businessDate(),
                }}
                label={t("verifyActualFunds")}
              />
            ) : null
          }
        />
        <div className="mt-5">
          <DataTable
            data={rows(o.receipts)}
            columns={[
              { key: "method", label: t("method") },
              {
                key: "amount_cents",
                label: t("actualReceived"),
                kind: "money",
              },
              { key: "payer_name", label: t("verifiedPayer") },
              { key: "bank_date", label: t("bankDate") },
              { key: "bank_reference", label: t("bankReference") },
              { key: "verified_at", label: t("verified"), kind: "date" },
            ]}
          />
        </div>
        <div className="mt-5">
          <DataTable
            data={rows(o.refunds)}
            columns={[
              { key: "amount_cents", label: t("refund"), kind: "money" },
              { key: "reason", label: t("reason") },
              { key: "reference", label: t("reference") },
              { key: "created_at", label: t("recorded"), kind: "date" },
            ]}
          />
        </div>
      </TablePanel>
      <TablePanel
        title={t("issuesFollowUp")}
        actions={
          <OperationDialog
            operation="issue"
            initial={{
              p_order: o.id,
              order_number: o.order_number,
              total_cents: o.total_cents,
              issue_order: o,
            }}
            label={t("reportIssue")}
          />
        }
      >
        <DataTable
          data={rows(o.issues)}
          columns={[
            { key: "kind", label: t("type"), kind: "status" },
            { key: "public_message", label: t("customerMessage") },
            { key: "internal_note", label: t("internalNote") },
            { key: "customer_response", label: copy("Customer response") },
            { key: "responded_at", label: copy("Responded at"), kind: "date" },
            { key: "resolved_at", label: t("resolved"), kind: "date" },
            { key: "resolution", label: t("resolution") },
          ]}
          actions={(i) =>
            !i.resolved_at ? (
              <OperationDialog
                operation="resolveIssue"
                initial={{ p_issue: i.id }}
                label={t("resolve")}
              />
            ) : null
          }
        />
      </TablePanel>
      {o.feedback ? (
        <Panel title={copy("Customer ratings")}>
          <p>
            {copy("Experience")}: {String(record(o.feedback).experience ?? "—")}{" "}
            / 5
          </p>
          <p>
            {copy("Churro flavor")}: {String(record(o.feedback).taste ?? "—")} /
            5
          </p>
        </Panel>
      ) : null}
      <Panel
        title={t("orderTimeline")}
        description={t("customerFacingAndInternalLifecycleEvents")}
      >
        <ItemGroup>
          {rows(o.events).map((e) => (
            <Item key={text(e.id)}>
              <ItemContent>
                <ItemTitle>{text(e.event_type).replaceAll("_", " ")}</ItemTitle>
                <ItemDescription>
                  {dateTime(e.created_at)} ·{" "}
                  {text(e.public_message, t("internalEvent"))}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </Panel>
      <Panel
        title={t("orderControls")}
        description={t("everyActionValidatesTheCurrentOrderAndItsMoney")}
      >
        <div className="flex flex-wrap gap-3">
          {active && (
            <OperationDialog
              operation="extend"
              initial={{ p_order: o.id }}
              label={t("extendHoldReview")}
            />
          )}
          {o.status === "confirmed" && o.kitchen_status !== "ready" && (
            <OperationDialog
              operation="eta"
              initial={{ p_order: o.id }}
              label={t("adjustEta")}
            />
          )}
          {active && o.status !== "payment_review" && (
            <OperationDialog
              operation="cancel"
              initial={{ p_order: o.id }}
              label={t("cancelMarkNotCollected")}
              variant="destructive"
            />
          )}
          {o.cancellation_reason && (
            <p className="text-sm text-muted-foreground">
              {t("reasonValue", { v0: text(o.cancellation_reason) })}
            </p>
          )}
        </div>
      </Panel>
    </>
  );
}
