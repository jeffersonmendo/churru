"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/browser";
import {
  record,
  rows,
  text,
  number,
  money,
  dateTime,
  type Row,
} from "@/lib/admin/format";
import { Panel } from "./shared";
import { StatusBadge } from "./data-table";
import {
  ItemGroup,
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
export function TrackingView({ order: o }: { order: Row }) {
  const router = useRouter();
  const topic = text(o.realtime_topic, "");
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const client = createSupabaseBrowser();
    const channel = client
      .channel(topic, { config: { private: false } })
      .on("broadcast", { event: "changed" }, refresh)
      .subscribe();
    const timer = setInterval(refresh, 15000);
    return () => {
      clearInterval(timer);
      void client.removeChannel(channel);
    };
  }, [router, topic]);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-5 py-10">
      <p className="text-3xl font-semibold tracking-tight text-primary">
        churru.
      </p>
      <div className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold">
          Your order #{text(o.order_number)}
        </h1>
        <div className="flex flex-wrap gap-2">
          <StatusBadge value={o.status} />
          <StatusBadge value={o.kitchen_status} />
          <StatusBadge value={o.payment_status} />
        </div>
        <p className="text-sm text-muted-foreground">
          Ready estimate: {dateTime(o.estimated_ready_at)} · California time
        </p>
      </div>
      <Panel title="Your selection">
        <ItemGroup>
          {rows(o.items).map((i, index) => (
            <Item key={index}>
              <ItemContent>
                <ItemTitle>
                  {number(i.quantity)} × {text(i.name)}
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
        <div className="mt-4 flex justify-between font-medium">
          <span>Total</span>
          <span>{money(o.total_cents)}</span>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {text(o.payment_method).toUpperCase()} · Remaining balance{" "}
          {money(o.balance_due_cents)}
        </p>
      </Panel>
      {o.pickup_instructions && (
        <Alert>
          <AlertTitle>Pickup instructions</AlertTitle>
          <AlertDescription>{text(o.pickup_instructions)}</AlertDescription>
        </Alert>
      )}
      {rows(o.issues)
        .filter((i) => !i.resolved_at)
        .map((issue, index) => (
          <Alert key={index}>
            <AlertTitle>Order update</AlertTitle>
            <AlertDescription>{text(issue.message)}</AlertDescription>
          </Alert>
        ))}
      <Panel title="Order updates">
        <ItemGroup>
          {rows(o.events).map((e, index) => (
            <Item key={index}>
              <ItemContent>
                <ItemTitle>{text(e.message)}</ItemTitle>
                <ItemDescription>{dateTime(e.created_at)}</ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </Panel>
      <p className="text-sm text-muted-foreground">
        This private link updates automatically. Keep it to yourself.
      </p>
    </main>
  );
}
