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
  orderCardComponents,
  orderComboGroups,
  reportableIssueKinds,
  serviceIssueFocus,
  orderCardPresentation,
} from "../lib/admin/service";
import {
  createLiveRefresh,
  adminInteractionSelector,
} from "../lib/admin/live-refresh";
import { canAccess, homeFor } from "../lib/admin/navigation";
import { validateOperation } from "../lib/admin/validation";
import { statusTone } from "../lib/admin/status";
import { operationErrorKey } from "../lib/admin/order-errors";

test("report types follow payment and pickup stages rather than appearing on every order", () => {
  assert.deepEqual(
    reportableIssueKinds({
      status: "confirmed",
      payment_method: "zelle",
      kitchen_status: "preparing",
    }),
    ["order_delay", "preparation_issue", "other"],
  );
  assert.deepEqual(
    reportableIssueKinds({
      status: "confirmed",
      payment_method: "zelle",
      kitchen_status: "ready",
    }),
    [
      "vehicle_color",
      "vehicle_model",
      "vehicle_details",
      "order_delay",
      "pickup_issue",
      "other",
    ],
  );
  assert.deepEqual(
    reportableIssueKinds({
      status: "confirmed",
      kitchen_status: "ready",
      arrived_at: "now",
    }),
    [
      "vehicle_color",
      "vehicle_model",
      "vehicle_details",
      "order_delay",
      "pickup_issue",
      "other",
    ],
  );
  for (const payment_method of ["cash", "zelle"])
    for (const [kitchen_status, expected] of [
      ["queued", ["order_delay", "preparation_issue", "other"]],
      ["preparing", ["order_delay", "preparation_issue", "other"]],
      ["packing", ["order_delay", "packing_issue", "other"]],
    ] as const)
      assert.deepEqual(
        reportableIssueKinds({
          status: "confirmed",
          kitchen_status,
          payment_method,
        }),
        expected,
      );
  for (const status of ["awaiting_payment", "payment_review", "expired"]) {
    const order = { status, payment_method: "zelle" };
    assert.ok(reportableIssueKinds(order).includes("payment_missing"));
    assert.equal(reportableIssueKinds(order).includes("payer_request"), false);
    assert.ok(
      reportableIssueKinds({
        ...order,
        declarations: [{ status: "pending" }],
      }).includes("payer_request"),
    );
  }
  assert.deepEqual(
    reportableIssueKinds({ status: "payment_review", payment_method: "cash" }),
    ["other"],
  );
  assert.deepEqual(
    reportableIssueKinds({ status: "completed", payment_method: "zelle" }),
    ["other"],
  );
});

test("service card contents hide packaging and order churros, drinks and sauces without mutating inventory", () => {
  const order = {
    components: [
      { id: "bag", category: "packaging", quantity: 1 },
      { id: "sauce", category: "sauces", quantity: 2 },
      { id: "drink", category: "drinks", quantity: 1 },
      { id: "churro", category: "churros", quantity: 2 },
      { id: "foil", category_slug: "packaging", quantity: 1 },
    ],
  };
  const original = structuredClone(order);
  assert.deepEqual(
    orderCardComponents(order).map((component) => component.id),
    ["churro", "drink", "sauce"],
  );
  assert.deepEqual(order, original);
});

test("legacy component-only summaries sum repeated products without changing the order", () => {
  for (const kitchen_status of ["preparing", "packing"]) {
    const order = {
      status: "confirmed",
      kitchen_status,
      components: [
        {
          id: "drink-1",
          product_id: "malt",
          name: "Malt",
          category: "drinks",
          quantity: 1,
        },
        {
          id: "ham-1",
          product_id: "ham",
          name: "Ham churro",
          category: "churros",
          quantity: 1,
          image_url: "/ham.png",
        },
        {
          id: "sauce-1",
          product_id: "pink",
          name: "Pink sauce",
          category: "sauces",
          quantity: 1,
        },
        {
          id: "ham-2",
          product_id: "ham",
          name: "Ham churro",
          category: "churros",
          quantity: 2,
        },
        {
          id: "drink-2",
          product_id: "malt",
          name: "Malt",
          category: "drinks",
          quantity: 1,
        },
        {
          id: "sauce-2",
          product_id: "pink",
          name: "Pink sauce",
          category: "sauces",
          quantity: 2,
        },
        { id: "bag", product_id: "bag", category: "packaging", quantity: 2 },
      ],
    };
    const original = structuredClone(order);
    assert.equal(orderCardPresentation(order).products, true);
    const components = orderCardComponents(order);
    assert.deepEqual(
      components.map(({ product_id, quantity }) => ({ product_id, quantity })),
      [
        { product_id: "ham", quantity: 3 },
        { product_id: "malt", quantity: 2 },
        { product_id: "pink", quantity: 3 },
      ],
    );
    assert.equal(components[0].image_url, "/ham.png");
    assert.equal(components[0].id, "ham-1");
    assert.deepEqual(order, original);
    assert.deepEqual(orderCardComponents(order), components);
  }
});

test("service cards never merge distinct or unidentified products just because their names match", () => {
  const components = [
    {
      id: "first",
      product_id: "one",
      name: "Churro",
      category_slug: "churros",
      quantity: 1,
    },
    {
      id: "second",
      product_id: "two",
      name: "Churro",
      category_slug: "churros",
      quantity: 2,
    },
    { id: "third", name: "Churro", category_slug: "churros", quantity: 3 },
    { id: "fourth", name: "Churro", category_slug: "churros", quantity: 4 },
    { name: "Churro", category_slug: "churros", quantity: 5 },
    { name: "Churro", category_slug: "churros", quantity: 6 },
  ];
  assert.deepEqual(orderCardComponents({ components }), components);
});

test("combo blocks keep every physical combo separate, even with identical choices", () => {
  const selections = [
    { product_id: "ham", name: "Ham churro", quantity: 1 },
    { product_id: "guava", name: "Guava churro", quantity: 1 },
    { product_id: "malt", name: "Malt", quantity: 1 },
  ];
  const item = {
    combo_id: "personal",
    combo_name: "Personal combo",
    quantity: 1,
    unit_price_cents: 1800,
    selections,
  };
  const order = {
    items: [
      { ...item, id: "first" },
      {
        ...item,
        id: "second",
        quantity: 2,
        selections: [...selections].reverse(),
      },
      {
        ...item,
        id: "third",
        unit_price_cents: 1500,
        selections: [
          ...selections.slice(0, 2),
          { product_id: "cola", name: "Cola", quantity: 1 },
        ],
      },
      { ...item, id: "fourth", unit_price_cents: 1900 },
    ],
  };
  const original = structuredClone(order);
  const groups = orderComboGroups(order);
  assert.deepEqual(
    groups.map((g) => [g.id, g.quantity, g.unitPriceCents]),
    [
      ["first:0", 1, 1800],
      ["second:0", 1, 1800],
      ["second:1", 1, 1800],
      ["third:0", 1, 1500],
      ["fourth:0", 1, 1900],
    ],
  );
  assert.deepEqual(
    groups[0].components.map((c) => c.quantity),
    [1, 1, 1],
  );
  assert.deepEqual(order, original);
});

test("combo contents use linked historical quantities once and hide packaging", () => {
  const order = {
    items: [
      {
        id: "combo-line",
        combo_name: "Personal combo",
        quantity: 2,
        selections: [{ product_id: "churro", name: "Churro", quantity: 2 }],
      },
    ],
    components: [
      {
        order_item_id: "combo-line",
        product_id: "churro",
        product_name: "Churro",
        category_slug: "churros",
        quantity: 4,
      },
      {
        order_item_id: "combo-line",
        product_id: "bag",
        product_name: "Bag",
        category_slug: "packaging",
        quantity: 2,
      },
    ],
  };
  const groups = orderComboGroups(order);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].quantity, 1);
  assert.equal(groups[0].components.length, 1);
  assert.equal(groups[0].components[0].quantity, 2);
});

test("the issue focus chooses one real action and recognizes a customer's supplement notice", () => {
  const base = {
    status: "payment_review",
    payment_method: "zelle",
    issues: [{ id: "issue", kind: "underpayment" }],
  };
  assert.equal(serviceIssueFocus(base)?.mode, "wait");
  assert.equal(
    serviceIssueFocus({
      ...base,
      declarations: [{ id: "supplement", status: "pending" }],
    })?.mode,
    "workflow",
  );
  assert.equal(
    serviceIssueFocus({
      ...base,
      issues: [
        {
          id: "issue",
          kind: "underpayment",
          customer_response: "payment_sent",
          responded_at: "now",
        },
      ],
    })?.mode,
    "workflow",
  );
  assert.equal(
    serviceIssueFocus({
      ...base,
      status: "confirmed",
      kitchen_status: "preparing",
    }),
    undefined,
  );
  assert.equal(
    serviceIssueFocus({
      status: "confirmed",
      kitchen_status: "ready",
      arrived_at: "now",
      issues: [{ id: "vehicle", kind: "vehicle_color", responded_at: "now" }],
    })?.mode,
    "resolve",
  );
  assert.equal(
    serviceIssueFocus({
      status: "confirmed",
      kitchen_status: "ready",
      arrived_at: "now",
      issues: [{ id: "vehicle", kind: "vehicle_color" }],
    })?.mode,
    "wait",
  );
  for (const kind of [
    "order_delay",
    "preparation_issue",
    "packing_issue",
    "pickup_issue",
  ])
    assert.equal(
      serviceIssueFocus({
        status: "confirmed",
        kitchen_status: "preparing",
        issues: [{ id: "operational", kind }],
      })?.mode,
      "resolve",
    );
  assert.equal(
    serviceIssueFocus({
      status: "confirmed",
      kitchen_status: "ready",
      issues: [{ id: "vehicle", kind: "vehicle_color" }],
    })?.mode,
    "wait",
  );
  assert.equal(
    serviceIssueFocus({
      ...base,
      issues: [{ id: "done", kind: "other", resolved_at: "now" }],
    }),
    undefined,
  );
});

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

test("card content and clocks are specific to the current stage", () => {
  for (const [lane, products, payment, customer, clock] of [
    ["confirmation", false, true, true, "received"],
    ["queued", false, false, true, "accepted"],
    ["preparing", true, false, true, "preparing"],
    ["packing", true, false, true, "packing"],
    ["ready", false, true, true, "ready"],
  ] as const) {
    const view = orderCardPresentation({
      status: lane === "confirmation" ? "payment_review" : "confirmed",
      kitchen_status: lane,
      created_at: "received",
      accepted_at: "accepted",
      preparation_started_at: "preparing",
      packing_at: "packing",
      ready_at: "ready",
    });
    assert.deepEqual(view, { lane, products, payment, customer, clock });
  }
  assert.equal(
    orderCardPresentation({
      status: "confirmed",
      kitchen_status: "preparing",
      created_at: "old",
    }).clock,
    "",
  );
});
