"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useContext } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  MoreVerticalIcon,
  ViewIcon,
  LinkSquare02Icon,
} from "@hugeicons/core-free-icons";
import { executeOperation } from "@/app/admin/actions";
import {
  businessDate,
  dollars,
  number,
  text,
  type Row,
} from "@/lib/admin/format";
import {
  pendingDeclarations,
  declarationPayerName,
  declarationAmount,
  transferAction,
  serviceStageAction,
  serviceIssueFocus,
} from "@/lib/admin/service";
import type { Operation } from "@/lib/admin/operations";
import { useCopy } from "@/i18n/use-copy";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { OperationDialog } from "./operation-dialog";
import { operationIcon } from "./select-icons";
import { localDatetime } from "./catalog";
import { OrderWorkflowContext } from "./order-workflow-context";
import { orderNumber } from "@/lib/order-number";

export function OrderCommand({
  operation,
  input,
  label,
  disabled = false,
  className,
}: {
  operation: "advance" | "manualCash";
  input: Row;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const t = useTranslations("App");
  const workflow = useContext(OrderWorkflowContext);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const locked = useRef(false);
  if (workflow)
    return (
      <Button
        className={className}
        disabled={disabled}
        onClick={() => workflow.begin({ operation, initial: input, label })}
      >
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          data-icon="inline-start"
          aria-hidden="true"
        />
        {label}
      </Button>
    );
  return (
    <Button
      className={className}
      disabled={disabled || pending}
      onClick={() => {
        if (locked.current) return;
        locked.current = true;
        const fingerprint = JSON.stringify({ operation, input });
        if (request.current?.fingerprint !== fingerprint)
          request.current = { fingerprint, key: crypto.randomUUID() };
        const key = request.current.key;
        startTransition(async () => {
          try {
            const result = await executeOperation(operation, key, input);
            if (!result.ok) {
              toast.add({
                type: "error",
                title: result.error ?? t("unableToUpdateTheOrder"),
              });
              return;
            }
            toast.add({ type: "success", title: t("serviceUpdated") });
            router.refresh();
          } catch {
            toast.add({
              type: "error",
              title: t("connectionInterrupted"),
              description: t("retryThisActionToReuseTheSameRequestKey"),
            });
          } finally {
            locked.current = false;
          }
        });
      }}
    >
      {pending ? (
        <Spinner data-icon="inline-start" />
      ) : (
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          data-icon="inline-start"
          aria-hidden="true"
        />
      )}
      {label}
    </Button>
  );
}

/** Exactly one next action, shared by service cards, history rows, and order details. */
export function OrderPrimaryAction({
  order: o,
  kitchenOnly = false,
  className,
}: {
  order: Row;
  kitchenOnly?: boolean;
  className?: string;
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const id = o.id ?? o.order_id;
  const declarations = pendingDeclarations(o);
  const action = serviceStageAction(o);
  const formClassName = className;
  if (!kitchenOnly) {
    const focus = serviceIssueFocus(o);
    if (focus?.mode === "wait")
      return (
        <p className="text-center text-sm text-muted-foreground">
          {t("issueWaitingCustomer")}
        </p>
      );
    if (focus?.mode === "resolve")
      return (
        <OperationDialog
          operation="resolveIssue"
          initial={{ p_issue: focus.issue.id }}
          label={
            text(focus.issue.kind).startsWith("vehicle_")
              ? t("confirmVehicleDetails")
              : t("resolveIssue")
          }
          variant="default"
          className={className}
        />
      );
    if (["verify", "declare"].includes(transferAction(o) ?? "")) {
      const d = declarations[0];
      return d ? (
        <OperationDialog
          operation="payment"
          label={t("verifyFunds")}
          variant="default"
          className={formClassName}
          initial={{
            p_order: id,
            p_declaration: d.id,
            p_amount_cents: dollars(d.amount_cents),
            p_payer_name: d.payer_name,
            p_bank_date: businessDate(),
          }}
        />
      ) : (
        <OperationDialog
          operation="declareZelle"
          label={t("recordReportedTransfer")}
          variant="default"
          className={formClassName}
          initial={{
            p_order: id,
            p_amount_cents: dollars(declarationAmount(o)),
            p_payer_name: declarationPayerName(o),
          }}
        />
      );
    }
    if (
      o.source === "manual" &&
      o.payment_method === "cash" &&
      o.status === "awaiting_payment"
    )
      return (
        <OrderCommand
          operation="manualCash"
          input={{ p_order: id }}
          label={t("acceptCashOrder")}
          className={className}
          disabled={Date.parse(text(o.reservation_expires_at)) <= Date.now()}
        />
      );
    if (o.status === "payment_review")
      return (
        <OperationDialog
          operation="review"
          initial={{ p_order: id, p_action: "accept" }}
          label={t("resolvePaymentReview")}
          variant="default"
          className={formClassName}
        />
      );
    if (
      o.status === "confirmed" &&
      o.kitchen_status === "ready" &&
      number(o.balance_due_cents) > 0
    ) {
      if (o.payment_method === "cash")
        return (
          <OperationDialog
            operation="payment"
            initial={{
              p_order: id,
              p_amount_cents: dollars(o.balance_due_cents),
            }}
            label={t("collectCash")}
            variant="default"
            className={formClassName}
          />
        );
      return (
        <Button
          nativeButton={false}
          render={<Link href={`/admin/orders/${text(id)}`} />}
          className={className}
        >
          {t("resolvePaymentReview")}
        </Button>
      );
    }
  }
  if (!action)
    return kitchenOnly ? null : (
      <Button
        variant="outline"
        nativeButton={false}
        render={<Link href={`/admin/orders/${text(id)}`} />}
        className={className}
      >
        {t("viewOrder")}
      </Button>
    );
  if (kitchenOnly && action.target === "delivered") return null;
  return (
    <OrderCommand
      key={action.target}
      operation="advance"
      input={{ p_order: id, p_target: action.target }}
      label={copy(action.label)}
      disabled={action.disabled}
      className={className}
    />
  );
}

type DialogAction = {
  operation: Operation;
  initial: Row;
  label: string;
  destructive?: boolean;
};
export function OrderActionsMenu({
  order: o,
  kitchenOnly = false,
}: {
  order: Row;
  kitchenOnly?: boolean;
}) {
  const t = useTranslations("App");
  const [dialog, setDialog] = useState<DialogAction | null>(null);
  const id = text(o.id ?? o.order_id);
  const active = ["awaiting_payment", "payment_review", "confirmed"].includes(
    text(o.status),
  );
  const items: DialogAction[] = [];
  if (o.status === "confirmed" && o.kitchen_status !== "ready")
    items.push({
      operation: "eta",
      label: t("adjustEta"),
      initial: {
        p_order: id,
        p_ready_at: o.estimated_ready_at
          ? localDatetime(text(o.estimated_ready_at))
          : "",
      },
    });
  if (!kitchenOnly && active) {
    items.push({
      operation: "issue",
      label: t("reportIssue"),
      initial: {
        p_order: id,
        order_number: o.order_number,
        total_cents: o.total_cents,
        issue_order: o,
      },
    });
    items.push({
      operation: o.status === "payment_review" ? "review" : "cancel",
      label: t("cancelOrder"),
      initial: { p_order: id, p_action: "cancel" },
      destructive: true,
    });
  }
  if (kitchenOnly && !items.length) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="size-11 shrink-0 touch-manipulation"
              aria-label={t("orderActions", {
                v0: orderNumber(o.order_number),
              })}
            />
          }
        >
          <HugeiconsIcon icon={MoreVerticalIcon} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          {!kitchenOnly && (
            <>
              <DropdownMenuItem
                className="min-h-11"
                render={<Link href={`/admin/orders/${id}`} />}
              >
                <HugeiconsIcon icon={ViewIcon} />
                {t("viewOrder")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="min-h-11"
                render={
                  <Link
                    href={`/admin/orders/${id}/tracking`}
                    target="_blank"
                    rel="noreferrer"
                  />
                }
              >
                <HugeiconsIcon icon={LinkSquare02Icon} />
                {t("openTracking")}
              </DropdownMenuItem>
              {items.length > 0 && <DropdownMenuSeparator />}
            </>
          )}
          {items.map((item) => (
            <DropdownMenuItem
              key={item.operation}
              className="min-h-11"
              variant={item.destructive ? "destructive" : "default"}
              onClick={() => setDialog(item)}
            >
              <HugeiconsIcon icon={operationIcon(item.operation)} />
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog && (
        <OperationDialog
          operation={dialog.operation}
          initial={dialog.initial}
          hideTrigger
          open
          onOpenChange={(value) => {
            if (!value) setDialog(null);
          }}
        />
      )}
    </>
  );
}

export function OrderTableActions({ order }: { order: Row }) {
  return (
    <>
      <OrderPrimaryAction order={order} />
      <OrderActionsMenu order={order} />
    </>
  );
}
