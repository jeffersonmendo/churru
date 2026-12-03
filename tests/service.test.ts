import test from "node:test";
import assert from "node:assert/strict";
import {
  kitchenLoad,
  declarationPayerName,
  declarationAmount,
  transferAction,
  pendingDeclarations,
  serviceLane,
  serviceStageAction,
} from "../lib/admin/service";
import {
  createLiveRefresh,
  adminInteractionSelector,
} from "../lib/admin/live-refresh";
import { canAccess, homeFor } from "../lib/admin/navigation";
import { validateOperation } from "../lib/admin/validation";
import { statusTone } from "../lib/admin/status";
import { operationErrorKey } from "../lib/admin/order-errors";

test("service is the administrator home without granting restricted staff access", () => {
  for (const role of ["owner", "admin"] as const) {
    assert.equal(canAccess(role, "service"), true);
    assert.equal(homeFor(role), "/admin/service");
  }
  for (const role of ["kitchen", "pickup"] as const)
    assert.equal(canAccess(role, "service"), false);
  assert.equal(homeFor("kitchen"), "/admin/kitchen");
  assert.equal(homeFor("pickup"), "/admin/pickups");
});
test("unconfirmed payments never enter a frying lane", () => {
  for (const status of ["awaiting_payment", "payment_review"])
    assert.equal(
      serviceLane({ status, kitchen_status: "queued" }),
      "confirmation",
    );
  assert.equal(
    serviceLane({ status: "confirmed", kitchen_status: "queued" }),
    "queued",
  );
  assert.equal(
    serviceLane({ status: "confirmed", kitchen_status: "preparing" }),
    "preparing",
  );
  assert.equal(
    serviceLane({ status: "confirmed", kitchen_status: "packing" }),
    "packing",
  );
  assert.equal(
    serviceLane({ status: "confirmed", kitchen_status: "ready" }),
    "ready",
  );
  for (const status of ["cancelled", "completed", "no_show", "expired"])
    assert.equal(serviceLane({ status, kitchen_status: "ready" }), null);
});
test("service actions enforce sequential stages and paid delivery", () => {
  assert.equal(
    serviceStageAction({ status: "payment_review", kitchen_status: "queued" }),
    null,
  );
  const base = { status: "confirmed" };
  for (const [stage, target] of [
    ["queued", "preparing"],
    ["preparing", "packing"],
    ["packing", "ready"],
    ["ready", "delivered"],
  ])
    assert.equal(
      serviceStageAction({
        ...base,
        kitchen_status: stage,
        balance_due_cents: 0,
      })?.target,
      target,
    );
  assert.equal(
    serviceStageAction({
      ...base,
      kitchen_status: "ready",
      balance_due_cents: 1,
    })?.disabled,
    true,
  );
  assert.equal(
    serviceStageAction({
      ...base,
      kitchen_status: "ready",
      balance_due_cents: 0,
    })?.disabled,
    false,
  );
});
test("packing never depends on historical batch assignment or completion", () => {
  for (const assigned_quantity of [0, 2, 4])
    assert.equal(
      serviceStageAction({
        status: "confirmed",
        kitchen_status: "preparing",
        components: [
          {
            category: "churros",
            quantity: 4,
            assigned_quantity,
            completed_quantity: 0,
          },
        ],
      })?.disabled,
      false,
    );
});
test("kitchen load counts churros only and separates queued from preparing", () => {
  const components = [
    { category: "churros", quantity: 3 },
    { category: "drinks", quantity: 2 },
  ];
  assert.deepEqual(
    kitchenLoad(
      [
        { status: "confirmed", kitchen_status: "preparing", components },
        { status: "confirmed", kitchen_status: "queued", components },
        { status: "confirmed", kitchen_status: "packing", components },
        { status: "awaiting_payment", kitchen_status: "queued", components },
      ],
      { basket_count: 2, basket_capacity: 4 },
    ),
    { preparing: 3, queued: 3, capacity: 8 },
  );
});
test("payer defaults use the configured customer name, never a previous transfer sender", () => {
  assert.equal(
    declarationPayerName({
      customer: {
        name: "Customer",
        last_verified_payer: "Bank payer",
        last_reported_payer: "Reported payer",
      },
    }),
    "Customer",
  );
  assert.equal(
    declarationPayerName({
      customer: { name: "Customer", last_verified_payer: "Bank payer" },
    }),
    "Customer",
  );
  assert.equal(
    declarationPayerName({ customer: { name: "Customer" } }),
    "Customer",
  );
  assert.equal(
    pendingDeclarations({
      declarations: [
        { status: "pending" },
        { status: "verified" },
        { status: "rejected" },
      ],
    }).length,
    1,
  );
});

function schedulerFixture() {
  let blocked = false;
  let refreshes = 0;
  let next = 0;
  const timers = new Map<number, () => void>();
  const updates = createLiveRefresh({
    refresh: () => refreshes++,
    blocked: () => blocked,
    schedule(run) {
      const id = ++next;
      timers.set(id, run);
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    cancel(timer) {
      timers.delete(timer as unknown as number);
    },
  });
  return {
    updates,
    block(value: boolean) {
      blocked = value;
    },
    count: () => refreshes,
    pending: () => timers.size,
    tick() {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach((run) => run());
    },
  };
}
test("live event bursts coalesce into one route refresh", () => {
  const f = schedulerFixture();
  for (let i = 0; i < 20; i++) f.updates.invalidate();
  assert.equal(f.pending(), 1);
  f.tick();
  assert.equal(f.count(), 1);
  f.updates.resume();
  assert.equal(f.pending(), 0);
});
test("updates wait for an open form, hidden tab or in-flight refresh, then flush once", () => {
  const f = schedulerFixture();
  f.block(true);
  f.updates.invalidate();
  f.tick();
  assert.equal(f.count(), 0);
  f.updates.invalidate();
  f.tick();
  f.block(false);
  f.updates.resume();
  f.tick();
  assert.equal(f.count(), 1);
});
test("unmount cancels queued updates and ignores late socket events", () => {
  const f = schedulerFixture();
  f.updates.invalidate();
  f.updates.stop();
  f.tick();
  f.updates.invalidate();
  f.updates.resume();
  assert.equal(f.pending(), 0);
  assert.equal(f.count(), 0);
});

test("status palette distinguishes paid, queue, preparing, packing, and all business modes", () => {
  assert.equal(statusTone("paid"), "success");
  assert.equal(statusTone("queued"), "warning");
  assert.equal(statusTone("preparing"), "info");
  assert.equal(statusTone("packing"), "packing");
  assert.equal(statusTone("open"), "success");
  for (const status of ["paused", "sold_out", "temporarily_unavailable"])
    assert.equal(statusTone(status), "warning");
  assert.equal(statusTone("closed"), "destructive");
});
test("known workflow failures provide actionable feedback without leaking database errors", () => {
  assert.equal(
    operationErrorKey({ code: "P0001", message: "Invalid kitchen transition" }),
    "orderStageChanged",
  );
  assert.equal(
    operationErrorKey({
      code: "P0001",
      message: "Collect outstanding payment before delivery",
    }),
    "collectBeforeDelivery",
  );
  assert.equal(
    operationErrorKey({ code: "P0001", message: "Customer is blocked" }),
    "customerBlocked",
  );
  assert.equal(
    operationErrorKey({ code: "XX000", message: "private internals" }),
    "requestFailed",
  );
});

test("customer edits validate names and blocking before calling the database", () => {
  const input = {
    p_customer: "a0000000-0000-4000-8000-000000000001",
    p_name: "Customer",
    p_blocked: true,
  };
  assert.equal(validateOperation("customer", input).success, true);
  assert.equal(
    validateOperation("customer", { ...input, p_name: "x".repeat(121) })
      .success,
    false,
  );
  assert.equal(
    validateOperation("customer", { ...input, p_name: "" }).success,
    true,
  );
});

test("live refresh protects contextual menus as well as unsaved forms", () => {
  assert.ok(
    adminInteractionSelector.includes(
      '[data-slot="dropdown-menu-content"][data-open]',
    ),
  );
  assert.ok(
    adminInteractionSelector.includes(
      '[data-slot="dialog-content"][data-open]',
    ),
  );
});

test("transfer sender defaults cannot carry arbitrary text to another order or customer", () => {
  assert.equal(
    declarationPayerName({
      customer: { name: "Alice", last_reported_payer: "asdasd" },
    }),
    "Alice",
  );
  assert.equal(
    declarationPayerName({
      customer: { name: "Bob", last_reported_payer: "Other historical sender" },
    }),
    "Bob",
  );
  assert.equal(
    declarationPayerName({
      customer: {
        last_reported_payer: "asdasd",
        last_verified_payer: "Old sender",
      },
    }),
    "",
  );
});

test("transfer amount uses the order balance without requiring price entry", () => {
  assert.equal(
    declarationAmount({ total_cents: 1800, balance_due_cents: 1800 }),
    1800,
  );
  assert.equal(
    declarationAmount({
      total_cents: 1800,
      received_cents: 500,
      balance_due_cents: 1300,
    }),
    1300,
  );
  assert.equal(declarationAmount({ total_cents: 1800 }), 1800);
  assert.equal(
    declarationAmount({ total_cents: 1800, balance_due_cents: 0 }),
    0,
  );
});
test("a paid order in review resolves review instead of requesting a zero-value transfer", () => {
  const paid = {
    payment_method: "zelle",
    status: "payment_review",
    total_cents: 1800,
    balance_due_cents: 0,
    declarations: [{ id: "old", status: "resolved" }],
  };
  assert.equal(transferAction(paid), "review");
  assert.equal(transferAction({ ...paid, balance_due_cents: 300 }), "declare");
  assert.equal(
    transferAction({
      ...paid,
      declarations: [{ id: "pending", status: "pending" }],
    }),
    "verify",
  );
  assert.equal(transferAction({ ...paid, status: "confirmed" }), null);
});
