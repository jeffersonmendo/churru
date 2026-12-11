"use client";

import type { AdminData } from "@/lib/admin/data";
import { record } from "@/lib/admin/format";
import { ServiceSummary } from "./service-summary";
import { ServiceLiveStatus } from "./service-live-status";
import { OrderBoard } from "./order-board";

export function ServiceView({ data }: { data: AdminData }) {
  return (
    <>
      <ServiceLiveStatus />
      <ServiceSummary
        orders={data.records}
        capacity={record(record(data.extra.kitchen).capacity)}
      />
      <OrderBoard orders={data.records} />
    </>
  );
}
