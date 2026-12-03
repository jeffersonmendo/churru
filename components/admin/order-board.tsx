"use client";

import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Clock01Icon,
  UserIcon,
  CreditCardIcon,
} from "@hugeicons/core-free-icons";
import { useCopy } from "@/i18n/use-copy";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { number, record, rows, text, type Row } from "@/lib/admin/format";
import {
  kitchenLoad,
  pendingDeclarations,
  serviceLane,
  serviceLanes,
} from "@/lib/admin/service";
import { statusTone } from "@/lib/admin/status";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { ProductThumbnail } from "./product-thumbnail";
import { StatusBadge } from "./data-table";
import { OrderActionsMenu, OrderPrimaryAction } from "./order-actions";
import { OperationDialog } from "./operation-dialog";
import { selectIcon } from "./select-icons";

function OrderCard({
  order: o,
  kitchenOnly,
  canManageOrders,
}: {
  order: Row;
  kitchenOnly: boolean;
  canManageOrders: boolean;
}) {
  const t = useTranslations("App");
  const { money, dateTime, label } = useAdminFormat();
  const customer = record(o.customer);
  const declarations = pendingDeclarations(o);
  return (
    <Card
      size="sm"
      className="min-w-0 shrink-0"
      data-order-id={text(o.id ?? o.order_id)}
    >
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>
            <h3>{t("orderValue", { v0: text(o.order_number) })}</h3>
          </CardTitle>
          <OrderActionsMenu
            order={o}
            kitchenOnly={kitchenOnly && !canManageOrders}
          />
        </div>
        {!kitchenOnly && (
          <CardDescription className="flex items-center gap-2 break-words">
            <HugeiconsIcon
              icon={UserIcon}
              className="size-4 shrink-0"
              aria-hidden="true"
            />
            {text(customer.name, text(customer.whatsapp_phone))}
          </CardDescription>
        )}
        <div className="flex flex-wrap gap-2">
          <StatusBadge
            value={o.status === "confirmed" ? o.kitchen_status : o.status}
          />
          {!kitchenOnly && <StatusBadge value={o.payment_status} />}
          {o.arrived_at && (
            <Badge variant="success">{t("customerArrived")}</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!kitchenOnly && (
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <HugeiconsIcon
                icon={CreditCardIcon}
                className="size-4"
                aria-hidden="true"
              />
              {label(o.payment_method)}
            </span>
            <strong>{money(o.total_cents)}</strong>
          </div>
        )}
        <ul className="flex flex-col gap-3" aria-label={t("orderContents")}>
          {rows(o.components).map((c) => (
            <li key={text(c.id)} className="flex items-center gap-3">
              <ProductThumbnail
                product={{ ...c, name: c.name ?? c.product_name }}
              />
              <span className="min-w-0 flex-1 break-words text-sm font-medium">
                {text(c.name ?? c.product_name)}
              </span>
              <Badge variant="outline">×{number(c.quantity)}</Badge>
            </li>
          ))}
        </ul>
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <HugeiconsIcon
            icon={Clock01Icon}
            className="size-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {o.kitchen_status === "ready"
              ? t("readySinceValue", { v0: dateTime(o.ready_at) })
              : t("receivedValue", {
                  v0: dateTime(o.accepted_at ?? o.created_at),
                })}
            {o.estimated_ready_at && o.kitchen_status !== "ready" && (
              <>
                <br />
                {t("estimatedReady")} {dateTime(o.estimated_ready_at)}
              </>
            )}
          </span>
        </p>
        {o.vehicle_description && (
          <p className="text-sm">
            {t("vehicleValue", { v0: text(o.vehicle_description) })}
          </p>
        )}
        {!kitchenOnly && number(o.balance_due_cents) > 0 && (
          <p className="text-sm">
            {t("toCollectVerify")} <strong>{money(o.balance_due_cents)}</strong>
          </p>
        )}
        {!kitchenOnly &&
          o.source === "manual" &&
          o.payment_method === "cash" &&
          o.status === "awaiting_payment" &&
          Date.parse(text(o.reservation_expires_at)) <= Date.now() && (
            <p className="text-sm text-destructive">
              {t("reservationExpiredThisOrderCannotBeAccepted")}
            </p>
          )}
        {!kitchenOnly &&
          declarations.map((d) => (
            <Alert key={text(d.id)}>
              <AlertDescription>
                {d.late && <strong>{t("lateTransferReviewRequired")}</strong>}
                <p>
                  {t("valueDeclaredValueCheckYourBankFirst", {
                    v0: text(d.payer_name),
                    v1: money(d.amount_cents),
                  })}
                </p>
              </AlertDescription>
            </Alert>
          ))}
        {!kitchenOnly &&
          rows(o.issues).map((issue) => (
            <Alert key={text(issue.id)}>
              <AlertDescription>
                <p>{text(issue.public_message)}</p>
                <OperationDialog
                  operation="resolveIssue"
                  initial={{ p_issue: issue.id }}
                  label={t("resolveIssue")}
                />
              </AlertDescription>
            </Alert>
          ))}
      </CardContent>
      <CardFooter className="flex-col items-stretch gap-2">
        {kitchenOnly && o.kitchen_status === "ready" ? (
          <p className="text-center text-sm text-muted-foreground">
            {t("waitingForPickup")}
          </p>
        ) : (
          <OrderPrimaryAction
            order={o}
            kitchenOnly={kitchenOnly}
            className="min-h-12 w-full touch-manipulation whitespace-normal"
          />
        )}
      </CardFooter>
    </Card>
  );
}

export function KitchenCapacity({
  orders,
  capacity,
}: {
  orders: Row[];
  capacity: Row;
}) {
  const t = useTranslations("App");
  const load = kitchenLoad(orders, capacity);
  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm"
      data-kitchen-capacity
    >
      <Badge variant={load.preparing > load.capacity ? "warning" : "info"}>
        {t("preparingLoad", { v0: load.preparing, v1: load.capacity })}
      </Badge>
      <span>
        {t("simultaneousCapacity", {
          v0: load.capacity,
          v1: number(capacity.basket_count),
          v2: number(capacity.basket_capacity),
        })}
      </span>
      <span className="text-muted-foreground">
        {t("queuedChurros", { v0: load.queued })}
      </span>
      {load.preparing > load.capacity && (
        <span className="text-warning">{t("capacityAdvisory")}</span>
      )}
    </div>
  );
}

export function OrderBoard({
  orders,
  kitchenOnly = false,
  canManageOrders = false,
}: {
  orders: Row[];
  kitchenOnly?: boolean;
  canManageOrders?: boolean;
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const lanes = serviceLanes.filter(
    (lane) => !kitchenOnly || lane.key !== "confirmation",
  );
  return (
    <div
      className="order-board flex min-h-0 w-full min-w-0 gap-4 overflow-x-auto overflow-y-hidden overscroll-x-contain pb-3 snap-x snap-proximity"
      aria-label={t("ordersByStatus")}
      data-order-board
    >
      {lanes.map((lane) => {
        const items = orders.filter((o) => serviceLane(o) === lane.key);
        return (
          <section
            key={lane.key}
            data-lane={lane.key}
            data-tone={statusTone(lane.status)}
            aria-labelledby={`lane-${lane.key}`}
            className="order-lane flex h-full w-[min(21rem,calc(100vw-3rem))] min-w-0 shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-muted/30 xl:w-80"
          >
            <header className="order-lane-heading flex shrink-0 flex-col gap-1 border-b p-4">
              <div className="flex items-center gap-2">
                <HugeiconsIcon
                  icon={selectIcon(lane.status)}
                  className="size-5"
                  aria-hidden="true"
                />
                <h2
                  id={`lane-${lane.key}`}
                  className="min-w-0 flex-1 font-semibold"
                >
                  {copy(lane.name)}
                </h2>
                <Badge variant={statusTone(lane.status)}>{items.length}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {copy(lane.description)}
              </p>
            </header>
            <div
              className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain p-3 [scrollbar-gutter:stable]"
              tabIndex={0}
              role="region"
              aria-label={copy(lane.name)}
              data-lane-scroll
            >
              {items.length ? (
                items.map((o) => (
                  <OrderCard
                    key={text(o.id ?? o.order_id)}
                    order={o}
                    kitchenOnly={kitchenOnly}
                    canManageOrders={canManageOrders}
                  />
                ))
              ) : (
                <Empty className="shrink-0 py-10">
                  <EmptyHeader>
                    <EmptyTitle>{t("noOrdersHere")}</EmptyTitle>
                    <EmptyDescription>
                      {t("ordersAppearHereAsServiceProgresses")}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
