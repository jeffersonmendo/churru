"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useCopy } from "@/i18n/use-copy";
import { text, type Row } from "@/lib/admin/format";
import { serviceLane, serviceLanes } from "@/lib/admin/service";
import { statusTone } from "@/lib/admin/status";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { OrderCard } from "./order-card";
import { OrderDrawer } from "./order-drawer";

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
  const [selected, setSelected] = useState<Row | null>(null);
  const lanes = serviceLanes.filter(
    (lane) => !kitchenOnly || lane.key !== "confirmation",
  );
  return (
    <>
      <ScrollArea
        className="order-board min-h-0 w-full min-w-0 overflow-hidden"
        orientation="horizontal"
        viewportProps={{
          className: "scroll-fade-x snap-x snap-proximity overscroll-x-contain",
          style: { overflowY: "hidden" },
          role: "region",
          "aria-label": t("ordersByStatus"),
        }}
        data-order-board
      >
        <div className="flex h-full w-max min-w-full gap-4">
          {lanes.map((lane) => {
            const items = orders.filter((o) => serviceLane(o) === lane.key);
            return (
              <section
                key={lane.key}
                data-lane={lane.key}
                data-tone={statusTone(lane.status)}
                aria-labelledby={`lane-${lane.key}`}
                className="order-lane flex h-full w-[min(21rem,calc(100vw-3rem))] min-w-0 shrink-0 snap-start flex-col overflow-hidden xl:w-80"
              >
                <div
                  className="order-lane-indicator h-1.5 w-full shrink-0 rounded-t-full"
                  aria-hidden="true"
                />
                <header className="order-lane-heading shrink-0 rounded-b-xl p-4">
                  <div className="flex items-center gap-2">
                    <h2
                      id={`lane-${lane.key}`}
                      className="min-w-0 flex-1 font-semibold"
                    >
                      {copy(lane.name)}
                    </h2>
                    <Badge variant={statusTone(lane.status)}>
                      {items.length}
                    </Badge>
                  </div>
                </header>
                <ScrollArea
                  className="mt-3 min-h-0 flex-1 [&>[data-slot=scroll-area-scrollbar]]:hidden"
                  viewportProps={{
                    className:
                      "scroll-fade-y scroll-fade-5 overscroll-y-contain",
                    style: { overflowX: "hidden" },
                    role: "region",
                    "aria-label": copy(lane.name),
                  }}
                  data-lane-scroll
                >
                  <div className="flex flex-col gap-3 pb-3">
                    {items.length ? (
                      items.map((o) => (
                        <OrderCard
                          key={text(o.id ?? o.order_id)}
                          order={o}
                          kitchenOnly={kitchenOnly}
                          onOpen={() => setSelected(o)}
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
                </ScrollArea>
              </section>
            );
          })}
        </div>
      </ScrollArea>
      {selected && (
        <OrderDrawer
          key={text(selected.id ?? selected.order_id)}
          order={selected}
          kitchenOnly={kitchenOnly}
          canManageOrders={canManageOrders}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
