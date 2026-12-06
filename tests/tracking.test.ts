import test from "node:test";
import assert from "node:assert/strict";
import { createTranslator } from "next-intl";
import { readFileSync } from "node:fs";
import en from "../messages/en.json";
import es from "../messages/es.json";
import {
  trackingProgress,
  trackingEstimate,
  trackingTime,
} from "../lib/admin/tracking";

const now = Date.parse("2026-12-04T21:00:00Z");

test("tracking follows all six real kitchen stages without combining payment badges", () => {
  for (const [kitchen, expected] of [
    ["not_queued", 0],
    ["queued", 1],
    ["preparing", 2],
    ["packing", 3],
    ["ready", 4],
    ["delivered", 5],
  ] as const) {
    const progress = trackingProgress({
      status:
        expected === 0
          ? "awaiting_payment"
          : expected === 5
            ? "completed"
            : "confirmed",
      kitchen_status: kitchen,
    });
    assert.equal(progress.current, expected);
    assert.equal(progress.stages.filter((s) => s.current).length, 1);
    assert.equal(progress.stages.filter((s) => s.done).length, expected);
  }
});

test("cancelled, expired and uncollected orders never mark future steps as completed", () => {
  for (const status of ["cancelled", "expired", "no_show"]) {
    const progress = trackingProgress({
      status,
      kitchen_status: "cancelled",
      created_at: "2026-12-04T20:00:00Z",
      events: [{ type: "confirmed", created_at: "2026-12-04T20:01:00Z" }],
    });
    assert.equal(progress.terminal, true);
    assert.equal(progress.current, -1);
    assert.equal(progress.stages.filter((s) => s.done).length, 2);
    assert.equal(progress.stages[4].done, false);
  }
});

test("countdown rounds up and never invents readiness after the estimate expires", () => {
  const order = {
    status: "confirmed",
    kitchen_status: "preparing",
    estimated_ready_at: new Date(now + 61000).toISOString(),
  };
  assert.deepEqual(trackingEstimate(order, now), {
    kind: "minutes",
    minutes: 2,
  });
  assert.deepEqual(trackingEstimate(order, now + 61000), { kind: "delayed" });
  assert.deepEqual(trackingEstimate(order, now + 600000), { kind: "delayed" });
  assert.deepEqual(
    trackingEstimate({ ...order, estimated_ready_at: null }, now),
    { kind: "pending" },
  );
  assert.deepEqual(
    trackingEstimate({ ...order, estimated_ready_at: "invalid" }, now),
    { kind: "pending" },
  );
  for (const kitchen of ["ready", "delivered", "not_queued"])
    assert.equal(
      trackingEstimate({ ...order, kitchen_status: kitchen }, now).kind,
      "none",
    );
  for (const status of [
    "cancelled",
    "awaiting_payment",
    "payment_review",
    "expired",
    "completed",
  ])
    assert.equal(trackingEstimate({ ...order, status }, now).kind, "none");
});

test("customer times always show 12-hour AM/PM, including Spanish and daylight saving", () => {
  for (const locale of ["en", "es"]) {
    assert.equal(trackingTime("2026-12-04T21:05:00Z", locale), "1:05 PM");
    assert.doesNotMatch(
      trackingTime("2026-12-04T21:05:00Z", locale, true),
      /[\u00a0\u202f]/,
    );
    assert.match(trackingTime("2026-12-04T21:05:00Z", locale), /1:05\s*PM/);
    assert.match(trackingTime("2026-12-04T08:05:00Z", locale), /12:05\s*AM/);
    assert.match(trackingTime("2026-07-04T20:05:00Z", locale), /1:05\s*PM/);
    assert.match(trackingTime("2026-12-04T21:05:00Z", locale, true), /4/);
    assert.equal(trackingTime(null, locale), "—");
    assert.equal(trackingTime("invalid", locale), "—");
  }
});

test("tracking translations match and every message formats in both languages", () => {
  assert.deepEqual(
    Object.keys(en.Tracking).sort(),
    Object.keys(es.Tracking).sort(),
  );
  for (const [locale, messages] of [
    ["en", en],
    ["es", es],
  ] as const) {
    const t = createTranslator({
      locale,
      messages,
      namespace: "Tracking",
      onError(error) {
        throw error;
      },
    });
    for (const key of Object.keys(messages.Tracking))
      assert.ok(
        t(key as keyof typeof en.Tracking, {
          number: "123",
          time: "1:05 PM",
          count: 2,
        }).trim(),
      );
  }
});

test("tracking uses Tailwind utilities without adding tracking CSS to global styles", () => {
  const css = readFileSync(
    new URL("../app/globals.css", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(css, /\.tracking-/);
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    view,
    /StatusBadge|style=|tracking-page|tracking-timeline/,
  );
  assert.match(view, /src="\/logo.svg"/);
});

test("customer tracking omits the redundant event history and its trigger", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    view,
    /TrackingUpdates|Sheet|Drawer|newestTrackingEvents|eventKeys|t\("updates"\)/,
  );
  assert.match(view, /t\("progress"\)/);
  assert.match(view, /trackingEstimate\(o, now\)/);
  assert.match(view, /tracking-selection-title/);
});

test("tracking unifies brand, order reference and status without a separate intro or hero icon", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    view,
    /<header|HeroIcon|size-20|t\("intro"\)|t\("orderTracking"\)/,
  );
  assert.match(view, /<h1\s+id="tracking-status-title"/);
  const section = view.slice(
    view.indexOf('aria-labelledby="tracking-status-title"'),
  );
  assert.ok(section.indexOf('src="/logo.svg"') < section.indexOf("<h1"));
  assert.ok(section.indexOf('t("orderNumber"') < section.indexOf("<h1"));
});

test("tracking stays card-free and labels the progress as order status", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(view, /<Card|components\/ui\/card|rounded-3xl|bg-card/);
  assert.match(
    view,
    /<section[^>]*[\s\S]*?aria-labelledby="tracking-status-title"/,
  );
  assert.equal(es.Tracking.progress, "Estado de tu pedido");
  assert.equal(en.Tracking.progress, "Order status");
});

test("order progress shares the centered container width with the intro and order details", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  const page = readFileSync(
    new URL("../app/[locale]/track/[token]/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(view, /<main className="flex w-full flex-col/);
  assert.match(page, /className="mx-auto flex w-full max-w-3xl flex-col/);
  assert.match(
    view,
    /className="mx-auto flex w-full max-w-3xl flex-col gap-1 px-5 sm:px-8"/,
  );
  assert.match(
    view,
    /className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 sm:px-8"/,
  );
  assert.match(
    view,
    /<section\s+className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-5 sm:px-8"\s+aria-labelledby="tracking-progress-title"/,
  );
});

test("tracking timeline shares the page alignment instead of centering each stage", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.match(view, /m-0 flex w-full list-none flex-col p-0 sm:flex-row/);
  assert.match(view, /sm:items-start sm:gap-3 sm:text-left/);
  assert.match(view, /sm:before:left-9/);
  assert.doesNotMatch(view, /sm:items-center|50%\+1\.625rem/);
});

test("desktop stages have equal intervals with centered middle labels and pickup at the right edge", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(
    view.includes(
      "sm:last:w-8 sm:last:flex-none sm:last:items-end sm:last:text-right",
    ),
  );
  assert.ok(view.includes("sm:before:w-[calc(100%-2.5rem)]"));
  assert.ok(
    view.includes("sm:w-full sm:-translate-x-[calc(50%-1rem)] sm:text-center"),
  );
  assert.doesNotMatch(view, /nth-last-child\(2\)|sm:gap-2/);
});

test("tracking uses compact stage colors, a rounded wordmark and the recorded Zelle logo", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(es.Tracking.yourSelection, "Tu orden");
  assert.match(view, /Fredoka\(/);
  assert.match(view, /brandFont\.className/);
  assert.match(view, /ready: "bg-success text-background"/);
  assert.match(view, /delivered: "bg-success text-background"/);
  assert.match(view, /preparing: "bg-primary text-background"/);
  assert.match(view, /packing: "bg-packing text-background"/);
  assert.match(view, /size-8 shrink-0/);
  assert.doesNotMatch(view, /size-11|size-5"[\s\S]{0,30}stageIcons/);
  assert.match(view, /o\.payment_method === "zelle"/);
  assert.match(view, /src="\/zelle-logo.png"/);
});

test("only the current step receives its flat stage color; completed icons are black", () => {
  const view = readFileSync(
    new URL("../components/admin/tracking-view.tsx", import.meta.url),
    "utf8",
  );
  assert.match(view, /step\.current\s+\? stageIconColors\[step\.stage\]/);
  assert.match(view, /step\.done\s+\? "bg-foreground text-background"/);
  const timeline = view.slice(view.indexOf("<ol"), view.indexOf("</ol>"));
  assert.match(timeline, /flex w-full list-none/);
  assert.match(timeline, /gap-3 text-foreground/);
  assert.doesNotMatch(
    timeline,
    /rounded-full border|ring-|stageColors|bg-current/,
  );
});
