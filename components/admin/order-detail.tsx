"use client";
import Link from "next/link";
import {
  record,
  rows,
  text,
  number,
  dollars,
  money,
  dateTime,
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
export function OrderDetail({ order: o }: { order: Row }) {
  const customer = record(o.customer);
  const token = record(o.tracking);
  const refundPolicy = record(o.refund_policy);
  const active = ["awaiting_payment", "payment_review", "confirmed"].includes(
    text(o.status),
  );
  const stage = text(o.kitchen_status);
  const next =
    stage === "queued"
      ? "preparing"
      : stage === "preparing"
        ? "packing"
        : stage === "packing"
          ? "ready"
          : stage === "ready"
            ? "delivered"
            : null;
  return (
    <>
      <Button
        variant="ghost"
        className="self-start"
        nativeButton={false}
        render={<Link href="/admin/orders" />}
      >
        Back to orders
      </Button>
      <PageHeading
        title={`Order #${text(o.order_number)}`}
        description={`${text(customer.whatsapp_phone)} · ${text(o.source)} · received ${dateTime(o.created_at)}`}
        actions={
          <>
            {o.source === "manual" &&
              o.payment_method === "cash" &&
              o.status === "awaiting_payment" && (
                <OperationDialog
                  operation="manualCash"
                  initial={{ p_order: o.id }}
                  label="Accept cash order"
                />
              )}
            {o.status === "payment_review" && (
              <OperationDialog
                operation="review"
                initial={{ p_order: o.id }}
                label="Resolve payment"
              />
            )}
            {o.status === "confirmed" && next && (
              <OperationDialog
                operation="advance"
                initial={{ p_order: o.id, p_target: next }}
                label={`Mark ${next}`}
                variant="default"
              />
            )}
          </>
        }
      />
      <div className="flex flex-wrap gap-2">
        <StatusBadge value={o.status} />
        <StatusBadge value={o.kitchen_status} />
        <StatusBadge value={o.payment_status} />
        <Badge variant="outline">{text(o.payment_method)}</Badge>
        {o.arrived_at && <Badge>Customer arrived</Badge>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label="Order total"
          value={o.total_cents}
          hint={`${money(o.tax_cents)} tax included in total`}
        />
        <Metric
          label="Actual received funds"
          value={o.received_cents}
          hint={`${money(o.refunded_cents)} refunded`}
        />
        <Metric
          label="Outstanding payment"
          value={o.balance_due_cents}
          hint="Required funds not yet verified"
        />
        <Metric
          label="Historical component cost"
          value={o.cost_cents}
          hint="Accepted cost snapshot, not today's catalog"
        />
      </div>
      {o.status === "payment_review" && (
        <Alert>
          <AlertTitle>Payment needs administrative review</AlertTitle>
          <AlertDescription>
            Check the bank, resolve pending declarations, and confirm stock
            before accepting. Late transfers do not automatically reclaim
            inventory. Never release a declared payment by simply cancelling its
            reservation.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
        <Panel
          title="Order contents"
          description="Names and prices are preserved exactly as accepted."
        >
          <ItemGroup>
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
              <span>Subtotal</span>
              <span>{money(o.subtotal_cents)}</span>
            </div>
            <div className="flex justify-between">
              <span>Tax</span>
              <span>{money(o.tax_cents)}</span>
            </div>
            <div className="flex justify-between font-medium">
              <span>Total</span>
              <span>{money(o.total_cents)}</span>
            </div>
          </div>
        </Panel>
        <Panel
          title="Pickup & tracking"
          description="The customer link contains a private bearer token."
        >
          <ItemGroup>
            {[
              ["Ready estimate", dateTime(o.estimated_ready_at)],
              ["Customer arrival", dateTime(o.arrived_at)],
              ["Vehicle", text(o.vehicle_description)],
              ["Unpaid reservation expiry", dateTime(o.reservation_expires_at)],
              ["Review deadline", dateTime(o.review_due_at)],
              [
                "Tracking expiry",
                o.tracking_expires_at
                  ? dateTime(o.tracking_expires_at)
                  : "After order completion",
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
                  Open tracking
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        `${location.origin}/track/${text(token.token)}`,
                      );
                      toast.add({
                        title: "Private link copied",
                        type: "success",
                      });
                    } catch {
                      toast.add({
                        title: "Unable to copy the link",
                        type: "error",
                      });
                    }
                  }}
                >
                  Copy link
                </Button>
                <OperationDialog
                  operation="revoke"
                  initial={{ p_order: o.id }}
                  label="Revoke link"
                />
              </>
            )}
            {token.revoked_at && (
              <Badge variant="destructive">Tracking revoked</Badge>
            )}
          </div>
        </Panel>
      </div>
      {!active &&
        number(o.received_cents) > 0 &&
        Object.keys(refundPolicy).length > 0 && (
          <Alert>
            <AlertTitle>Cancellation & refund review</AlertTitle>
            <AlertDescription>
              {refundPolicy.manual_review
                ? "An owner must review and explain this refund before it can be recorded."
                : `Standard refundable amount remaining: ${money(refundPolicy.remaining_cents)}. Overpayments remain refundable.`}{" "}
              Cancellation does not send money. Record a refund only after it
              has been completed outside Churru; exceptions require owner
              approval and a specific reason.
            </AlertDescription>
          </Alert>
        )}
      <TablePanel
        title="Payment records"
        description="Verified receipts are immutable. Corrections and refunds are separate audited actions."
        actions={
          <>
            {o.payment_method === "zelle" &&
              ["awaiting_payment", "payment_review", "expired"].includes(
                text(o.status),
              ) &&
              !rows(o.declarations).some((d) => d.status === "pending") && (
                <OperationDialog
                  operation="declareZelle"
                  initial={{
                    p_order: o.id,
                    p_amount_cents: dollars(o.total_cents),
                  }}
                  label="Record customer declaration"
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
                  label="Collect exact cash"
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
                label="Record refund"
              />
            )}
          </>
        }
      >
        <DataTable
          data={rows(o.declarations)}
          columns={[
            { key: "payer_name", label: "Declared payer" },
            { key: "amount_cents", label: "Declared amount", kind: "money" },
            { key: "late", label: "Late", kind: "boolean" },
            { key: "status", label: "Review", kind: "status" },
            { key: "declared_at", label: "Declared", kind: "date" },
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
                label="Verify actual funds"
              />
            ) : null
          }
        />
        <div className="mt-5">
          <DataTable
            data={rows(o.receipts)}
            columns={[
              { key: "method", label: "Method" },
              { key: "amount_cents", label: "Actual received", kind: "money" },
              { key: "payer_name", label: "Verified payer" },
              { key: "bank_date", label: "Bank date" },
              { key: "bank_reference", label: "Bank reference" },
              { key: "verified_at", label: "Verified", kind: "date" },
            ]}
          />
        </div>
        <div className="mt-5">
          <DataTable
            data={rows(o.refunds)}
            columns={[
              { key: "amount_cents", label: "Refund", kind: "money" },
              { key: "reason", label: "Reason" },
              { key: "reference", label: "Reference" },
              { key: "created_at", label: "Recorded", kind: "date" },
            ]}
          />
        </div>
      </TablePanel>
      <TablePanel
        title="Issues & follow-up"
        actions={
          <OperationDialog
            operation="issue"
            initial={{ p_order: o.id }}
            label="Report issue"
          />
        }
      >
        <DataTable
          data={rows(o.issues)}
          columns={[
            { key: "kind", label: "Type", kind: "status" },
            { key: "public_message", label: "Customer message" },
            { key: "internal_note", label: "Internal note" },
            { key: "resolved_at", label: "Resolved", kind: "date" },
            { key: "resolution", label: "Resolution" },
          ]}
          actions={(i) =>
            !i.resolved_at ? (
              <OperationDialog
                operation="resolveIssue"
                initial={{ p_issue: i.id }}
                label="Resolve"
              />
            ) : null
          }
        />
      </TablePanel>
      <Panel
        title="Order timeline"
        description="Customer-facing and internal lifecycle events."
      >
        <ItemGroup>
          {rows(o.events).map((e) => (
            <Item key={text(e.id)}>
              <ItemContent>
                <ItemTitle>{text(e.event_type).replaceAll("_", " ")}</ItemTitle>
                <ItemDescription>
                  {dateTime(e.created_at)} ·{" "}
                  {text(e.public_message, "Internal event")}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </Panel>
      <Panel
        title="Order controls"
        description="Every action validates the current order and its money and stock state."
      >
        <div className="flex flex-wrap gap-3">
          {active && (
            <OperationDialog
              operation="extend"
              initial={{ p_order: o.id }}
              label="Extend hold / review"
            />
          )}
          {o.status === "confirmed" && o.kitchen_status !== "ready" && (
            <OperationDialog
              operation="eta"
              initial={{ p_order: o.id }}
              label="Adjust ETA"
            />
          )}
          {active && o.status !== "payment_review" && (
            <OperationDialog
              operation="cancel"
              initial={{ p_order: o.id }}
              label="Cancel / mark not collected"
              variant="destructive"
            />
          )}
          {o.cancellation_reason && (
            <p className="text-sm text-muted-foreground">
              Reason: {text(o.cancellation_reason)}
            </p>
          )}
        </div>
      </Panel>
    </>
  );
}
