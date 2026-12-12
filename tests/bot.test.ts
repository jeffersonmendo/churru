import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "../i18n/routing";
import defaults from "../bot/message-defaults.json";
import { feedbackPrompt } from "../bot/feedback";
import {
  priceSummary,
  selectionTitle,
  selectionProductName,
  time,
  trackingUrl,
} from "../bot/presentation";
import { posters, posterUrl, type PosterPath } from "../bot/posters";
import { processMessage, TurnBusy } from "../bot/service";
import { webCartMessage } from "../lib/cart-handoff";
import { deliverAfterPoster, sendConversationReply } from "../bot/conversation-delivery";
import { vehicleFlowDefinition, vehicleDescription, vehicleFlowPrompt, type VehicleSubmission } from "../bot/vehicle-flow";
import {
  createCloudSender,
  DeliveryError,
  deliveryReports,
  messagePayloads,
  parseWebhook,
  posterReceipts,
  validSignature,
} from "../bot/cloud";
import { deliverNotifications } from "../bot/notifications";
import { issueAcknowledgement, issueResolutionText } from "../bot/issues";
import { GET, POST } from "../app/api/whatsapp/webhook/route";
import {
  json,
  RpcError,
  type Backend,
  type Functions,
  type Inbound,
  type Menu,
  type Order,
  type Quote,
  type Reply,
  type Snapshot,
} from "../bot/types";

// A fake published ID enables native form paths without touching Meta.
process.env.WHATSAPP_VEHICLE_FLOW_ID = "123456";
const now = () => new Date().toISOString();
const future = () => new Date(Date.now() + 3600000).toISOString();
const input = (text: string, action = false): Inbound => ({
  id: randomUUID(),
  phone: "+15550000999",
  timestamp: now(),
  text,
  action,
});
const vehicleInput = (snapshot: Snapshot, data: Partial<VehicleSubmission>): Inbound => ({
  ...input("", true),
  vehicleForm: { flow_token: snapshot.session.context.prompt!.vehicleForm!.token, ...data },
});
const menu = (): Menu => ({
  business: {
    name: "Churru",
    status: "open",
    timezone: "America/Los_Angeles",
    pickup_instructions: "Test pickup",
    estimated_ready_at: future(),
  },
  hours: [],
  categories: [
    { id: "churros", slug: "churros", name: "Churros" },
    { id: "drinks", slug: "drinks", name: "Bebidas" },
    { id: "sauces", slug: "sauces", name: "Salsas" },
  ],
  payment_methods: ["cash", "zelle"],
  products: ["cheese", "drink", "sauce"].map((id) => ({
    id,
    category_id: (
      { cheese: "churros", drink: "drinks", sauce: "sauces" } as Record<
        string,
        string
      >
    )[id],
    name: (
      {
        cheese: "Churro de queso",
        drink: "Maltín Polar",
        sauce: "Guasacaca",
      } as Record<string, string>
    )[id],
    available: true,
    unit_total_cents: id === "cheese" ? 500 : id === "drink" ? 800 : 0,
  })),
  combos: [
    {
      id: "combo",
      name: "Combo Churru",
      min_price_cents: 1800,
      price_adjustment_bps: 0,
      available: true,
      groups: [
        {
          id: "churros",
          name: "Churros",
          quantity: 2,
          allow_repeats: true,
          selection_mode: "customer",
          options: [{ product_id: "cheese", unit_total_cents: 500 }],
        },
        {
          id: "drinks",
          name: "Bebida",
          quantity: 1,
          allow_repeats: true,
          selection_mode: "customer",
          options: [{ product_id: "drink", unit_total_cents: 800 }],
        },
        {
          id: "sauces",
          name: "Salsas",
          quantity: 2,
          allow_repeats: true,
          selection_mode: "customer",
          options: [{ product_id: "sauce", unit_total_cents: 0 }],
        },
      ],
    },
  ],
});
const quote: Quote = {
  fingerprint: "fresh-price",
  total_cents: 1800,
  estimated_ready_at: new Date(Date.now() + 420_000).toISOString(),
  items: [
    {
      name: "Combo Churru",
      quantity: 1,
      unit_price_cents: 1800,
      selections: [
        {
          group_id: "churros",
          product_id: "cheese",
          quantity: 2,
          name: "Churro de queso",
          unit_total_cents: 500,
        },
        {
          group_id: "drinks",
          product_id: "drink",
          quantity: 1,
          name: "Maltín Polar",
          unit_total_cents: 800,
          price_difference_cents: 300,
        },
        {
          group_id: "sauces",
          product_id: "sauce",
          quantity: 2,
          name: "Guasacaca",
          unit_total_cents: 0,
        },
      ],
    },
  ],
};
function initial(): Snapshot {
  return {
    customer: {
      name: null,
      last_verified_payer: null,
      last_payment_method: null,
      last_inbound_at: now(),
    },
    orders: [],
    last_order_items: [],
    session: {
      version: 1,
      state: "welcome",
      context: {},
      expires_at: future(),
      human_requested: false,
    },
  };
}
function fake() {
  const snapshot = initial();
  const catalog = menu();
  const processed = new Set<string>();
  const calls: { name: keyof Functions; args: Record<string, unknown> }[] = [];
  const commands = new Map<string, unknown>();
  let failAfterCreate = false;
  let blockedNotice = false;
  const backend: Backend = {
    async rpc(name, rawArgs) {
      const args = (rawArgs ?? {}) as Record<string, unknown>;
      calls.push({ name, args: structuredClone(args) });
      if (name === "get_menu") {
        if (!snapshot.customer.blocked) blockedNotice = false;
        return json(catalog);
      }
      if (name === "bot_block_notice") {
        const notify = !blockedNotice;
        blockedNotice = true;
        return { notify };
      }
      if (name === "quote_cart") return json(quote);
      if (name === "bot_receive_message")
        return json({ processed: processed.has(String(args.p_provider_id)) });
      if (name === "bot_customer_context") {
        if (snapshot.orders.length && failAfterCreate) {
          failAfterCreate = false;
          throw new Error("Interrupted after checkout committed");
        }
        return json(structuredClone(snapshot));
      }
      if (name === "bot_save_session") {
        if (args.p_expected_version !== snapshot.session.version)
          throw new RpcError("40001", "Session version conflict");
        snapshot.session = {
          ...snapshot.session,
          state: String(args.p_state),
          context: structuredClone(
            args.p_context,
          ) as Snapshot["session"]["context"],
          version: snapshot.session.version + 1,
          human_requested: !!args.p_human_requested,
        };
        if (args.p_processed_message)
          processed.add(String(args.p_processed_message));
        return { version: snapshot.session.version };
      }
      if (name === "bot_create_order") {
        const previous = commands.get(String(args.p_key));
        if (previous) return json(previous);
        snapshot.orders.push({
          id: "order",
          order_number: 1,
          status: "awaiting_payment",
          kitchen_status: "not_queued",
          payment_method: String(args.p_payment_method),
          payment_status: "unpaid",
          total_cents: 1800,
          outstanding_cents: 1800,
          estimated_ready_at: future(),
          reservation_expires_at: future(),
          payment_instructions: {
            recipient: "Test recipient",
            identifier: "test@example.test",
            declaration_warning: "Mandatory warning",
          },
          tracking_token: String(args.p_tracking_token),
        });
        const result = { order_id: "order" };
        commands.set(String(args.p_key), result);
        return result;
      }
      if (name === "bot_confirm_cash") {
        snapshot.orders[0].status = "confirmed";
        snapshot.orders[0].kitchen_status = "queued";
      }
      if (name === "bot_declare_zelle") {
        snapshot.orders[0].status = "payment_review";
        snapshot.orders[0].pending_declaration_id = "declaration";
        return { declaration_id: "declaration", late: false };
      }
      if (name === "bot_change_payment_method")
        snapshot.orders[0].payment_method = String(args.p_method);
      if (name === "bot_respond_issue") {
        const issue = snapshot.orders.flatMap((order) => order.issues ?? []).find((issue) => issue.id === args.p_issue);
        if (issue) issue.responded_at = now();
      }
      if (name === "bot_arrive" && !snapshot.orders[0].arrived_at) {
        snapshot.orders[0].arrived_at = now();
        snapshot.orders[0].vehicle_description = String(args.p_vehicle);
      }
      return {};
    },
  };
  return {
    backend,
    snapshot,
    catalog,
    calls,
    processed,
    failAfterCreate: () => {
      failAfterCreate = true;
    },
  };
}
async function choose(backend: Backend, snapshot: Snapshot, value: string) {
  const choice = snapshot.session.context.prompt?.choices?.find(
    (c) => c.value === value,
  );
  assert.ok(choice, `Missing choice ${value}`);
  return processMessage(backend, input(choice.id, true));
}
// Simulate buttons from messages sent before navigation was removed.
function savedLegacyChoice(snapshot: Snapshot, value = "back", title = "Atrás") {
  const choice = { id: `legacy:${randomUUID()}`, value, title };
  snapshot.session.context.prompt!.choices ??= [];
  snapshot.session.context.prompt!.choices.push(choice);
  return choice;
}
async function chooseLegacy(backend: Backend, snapshot: Snapshot, value = "back", title = "Atrás") {
  return processMessage(backend, input(savedLegacyChoice(snapshot, value, title).id, true));
}
async function build(f: ReturnType<typeof fake>) {
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const product of ["cheese", "cheese", "drink", "sauce", "sauce"])
    await choose(f.backend, f.snapshot, `product:${product}`);
}

test("poster assets are real PNGs within the Cloud API image size limit", () => {
  for (const path of Object.values(posters)) {
    const file = new URL(`../public${path}`, import.meta.url);
    assert.ok(statSync(file).size < 5 * 1024 * 1024, path);
    assert.equal(
      readFileSync(file).subarray(0, 8).toString("hex"),
      "89504e470d0a1a0a",
    );
  }
  assert.equal(posters.combo, "/poster-personal-combo.png");
});

test("posters use allowlisted root paths and credential-free HTTPS application URLs", () => {
  assert.equal(
    posterUrl(posters.menu, "https://example.ts.net/some/path?token=private"),
    "https://example.ts.net/poster-menu.png",
  );
  for (const url of [
    "",
    "http://localhost:3000",
    "https://user:secret@example.test",
  ])
    assert.throws(() => posterUrl(posters.menu, url));
  assert.throws(() =>
    posterUrl("/not-a-poster.png" as PosterPath, "https://example.test"),
  );
});

test("posters accompany welcome and menu but not general information", async () => {
  const f = fake();
  const [welcome] = await processMessage(f.backend, input("HOLA"));
  assert.equal(welcome.image, posters.welcome);
  const [menu] = await processMessage(f.backend, input("MENU"));
  assert.equal(menu.image, posters.menu);
  const [info] = await processMessage(f.backend, input("INFO"));
  assert.equal(info.image, undefined);
  assert.ok(info.choices?.every((choice) => choice.value !== "help"));
});

test("selection posters appear for churros and sauces but never for drinks", async () => {
  const f = fake();
  const [combo] = await processMessage(f.backend, input("PEDIDO"));
  assert.equal(combo.image, posters.combo);
  const [firstChurro] = await choose(f.backend, f.snapshot, "combo:combo");
  assert.equal(firstChurro.image, posters.churros);
  const [secondChurro] = await choose(f.backend, f.snapshot, "product:cheese");
  assert.equal(secondChurro.image, undefined);
  const [drink] = await choose(f.backend, f.snapshot, "product:cheese");
  assert.equal(drink.image, undefined);
  assert.equal(drink.introImage, undefined);
  const [firstSauce] = await choose(f.backend, f.snapshot, "product:drink");
  assert.equal(firstSauce.image, posters.sauces);
  const [secondSauce] = await choose(f.backend, f.snapshot, "product:sauce");
  assert.equal(secondSauce.image, undefined);
  const [review] = await choose(f.backend, f.snapshot, "product:sauce");
  assert.equal(review.image, undefined);
  assert.match(review.text, /\$18\.00/);
});

test("saved drink prompts resume without restoring an old image", async () => {
  for (const field of ["image", "introImage"] as const) {
    const f = fake();
    await processMessage(f.backend, input("PEDIDO"));
    await choose(f.backend, f.snapshot, "combo:combo");
    await choose(f.backend, f.snapshot, "product:cheese");
    await choose(f.backend, f.snapshot, "product:cheese");
    const draft = structuredClone(f.snapshot.session.context.draft);
    f.snapshot.session.context.prompt![field] = posters.drinks;
    const [reply] = await processMessage(f.backend, input("CONTINUAR", true));
    assert.equal(reply.image, undefined);
    assert.equal(reply.introImage, undefined);
    assert.ok(reply.choices?.some((choice) => choice.value === "product:drink"));
    assert.deepEqual(f.snapshot.session.context.draft, draft);
  }
});

test("unknown category slugs never select an unrelated poster", async () => {
  const f = fake();
  f.catalog.categories[0].slug = "welcome";
  await processMessage(f.backend, input("PEDIDO"));
  const [reply] = await choose(f.backend, f.snapshot, "combo:combo");
  assert.equal(reply.image, undefined);
});

test("payment poster is shown only when both advertised methods are enabled", async () => {
  for (const methods of [["cash", "zelle"], ["cash"], ["zelle"]]) {
    const f = fake();
    f.catalog.payment_methods = methods;
    await build(f);
    const [reply] = await choose(f.backend, f.snapshot, "checkout");
    assert.ok(reply.choices?.every((choice) => choice.value.startsWith("method:")));
    assert.equal(
      reply.image,
      methods.length === 2 ? posters.payment : undefined,
    );
  }
});

test("CONTINUAR preserves the current poster; a processed provider replay sends nothing", async () => {
  const f = fake();
  const inbound = input("HOLA");
  const [reply] = await processMessage(f.backend, inbound);
  const [resumed] = await processMessage(f.backend, input("CONTINUAR"));
  assert.deepEqual(resumed, reply);
  assert.deepEqual(await processMessage(f.backend, inbound), []);
});

test("image, full text and up to three reply buttons share one native message", () => {
  const choices = Array.from({ length: 3 }, (_, i) => ({
    id: `choice:${i}`,
    value: String(i),
    title: `Choice ${i}`,
  }));
  for (const count of [1, 2, 3]) {
    const reply: Reply = {
      text: "Elige tu combo · Total $15.00",
      image: posters.combo,
      choices: choices.slice(0, count),
    };
    const payloads = messagePayloads(
      "+15550000999",
      reply,
      "https://example.ts.net",
    );
    assert.deepEqual(payloads, [
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "15550000999",
        type: "interactive",
        interactive: {
          type: "button",
          header: {
            type: "image",
            image: { link: "https://example.ts.net/poster-personal-combo.png" },
          },
          body: { text: reply.text },
          action: {
            buttons: choices.slice(0, count).map((c) => ({
              type: "reply",
              reply: { id: c.id, title: c.title },
            })),
          },
        },
      },
    ]);
  }
});

test("the real welcome fits the poster, text and three navigation buttons in one message", async () => {
  const f = fake();
  const [reply] = await processMessage(f.backend, input("HOLA"));
  const payloads = messagePayloads(
    "+15550000999",
    reply,
    "https://example.ts.net",
  );
  assert.equal(payloads.length, 1);
  const interactive = payloads[0].interactive as {
    header: { image: { link: string } };
    body: { text: string };
    action: { buttons: { reply: { id: string } }[] };
  };
  assert.equal(
    interactive.header.image.link,
    `https://example.ts.net${posters.welcome}`,
  );
  assert.equal(interactive.body.text, reply.text);
  assert.deepEqual(
    interactive.action.buttons.map((b) => b.reply.id),
    reply.choices!.map((c) => c.id),
  );
});

test("plain poster replies use a caption without an extra text message", () => {
  for (const text of ["Gracias por tu compra", "🧡".repeat(1024), ""]) {
    assert.deepEqual(
      messagePayloads(
        "+15550000999",
        { text, image: posters.thanks },
        "https://example.ts.net",
      ),
      [
        {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: "15550000999",
          type: "image",
          image: {
            link: `https://example.ts.net${posters.thanks}`,
            ...(text ? { caption: text } : {}),
          },
        },
      ],
    );
  }
  assert.throws(() =>
    messagePayloads("+15550000999", { text: "Menu", image: posters.menu }),
  );
});

test("long captions and reply-button bodies keep every character without repeating the image", () => {
  const phone = "+15550000999";
  const origin = "https://example.ts.net";
  const text = "🧡".repeat(1025);
  const choices = [{ id: "home:1", value: "home", title: "Inicio" }];
  const plain = messagePayloads(phone, { text, image: posters.menu }, origin);
  assert.equal(plain.length, 2);
  assert.equal(plain[0].type, "image");
  assert.deepEqual(plain[0].image, { link: `${origin}${posters.menu}` });
  assert.deepEqual(plain[1].text, { body: text, preview_url: false });
  const combined = messagePayloads(
    phone,
    { text, choices, image: posters.menu },
    origin,
  );
  assert.equal(combined.length, 2);
  assert.equal(combined[0].type, "text");
  assert.deepEqual(combined[0].text, { body: text, preview_url: false });
  const interactive = combined[1].interactive as {
    header: { image: { link: string } };
    body: { text: string };
    action: { buttons: { reply: { id: string } }[] };
  };
  assert.equal(interactive.header.image.link, `${origin}${posters.menu}`);
  assert.equal(interactive.action.buttons[0].reply.id, choices[0].id);
  assert.ok(Array.from(interactive.body.text).length <= 1024);
  assert.equal(
    messagePayloads(
      phone,
      { text: "🧡".repeat(1024), choices, image: posters.menu },
      origin,
    ).length,
    1,
  );
});

test("native lists omit posters and retain the prompt and every choice within provider limits", () => {
  const phone = "+15550000999";
  const choices = Array.from({ length: 23 }, (_, i) => ({
    id: String(i),
    value: String(i),
    title: `Choice ${i}`,
  }));
  const replies: Reply[] = [
    { text: "Choose", choices: choices.slice(0, 4) },
    { text: "🧡".repeat(1024), choices: choices.slice(0, 10) },
    { text: "🧡".repeat(4096), choices },
    { text: "x".repeat(4097), choices },
  ];
  for (const reply of replies) {
    // A discarded poster must not require a media origin or create another send.
    const payloads = messagePayloads(phone, { ...reply, image: posters.menu });
    assert.deepEqual(payloads, messagePayloads(phone, reply));
    assert.equal(payloads.filter((p) => p.type === "image").length, 0);
    const lists = payloads.filter((p) => p.type === "interactive") as {
      interactive: {
        type: string;
        header?: unknown;
        body: { text: string };
        action: { sections: { rows: { id: string }[] }[] };
      };
    }[];
    if (Array.from(reply.text).length <= 1024) {
      assert.equal(payloads.length, 1);
      assert.equal(lists[0].interactive.body.text, reply.text);
    } else {
      const texts = payloads.filter((p) => p.type === "text") as {
        text: { body: string };
      }[];
      assert.equal(texts.map((p) => p.text.body).join(""), reply.text);
    }
    assert.deepEqual(
      lists.flatMap((p) =>
        p.interactive.action.sections.flatMap((s) => s.rows.map((r) => r.id)),
      ),
      reply.choices!.map((c) => c.id),
    );
    for (const p of lists) {
      assert.equal(p.interactive.type, "list");
      assert.equal(p.interactive.header, undefined);
      assert.ok(Array.from(p.interactive.body.text).length <= 1024);
    }
  }
});

test("tracking CTA includes the poster while arrival remains a separate nonduplicated action", () => {
  const phone = "+15550000999";
  const origin = "https://example.ts.net";
  const reply: Reply = {
    text: "Tu pedido está listo",
    image: posters.pickup,
    urlButton: {
      title: "Ver mi pedido",
      url: trackingUrl("x".repeat(43), origin),
    },
  };
  for (const long of [false, true]) {
    for (const arrival of [false, true]) {
      const text = long ? "x".repeat(4100) : reply.text;
      const choices = arrival
        ? [{ id: "arrive:order", value: "arrive", title: "Ya llegué" }]
        : undefined;
      const payloads = messagePayloads(
        phone,
        { ...reply, text, choices },
        origin,
      );
      assert.equal(payloads.filter((p) => p.type === "image").length, 0);
      const interactive = payloads.filter((p) => p.type === "interactive") as {
        interactive: {
          type: string;
          header?: { image: { link: string } };
          body: { text: string };
        };
      }[];
      assert.equal(interactive.length, arrival ? 2 : 1);
      assert.equal(interactive[0].interactive.type, "cta_url");
      assert.equal(
        interactive[0].interactive.header?.image.link,
        `${origin}${posters.pickup}`,
      );
      if (!long) assert.equal(interactive[0].interactive.body.text, text);
      else
        assert.equal(
          payloads
            .filter((p) => p.type === "text")
            .map((p) => (p.text as { body: string }).body)
            .join(""),
          text,
        );
      if (arrival) {
        assert.equal(interactive[1].interactive.type, "button");
        assert.equal(interactive[1].interactive.header, undefined);
        assert.notEqual(
          interactive[1].interactive.body.text,
          interactive[0].interactive.body.text,
        );
      }
    }
  }
});

test("combo and product pickers omit navigation buttons and show short churro flavors", async () => {
  const f = fake();
  f.catalog.combos[0].name = "Combo Personal";
  f.catalog.products[0].available = false;
  for (const [id, name] of [["guava", "Churro de bocadillo con queso"], ["ham", "Churro de jamón con queso"]]) {
    f.catalog.products.push({ id, name, category_id: "churros", available: true, unit_total_cents: 600 });
    f.catalog.combos[0].groups[0].options.push({ product_id: id, unit_total_cents: 600 });
  }
  const [picker] = await processMessage(f.backend, input("PEDIDO"));
  assert.deepEqual(picker.choices?.map((choice) => choice.title), ["Combo Personal"]);
  const [churros] = await choose(f.backend, f.snapshot, "combo:combo");
  assert.deepEqual(churros.choices?.map((choice) => choice.title), ["Bocadillo con queso", "Jamón con queso"]);
  assert.match(churros.text, /• Queso — \$5\.00 · \*Agotado\*/);
  assert.match(churros.text, /• Bocadillo con queso — \$6\.00/);
  assert.doesNotMatch(churros.text, /Churro de/);
  for (const product of ["guava", "ham", "drink", "sauce", "sauce"]) {
    assert.ok(f.snapshot.session.context.prompt?.choices?.every((choice) => choice.value !== "back"));
    await choose(f.backend, f.snapshot, `product:${product}`);
  }
  assert.equal(f.snapshot.session.state, "review");
  assert.deepEqual(f.snapshot.session.context.items![0].selections.map((selection) => selection.product_id), ["guava", "ham", "drink", "sauce"]);
});

test("resuming an old selector refreshes its retired navigation buttons", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  savedLegacyChoice(f.snapshot, "cancel_edit", "Inicio");
  let [reply] = await processMessage(f.backend, input("CONTINUAR", true));
  assert.deepEqual(reply.choices?.map((choice) => choice.value), ["combo:combo"]);
  await choose(f.backend, f.snapshot, "combo:combo");
  savedLegacyChoice(f.snapshot);
  [reply] = await processMessage(f.backend, input("CONTINUAR", true));
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Queso"]);
  assert.deepEqual(f.snapshot.session.context.draft!.selections, []);
});

test("adding and editing offer contextual summaries and Cancelar preserves the original order", async () => {
  const f = fake();
  await build(f);
  const original = structuredClone(f.snapshot.session.context.items);
  let [reply] = await choose(f.backend, f.snapshot, "add");
  assert.match(reply.text, /Agrega otro combo/);
  assert.ok(reply.choices?.some((choice) => choice.title === "Cancelar"));
  await choose(f.backend, f.snapshot, "cancel_edit");
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "add");
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "cancel_edit");
  assert.equal(f.snapshot.session.state, "review");
  assert.equal(f.snapshot.session.context.draft, undefined);
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "edit");
  [reply] = await choose(f.backend, f.snapshot, "item:0");
  assert.match(reply.text, /1 × Combo Churru/);
  assert.match(reply.text, /Churro de queso/);
  assert.ok(reply.choices?.some((choice) => choice.value === "cancel_edit"));
  await choose(f.backend, f.snapshot, "customize");
  await choose(f.backend, f.snapshot, "confirm_customize");
  await choose(f.backend, f.snapshot, "product:cheese");
  assert.ok(f.snapshot.session.context.prompt?.choices?.every((choice) => choice.value !== "cancel_edit"));
  await processMessage(f.backend, input("CANCELAR"));
  assert.deepEqual(f.snapshot.session.context.items, original);
  assert.equal(f.snapshot.session.context.draft, undefined);
  assert.equal(f.snapshot.session.context.editingIndex, undefined);
  assert.equal(f.snapshot.orders.length, 0);
});

test("quantity editing counts every unit toward five total and offers a real Cancelar action", async () => {
  const f = fake();
  await build(f);
  const item = f.snapshot.session.context.items![0];
  f.snapshot.session.context.items = [
    { ...structuredClone(item), quantity: 2 },
    { ...structuredClone(item), quantity: 1 },
    { ...structuredClone(item), quantity: 1 },
  ];
  await processMessage(f.backend, input("RETOMAR"));
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:2");
  let [reply] = await choose(f.backend, f.snapshot, "quantity");
  assert.match(reply.text, /1–2/);
  assert.doesNotMatch(reply.text, /INICIO|50/);
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Cancelar"]);
  await processMessage(f.backend, input("3"));
  assert.equal(f.snapshot.session.context.items![2].quantity, 1);
  [reply] = await processMessage(f.backend, input("2"));
  assert.equal(f.snapshot.session.context.items![2].quantity, 2);
  assert.ok(reply.choices?.every((choice) => choice.value !== "add"));
  assert.match(reply.text, /máximo de 5 combos en este pedido/);
  assert.match(reply.text, /otro pedido por separado después, según disponibilidad/);
  assert.doesNotMatch(reply.text, /por línea|misma línea/);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "quantity");
  await processMessage(f.backend, input("6"));
  assert.equal(f.snapshot.session.context.items![0].quantity, 2);
  await choose(f.backend, f.snapshot, "cancel_edit");
  assert.equal(f.snapshot.session.state, "review");
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "quantity");
  await processMessage(f.backend, input("1"));
  assert.equal(f.snapshot.session.context.items![0].quantity, 1, "Typing 1 is quantity input, never Cancelar");
});

test("selection and removal confirmations show the combo and Cancelar before changing the bag", async () => {
  const f = fake();
  await build(f);
  const item = structuredClone(f.snapshot.session.context.items![0]);
  f.snapshot.session.context.items = [{ ...structuredClone(item), quantity: 2 }, item];
  const original = structuredClone(f.snapshot.session.context.items);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  let [reply] = await choose(f.backend, f.snapshot, "customize");
  assert.match(reply.text, /2 × Combo Churru/);
  assert.match(reply.text, /Conservaremos tu selección actual hasta que termines/);
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Empezar cambios", "Cancelar"]);
  assert.equal(f.snapshot.session.context.draft, undefined);
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "cancel_edit");
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "customize");
  [reply] = await choose(f.backend, f.snapshot, "confirm_customize");
  assert.match(reply.text, /Elige tu primer churro/);
  for (const product of ["cheese", "cheese", "drink", "sauce", "sauce"]) {
    assert.equal(f.snapshot.session.state, "selection");
    assert.ok(f.snapshot.session.context.prompt?.choices?.every((choice) => choice.value !== "cancel_edit"));
    assert.deepEqual(f.snapshot.session.context.items, original, "Existing selections stay intact until every step is complete");
    await choose(f.backend, f.snapshot, `product:${product}`);
  }
  assert.equal(f.snapshot.session.state, "review");
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  [reply] = await choose(f.backend, f.snapshot, "remove_item");
  assert.match(reply.text, /eliminar estos 2 combos/);
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Sí, eliminar", "Cancelar"]);
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "cancel_edit");
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  [reply] = await choose(f.backend, f.snapshot, "remove_item");
  const confirm = reply.choices!.find((choice) => choice.value === "confirm_remove_item")!;
  const command = input(confirm.id, true);
  await processMessage(f.backend, command);
  assert.deepEqual(f.snapshot.session.context.items, [item]);
  await processMessage(f.backend, command);
  await processMessage(f.backend, input(confirm.id, true));
  assert.deepEqual(f.snapshot.session.context.items, [item], "Replayed or stale confirmations never remove another combo");
  assert.equal(f.snapshot.orders.length, 0);
});

test("legacy oversized bags stay editable but cannot reach checkout through old payment buttons", async () => {
  const f = fake();
  await build(f);
  f.snapshot.session.context.items![0].quantity = 6;
  const [reply] = await processMessage(f.backend, input("RETOMAR"));
  assert.ok(reply.choices?.every((choice) => !["checkout", "add"].includes(choice.value)));
  f.snapshot.session.state = "method";
  await chooseLegacy(f.backend, f.snapshot, "method:cash", "Efectivo");
  assert.equal(f.snapshot.orders.length, 0);
  assert.equal(f.snapshot.session.state, "review");
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "quantity");
  const [fixed] = await processMessage(f.backend, input("5"));
  assert.equal(f.snapshot.session.context.items![0].quantity, 5);
  assert.ok(fixed.choices?.some((choice) => choice.value === "checkout"));
});

test("five individual combos hide impossible quantity changes and old quantity prompts explain the limit", async () => {
  const f = fake();
  await build(f);
  const item = f.snapshot.session.context.items![0];
  f.snapshot.session.context.items = Array.from({ length: 5 }, () => structuredClone(item));
  let [reply] = await processMessage(f.backend, input("RETOMAR"));
  assert.ok(reply.choices?.every((choice) => choice.value !== "add"));
  await choose(f.backend, f.snapshot, "edit");
  [reply] = await choose(f.backend, f.snapshot, "item:4");
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Cambiar selección", "Eliminar combo", "Cancelar"]);
  [reply] = await chooseLegacy(f.backend, f.snapshot, "quantity", "Cambiar cantidad");
  assert.equal(f.snapshot.session.state, "item");
  assert.match(reply.text, /máximo de 5 combos/);
  assert.ok(reply.choices?.every((choice) => choice.value !== "quantity"));
  // A numeric prompt issued before the fix must not trap the customer either.
  f.snapshot.session.state = "quantity";
  [reply] = await processMessage(f.backend, input("4"));
  assert.equal(f.snapshot.session.state, "item");
  assert.match(reply.text, /No cambiamos la cantidad/);
  assert.doesNotMatch(reply.text, /1–1|Escribe la cantidad/);
  assert.equal(f.snapshot.session.context.items!.reduce((sum, entry) => sum + entry.quantity, 0), 5);
  await choose(f.backend, f.snapshot, "remove_item");
  await choose(f.backend, f.snapshot, "confirm_remove_item");
  assert.equal(f.snapshot.session.context.items!.length, 4);
  assert.ok(f.snapshot.session.context.prompt?.choices?.some((choice) => choice.value === "add"));
  await choose(f.backend, f.snapshot, "edit");
  [reply] = await choose(f.backend, f.snapshot, "item:0");
  assert.ok(reply.choices?.some((choice) => choice.title === "Cambiar cantidad"));
  assert.equal(f.snapshot.orders.length, 0);
});

test("a grouped quantity can still be reduced at the cap and invalid increases explain the resulting total", async () => {
  const f = fake();
  await build(f);
  const item = f.snapshot.session.context.items![0];
  f.snapshot.session.context.items = [{ ...structuredClone(item), quantity: 4 }, structuredClone(item)];
  await processMessage(f.backend, input("RETOMAR"));
  await choose(f.backend, f.snapshot, "edit");
  let [reply] = await choose(f.backend, f.snapshot, "item:0");
  assert.ok(reply.choices?.some((choice) => choice.title === "Reducir cantidad"));
  await choose(f.backend, f.snapshot, "quantity");
  [reply] = await processMessage(f.backend, input("5"));
  assert.match(reply.text, /tendría 6 combos y el máximo es 5/);
  assert.equal(f.snapshot.session.context.items![0].quantity, 4);
  [reply] = await processMessage(f.backend, input("3"));
  assert.equal(f.snapshot.session.context.items![0].quantity, 3);
  assert.ok(reply.choices?.some((choice) => choice.value === "add"));
});

test("direct chat aggregates repeated flavors, quotes product prices and requires explicit cash acceptance", async () => {
  const f = fake();
  await build(f);
  assert.equal(f.snapshot.session.state, "review");
  assert.match(f.snapshot.session.context.prompt!.text, /\$18\.00/);
  assert.equal(f.calls.filter((c) => c.name === "bot_create_order").length, 0);
  const items = f.snapshot.session.context.items!;
  assert.equal(items[0].selections[0].quantity, 2);
  assert.equal(items[0].selections.length, 3);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  assert.equal(f.snapshot.orders[0].status, "awaiting_payment");
  const confirmation = input(f.snapshot.session.context.prompt!.choices!.find((choice) => choice.value === "cash_confirm")!.id, true);
  assert.deepEqual(await processMessage(f.backend, confirmation), []);
  assert.deepEqual(await processMessage(f.backend, confirmation), []);
  assert.equal(f.calls.filter((call) => call.name === "bot_confirm_cash").length, 1);
  assert.equal(f.snapshot.session.state, "order");
  assert.equal(f.snapshot.session.context.prompt, undefined);
  assert.equal(f.snapshot.orders[0].status, "confirmed");
  const creation = f.calls.find((c) => c.name === "bot_create_order")!;
  assert.equal(creation.args.p_quote_fingerprint, "fresh-price");
  assert.match(String(creation.args.p_tracking_token), /^[\w-]{43}$/);
});

test("Zelle declaration remains in review and keeps mandatory safety text", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  assert.deepEqual(f.snapshot.session.context.prompt?.choices?.map((choice) => choice.value), ["paid"]);
  assert.match(f.snapshot.session.context.prompt!.text, /únicamente después/);
  assert.match(f.snapshot.session.context.prompt!.text, /Mandatory warning/);
  await choose(f.backend, f.snapshot, "paid");
  const [review] = await processMessage(f.backend, input("Jane Doe"));
  assert.deepEqual(review.choices?.map((choice) => choice.value), ["correct"]);
  assert.equal(review.urlButton, undefined);
  const [payload] = messagePayloads("15550000999", review, "https://example.ts.net");
  assert.ok(!JSON.stringify(payload).includes("Consultar estado"));
  assert.equal(f.snapshot.orders[0].status, "payment_review");
  assert.match(
    f.snapshot.session.context.prompt!.text,
    /NO vuelvas a transferir/,
  );
  assert.equal(
    f.calls.some((c) => c.name === "admin_record_payment"),
    false,
  );
});

test("closed business blocks checkout without creating reservations", async () => {
  const f = fake();
  f.catalog.business.status = "closed";
  const replies = await processMessage(f.backend, input("PEDIDO"));
  assert.match(replies[0].text, /Cerrado/);
  assert.equal(f.snapshot.orders.length, 0);
  assert.equal(
    replies[0].choices?.some((c) => c.value === "new"),
    false,
  );
});

test("outdated interactive options do not select the next slot", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  const old = f.snapshot.session.context.prompt!.choices![0].id;
  await processMessage(f.backend, input(old, true));
  await processMessage(f.backend, input(old, true));
  assert.equal(f.snapshot.session.context.draft!.selections[0].quantity, 1);
});

test("processed provider replay does not mutate session or order", async () => {
  const f = fake();
  const message = input("INICIO");
  await processMessage(f.backend, message);
  const version = f.snapshot.session.version;
  assert.deepEqual(await processMessage(f.backend, message), []);
  assert.equal(f.snapshot.session.version, version);
});

test("CAS prevents concurrent turns from both running", async () => {
  const f = fake();
  const results = await Promise.allSettled([
    processMessage(f.backend, input("INICIO")),
    processMessage(f.backend, input("INICIO")),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(
    results.some(
      (r) => r.status === "rejected" && r.reason instanceof TurnBusy,
    ),
  );
});

test("a duplicate completed between receipt and snapshot is not processed again", async () => {
  const f = fake();
  const message = input("INICIO");
  let interleaved = false;
  const backend: Backend = {
    async rpc(name, args) {
      if (name === "bot_customer_context" && !interleaved) {
        interleaved = true;
        await processMessage(f.backend, message);
      }
      return f.backend.rpc(name, args);
    },
  };
  assert.deepEqual(await processMessage(backend, message), []);
  assert.equal(f.snapshot.session.version, 3);
});

test("provider IDs near the webhook limit produce bounded command keys", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  const action = f.snapshot.session.context.prompt!.choices!.find(
    (c) => c.value === "method:cash",
  )!;
  await processMessage(f.backend, {
    ...input(action.id, true),
    id: "w".repeat(240),
  });
  const command = f.calls.find((c) => c.name === "bot_create_order")!;
  assert.ok(String(command.args.p_key).length <= 200);
});

test("fixed groups are omitted from customer selections", async () => {
  const f = fake();
  f.catalog.combos[0].groups[2].selection_mode = "fixed";
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const product of ["cheese", "cheese", "drink"])
    await choose(f.backend, f.snapshot, `product:${product}`);
  assert.equal(f.snapshot.session.state, "review");
  assert.equal(
    f.snapshot.session.context.items![0].selections.some(
      (s) => s.group_id === "sauces",
    ),
    false,
  );
});

test("verified payer reuse is explicit and never verifies the new transfer", async () => {
  const f = fake();
  f.snapshot.customer.last_verified_payer = "Verified Test Payer";
  f.snapshot.customer.last_payment_method = "zelle";
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  await choose(f.backend, f.snapshot, "paid");
  assert.equal(f.snapshot.session.state, "payer_choice");
  assert.deepEqual(f.snapshot.session.context.prompt!.choices!.map((choice) => choice.title), ["Sí, misma cuenta", "Otra cuenta"]);
  assert.doesNotMatch(f.snapshot.session.context.prompt!.text, /Escribe solo/);
  assert.equal(
    f.calls.some((c) => c.name === "bot_declare_zelle"),
    false,
  );
  await choose(f.backend, f.snapshot, "same_payer");
  assert.equal(
    f.calls.find((c) => c.name === "bot_declare_zelle")!.args.p_payer_name,
    "Verified Test Payer",
  );
  assert.equal(f.snapshot.orders[0].status, "payment_review");
});

test("text prompts teach concise answers and retain verified-account choices", async () => {
  const f = fake();
  const [welcome] = await processMessage(f.backend, input("INICIO"));
  assert.match(welcome.text, /Usa los botones para avanzar\. Cuando te pidamos un dato, responde solo con ese dato\./);
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  const [payer] = await choose(f.backend, f.snapshot, "paid");
  assert.match(payer.text, /Escribe solo el nombre completo del titular, tal como aparece en Zelle/);
  assert.match(payer.text, /Ejemplo: Jefferson López/);
  assert.equal(payer.choices, undefined);
  f.snapshot.session.context.prompt!.text = "Old saved payer instructions";
  const [resumed] = await processMessage(f.backend, input("CONTINUAR"));
  assert.equal(resumed.text, payer.text);
  const [invalid] = await processMessage(f.backend, input("x"));
  assert.match(invalid.text, /Escribe solo[\s\S]*Ejemplo: Jefferson López/);
  await processMessage(f.backend, input("Jefferson López"));
  const [correction] = await choose(f.backend, f.snapshot, "correct");
  assert.match(correction.text, /Escribe solo el nombre completo correcto/);
  assert.match(correction.text, /Ejemplo: Jefferson López/);
  assert.match(correction.text, /No hagas otra transferencia/);

  const repeat = fake();
  repeat.snapshot.customer.last_verified_payer = "Verified Test Payer";
  repeat.snapshot.customer.last_payment_method = "zelle";
  await build(repeat);
  await choose(repeat.backend, repeat.snapshot, "checkout");
  await choose(repeat.backend, repeat.snapshot, "method:zelle");
  await choose(repeat.backend, repeat.snapshot, "paid");
  const [other] = await choose(repeat.backend, repeat.snapshot, "other_payer");
  assert.match(other.text, /Escribe solo el nombre completo del titular/);
  await processMessage(repeat.backend, input("Another Verified Payer"));
  assert.equal(repeat.calls.find((call) => call.name === "bot_declare_zelle")!.args.p_payer_name, "Another Verified Payer");
  assert.equal(repeat.snapshot.orders[0].status, "payment_review");
});

test("interrupted checkout reuses command key and random tracking token", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  const method = f.snapshot.session.context.prompt!.choices!.find(
    (c) => c.value === "method:cash",
  )!;
  const message = input(method.id, true);
  f.failAfterCreate();
  await assert.rejects(processMessage(f.backend, message));
  assert.equal(f.snapshot.orders.length, 1);
  await assert.rejects(processMessage(f.backend, message), TurnBusy);
  f.snapshot.session.context.pending!.until = 0;
  await processMessage(f.backend, message);
  const creations = f.calls.filter((c) => c.name === "bot_create_order");
  assert.equal(creations.length, 2);
  assert.deepEqual(creations[0].args, creations[1].args);
  assert.equal(f.snapshot.orders.length, 1);
});

test("obsolete human handoffs resume the bot without losing an unfinished bag", async () => {
  const f = fake();
  await build(f);
  const items = structuredClone(f.snapshot.session.context.items);
  f.snapshot.session.state = "human";
  Object.assign(f.snapshot.session.context, { human: true });
  f.snapshot.session.human_requested = true;
  const [reply] = await processMessage(f.backend, input("hola"));
  assert.equal(f.snapshot.session.human_requested, false);
  assert.equal(f.snapshot.session.state, "welcome");
  assert.deepEqual(f.snapshot.session.context.items, items);
  assert.ok(reply.choices?.some((c) => c.value === "bag"));
  assert.ok(reply.choices?.every((c) => c.value !== "help"));
});

test("provider timestamp outside the 24-hour window is not replaced with current time", async () => {
  const f = fake();
  f.snapshot.customer.last_inbound_at = new Date(
    Date.now() - 90_000_000,
  ).toISOString();
  const replies = await processMessage(f.backend, {
    ...input("INICIO"),
    timestamp: f.snapshot.customer.last_inbound_at,
  });
  assert.deepEqual(replies, []);
});

test("older messages cannot overwrite newer session state", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  const replies = await processMessage(f.backend, {
    ...input("INICIO"),
    timestamp: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.deepEqual(replies, []);
  assert.equal(f.snapshot.session.state, "combo");
});

test("webhook signature uses the unmodified request bytes", () => {
  const raw = Buffer.from('{"entry": []}');
  const secret = "test-secret";
  const signature = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
  assert.ok(validSignature(raw, signature, secret));
  assert.equal(
    validSignature(Buffer.from('{"entry":[]}'), signature, secret),
    false,
  );
  assert.equal(validSignature(raw, "sha256=bad", secret), false);
});

test("delivery reports expose status and numeric error codes, never customer data", () => {
  const body = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "123" },
              statuses: [
                {
                  id: "private-message-id",
                  recipient_id: "private-phone",
                  status: "failed",
                  errors: [
                    { code: 131047, message: "private-provider-detail" },
                  ],
                },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.deepEqual(deliveryReports(body, "123"), [
    { status: "failed", errorCodes: [131047] },
  ]);
  assert.deepEqual(deliveryReports(body, "different-phone"), []);
  assert.deepEqual(parseWebhook(body, "123"), []);
});
test("webhook parsing scopes phone ID, preserves provider IDs/timestamps and ignores statuses", () => {
  const body = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "123" },
              messages: [
                {
                  id: "wamid.123",
                  from: "15550000999",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "interactive",
                  interactive: { list_reply: { id: "option" } },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const [message] = parseWebhook(body, "123");
  assert.equal(message.id, "wamid.123");
  assert.equal(message.phone, "+15550000999");
  assert.equal(message.action, true);
  assert.deepEqual(parseWebhook(body, "different-number"), []);
});
test("native payloads respect list row/title and body limits without dropping options", () => {
  const reply: Reply = {
    text: "x".repeat(1400),
    choices: Array.from({ length: 23 }, (_, i) => ({
      id: String(i),
      value: String(i),
      title: "Long product name ".repeat(4),
    })),
  };
  const payloads = messagePayloads("+15550000999", reply);
  assert.equal(payloads.length, 4);
  assert.deepEqual(payloads[0].text, { body: reply.text, preview_url: false });
  const interactive = payloads.filter((p) => p.type === "interactive") as {
    interactive: {
      body: { text: string };
      action: { sections: { rows: { title: string }[] }[] };
    };
  }[];
  assert.equal(
    interactive.reduce(
      (n, p) => n + p.interactive.action.sections[0].rows.length,
      0,
    ),
    23,
  );
  for (const p of interactive) {
    assert.ok(p.interactive.body.text.length <= 1024);
    assert.ok(
      p.interactive.action.sections[0].rows.every((r) => r.title.length <= 24),
    );
  }
});

test("HTTP verification rejects bad tokens, signatures and oversized bodies before DB access", async () => {
  const env = {
    verify: process.env.WHATSAPP_VERIFY_TOKEN,
    secret: process.env.WHATSAPP_APP_SECRET,
    phone: process.env.WHATSAPP_PHONE_NUMBER_ID,
  };
  try {
    process.env.WHATSAPP_VERIFY_TOKEN = "verify";
    process.env.WHATSAPP_APP_SECRET = "secret";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
    assert.equal(
      GET(
        new Request(
          "http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42",
        ),
      ).status,
      200,
    );
    assert.equal(
      GET(
        new Request(
          "http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong",
        ),
      ).status,
      403,
    );
    assert.equal(
      (
        await POST(
          new Request("http://localhost", { method: "POST", body: "{}" }),
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await POST(
          new Request("http://localhost", {
            method: "POST",
            body: "x".repeat(1_048_577),
          }),
        )
      ).status,
      413,
    );
    const body = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: { metadata: { phone_number_id: "123" }, statuses: [] },
            },
          ],
        },
      ],
    });
    const sig = `sha256=${createHmac("sha256", "secret").update(body).digest("hex")}`;
    assert.equal(
      (
        await POST(
          new Request("http://localhost", {
            method: "POST",
            body,
            headers: { "x-hub-signature-256": sig },
          }),
        )
      ).status,
      200,
    );
  } finally {
    for (const [key, value] of Object.entries({
      WHATSAPP_VERIFY_TOKEN: env.verify,
      WHATSAPP_APP_SECRET: env.secret,
      WHATSAPP_PHONE_NUMBER_ID: env.phone,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("cloud sender never retries ambiguous timeouts and rechecks deadline", async () => {
  const originalFetch = globalThis.fetch;
  const previous = [
    process.env.WHATSAPP_ACCESS_TOKEN,
    process.env.WHATSAPP_PHONE_NUMBER_ID,
    process.env.WHATSAPP_API_VERSION,
  ];
  try {
    process.env.WHATSAPP_ACCESS_TOKEN = "test";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
    process.env.WHATSAPP_API_VERSION = "v27.0";
    const send = createCloudSender();
    let count = 0;
    globalThis.fetch = async () => {
      count++;
      throw new Error("timeout");
    };
    await assert.rejects(
      send("+15550000999", { text: "test" }, Date.now() - 1),
      (e: unknown) => e instanceof DeliveryError && !e.retrySafe,
    );
    assert.equal(count, 0);
    await assert.rejects(
      send("+15550000999", { text: "test" }, Date.now() + 10000),
      (e: unknown) => e instanceof DeliveryError && !e.retrySafe,
    );
    assert.equal(count, 1);
    globalThis.fetch = async () => new Response("{}", { status: 429 });
    await assert.rejects(
      send("+15550000999", { text: "test" }, Date.now() + 10000),
      (e: unknown) => e instanceof DeliveryError && e.retrySafe,
    );
  } finally {
    globalThis.fetch = originalFetch;
    [
      "WHATSAPP_ACCESS_TOKEN",
      "WHATSAPP_PHONE_NUMBER_ID",
      "WHATSAPP_API_VERSION",
    ].forEach((key, i) => {
      if (previous[i] === undefined) delete process.env[key];
      else process.env[key] = previous[i];
    });
  }
});

test("cloud sender uses one POST for combined media and preserves partial-send guards for lists", async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const keys = [
    "WHATSAPP_ACCESS_TOKEN",
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_API_VERSION",
    "NEXT_PUBLIC_APP_URL",
  ] as const;
  const previous = keys.map((key) => process.env[key]);
  try {
    process.env.WHATSAPP_ACCESS_TOKEN = "test";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
    process.env.WHATSAPP_API_VERSION = "v27.0";
    process.env.NEXT_PUBLIC_APP_URL = "https://example.ts.net";
    const send = createCloudSender();
    const reply: Reply = { text: "Menu", image: posters.menu };
    const payloads: Record<string, unknown>[] = [];
    globalThis.fetch = async (_, options) => {
      payloads.push(JSON.parse(String(options?.body)));
      return Response.json({
        messages: [{ id: `provider-${payloads.length}` }],
      });
    };
    assert.equal(
      await send("+15550000999", reply, Date.now() + 10000),
      "provider-1",
    );
    assert.deepEqual(
      payloads.map((p) => p.type),
      ["image"],
    );
    assert.deepEqual(payloads[0].image, {
      link: "https://example.ts.net/poster-menu.png",
      caption: reply.text,
    });

    const choices = Array.from({ length: 4 }, (_, i) => ({
      id: `choice:${i}`,
      value: String(i),
      title: `Choice ${i}`,
    }));
    const combined: Reply = { ...reply, choices: choices.slice(0, 3) };
    payloads.length = 0;
    assert.equal(
      await send("+15550000999", combined, Date.now() + 10000),
      "provider-1",
    );
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].type, "interactive");
    assert.deepEqual((payloads[0].interactive as { header: unknown }).header, {
      type: "image",
      image: { link: "https://example.ts.net/poster-menu.png" },
    });

    let count = 0;
    globalThis.fetch = async () => {
      count++;
      return new Response("{}", { status: 429 });
    };
    await assert.rejects(
      send("+15550000999", combined, Date.now() + 10000),
      (error: unknown) => error instanceof DeliveryError && error.retrySafe,
    );
    assert.equal(count, 1);

    payloads.length = 0;
    globalThis.fetch = async (_, options) => {
      payloads.push(JSON.parse(String(options?.body)));
      return Response.json({
        messages: [{ id: `provider-${payloads.length}` }],
      });
    };
    assert.equal(
      await send("+15550000999", { ...reply, choices }, Date.now() + 10000),
      "provider-1",
    );
    assert.equal(payloads.length, 1);
    assert.equal((payloads[0].interactive as { type: string }).type, "list");
    const splitReply: Reply = {
      ...reply,
      choices: Array.from({ length: 11 }, (_, i) => ({
        id: `page:${i}`,
        value: String(i),
        title: `Choice ${i}`,
      })),
    };
    count = 0;
    globalThis.fetch = async () => {
      count++;
      return count === 1
        ? Response.json({ messages: [{ id: "first-page-accepted" }] })
        : new Response("{}", { status: 429 });
    };
    await assert.rejects(
      send("+15550000999", splitReply, Date.now() + 10000),
      (error: unknown) => error instanceof DeliveryError && !error.retrySafe,
    );
    assert.equal(count, 2);

    // An accepted rating poster followed by a rejected selector must not replay.
    count = 0;
    await assert.rejects(
      send(
        "+15550000999",
        feedbackPrompt("owned-order", 24, "experience"),
        Date.now() + 10000,
      ),
      (error: unknown) => error instanceof DeliveryError && !error.retrySafe,
    );
    assert.equal(count, 2);

    let clock = originalNow();
    const deadline = clock + 10000;
    Date.now = () => clock;
    count = 0;
    globalThis.fetch = async () => {
      count++;
      clock = deadline + 1;
      return Response.json({ messages: [{ id: "first-page-accepted" }] });
    };
    await assert.rejects(
      send("+15550000999", splitReply, deadline),
      (error: unknown) => error instanceof DeliveryError && !error.retrySafe,
    );
    assert.equal(count, 1);
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});

test("pre-kitchen notifications render totals and safety without exposing tracking", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  const finishes: Record<string, unknown>[] = [];
  const sent: Reply[] = [];
  const backend: Backend = {
    async rpc(name, args) {
      if (name === "worker_claim_notifications")
        return json([
          {
            notification_id: "n",
            lease_token: "lease",
            order_id: "order",
            order_number: 1,
            phone: "+15550000999",
            event_type: "received",
            message: "fallback",
            template: "Pedido {order_number}. Total {total}.",
            messaging_deadline: future(),
            tracking_token: f.snapshot.orders[0].tracking_token,
          },
        ]);
      if (name === "worker_finish_notification") {
        finishes.push(args as Record<string, unknown>);
        return {};
      }
      return f.backend.rpc(name, args);
    },
  };
  await deliverNotifications(
    backend,
    async (_, reply) => {
      sent.push(reply);
      return "provider-id";
    },
    "http://localhost:3000",
  );
  assert.match(sent[0].text, /\$18\.00/);
  assert.doesNotMatch(sent[0].text, /\/track\//);
  assert.equal(sent[0].urlButton, undefined);
  assert.match(sent[0].text, /únicamente después/);
  assert.equal(finishes[0].p_provider_message_id, "provider-id");
});

test("new customers receive three useful buttons without history or human-help advertising", async () => {
  const f = fake();
  const [reply] = await processMessage(f.backend, input("hola"));
  assert.deepEqual(
    reply.choices?.map((c) => c.value),
    ["new", "menu", "more"],
  );
  assert.match(reply.text, /🟢 \*Estamos abiertos\*/);
  assert.doesNotMatch(reply.text, /AYUDA|humana|Mis pedidos|Repetir/);
  assert.equal(reply.urlButton, undefined);
});

test("returning customers can repeat the last delivered order without a history browser", async () => {
  const f = fake();
  await build(f);
  f.snapshot.last_order_items = structuredClone(
    f.snapshot.session.context.items!,
  );
  await processMessage(f.backend, input("INICIO"));
  assert.deepEqual(
    f.snapshot.session.context.prompt?.choices?.map((c) => c.value),
    ["bag", "repeat", "more"],
  );
  await choose(f.backend, f.snapshot, "more");
  assert.ok(
    f.snapshot.session.context.prompt?.choices?.some(
      (c) => c.value === "repeat",
    ),
  );
});

test("new order and repeat requests cannot silently destroy an unfinished bag", async () => {
  const f = fake();
  await build(f);
  const items = structuredClone(f.snapshot.session.context.items);
  await processMessage(f.backend, input("PEDIDO"));
  assert.equal(f.snapshot.session.state, "replace_bag");
  assert.deepEqual(f.snapshot.session.context.items, items);
  await choose(f.backend, f.snapshot, "bag");
  assert.deepEqual(f.snapshot.session.context.items, items);
  f.snapshot.last_order_items = structuredClone(items!);
  await processMessage(f.backend, input("REPETIR"));
  assert.equal(f.snapshot.session.state, "replace_bag");
  await choose(f.backend, f.snapshot, "replace_repeat");
  assert.equal(f.snapshot.session.state, "review");
  assert.equal(f.snapshot.orders.length, 0);
});

test("a web bag opens review directly, replacing only the unfinished chat draft", async () => {
  for (const state of ["selection", "review", "method", "quantity"]) {
    const f = fake();
    await build(f);
    const imported = structuredClone(f.snapshot.session.context.items!);
    imported[0].quantity = 2;
    f.snapshot.session.state = state;
    f.snapshot.session.context.draft = structuredClone(imported[0]);
    f.snapshot.session.context.editingIndex = 0;
    f.snapshot.session.context.itemIndex = 0;
    f.snapshot.session.context.orderId = "old-order";
    f.snapshot.session.context.declarationId = "old-declaration";
    const original = f.backend.rpc.bind(f.backend);
    f.backend.rpc = async (name, args) => name === "bot_claim_cart"
      ? json({ items: imported, needs_revision: false })
      : original(name, args);
    const token = "w".repeat(43);
    const [reply] = await processMessage(f.backend, input(webCartMessage(token)));
    assert.match(reply.text, /^\*Revisa tu pedido\*/);
    assert.doesNotMatch(reply.text, /conservarlo|reemplazar|sin terminar/);
    assert.equal(f.snapshot.session.state, "review");
    assert.deepEqual(f.snapshot.session.context.items, imported);
    assert.equal(f.snapshot.session.context.webCartToken, token);
    assert.equal(f.snapshot.session.context.source, "web");
    for (const key of ["draft", "editingIndex", "itemIndex", "orderId", "declarationId"])
      assert.equal(f.snapshot.session.context[key as keyof typeof f.snapshot.session.context], undefined);
    assert.equal(f.snapshot.orders.length, 0);
    await choose(f.backend, f.snapshot, "checkout");
    assert.equal(f.snapshot.session.state, "method");
    assert.ok(!f.calls.some((c) => ["bot_create_order", "bot_checkout_cart"].includes(c.name)));
  }
});

test("an unavailable web reference preserves the existing unfinished bag", async () => {
  const f = fake();
  await build(f);
  const items = structuredClone(f.snapshot.session.context.items);
  const original = f.backend.rpc.bind(f.backend);
  f.backend.rpc = async (name, args) => {
    if (name === "bot_claim_cart") throw new RpcError("P0001", "Cart expired");
    return original(name, args);
  };
  const [reply] = await processMessage(f.backend, input(webCartMessage("w".repeat(43))));
  assert.match(reply.text, /referencia venció/);
  assert.deepEqual(f.snapshot.session.context.items, items);
  assert.equal(f.snapshot.orders.length, 0);
});

test("web entry overrides a pending vehicle prompt without reporting arrival or changing the existing order", async () => {
  const f = fake();
  await build(f);
  const imported = structuredClone(f.snapshot.session.context.items!);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  await choose(f.backend, f.snapshot, "cash_confirm");
  f.snapshot.orders[0].kitchen_status = "ready";
  await processMessage(f.backend, input("arrive:order", true));
  assert.ok(f.snapshot.session.context.prompt?.vehicleForm);
  const order = structuredClone(f.snapshot.orders[0]);
  const original = f.backend.rpc.bind(f.backend);
  f.backend.rpc = async (name, args) => name === "bot_claim_cart"
    ? json({ items: imported, needs_revision: false })
    : original(name, args);
  const [reply] = await processMessage(f.backend, input(webCartMessage("v".repeat(43))));
  assert.match(reply.text, /^\*Revisa tu pedido\*/);
  assert.equal(reply.vehicleForm, undefined);
  assert.deepEqual(f.snapshot.orders[0], order);
  assert.ok(!f.calls.some((c) => c.name === "bot_arrive"));
});

test("a changed web bag cannot reuse a stale quote or offer payment before revision", async () => {
  const f = fake();
  await build(f);
  const imported = structuredClone(f.snapshot.session.context.items!);
  const original = f.backend.rpc.bind(f.backend);
  f.backend.rpc = async (name, args) => name === "bot_claim_cart"
    ? json({ items: imported, needs_revision: true })
    : original(name, args);
  const [reply] = await processMessage(f.backend, input(webCartMessage("r".repeat(43))));
  assert.match(reply.text, /Una opción de tu pedido cambió/);
  assert.deepEqual(reply.choices?.map((c) => c.value), ["edit"]);
  assert.equal(f.snapshot.session.context.quote, undefined);
  assert.deepEqual(f.snapshot.session.context.items, imported);
  assert.equal(f.snapshot.orders.length, 0);
});

test("closed, paused, sold-out and temporarily reserved have distinct honest welcomes", async () => {
  for (const [status, expected] of [
    ["closed", "Cerrado"],
    ["paused", "Pedidos pausados"],
    ["sold_out", "Agotado"],
    ["temporarily_unavailable", "Disponibilidad temporalmente reservada"],
  ]) {
    const f = fake();
    f.catalog.business.status = status;
    const [reply] = await processMessage(f.backend, input("hola"));
    assert.ok(reply.text.includes(expected));
    assert.equal(
      reply.choices?.some((c) => c.value === "new"),
      false,
    );
    assert.ok((reply.choices?.length ?? 0) <= 3);
  }
});

test("information omits human contact and can return to the pending payment", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  await processMessage(f.backend, input("INFO"));
  assert.ok(
    f.snapshot.session.context.prompt?.choices?.every(
      (c) => c.value !== "help",
    ),
  );
  assert.doesNotMatch(f.snapshot.session.context.prompt!.text, /cash|zelle/);
  await choose(f.backend, f.snapshot, "current");
  assert.equal(f.snapshot.session.state, "payment");
  assert.ok(
    f.snapshot.session.context.prompt?.choices?.some((c) => c.value === "paid"),
  );
});

test("editing quantities or selections updates the existing item instead of duplicating it", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "quantity");
  await processMessage(f.backend, input("2.5"));
  assert.equal(f.snapshot.session.state, "quantity");
  await processMessage(f.backend, input("2"));
  assert.equal(f.snapshot.session.context.items![0].quantity, 2);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "customize");
  await choose(f.backend, f.snapshot, "confirm_customize");
  for (const product of ["cheese", "cheese", "drink", "sauce", "sauce"])
    await choose(f.backend, f.snapshot, `product:${product}`);
  assert.equal(f.snapshot.session.context.items!.length, 1);
  assert.equal(f.snapshot.session.context.items![0].quantity, 2);
  assert.equal(f.snapshot.orders.length, 0);
});

test("a legacy cancel-edit button preserves the previous selection and deleting removes only that item", async () => {
  const f = fake();
  await build(f);
  const items = structuredClone(f.snapshot.session.context.items);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "customize");
  await choose(f.backend, f.snapshot, "confirm_customize");
  await chooseLegacy(f.backend, f.snapshot);
  assert.equal(f.snapshot.session.state, "combo");
  await chooseLegacy(f.backend, f.snapshot, "cancel_edit", "Volver al resumen");
  assert.deepEqual(f.snapshot.session.context.items, items);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "remove_item");
  await choose(f.backend, f.snapshot, "confirm_remove_item");
  assert.equal(f.snapshot.session.context.items!.length, 0);
});

test("short button messages disclose drink prices in the body, not the buttons", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "product:cheese");
  const prompt = f.snapshot.session.context.prompt!;
  assert.equal(
    prompt.choices!.find((c) => c.value === "product:drink")?.title,
    "Maltín Polar",
  );
  assert.match(prompt.text, /Maltín Polar — \$8\.00/);
  const payload = messagePayloads(
    "+15550000999",
    prompt,
    "https://example.ts.net",
  ).find((p) => p.type === "interactive") as {
    interactive: { action: { buttons: { reply: { title: string } }[] } };
  };
  assert.equal(
    payload.interactive.action.buttons[0].reply.title,
    "Maltín Polar",
  );
});

test("legacy payment changes retain the same order and Zelle identifiers are never altered", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  f.snapshot.orders[0].payment_instructions.identifier =
    "payments_churru@example.test";
  await processMessage(f.backend, input("PEDIDOS"));
  assert.ok(
    f.snapshot.session.context.prompt!.text.includes(
      "payments_churru@example.test",
    ),
  );
  await chooseLegacy(f.backend, f.snapshot, "change", "Cambiar método");
  await choose(f.backend, f.snapshot, "change:cash");
  assert.equal(f.snapshot.orders.length, 1);
  assert.equal(f.snapshot.orders[0].payment_method, "cash");
  assert.ok(
    f.snapshot.session.context.prompt?.choices?.some(
      (c) => c.value === "cash_confirm",
    ),
  );
});

test("one active order opens directly; completed orders are not offered for browsing", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  await processMessage(f.backend, input("PEDIDOS"));
  assert.equal(f.snapshot.session.state, "payment");
  f.snapshot.orders[0].status = "completed";
  await processMessage(f.backend, input("PEDIDOS"));
  assert.equal(f.snapshot.session.state, "orders");
  assert.ok(
    f.snapshot.session.context.prompt?.choices?.every(
      (c) => !c.value.startsWith("order:"),
    ),
  );
  assert.doesNotMatch(
    f.snapshot.session.context.prompt!.text,
    /Pedido #00001|anteriores|recientes/,
  );
});

test("arrival is offered only at ready and duplicate arrival actions never ask for the vehicle again", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  await choose(f.backend, f.snapshot, "cash_confirm");
  await processMessage(f.backend, input("arrive:order", true));
  assert.notEqual(f.snapshot.session.state, "vehicle");
  assert.equal(
    f.snapshot.session.context.prompt?.choices?.some(
      (c) => c.value === "arrive",
    ) ?? false,
    false,
  );
  f.snapshot.orders[0].kitchen_status = "ready";
  await processMessage(f.backend, input("arrive:order", true));
  assert.equal(f.snapshot.session.state, "vehicle");
  await processMessage(f.backend, input("Toyota Corolla blanco"));
  assert.equal(f.calls.filter((c) => c.name === "bot_arrive").length, 0);
  const form = vehicleInput(f.snapshot, { color: "white", brand: "toyota", model: "Corolla" });
  const [arrival] = await processMessage(f.backend, form);
  assert.equal(arrival.text, defaults.customer_arrived);
  assert.match(arrival.text, /Espera dentro de tu carro/);
  assert.match(arrival.text, /Si no encontraste estacionamiento y estás esperando afuera[\s\S]*lugar permitido[\s\S]*sin bloquear el paso[\s\S]*luces intermitentes/);
  assert.match(arrival.text, /No hace falta que te bajes/i);
  assert.doesNotMatch(arrival.text, /para (?:ubic|identific)/i);
  assert.equal(arrival.choices, undefined);
  assert.equal(arrival.urlButton, undefined);
  assert.deepEqual(
    messagePayloads("15550000999", arrival).map((payload) => payload.type),
    ["text"],
  );
  assert.equal(f.snapshot.orders[0].vehicle_description, "Toyota Corolla Blanco");
  assert.deepEqual(await processMessage(f.backend, form), []);
  await processMessage(f.backend, input("arrive:order", true));
  assert.notEqual(f.snapshot.session.state, "vehicle");
  assert.equal(f.snapshot.session.context.prompt!.text, defaults.customer_arrived);
  assert.equal(f.snapshot.session.context.prompt!.choices, undefined);
  assert.equal(f.snapshot.session.context.prompt!.urlButton, undefined);
  assert.equal(f.calls.filter((c) => c.name === "bot_arrive").length, 1);
});

test("vehicle form messages use a published native Flow and only request the fields being corrected", () => {
  for (const mode of ["arrival", "vehicle_color", "vehicle_model", "vehicle_details"] as const) {
    const reply = vehicleFlowPrompt(mode, 24);
    const payloads = messagePayloads("+15550000999", reply);
    assert.equal(payloads.length, 1);
    const interactive = payloads[0].interactive as {
      type: string; action: { name: string; parameters: Record<string, unknown> };
    };
    assert.equal(interactive.type, "flow");
    assert.equal(interactive.action.name, "flow");
    assert.equal(interactive.action.parameters.flow_id, "123456");
    assert.equal(interactive.action.parameters.mode, "published");
    assert.equal(interactive.action.parameters.flow_token, reply.vehicleForm!.token);
    assert.deepEqual(interactive.action.parameters.flow_action_payload, {
      screen: "VEHICLE", data: {
        need_color: mode !== "vehicle_model", need_identity: mode !== "vehicle_color",
        submit_label: mode === "arrival" ? "Registrar llegada" : "Guardar cambios",
      },
    });
  }
  assert.equal(vehicleFlowDefinition.screens.length, 1);
  const definition = JSON.stringify(vehicleFlowDefinition);
  assert.doesNotMatch(definition, /data_exchange|endpoint_uri|payer|titular/);
  assert.match(definition, /Otra marca/);
  assert.match(definition, /Otro color/);
});

test("vehicle submissions validate dropdown values and bounded other/model fields on the server", () => {
  const data = { flow_token: "a".repeat(32), color: "white", brand: "toyota", model: "Corolla" };
  assert.equal(vehicleDescription("arrival", data), "Toyota Corolla Blanco");
  assert.equal(vehicleDescription("vehicle_color", { ...data, brand: "", model: "" }), "Blanco");
  assert.equal(vehicleDescription("vehicle_model", { ...data, color: "" }), "Toyota Corolla");
  assert.equal(vehicleDescription("arrival", { ...data, color: "other", other_color: "Azul claro", brand: "other", other_brand: "Lucid", model: "Air" }), "Lucid Air Azul claro");
  for (const invalid of [
    { ...data, brand: "unknown" }, { ...data, color: "unknown" },
    { ...data, model: " " }, { ...data, model: "x".repeat(41) },
    { ...data, model: "*hidden*" }, { ...data, color: "other" },
    { ...data, brand: "other", other_brand: "x".repeat(31) },
  ]) assert.equal(vehicleDescription("arrival", invalid), null);
});

test("webhook parsing preserves structured vehicle submissions without turning malformed forms into chat input", () => {
  const data = { flow_token: "a".repeat(32), color: "blue", brand: "toyota", model: "Corolla", order_id: "untrusted" };
  const body = (response: string) => ({
    object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "123" }, messages: [{
        id: "form-message", from: "15550000999", timestamp: String(Math.floor(Date.now() / 1000)),
        type: "interactive", interactive: { nfm_reply: { response_json: response } },
      }],
    } }] }],
  });
  const [message] = parseWebhook(body(JSON.stringify(data)), "123");
  assert.equal(message.action, true);
  assert.equal(message.text, "");
  assert.deepEqual(message.vehicleForm, { flow_token: data.flow_token, color: "blue", brand: "toyota", model: "Corolla" });
  assert.deepEqual(parseWebhook(body(JSON.stringify(data)), "other-phone"), []);
  for (const invalid of ["{", "null", JSON.stringify({ ...data, flow_token: "wrong" }), JSON.stringify({ ...data, model: "x".repeat(101) })]) {
    const [message] = parseWebhook(body(invalid), "123");
    assert.equal(message.vehicleForm, undefined);
    assert.equal(message.text, "");
    assert.equal(message.action, true);
  }
});

test("stale and invalid vehicle forms cannot record arrival and structured input survives receipt persistence", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  await choose(f.backend, f.snapshot, "cash_confirm");
  f.snapshot.orders[0].kitchen_status = "ready";
  await processMessage(f.backend, input("arrive:order", true));
  const stale = vehicleInput(f.snapshot, { color: "blue", brand: "toyota", model: "Corolla" });
  await processMessage(f.backend, input("arrive:order", true));
  await processMessage(f.backend, stale);
  await processMessage(f.backend, vehicleInput(f.snapshot, { color: "other", brand: "toyota", model: "Corolla" }));
  assert.equal(f.calls.filter((c) => c.name === "bot_arrive").length, 0);
  const valid = vehicleInput(f.snapshot, { color: "blue", brand: "toyota", model: "Corolla" });
  await processMessage(f.backend, valid);
  const receipt = f.calls.find((c) => c.name === "bot_receive_message" && c.args.p_provider_id === valid.id)!;
  assert.deepEqual((receipt.args.p_payload as Record<string, unknown>).vehicleForm, valid.vehicleForm);
  await processMessage(f.backend, { ...valid, id: randomUUID() });
  assert.equal(f.calls.filter((c) => c.name === "bot_arrive").length, 1);
});

test("unconfigured vehicle forms preserve text collection instead of blocking customers", async () => {
  const previous = process.env.WHATSAPP_VEHICLE_FLOW_ID;
  delete process.env.WHATSAPP_VEHICLE_FLOW_ID;
  try {
    const f = fake();
    await build(f);
    await choose(f.backend, f.snapshot, "checkout");
    await choose(f.backend, f.snapshot, "method:cash");
    await choose(f.backend, f.snapshot, "cash_confirm");
    f.snapshot.orders[0].kitchen_status = "ready";
    const [prompt] = await processMessage(f.backend, input("arrive:order", true));
    assert.equal(prompt.vehicleForm, undefined);
    assert.match(prompt.text, /Escribe solo la marca, el modelo y el color/);
    await processMessage(f.backend, input("Toyota Corolla blanco"));
    assert.equal(f.calls.filter((c) => c.name === "bot_arrive").length, 1);
  } finally {
    if (previous === undefined) delete process.env.WHATSAPP_VEHICLE_FLOW_ID;
    else process.env.WHATSAPP_VEHICLE_FLOW_ID = previous;
  }
});

test("disabling forms converts saved arrival and correction prompts to text without losing the answer", async () => {
  const previous = process.env.WHATSAPP_VEHICLE_FLOW_ID;
  delete process.env.WHATSAPP_VEHICLE_FLOW_ID;
  try {
    for (const mode of ["arrival", "vehicle_color", "vehicle_model", "vehicle_details"] as const) {
      const f = fake();
      await build(f);
      await choose(f.backend, f.snapshot, "checkout");
      await choose(f.backend, f.snapshot, "method:cash");
      await choose(f.backend, f.snapshot, "cash_confirm");
      f.snapshot.orders[0].kitchen_status = "ready";
      f.snapshot.session.context.prompt = vehicleFlowPrompt(mode, 1);
      f.snapshot.session.state = mode === "arrival" ? "vehicle" : "issue_response";
      f.snapshot.session.context.orderId = "order";
      if (mode !== "arrival") {
        f.snapshot.session.context.issueId = "vehicle-correction";
        f.snapshot.orders[0].issues = [{
          id: "vehicle-correction", kind: mode, public_message: "Correct vehicle", details: {},
          responded_at: null, resolved_at: null,
        }];
      }
      const [resumed] = await processMessage(f.backend, input("CONTINUAR"));
      assert.equal(resumed.vehicleForm, undefined);
      assert.doesNotMatch(resumed.text, /formulario/);
      assert.equal(f.snapshot.session.context.prompt!.vehicleForm, undefined);
      // Also exercise a session that receives text before CONTINUAR.
      f.snapshot.session.context.prompt = vehicleFlowPrompt(mode, 1);
      await processMessage(f.backend, input("Toyota Corolla blanco"));
      const rpc = mode === "arrival" ? "bot_arrive" : "bot_respond_issue";
      assert.equal(f.calls.filter((call) => call.name === rpc).length, 1);
    }
  } finally {
    if (previous === undefined) delete process.env.WHATSAPP_VEHICLE_FLOW_ID;
    else process.env.WHATSAPP_VEHICLE_FLOW_ID = previous;
  }
});

test("expired Zelle payments can be declared for review without requesting another transfer", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  f.snapshot.orders[0].status = "expired";
  await processMessage(f.backend, input("PEDIDOS"));
  assert.match(f.snapshot.session.context.prompt!.text, /No transfieras/);
  await choose(f.backend, f.snapshot, "paid");
  await processMessage(f.backend, input("Titular de prueba"));
  assert.equal(f.snapshot.orders[0].status, "payment_review");
  assert.equal(f.calls.filter((c) => c.name === "bot_declare_zelle").length, 1);
});

test("native list rows do not echo their title in their description", () => {
  const payload = messagePayloads("+15550000999", {
    text: "Elige",
    choices: ["Ver menú", "Información", "Mis pedidos", "Repetir"].map(
      (title) => ({ id: title, value: title, title }),
    ),
  })[0] as {
    interactive: {
      action: {
        sections: { rows: { title: string; description?: string }[] }[];
      };
    };
  };
  assert.ok(
    payload.interactive.action.sections[0].rows.every(
      (row) => row.description === undefined,
    ),
  );
});

test("URL actions use a real native CTA and arrival gets a separate nonduplicated prompt", () => {
  const reply: Reply = {
    text: "🛍️ Tu pedido está listo",
    urlButton: {
      title: "Ver mi pedido",
      url: trackingUrl("x".repeat(43), "https://example.ts.net"),
    },
    choices: [{ id: "arrive:order", value: "arrive", title: "Ya llegué" }],
  };
  const payloads = messagePayloads("+15550000999", reply) as {
    interactive: {
      type: string;
      body: { text: string };
      action: { parameters: { display_text: string; url: string } };
    };
  }[];
  assert.equal(payloads.length, 2);
  assert.equal(payloads[0].interactive.type, "cta_url");
  assert.equal(
    payloads[0].interactive.action.parameters.display_text,
    "Ver mi pedido",
  );
  assert.ok(
    payloads[0].interactive.action.parameters.url.startsWith(
      "https://example.ts.net/track/",
    ),
  );
  assert.notEqual(
    payloads[0].interactive.body.text,
    payloads[1].interactive.body.text,
  );
  assert.equal(payloads[1].interactive.type, "button");
});

test("notifications expose tracking only after acceptance and arrival only while ready", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  let event = "received";
  const backend: Backend = {
    async rpc(name, args) {
      if (name === "worker_claim_notifications")
        return json([
          {
            notification_id: "n",
            lease_token: "l",
            order_id: "order",
            order_number: 1,
            phone: "+15550000999",
            event_type: event,
            template: null,
            messaging_deadline: future(),
          },
        ]);
      if (name === "worker_finish_notification") return {};
      return f.backend.rpc(name, args);
    },
  };
  const sent: Reply[] = [];
  const notify = () =>
    deliverNotifications(
      backend,
      async (_, reply) => {
        sent.push(reply);
        return "provider";
      },
      "https://example.ts.net",
    );
  await notify();
  assert.equal(sent.at(-1)?.urlButton, undefined);
  f.snapshot.orders[0].status = "confirmed";
  f.snapshot.orders[0].kitchen_status = "queued";
  event = "confirmed";
  await notify();
  assert.equal(sent.at(-1)?.urlButton?.title, "Ver mi pedido");
  assert.equal(sent.at(-1)?.choices, undefined);
  assert.doesNotMatch(sent.at(-1)!.text, /https?:|\/track\//);
  event = "payment_declared";
  await notify();
  assert.equal(sent.at(-1)?.urlButton, undefined);
  for (const stage of ["preparing", "packing"]) {
    event = stage;
    f.snapshot.orders[0].kitchen_status = stage;
    await notify();
    const reply = sent.at(-1)!;
    assert.equal(reply.urlButton, undefined, `${stage} has no tracking button`);
    assert.equal(reply.choices, undefined);
    assert.doesNotMatch(reply.text, /https?:|\/track\//);
    const payloads = messagePayloads("15550000999", reply, "https://example.ts.net");
    assert.deepEqual(payloads.map((payload) => payload.type), ["text"]);
  }
  event = "ready";
  f.snapshot.orders[0].kitchen_status = "ready";
  await notify();
  assert.equal(sent.at(-1)?.image, posters.pickup);
  assert.equal(sent.at(-1)?.urlButton, undefined);
  assert.equal(sent.at(-1)?.choices?.[0].id, "arrive:order");
  assert.deepEqual(sent.at(-1)?.choices?.map((choice) => choice.title), ["Ya llegué"]);
  const readyPayloads = messagePayloads("15550000999", sent.at(-1)!, "https://example.ts.net");
  assert.equal(readyPayloads.length, 1, "Ready notice and arrival action share a single message");
  assert.ok(!JSON.stringify(readyPayloads).includes("avísanos aquí"));
  const ready = readyPayloads[0] as {
    interactive: { type: string; header: { image: { link: string } }; action: { buttons: { reply: { id: string; title: string } }[] } };
  };
  assert.equal(ready.interactive.type, "button");
  assert.equal(ready.interactive.action.buttons[0].reply.title, "Ya llegué");
  assert.equal(ready.interactive.header.image.link, `https://example.ts.net${posters.pickup}`);
  f.snapshot.orders[0].arrived_at = now();
  await notify();
  assert.equal(sent.at(-1)?.image, undefined);
  assert.equal(sent.at(-1)?.choices, undefined);
  f.snapshot.orders[0].tracking_token = null;
  await notify();
  assert.equal(sent.at(-1)?.urlButton, undefined);
  event = "delivered";
  f.snapshot.orders[0].status = "completed";
  f.snapshot.orders[0].kitchen_status = "delivered";
  f.snapshot.orders[0].tracking_token = "x".repeat(43);
  await notify();
  assert.equal(sent.at(-1)?.image, posters.thanks);
  assert.match(sent.at(-1)!.text, /¡Que disfrutes tus churros!/);
  assert.match(sent.at(-1)!.text, /Pedido #00001/);
  assert.doesNotMatch(sent.at(-1)!.text, /Entregamos tu pedido/);
  assert.equal(sent.at(-1)?.urlButton, undefined);
  assert.equal(sent.at(-1)?.choices, undefined);
  assert.deepEqual(
    messagePayloads("15550000999", sent.at(-1)!, "https://example.ts.net").map((payload) => payload.type),
    ["image"],
  );
  event = "feedback_requested";
  f.snapshot.orders[0].tracking_token = "x".repeat(43);
  await notify();
  const reminder = sent.at(-1)!;
  assert.equal(reminder.image, posters.rating);
  assert.equal(reminder.introImage, undefined);
  assert.equal(reminder.choices, undefined);
  assert.match(reminder.urlButton!.url, /#rating$/);
  const payloads = messagePayloads("15550000999", reminder, "https://example.ts.net");
  assert.equal(payloads.length, 1, "Poster, body and external URL must be a single message");
  assert.equal((payloads[0] as { interactive: { type: string } }).interactive.type, "cta_url");
  f.snapshot.orders[0].feedback = { experience: 5, taste: null };
  await notify();
  assert.match(sent.at(-1)!.urlButton!.url, /#rating$/);
  f.snapshot.orders[0].feedback = { experience: 5, taste: 4 };
  const count = sent.length;
  await notify();
  assert.equal(sent.length, count, "Completed ratings must not be reminded even after claim");
  f.snapshot.orders[0].feedback = undefined;
  f.snapshot.orders[0].tracking_token = null;
  await notify();
  assert.equal(sent.length, count, "Never send a reminder without a usable tracking link");
});

test("each issue report sends one message with only its own interaction, never a generic reply button", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  const order = f.snapshot.orders[0];
  order.status = "confirmed";
  order.kitchen_status = "ready";
  for (const kind of ["payer_request", "payer_mismatch", "payment_missing", "underpayment", "overpayment", "possible_duplicate", "late_payment", "review_overdue", "vehicle_color", "vehicle_model", "vehicle_details", "other"]) {
    const issue: NonNullable<Order["issues"]>[number] = { id: `report-${kind}`, kind, public_message: `Specific request for ${kind}`, responded_at: null, resolved_at: null, details: {} };
    order.issues = [issue];
    const sent: Reply[] = [];
    const backend: Backend = {
      async rpc(name, args) {
        if (name === "worker_claim_notifications") return json([{
          notification_id: "report", lease_token: "lease", order_id: order.id,
          order_number: 1, phone: "+15550000999", event_type: "issue_reported",
          message: issue.public_message, details: { issue_id: issue.id, kind },
          template: null, messaging_deadline: future(),
        }]);
        return f.backend.rpc(name, args);
      },
    };
    await deliverNotifications(backend, async (_, reply) => { sent.push(reply); return "provider"; }, "https://example.test");
    assert.equal(sent.length, 1, kind);
    const reply = sent[0];
    assert.equal(messagePayloads("+15550000999", reply, "https://example.test").length, 1, kind);
    assert.doesNotMatch(JSON.stringify(reply), /Responder solicitud|Cuando estés en el lugar/);
    if (kind === "underpayment") {
      assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Ya pagué el saldo"]);
      assert.equal(reply.urlButton, undefined);
    } else if (kind.startsWith("vehicle_")) {
      assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Corregir vehículo"]);
      assert.equal(reply.urlButton, undefined);
    } else {
      assert.equal(reply.choices, undefined, kind);
      const direct = kind.startsWith("payer_") || kind === "payment_missing" || kind.startsWith("vehicle_");
      assert.equal(!!reply.urlButton, !direct, kind);
    }
    issue.responded_at = now();
    sent.length = 0;
    await deliverNotifications(backend, async (_, reply) => { sent.push(reply); return "provider"; }, "https://example.test");
    assert.equal(sent.length, 0, "A completed request must not be resent");
  }
});

test("manual closure uses its preserved issue kind even when resolved issues leave the snapshot", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  const order = f.snapshot.orders[0];
  order.issues = [];
  for (const kind of ["payer_request", "payer_mismatch", "payment_missing", "underpayment", "overpayment", "possible_duplicate", "late_payment", "review_overdue", "vehicle_color", "vehicle_model", "vehicle_details", "other"]) {
    const sent: Reply[] = [];
    const backend: Backend = {
      async rpc(name, args) {
        if (name === "worker_claim_notifications") return json([{
          notification_id: "closure", lease_token: "lease", order_id: order.id,
          order_number: 1, phone: "+15550000999", event_type: "issue_resolved",
          message: "Issue resolved", details: { issue_id: "no-longer-in-snapshot", kind },
          template: "Resolvimos la incidencia", messaging_deadline: future(),
        }]);
        return f.backend.rpc(name, args);
      },
    };
    await deliverNotifications(backend, async (_, reply) => { sent.push(reply); return "provider"; }, "https://example.test");
    assert.equal(sent.length, 1, kind);
    assert.equal(sent[0].text, issueResolutionText(kind, order));
    assert.equal(sent[0].choices, undefined);
  }
});

test("direct issue replies survive a greeting and use specific acknowledgements without an enabling click", async () => {
  for (const [kind, response] of [
    ["payer_request", "Alex Smith"], ["payer_mismatch", "Alex Smith"],
    ["payment_missing", "Alex Smith; $18.00; 9:30 p. m."],
    ["vehicle_color", "White"], ["vehicle_model", "Toyota Corolla"], ["vehicle_details", "White Toyota Corolla"],
  ]) {
    const f = fake();
    await build(f);
    await choose(f.backend, f.snapshot, "checkout");
    await choose(f.backend, f.snapshot, "method:zelle");
    f.snapshot.orders[0].issues = [{
      id: "direct-issue", kind, public_message: "Specific request", notified_at: now(),
      responded_at: null, resolved_at: null, details: {},
    }];
    f.snapshot.session.updated_at = new Date(Date.now() - 1000).toISOString();
    const [prompt] = await processMessage(f.backend, input("hola"));
    assert.equal(prompt.choices, undefined);
    assert.doesNotMatch(prompt.text, /Responder solicitud|Ver opciones|Bienvenido/);
    assert.equal(f.snapshot.session.context.issueId, "direct-issue");
    f.snapshot.session.updated_at = now();
    if (kind === "payment_missing") {
      const [incomplete] = await processMessage(f.backend, input("Alex Smith"));
      assert.match(incomplete.text, /importe.*hora/);
      assert.equal(f.calls.filter((call) => call.name === "bot_respond_issue").length, 0);
    }
    const [ack] = await processMessage(f.backend, kind.startsWith("vehicle_")
      ? vehicleInput(f.snapshot, { color: "other", other_color: "White", brand: "toyota", model: "Corolla" })
      : input(response));
    assert.equal(ack.text, issueAcknowledgement(kind));
    assert.equal(f.calls.filter((call) => call.name === "bot_respond_issue").length, 1);
    assert.equal(f.calls.filter((call) => call.name === "bot_declare_zelle").length, 0);
    assert.equal(f.snapshot.session.context.issueId, undefined);
  }
});

test("ordinary payer correction and old issue buttons use a short linked prompt without repeating the warning", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  await choose(f.backend, f.snapshot, "paid");
  await processMessage(f.backend, input("Alex Smith"));
  f.snapshot.orders[0].issues = [{
    id: "payer-correction", kind: "payer_mismatch", public_message: "UNIQUE ORIGINAL WARNING",
    responded_at: null, resolved_at: null, details: {},
  }];
  const [prompt] = await choose(f.backend, f.snapshot, "correct");
  assert.match(prompt.text, /Corrige el titular/);
  assert.doesNotMatch(prompt.text, /UNIQUE ORIGINAL WARNING|siguiente mensaje/);
  assert.equal(f.snapshot.session.context.issueId, "payer-correction");
  await processMessage(f.backend, input("Corrected Payer"));
  assert.equal(f.calls.filter((call) => call.name === "bot_respond_issue").length, 1);
  assert.equal(f.calls.filter((call) => call.name === "bot_correct_payer").length, 0);
  const [stale] = await processMessage(f.backend, input("issue:payer-correction", true));
  assert.match(stale.text, /ya fue respondida/);
  assert.equal(f.calls.filter((call) => call.name === "bot_respond_issue").length, 1);
});

test("viewing an order cannot turn a data request back into a generic choose-an-option reminder", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  f.snapshot.orders[0].issues = [{
    id: "missing-payment", kind: "payment_missing", public_message: "Original search request", notified_at: now(),
    responded_at: null, resolved_at: null, details: {},
  }];
  await processMessage(f.backend, input("PEDIDOS"));
  f.snapshot.session.updated_at = future();
  // Open the order status rather than payment instructions, as happens during review.
  f.snapshot.orders[0].status = "payment_review";
  await processMessage(f.backend, input("PEDIDOS"));
  const [reply] = await processMessage(f.backend, input("hola"));
  assert.match(reply.text, /titular.*importe.*hora/);
  assert.doesNotMatch(reply.text, /Elige una opción|Ver opciones/);
  assert.equal(reply.choices, undefined);
  await processMessage(f.backend, input("Alex Smith; $18.00; 9:30pm"));
  assert.equal(f.calls.filter((call) => call.name === "bot_respond_issue").length, 1);
});

test("a closed data request releases the pending reply without losing the active order or unfinished bag", async () => {
  for (const text of ["hola", "Old response", "CONTINUAR"]) {
    const f = fake();
    await build(f);
    const items = structuredClone(f.snapshot.session.context.items);
    await choose(f.backend, f.snapshot, "checkout");
    await choose(f.backend, f.snapshot, "method:zelle");
    f.snapshot.orders[0].status = "payment_review";
    f.snapshot.orders[0].issues = [];
    f.snapshot.session.state = "issue_response";
    f.snapshot.session.context.issueId = "closed-issue";
    f.snapshot.session.context.items = items;
    f.snapshot.session.context.prompt = { text: "Old request" };
    const [reply] = await processMessage(f.backend, input(text, text === "CONTINUAR"));
    assert.match(reply.text, /Estamos verificando el pago/);
    assert.doesNotMatch(reply.text, /Old request|Ver opciones|Bienvenido/);
    assert.equal(f.snapshot.session.context.issueId, undefined);
    assert.deepEqual(f.snapshot.session.context.items, items);
    assert.equal(f.calls.filter((call) => call.name === "bot_respond_issue").length, 0);
  }
});

test("bootstrap and copy migrations provide Spanish runtime defaults", () => {
  const source = readFileSync(
    new URL(
      "../supabase/migrations/20261128130000_initialize_business.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const settings = JSON.parse(source.match(/\$json\$([\s\S]*?)\$json\$/)![1]);
  const messages = Object.fromEntries(
    settings.messages.map((message: { event: string; body: string }) => [message.event, message.body]),
  );
  const update = readFileSync(new URL("../supabase/migrations/20261211120000_customer_pickup_copy.sql", import.meta.url), "utf8");
  for (const match of update.matchAll(/\('([^']+)',\$message\$([\s\S]*?)\$message\$\)/g))
    messages[match[1]] = match[2];
  assert.deepEqual(messages, defaults);
  for (const text of [
    "Churro de queso",
    "Salsa rosada",
    "Salsa de maíz",
    '"name": "Bebidas"',
  ])
    assert.ok(source.includes(text));
  assert.doesNotMatch(
    source,
    /Cheese churro|Pink sauce|Pay at pickup|We received order/,
  );
  assert.ok(
    Object.values(defaults).every((body) => !body.includes("{tracking_url}")),
  );
});

test("WhatsApp tracking stays Spanish even with English browser preferences", () => {
  const handler = createMiddleware({
    ...routing,
    defaultLocale: "es",
    localeDetection: false,
    localeCookie: false,
  });
  const response = handler(
    new NextRequest(trackingUrl("x".repeat(43), "https://example.ts.net"), {
      headers: { "accept-language": "en-US", cookie: "NEXT_LOCALE=en" },
    }),
  );
  assert.ok(
    response.headers.get("x-middleware-rewrite")?.includes("/es/track/"),
  );
});

test("unfinished combo selections can be resumed from welcome without losing the draft", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  const draft = structuredClone(f.snapshot.session.context.draft);
  await processMessage(f.backend, input("INICIO"));
  assert.equal(f.snapshot.session.context.prompt?.choices?.[0].value, "bag");
  await choose(f.backend, f.snapshot, "bag");
  assert.equal(f.snapshot.session.state, "selection");
  assert.deepEqual(f.snapshot.session.context.draft, draft);
});

test("quantity one is numeric input, not a shortcut to the first navigation button", async () => {
  const f = fake();
  await build(f);
  f.snapshot.session.context.items![0].quantity = 2;
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "quantity");
  assert.match(f.snapshot.session.context.prompt!.text, /Escribe la cantidad de combos/);
  assert.match(f.snapshot.session.context.prompt!.text, /Ejemplo: 2/);
  const [reminder] = await processMessage(f.backend, input("hola"));
  assert.match(reminder.text, /Escribe la cantidad de combos/);
  assert.match(reminder.text, /Ejemplo: 2/);
  assert.deepEqual(f.snapshot.session.context.prompt?.choices?.map((choice) => choice.title), ["Cancelar"]);
  await processMessage(f.backend, input("1"));
  assert.equal(f.snapshot.session.state, "review");
  assert.equal(f.snapshot.session.context.items![0].quantity, 1);
});

test("selection messages lead with the next action and put the complete draft below it", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  let text = f.snapshot.session.context.prompt!.text;
  assert.ok(text.startsWith("*Elige tu primer churro* 😋\n\n"));
  assert.match(text, /Puedes repetir tu opción favorita/);
  assert.match(text, /• Queso — \$5\.00/);
  assert.ok(text.endsWith("_Estás armando: Combo Churru._"));
  assert.doesNotMatch(text, /\*Combo Churru\*|suplemento/i);
  await choose(f.backend, f.snapshot, "product:cheese");
  text = f.snapshot.session.context.prompt!.text;
  assert.ok(text.startsWith("*Elige tu segundo churro* 😋\n\n"));
  assert.ok(
    text.indexOf("Tu selección hasta ahora") > text.indexOf("Puedes repetir"),
  );
  assert.ok(text.endsWith("_1 × Queso_"));
  assert.doesNotMatch(text, /Combo Churru/);
  await choose(f.backend, f.snapshot, "product:cheese");
  text = f.snapshot.session.context.prompt!.text;
  assert.ok(text.startsWith("*Elige tu bebida* 🥤\n\n"));
  assert.match(text, /• Maltín Polar — \$8\.00/);
  assert.doesNotMatch(text, /Puedes repetir/);
  assert.ok(text.endsWith("_2 × Queso_"));
  await choose(f.backend, f.snapshot, "product:drink");
  text = f.snapshot.session.context.prompt!.text;
  assert.ok(text.startsWith("*Elige tu primera salsa*\n\n"));
  assert.match(text, /_2 × Queso_\n_1 × Maltín Polar_/);
  assert.doesNotMatch(text, /suplemento/i);
  await choose(f.backend, f.snapshot, "product:sauce");
  text = f.snapshot.session.context.prompt!.text;
  assert.ok(text.startsWith("*Elige tu segunda salsa*\n\n"));
  assert.ok(text.endsWith("_1 × Guasacaca_"));
});

test("selection grammar comes from category IDs, not translated catalog names", async () => {
  assert.equal(
    selectionTitle("churros", "Churros", 1, 2),
    "Elige tu primer churro",
  );
  assert.equal(
    selectionTitle("sauces", "Salsas", 3, 3),
    "Elige tu tercera salsa",
  );
  assert.equal(selectionTitle("drinks", "Bebidas", 1, 1), "Elige tu bebida");
  assert.equal(
    selectionTitle("churros", "Churros", 6, 6),
    "Elige tu churro (6 de 6)",
  );
  assert.equal(
    selectionTitle("extras", "Extras", 2, 3),
    "Elige una opción de Extras (2 de 3)",
  );
  const f = fake();
  f.catalog.combos[0].groups[0].name = "Sabores del día";
  f.catalog.combos[0].groups[0].allow_repeats = false;
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  assert.ok(
    f.snapshot.session.context.prompt!.text.startsWith(
      "*Elige tu primer churro*",
    ),
  );
  assert.doesNotMatch(
    f.snapshot.session.context.prompt!.text,
    /Puedes repetir/,
  );
});

test("additional combos keep their identity in the footer instead of replacing the action heading", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "add");
  await choose(f.backend, f.snapshot, "combo:combo");
  const text = f.snapshot.session.context.prompt!.text;
  assert.ok(text.startsWith("*Elige tu primer churro*"));
  assert.match(text, /\n\n_Combo 2 de tu pedido · Combo Churru_$/);
  assert.equal(text.match(/Combo Churru/g)?.length, 1);
});

test("welcome does not promise a pickup time before the cart is known; review uses the real quote ETA", async () => {
  const f = fake();
  f.catalog.business.estimated_ready_at = now();
  const [welcome] = await processMessage(f.backend, input("INICIO"));
  assert.doesNotMatch(welcome.text, /\d{1,2}:\d{2}/);
  await build(f);
  const summary = f.snapshot.session.context.prompt!.text;
  assert.ok(summary.startsWith("*Revisa tu pedido* 🛍️"));
  assert.ok(
    summary.includes(
      `*${time(quote.estimated_ready_at, f.catalog.business.timezone)}*`,
    ),
  );
  assert.ok(
    !summary.includes(
      `*${time(f.catalog.business.estimated_ready_at, f.catalog.business.timezone)}*`,
    ),
  );
  assert.match(summary, /se actualiza cuando el pedido entra a cocina/);
});

test("payment and payer prompts also lead with an action and keep the order reference below", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  assert.ok(
    f.snapshot.session.context.prompt!.text.startsWith("*Elige cómo pagar*"),
  );
  assert.ok(
    f.snapshot.session.context.prompt!.text.endsWith(
      "*Total de tu pedido: $18.00*",
    ),
  );
  await choose(f.backend, f.snapshot, "method:zelle");
  assert.ok(
    f.snapshot.session.context.prompt!.text.startsWith(
      "*Realiza tu pago con Zelle*",
    ),
  );
  assert.ok(f.snapshot.session.context.prompt!.text.endsWith("_Pedido #00001_"));
  await choose(f.backend, f.snapshot, "paid");
  assert.ok(
    f.snapshot.session.context.prompt!.text.startsWith(
      "*Indica el titular de la transferencia* 👤\n\n",
    ),
  );
  assert.ok(f.snapshot.session.context.prompt!.text.endsWith("_Pedido #00001_"));
});

test("selection bodies display adjusted option prices rather than standalone catalog prices", async () => {
  const f = fake();
  f.catalog.combos[0].price_adjustment_bps = -1000;
  f.catalog.combos[0].min_price_cents = 1620;
  for (const group of f.catalog.combos[0].groups)
    for (const option of group.options)
      option.unit_total_cents = Math.round(
        (option.unit_total_cents ?? 0) * 0.9,
      );
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  assert.match(
    f.snapshot.session.context.prompt!.text,
    /Queso — \$4\.50/,
  );
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "product:cheese");
  assert.match(
    f.snapshot.session.context.prompt!.text,
    /Maltín Polar — \$7\.20/,
  );
  assert.equal(
    f.snapshot.session.context.prompt!.choices!.find(
      (c) => c.value === "product:drink",
    )?.description,
    "$7.20",
  );
  assert.equal(
    f.catalog.products.find((p) => p.id === "cheese")?.unit_total_cents,
    500,
  );
});

test("customer receipts show combo totals and contents without accounting noise", () => {
  assert.equal(
    priceSummary(quote.items),
    "*Combo Churru* — $18.00\n• 2 × Churro de queso\n• Maltín Polar\n• 2 × Guasacaca",
  );
  const items = structuredClone(quote.items);
  items[0].quantity = 3;
  assert.equal(
    priceSummary(items),
    "*3 × Combo Churru* — $54.00\n• 6 × Churro de queso\n• 3 × Maltín Polar\n• 6 × Guasacaca",
  );
});

test("combo and product prices are in the message, never in selection buttons", async () => {
  const f = fake();
  const [combo] = await processMessage(f.backend, input("PEDIDO"));
  assert.match(combo.text, /Combo Churru.*desde \$18\.00/);
  assert.match(combo.text, /2 churros.*1 bebida.*2 salsas/i);
  assert.equal(combo.choices?.[0].title, "Combo Churru");
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const [value, name, price] of [
    ["cheese", "Queso", "$5.00"],
    ["cheese", "Queso", "$5.00"],
    ["drink", "Maltín Polar", "$8.00"],
    ["sauce", "Guasacaca", "$0.00"],
    ["sauce", "Guasacaca", "$0.00"],
  ]) {
    const prompt = f.snapshot.session.context.prompt!;
    assert.ok(prompt.text.includes(`${name} — ${price}`));
    assert.ok(prompt.choices?.every((c) => !/\$|precio|unidad/i.test(c.title)));
    await choose(f.backend, f.snapshot, `product:${value}`);
  }
});

test("information groups identical hours and omits duplicate pickup contact and artwork", async () => {
  const f = fake();
  f.catalog.business.pickup_instructions = "836 King Dr, Daly City, CA 94015.";
  f.catalog.business.content = {
    contact: "Recogida: 836 King Dr, Daly City, CA 94015.",
  };
  f.catalog.hours = [0, 1, 3, 4, 5, 6].flatMap((weekday) => [
    { weekday, opens_at: "07:00:00", closes_at: "10:00:00" },
    { weekday, opens_at: "15:00:00", closes_at: "18:00:00" },
  ]);
  const [reply] = await processMessage(f.backend, input("INFO"));
  assert.equal(reply.image, undefined);
  assert.equal(reply.text.match(/836 King Dr/g)?.length, 1);
  assert.equal(reply.text.match(/07:00–10:00/g)?.length, 1);
  assert.equal(reply.text.match(/15:00–18:00/g)?.length, 1);
  assert.doesNotMatch(reply.text, /Martes/);
  f.catalog.business.content.contact = "WhatsApp: +15550000000";
  const [withContact] = await processMessage(f.backend, input("INFO"));
  assert.match(withContact.text, /WhatsApp: \+15550000000/);
});

test("policies offer ordering and home without a redundant information return", async () => {
  const f = fake();
  await processMessage(f.backend, input("INFO"));
  let [reply] = await choose(f.backend, f.snapshot, "policies");
  assert.match(reply.text, /Antes de pedir/);
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Hacer pedido", "Inicio"]);
  await choose(f.backend, f.snapshot, "new");
  assert.equal(f.snapshot.session.state, "combo");
  f.catalog.business.status = "closed";
  await processMessage(f.backend, input("INFO"));
  [reply] = await choose(f.backend, f.snapshot, "policies");
  assert.deepEqual(reply.choices?.map((choice) => choice.title), ["Inicio"]);
});

test("Zelle is recommended without promising immediate kitchen acceptance", async () => {
  const f = fake();
  await build(f);
  const [reply] = await choose(f.backend, f.snapshot, "checkout");
  assert.match(reply.text, /recomendamos.*Zelle/i);
  assert.match(reply.text, /verificamos.*antes.*cocina/i);
  assert.equal(reply.choices?.[0].value, "method:zelle");
  f.catalog.payment_methods = ["cash"];
  await processMessage(f.backend, input("RETOMAR"));
  const [cashOnly] = await choose(f.backend, f.snapshot, "checkout");
  assert.doesNotMatch(cashOnly.text, /Zelle/i);
});

test("Zelle instructions focus on paying rather than repeating the receipt", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  f.snapshot.orders[0].items = structuredClone(quote.items);
  const [reply] = await processMessage(f.backend, input("PEDIDOS"));
  assert.match(reply.text, /\$18\.00/);
  assert.match(reply.text, /Test recipient/);
  assert.match(reply.text, /test@example\.test/);
  assert.match(reply.text, /Ya realicé el pago/);
  assert.doesNotMatch(reply.text, /Combo Churru|Churro de queso|Información/);
  assert.ok(reply.choices?.every((c) => c.value !== "info"));
});

test("unknown help text at welcome offers navigation instead of demanding a choice or claiming a handoff", async () => {
  const f = fake();
  await processMessage(f.backend, input("hola"));
  const [reply] = await processMessage(f.backend, input("AYUDA"));
  assert.match(reply.text, /Bienvenido/);
  assert.doesNotMatch(reply.text, /Ver opciones/);
  assert.doesNotMatch(reply.text, /equipo|solicitud|respuesta puede/);
  assert.equal(f.snapshot.session.human_requested, false);
});

test("selectors disclose sold-out churros, drinks and sauces without making them selectable", async () => {
  const f = fake();
  for (const [category, name, price] of [
    ["churros", "Churro de bocadillo con queso", 600],
    ["drinks", "Sprite", 100],
    ["sauces", "Salsa de maíz", 100],
  ] as const) {
    const id = `sold-out-${category}`;
    f.catalog.products.push({
      id, category_id: category, name, unit_total_cents: price, available: false,
    });
    const group = f.catalog.combos[0].groups.find((g) => g.id === category)!;
    group.options.push({ product_id: id, unit_total_cents: price });
  }
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const [category, name, price, selections] of [
    ["churros", "Bocadillo con queso", "$6.00", ["cheese", "cheese"]],
    ["drinks", "Sprite", "$1.00", ["drink"]],
    ["sauces", "Salsa de maíz", "$1.00", ["sauce", "sauce"]],
  ] as const) {
    for (const product of selections) {
      const prompt = f.snapshot.session.context.prompt!;
      assert.ok(prompt.text.includes(`• ${name} — ${price} · *Agotado*`));
      assert.ok(prompt.choices?.every((c) => c.value !== `product:sold-out-${category}`));
      const payloads = messagePayloads("+15550000999", prompt, "https://churru.example.test");
      assert.ok(JSON.stringify(payloads).includes("Agotado"));
      await choose(f.backend, f.snapshot, `product:${product}`);
    }
  }
  assert.equal(f.snapshot.session.state, "review");
});

test("missing prices and non-repeatable selections are not falsely described as sold out", async () => {
  const f = fake();
  f.catalog.products.push({
    id: "unpriced", category_id: "churros", name: "Unpriced churro",
    unit_total_cents: null, available: false,
  });
  const group = f.catalog.combos[0].groups[0];
  group.options.push({ product_id: "unpriced", unit_total_cents: null });
  group.allow_repeats = false;
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  assert.match(f.snapshot.session.context.prompt!.text, /Unpriced churro — Precio por confirmar · \*No disponible\*/);
  assert.doesNotMatch(f.snapshot.session.context.prompt!.text, /Agotado/);
  await choose(f.backend, f.snapshot, "product:cheese");
  const exhausted = f.snapshot.session.context.prompt!;
  assert.match(exhausted.text, /Queso — \$5\.00 · \*Ya seleccionado\*/);
  assert.match(exhausted.text, /Unpriced churro — Precio por confirmar · \*No disponible\*/);
  assert.doesNotMatch(exhausted.text, /Agotado/);
  assert.deepEqual(exhausted.choices?.map((c) => c.value), ["add"]);
});

test("selection descriptions preserve zero and unknown prices with compact flavor names", async () => {
  for (const [price, expected] of [
    [0, "$0.00"],
    [null, "Precio por confirmar"],
  ] as const) {
    const f = fake();
    const name = "Churro de bocadillo con queso";
    f.catalog.products[0].name = name;
    f.catalog.combos[0].groups[0].options[0].unit_total_cents = price;
    await processMessage(f.backend, input("PEDIDO"));
    const [reply] = await choose(f.backend, f.snapshot, "combo:combo");
    assert.equal(reply.choices![0].title, "Bocadillo con queso");
    assert.equal(f.catalog.products[0].name, name);
    assert.equal(
      reply.choices!.find((c) => c.value === "product:cheese")?.description,
      expected,
    );
  }
});

test("flavor labels shorten only the churro category without changing other product names", () => {
  for (const [name, expected] of [
    ["Churro de queso", "Queso"],
    ["Churro de bocadillo con queso", "Bocadillo con queso"],
    ["Churro de jamón con queso", "Jamón con queso"],
    ["*Churro de queso*", "Queso"],
  ]) assert.equal(selectionProductName(name, "churros"), expected);
  assert.equal(selectionProductName("Churro de queso", "drinks"), "Churro de queso");
  assert.equal(selectionProductName("Coca-Cola", "drinks"), "Coca-Cola");
  assert.equal(selectionProductName("Salsa rosada", "sauces"), "Salsa rosada");
});

test("the drink list sends options directly without an image and keeps every product price", async () => {
  const f = fake();
  for (const [id, name] of [
    ["sprite", "Sprite"],
    ["coke", "Coca-Cola"],
    ["fanta", "Fanta"],
  ]) {
    f.catalog.products.push({
      id,
      name,
      category_id: "drinks",
      available: true,
      unit_total_cents: 100,
    });
    f.catalog.combos[0].groups[1].options.push({
      product_id: id,
      unit_total_cents: 100,
    });
  }
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  const secondChurro = f.snapshot.session.context.prompt!.choices!.find(
    (c) => c.value === "product:cheese",
  )!;
  const inbound = input(secondChurro.id, true);
  const [reply] = await processMessage(f.backend, inbound);
  const payloads = messagePayloads(
    "+15550000999",
    reply,
    "https://example.test",
  );
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].type, "interactive");
  assert.equal(reply.image, undefined);
  assert.equal(reply.introImage, undefined);
  assert.match(reply.text, /Maltín Polar — \$8\.00/);
  assert.match(reply.text, /Sprite — \$1\.00/);
  const list = payloads[0].interactive as {
    header?: unknown;
    body: { text: string };
    action: {
      sections: {
        rows: { id: string; title: string; description?: string }[];
      }[];
    };
  };
  assert.equal(list.header, undefined);
  assert.equal(list.body.text, reply.text);
  assert.match(list.body.text, /^\*Elige tu bebida\*/);
  assert.deepEqual(
    list.action.sections[0].rows.map((row) => row.title),
    ["Maltín Polar", "Sprite", "Coca-Cola", "Fanta"],
  );
  assert.deepEqual(
    list.action.sections[0].rows.map((row) => row.id),
    reply.choices!.map((c) => c.id),
  );
  assert.deepEqual(
    list.action.sections[0].rows.map((row) => row.description),
    ["$8.00", "$1.00", "$1.00", "$1.00"],
  );
  assert.deepEqual(await processMessage(f.backend, inbound), []);
  await choose(f.backend, f.snapshot, "product:sprite");
  assert.ok(
    f.snapshot.session.context.draft?.selections.some(
      (s) => s.product_id === "sprite",
    ),
  );
  assert.match(f.snapshot.session.context.prompt!.text, /salsa/);
  assert.equal(f.snapshot.session.context.prompt!.introImage, undefined);
});

function posterDeliveryFixture() {
  const f = fake();
  const reply: Reply = {
    text: "*Elige tu bebida* 🥤\n\n• Maltín Polar — $4.00\n• Coca-Cola — $1.00\n• Sprite — $1.00\n• Fanta naranja — $1.00\n\n_Tu selección hasta ahora:_\n_2 × Churro de bocadillo con queso_",
    introImage: posters.drinks,
    choices: ["Maltín Polar", "Coca-Cola", "Sprite", "Fanta naranja", "Atrás"].map((title, i) => ({
      id: `drink:${i}`, title, value: `product:${i}`,
    })),
  };
  f.snapshot.session.state = "selection";
  f.snapshot.session.context.prompt = structuredClone(reply);
  return { ...f, reply };
}

test("WhatsApp options wait for the poster's delivered or read webhook, not API acceptance", async () => {
  const originalFetch = globalThis.fetch;
  const keys = ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_API_VERSION",
    "WHATSAPP_APP_SECRET", "NEXT_PUBLIC_APP_URL", "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_SECRET_KEY", "WHATSAPP_NOTIFICATIONS_ENABLED"] as const;
  const previous = keys.map((key) => process.env[key]);
  try {
    Object.assign(process.env, {
      WHATSAPP_ACCESS_TOKEN: "test", WHATSAPP_PHONE_NUMBER_ID: "123",
      WHATSAPP_API_VERSION: "v27.0", WHATSAPP_APP_SECRET: "test-secret",
      NEXT_PUBLIC_APP_URL: "https://example.test", NEXT_PUBLIC_SUPABASE_URL: "https://backend.test",
      SUPABASE_SECRET_KEY: "test", WHATSAPP_NOTIFICATIONS_ENABLED: "false",
    });
    for (const status of ["delivered", "read"]) {
      const f = posterDeliveryFixture();
      const payloads: Record<string, unknown>[] = [];
      globalThis.fetch = async (url, options) => {
        const params = JSON.parse(String(options?.body));
        if (String(url).startsWith("https://graph.facebook.com/")) {
          payloads.push(params);
          return Response.json({ messages: [{ id: `provider-${payloads.length}` }] });
        }
        assert.ok(String(url).startsWith("https://backend.test/rest/v1/rpc/"));
        const name = String(url).split("/").at(-1) as keyof Functions;
        return Response.json(await f.backend.rpc(name, params));
      };
      await sendConversationReply(createCloudSender(), "+15550000999", f.reply, Date.now() + 10000);
      assert.deepEqual(payloads.map((p) => p.type), ["image"]);
      assert.deepEqual(payloads[0].image, { link: "https://example.test/poster-drink-selection.png" });
      const callback = String(payloads[0].biz_opaque_callback_data);
      assert.match(callback, /^selection-poster:[a-f0-9]{64}$/);
      // Mimic JSONB reordering object properties before a different instance reads them.
      f.snapshot.session.context.prompt!.choices = f.reply.choices!.map((c) => ({
        value: c.value, title: c.title, id: c.id,
      }));
      const receipt = async (state: string, data = callback) => {
        const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{
          field: "messages", value: { metadata: { phone_number_id: "123" }, statuses: [{
            id: "provider-1", recipient_id: "15550000999", status: state, biz_opaque_callback_data: data,
          }] },
        }] }] });
        return POST(new Request("http://localhost/api/whatsapp/webhook", {
          method: "POST", body,
          headers: { "x-hub-signature-256": `sha256=${createHmac("sha256", "test-secret").update(body).digest("hex")}` },
        }));
      };
      assert.equal((await receipt("sent")).status, 200);
      assert.equal(payloads.length, 1, "Accepted/sent is not delivered");
      assert.equal((await receipt("failed")).status, 200);
      assert.equal(payloads.length, 1);
      f.snapshot.session.context.pending = { input: input("test"), token: "test", until: Date.now() + 10000 };
      assert.equal((await receipt(status)).status, 503);
      assert.equal(payloads.length, 1, "Delivery callbacks must not overwrite an inbound turn");
      delete f.snapshot.session.context.pending;
      assert.equal((await receipt(status)).status, 200);
      assert.deepEqual(payloads.map((p) => p.type), ["image", "interactive"]);
      const list = payloads[1].interactive as { type: string; body: { text: string } };
      assert.equal(list.type, "list");
      assert.equal(list.body.text, f.reply.text);
      assert.equal(f.snapshot.session.context.prompt!.introImage, undefined);
      assert.equal((await receipt("delivered")).status, 200);
      assert.equal((await receipt("read")).status, 200);
      assert.equal(payloads.length, 2, "Duplicate and out-of-order callbacks cannot repeat the options");
    }
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, i) => {
      if (previous[i] === undefined) delete process.env[key];
      else process.env[key] = previous[i];
    });
  }
});

test("conversation delivery leaves surveys and combined image headers unchanged", async () => {
  for (const reply of [
    feedbackPrompt("order", 24, "experience"),
    { text: "Menu", image: posters.menu },
  ]) {
    let sends = 0;
    await sendConversationReply(async (_phone, actual, _deadline, callback) => {
      sends++;
      assert.deepEqual(actual, reply);
      assert.equal(callback, undefined);
      return "provider-id";
    }, "+15550000999", reply, Date.now() + 10000);
    assert.equal(sends, 1);
  }
});

test("poster receipts ignore unrelated business numbers, malformed callbacks and non-delivery statuses", () => {
  const body = (phoneId: string, status: string, callback: string) => ({
    object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: phoneId }, statuses: [{
        status, recipient_id: "15550000999", biz_opaque_callback_data: callback,
      }],
    } }] }],
  });
  const callback = `selection-poster:${"a".repeat(64)}`;
  for (const [phone, status, data] of [
    ["different", "delivered", callback], ["123", "sent", callback],
    ["123", "failed", callback], ["123", "delivered", "unrelated"],
  ]) assert.deepEqual(posterReceipts(body(phone, status, data), "123"), []);
  assert.deepEqual(posterReceipts(body("123", "read", callback), "123"), [{
    phone: "+15550000999", callbackData: callback,
  }]);
});

test("poster continuation respects stale prompts, leases, expiration and concurrent receipt claims", async () => {
  for (const scenario of ["stale", "blocked", "expired", "window", "lease", "concurrent", "failure"]) {
    const f = posterDeliveryFixture();
    let callbackData = "";
    await sendConversationReply(async (_phone, _reply, _deadline, callback) => {
      callbackData = callback!;
      return "poster-id";
    }, "+15550000999", f.reply, Date.now() + 10000);
    const receipt = { phone: "+15550000999", callbackData };
    let sends = 0;
    const send = async () => {
      sends++;
      if (scenario === "failure") throw new DeliveryError(false, "Test ambiguous outcome");
      return "selector-id";
    };
    if (scenario === "stale") f.snapshot.session.context.prompt!.text = "New prompt";
    if (scenario === "blocked") f.snapshot.customer.blocked = true;
    if (scenario === "expired") f.snapshot.session.expires_at = "2000-01-01T00:00:00Z";
    if (scenario === "window") f.snapshot.customer.last_inbound_at = "2000-01-01T00:00:00Z";
    if (scenario === "lease") {
      f.snapshot.session.context.pending = { input: input("test"), token: "test", until: Date.now() + 10000 };
      await assert.rejects(deliverAfterPoster(f.backend, send, receipt), TurnBusy);
      assert.equal(sends, 0);
      continue;
    }
    if (scenario === "concurrent") {
      await Promise.allSettled([
        deliverAfterPoster(f.backend, send, receipt), deliverAfterPoster(f.backend, send, receipt),
      ]);
    } else await deliverAfterPoster(f.backend, send, receipt);
    assert.equal(sends, ["concurrent", "failure"].includes(scenario) ? 1 : 0);
    await deliverAfterPoster(f.backend, send, receipt);
    assert.equal(sends, ["concurrent", "failure"].includes(scenario) ? 1 : 0);
  }
});

test("payment review keeps relevant actions and stays on the order without demanding a response", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  await choose(f.backend, f.snapshot, "paid");
  await processMessage(f.backend, input("Test Payer"));
  const [status] = await processMessage(f.backend, input("PEDIDOS"));
  assert.deepEqual(status.choices?.map((c) => c.value), ["correct"]);
  for (const text of ["hola", "gracias", "otra cosa"]) {
    const [reply] = await processMessage(f.backend, input(text));
    assert.match(reply.text, /Pedido #00001/);
    assert.match(reply.text, /Estamos verificando el pago/);
    assert.match(reply.text, /NO vuelvas a transferir/);
    assert.doesNotMatch(reply.text, /Bienvenido|Ver opciones|Elige una opción para continuar/);
    assert.deepEqual(reply.choices?.map((c) => c.value), ["correct"]);
    assert.equal(f.snapshot.session.state, "order");
    assert.equal(f.snapshot.session.context.orderId, "order");
    assert.equal(f.snapshot.session.context.declarationId, "declaration");
  }
  await choose(f.backend, f.snapshot, "correct");
  assert.equal(f.snapshot.session.state, "correct_payer");
  await processMessage(f.backend, input("Corrected Payer"));
  assert.equal(f.calls.filter((c) => c.name === "bot_correct_payer").length, 1);
  assert.equal(f.calls.filter((c) => c.name === "bot_declare_zelle").length, 1);
  assert.equal(f.calls.filter((c) => c.name === "bot_create_order").length, 1);
});

test("payment review without a correction action waits without inventing a required choice", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  f.snapshot.orders[0].status = "payment_review";
  const [status] = await processMessage(f.backend, input("PEDIDOS"));
  assert.equal(status.choices, undefined);
  const [reply] = await processMessage(f.backend, input("hola"));
  assert.match(reply.text, /Estamos verificando el pago/);
  assert.equal(reply.choices, undefined);
  assert.equal(f.snapshot.session.context.orderId, "order");
});

test("waiting on an order allows explicit navigation and refreshes status until completion", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  await choose(f.backend, f.snapshot, "paid");
  await processMessage(f.backend, input("Test Payer"));
  const [home] = await processMessage(f.backend, input("INICIO"));
  assert.match(home.text, /Bienvenido/);
  assert.equal(f.snapshot.orders[0].status, "payment_review");
  await choose(f.backend, f.snapshot, "orders");
  const order = f.snapshot.orders[0];
  order.status = "confirmed";
  order.payment_status = "paid";
  order.kitchen_status = "preparing";
  const [progress] = await processMessage(f.backend, input("hola"));
  assert.match(progress.text, /Preparando/);
  assert.doesNotMatch(progress.text, /Estamos verificando|Bienvenido|Ver opciones/);
  assert.equal(progress.choices, undefined);
  order.status = "completed";
  order.kitchen_status = "delivered";
  const [finished] = await processMessage(f.backend, input("hola"));
  assert.match(finished.text, /Bienvenido/);
  assert.equal(f.snapshot.session.context.orderId, undefined);
});

test("external tracking and rating links never require opening or completing them to greet again", async () => {
  for (const event of ["confirmed", "feedback_requested"] as const) {
    for (const rated of event === "feedback_requested" ? [false, true] : [false]) {
      const f = fake();
      await build(f);
      await choose(f.backend, f.snapshot, "checkout");
      await choose(f.backend, f.snapshot, "method:cash");
      await choose(f.backend, f.snapshot, "cash_confirm");
      const order = f.snapshot.orders[0];
      if (event === "feedback_requested") {
        order.status = "completed";
        order.kitchen_status = "delivered";
      }
      const prompt = structuredClone(f.snapshot.session.context.prompt);
      const sent: Reply[] = [];
      const backend: Backend = {
        async rpc(name, args) {
          if (name === "worker_claim_notifications")
            return [{
              notification_id: "optional-link", lease_token: "lease",
              order_id: order.id, order_number: order.order_number,
              phone: "+15550000999", event_type: event, message: "",
              template: null, messaging_deadline: future(),
            }];
          return f.backend.rpc(name, args);
        },
      };
      await deliverNotifications(backend, async (_, reply) => {
        sent.push(reply);
        return "provider-link";
      }, "https://churru.example.test");
      assert.equal(sent.length, 1);
      assert.equal(sent[0].urlButton?.title,
        event === "feedback_requested" ? "Calificar mi pedido" : "Ver mi pedido");
      assert.deepEqual(f.snapshot.session.context.prompt, prompt);
      if (rated) order.feedback = { experience: 5, taste: 5 };
      for (const text of ["hola", "gracias"]) {
        const [reply] = await processMessage(f.backend, input(text));
        assert.match(reply.text, event === "confirmed"
          ? /Pedido #00001/
          : /Bienvenido|bueno tenerte de vuelta/);
        assert.doesNotMatch(reply.text, /Elige una opción para continuar|Ver opciones/);
        assert.equal(f.snapshot.session.state, event === "confirmed" ? "order" : "welcome");
        assert.ok(reply.choices?.every((c) => c.value !== "home") ?? true);
      }
      if (event === "confirmed") {
        const [reply] = await processMessage(f.backend, input("PEDIDOS"));
        assert.match(reply.text, /Pedido #00001/);
      }
    }
  }
});

test("terminal order prompts are cleared before greetings and old recovery actions", async () => {
  for (const status of ["completed", "cancelled", "rejected", "expired"]) {
    for (const text of ["hola", "otra cosa", "CONTINUAR"]) {
      const f = fake();
      await build(f);
      await choose(f.backend, f.snapshot, "checkout");
      await choose(f.backend, f.snapshot, "method:cash");
      f.snapshot.orders[0].status = status;
      const [reply] = await processMessage(f.backend, input(text, text === "CONTINUAR"));
      assert.match(reply.text, /Bienvenido/);
      assert.doesNotMatch(reply.text, /Ver opciones|Confirma tu pedido|Pedido #00001/);
      assert.equal(f.snapshot.session.context.orderId, undefined);
      assert.equal(f.calls.filter((c) => c.name === "bot_confirm_cash").length, 0);
    }
  }
});

test("a single required confirmation still waits while an optional saved URL does not", async () => {
  const f = fake();
  f.catalog.payment_methods = ["cash"];
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  assert.equal(f.snapshot.session.context.prompt!.choices!.length, 1);
  const [notice] = await processMessage(f.backend, input("hola"));
  assert.match(notice.text, /Elige una opción para continuar/);
  await choose(f.backend, f.snapshot, "cash_confirm");
  f.snapshot.session.context.prompt = {
    text: "Sigue tu pedido",
    urlButton: { title: "Ver mi pedido", url: "https://churru.example.test/track/test" },
  };
  const [reply] = await processMessage(f.backend, input("hola"));
  assert.match(reply.text, /Pedido #00001/);
  assert.equal(f.snapshot.session.context.orderId, "order");
  assert.doesNotMatch(reply.text, /Ver opciones/);
});

test("multiple active orders remain accessible without exposing finished orders", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  f.snapshot.orders.push(
    { ...structuredClone(f.snapshot.orders[0]), id: "second", order_number: 2 },
    {
      ...structuredClone(f.snapshot.orders[0]),
      id: "past",
      order_number: 99,
      status: "completed",
    },
  );
  const [reply] = await processMessage(f.backend, input("PEDIDOS"));
  assert.doesNotMatch(reply.text, /#99/);
  assert.deepEqual(
    reply.choices
      ?.filter((c) => c.value.startsWith("order:"))
      .map((c) => c.title),
    ["Pedido #00001", "Pedido #00002"],
  );
  await choose(f.backend, f.snapshot, "order:second");
  assert.equal(f.snapshot.session.context.orderId, "second");
});

test("saved history selectors and terminal order prompts cannot reopen past receipts", async () => {
  const f = fake();
  await build(f);
  f.snapshot.last_order_items = structuredClone(
    f.snapshot.session.context.items!,
  );
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:cash");
  f.snapshot.orders[0].status = "completed";
  const oldPrompt: Reply = {
    text: "Tus pedidos recientes: Pedido #00001",
    choices: [{ id: "past-choice", value: "order:order", title: "Pedido #00001" }],
  };
  f.snapshot.session.state = "orders";
  f.snapshot.session.context.prompt = oldPrompt;
  let [reply] = await processMessage(f.backend, input("CONTINUAR"));
  assert.doesNotMatch(reply.text, /#1|recientes/);
  assert.ok(reply.choices?.every((c) => !c.value.startsWith("order:")));
  f.snapshot.session.state = "orders";
  f.snapshot.session.context.prompt = oldPrompt;
  [reply] = await processMessage(f.backend, input("past-choice", true));
  assert.doesNotMatch(reply.text, /#1|recientes/);
  f.snapshot.session.state = "order";
  f.snapshot.session.context.orderId = "order";
  f.snapshot.session.context.prompt = { text: "Pedido #00001 · Entregado" };
  [reply] = await processMessage(f.backend, input("CONTINUAR"));
  assert.doesNotMatch(reply.text, /#1|Entregado/);
  await choose(f.backend, f.snapshot, "repeat");
  assert.equal(f.snapshot.session.state, "review");
  assert.deepEqual(
    f.calls.filter((c) => c.name === "quote_cart").at(-1)?.args.p_items,
    f.snapshot.last_order_items,
  );
});

test("information stays off the purchase path and unstaffed help is absent throughout checkout", async () => {
  const f = fake();
  const [welcome] = await processMessage(f.backend, input("HOLA"));
  assert.ok(welcome.choices?.every((c) => c.value !== "info"));
  await choose(f.backend, f.snapshot, "more");
  await choose(f.backend, f.snapshot, "info");
  await choose(f.backend, f.snapshot, "new");
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const product of ["cheese", "cheese", "drink", "sauce", "sauce"])
    await choose(f.backend, f.snapshot, `product:${product}`);
  for (const value of ["checkout", "method:zelle", "paid"]) {
    const [reply] = await choose(f.backend, f.snapshot, value);
    assert.ok(reply.choices?.every((c) => c.value !== "info") ?? true);
  }
  await processMessage(f.backend, input("Titular de prueba"));
  assert.ok(
    f.snapshot.session.context.prompt?.choices?.every(
      (c) => c.value !== "help",
    ),
  );
  assert.equal(f.snapshot.session.human_requested, false);
  await processMessage(f.backend, input("INICIO"));
  await processMessage(f.backend, input("INFO"));
  await choose(f.backend, f.snapshot, "current");
  assert.equal(f.snapshot.session.state, "order");
});

test("greetings are anonymous and returning buyers get a distinct welcome", async () => {
  const f = fake();
  f.snapshot.customer.name = "Private Customer Name";
  const [first] = await processMessage(f.backend, input("hola"));
  assert.match(first.text, /Bienvenido/);
  assert.doesNotMatch(first.text, /Private Customer Name/);
  f.snapshot.last_order_items = [
    { combo_id: "combo", quantity: 1, selections: [] },
  ];
  const [again] = await processMessage(f.backend, input("INICIO"));
  assert.match(again.text, /bueno tenerte de vuelta/);
  assert.doesNotMatch(again.text, /Bienvenido|Private Customer Name/);
  assert.match(again.text, /Estamos abiertos/);
});

test("a cleared chat recovers the welcome through visible native buttons without typing commands", async () => {
  const f = fake();
  const [original] = await processMessage(f.backend, input("hola"));
  // Local WhatsApp history is gone; only the bot's durable session survives.
  const [recovered] = await processMessage(f.backend, input("hola"));
  assert.deepEqual(recovered.choices?.map((c) => c.title), original.choices?.map((c) => c.title));
  assert.equal(recovered.text, original.text);
  assert.doesNotMatch(recovered.text, /Ver opciones/);
  const payloads = messagePayloads("+15550000999", recovered, "https://churru.example.test");
  assert.equal(payloads.length, 1);
  const payload = payloads[0] as {
    interactive: { type: string; action: { buttons: { reply: { id: string } }[] } };
  };
  assert.equal(payload.interactive.type, "button");
  assert.equal(payload.interactive.action.buttons.length, 3);
  await processMessage(
    f.backend,
    input(payload.interactive.action.buttons[0].reply.id, true),
  );
  assert.equal(f.snapshot.session.state, "combo");
});

test("visible recovery exits preserve a partial draft, existing bag and active orders", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "add");
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  f.snapshot.orders.push({
    id: "active-order", order_number: 24, status: "confirmed",
    kitchen_status: "queued", payment_status: "paid",
  } as Order);
  const before = structuredClone(f.snapshot.session.context);
  const orders = structuredClone(f.snapshot.orders);
  const state = f.snapshot.session.state;
  const [notice] = await processMessage(f.backend, input("hola"));
  assert.equal(notice.choices?.length, 2);
  const [resumed] = await processMessage(f.backend, input(notice.choices![0].id, true));
  assert.deepEqual(resumed, before.prompt);
  assert.deepEqual(f.snapshot.session.context.draft, before.draft);
  assert.deepEqual(f.snapshot.session.context.items, before.items);
  const [home] = await processMessage(f.backend, input(notice.choices![1].id, true));
  assert.equal(f.snapshot.session.state, "welcome");
  assert.deepEqual(f.snapshot.session.context.draft, before.draft);
  assert.deepEqual(f.snapshot.session.context.items, before.items);
  assert.deepEqual(f.snapshot.orders, orders);
  assert.ok(home.choices?.some((c) => c.value === "bag"));
  assert.ok(home.choices?.some((c) => c.value === "orders"));
  await choose(f.backend, f.snapshot, "bag");
  assert.equal(f.snapshot.session.state, state);
  assert.deepEqual(f.snapshot.session.context.draft, before.draft);
});

test("text-entry nudges also offer visible recovery without interpreting buttons as customer data", async () => {
  const f = fake();
  await build(f);
  await choose(f.backend, f.snapshot, "checkout");
  await choose(f.backend, f.snapshot, "method:zelle");
  await choose(f.backend, f.snapshot, "paid");
  const prompt = structuredClone(f.snapshot.session.context.prompt);
  const [notice] = await processMessage(f.backend, input("hola"));
  assert.match(notice.text, /nombre completo/);
  assert.deepEqual(notice.choices?.map((c) => c.title), ["Ver opciones", "Inicio"]);
  const [resumed] = await processMessage(f.backend, input(notice.choices![0].id, true));
  assert.deepEqual(resumed, prompt);
  assert.equal(f.snapshot.session.state, "payer");
  const [typedLabel] = await processMessage(f.backend, input("Ver opciones"));
  assert.deepEqual(typedLabel, prompt);
  assert.equal(f.calls.filter((c) => c.name === "bot_declare_zelle").length, 0);
  await processMessage(f.backend, input(notice.choices![1].id, true));
  assert.equal(f.snapshot.session.state, "welcome");
  assert.equal(f.snapshot.orders[0].status, "awaiting_payment");
  assert.equal(f.calls.filter((c) => c.name === "bot_declare_zelle").length, 0);
});

test("recovery navigation obeys session expiry and customer blocking", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  const [notice] = await processMessage(f.backend, input("hola"));
  f.snapshot.session.expires_at = new Date(Date.now() - 1000).toISOString();
  const [restarted] = await processMessage(f.backend, input(notice.choices![0].id, true));
  assert.match(restarted.text, /Bienvenido/);
  assert.equal(f.snapshot.session.state, "welcome");
  f.snapshot.customer.blocked = true;
  const [blocked] = await processMessage(f.backend, input(notice.choices![0].id, true));
  assert.match(blocked.text, /No puedes realizar nuevos pedidos/);
  assert.equal(blocked.choices, undefined);
  assert.deepEqual(await processMessage(f.backend, input(notice.choices![1].id, true)), []);
});

test("optional navigation never demands a response to old choices", async () => {
  for (const command of ["hola", "MENU", "INFO", "PEDIDOS"]) {
    const f = fake();
    await processMessage(f.backend, input(command));
    for (const text of ["hola", "¿Qué tal?", "hola!"]) {
      const [reply] = await processMessage(f.backend, input(text));
      assert.match(reply.text, /Bienvenido/);
      assert.doesNotMatch(reply.text, /Ver opciones|Elige una opción para continuar/);
      assert.ok(reply.choices?.some((c) => c.value === "new"));
    }
    await choose(f.backend, f.snapshot, "new");
    assert.equal(f.snapshot.session.state, "combo");
  }
});

test("greeting during first or second churro selection cannot restart or discard the draft", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  for (let slot = 0; slot < 2; slot++) {
    const before = structuredClone(f.snapshot.session.context);
    for (const text of ["hola", "otra cosa"]) {
      const [reply] = await processMessage(f.backend, input(text));
      assert.match(reply.text, /Ver opciones/);
      assert.equal(reply.image, undefined);
      assert.deepEqual(f.snapshot.session.context.draft, before.draft);
      assert.deepEqual(f.snapshot.session.context.prompt, before.prompt);
    }
    await choose(f.backend, f.snapshot, "product:cheese");
  }
  assert.match(f.snapshot.session.context.prompt!.text, /bebida/);
});

test("blocked customers receive one notice and no menu even after conversation expiry", async () => {
  const f = fake();
  await build(f);
  f.snapshot.customer.blocked = true;
  const menus = f.calls.filter((c) => c.name === "get_menu").length;
  const [first] = await processMessage(f.backend, input("hola"));
  assert.match(first.text, /No puedes realizar nuevos pedidos/);
  assert.equal(first.choices, undefined);
  assert.equal(f.calls.filter((c) => c.name === "get_menu").length, menus);
  assert.deepEqual(await processMessage(f.backend, input("PEDIDO")), []);
  f.snapshot.session.expires_at = new Date(Date.now() - 1000).toISOString();
  assert.deepEqual(await processMessage(f.backend, input("hola")), []);
  assert.equal(f.snapshot.orders.length, 0);
  f.snapshot.customer.blocked = false;
  const [unblocked] = await processMessage(f.backend, input("hola"));
  assert.match(unblocked.text, /Bienvenido/);
  assert.ok(unblocked.choices?.some((c) => c.value === "new"));
});

test("feedback sends the rating poster once before experience and preserves both five-point selectors", () => {
  const reply = feedbackPrompt("owned-order", 24, "experience");
  assert.equal(reply.choices?.length, 5);
  assert.deepEqual(
    reply.choices?.map((c) => c.id),
    [1, 2, 3, 4, 5].map((n) => `rate:owned-order:experience:${n}`),
  );
  assert.ok(reply.choices?.every((c) => Array.from(c.title).length <= 24));
  const native = messagePayloads(
    "15550000999",
    reply,
    "https://churru.example.test",
  );
  assert.equal(native.length, 2);
  assert.equal(native[0].type, "image");
  assert.deepEqual(native[0].image, {
    link: "https://churru.example.test/poster-rating.PNG",
  });
  assert.equal(
    (native[1] as { interactive: { type: string } }).interactive.type,
    "list",
  );
  assert.equal(
    (native[1] as { interactive: { body: { text: string } } }).interactive.body.text,
    reply.text,
  );
  const taste = feedbackPrompt("owned-order", 24, "taste");
  assert.equal(taste.introImage, undefined);
  const tastePayloads = messagePayloads("15550000999", taste);
  assert.equal(tastePayloads.length, 1);
  assert.equal(taste.choices?.length, 5);
  assert.equal(tastePayloads[0].type, "interactive");
});

test("rating callbacks preserve an unfinished bag and require no typed response", async () => {
  const f = fake();
  await build(f);
  const before = structuredClone(f.snapshot.session.context);
  const state = f.snapshot.session.state;
  f.snapshot.orders.push({
    id: "delivered",
    order_number: 24,
    status: "completed",
    kitchen_status: "delivered",
  } as Order);
  const backend: Backend = {
    async rpc(name, args) {
      if (name === "bot_rate_order")
        return {
          experience: 5,
          taste:
            (args as { p_dimension: string }).p_dimension === "taste"
              ? 4
              : null,
        };
      return f.backend.rpc(name, args);
    },
  };
  const [taste] = await processMessage(
    backend,
    input("rate:delivered:experience:5", true),
  );
  assert.match(taste.text, /ricos/);
  assert.equal(taste.choices?.length, 5);
  const [thanks] = await processMessage(
    backend,
    input("rate:delivered:taste:4", true),
  );
  assert.match(thanks.text, /Gracias por calificarnos/);
  assert.equal(f.snapshot.session.state, state);
  assert.deepEqual(f.snapshot.session.context.items, before.items);
  assert.deepEqual(f.snapshot.session.context.prompt, before.prompt);
});

test("supplement callbacks select the owning order without destroying a different unfinished bag", async () => {
  const f = fake();
  await build(f);
  const items = structuredClone(f.snapshot.session.context.items);
  f.snapshot.session.context.orderId = "another-order";
  f.snapshot.orders.push({
    id: "partial-order",
    order_number: 24,
    status: "payment_review",
    kitchen_status: "not_queued",
    issues: [
      {
        id: "partial-issue",
        kind: "underpayment",
        public_message: "Remaining balance",
        responded_at: null,
        resolved_at: null,
        details: { received_cents: 1200 },
      },
    ],
  } as Order);
  const backend: Backend = {
    async rpc(name, args) {
      if (name === "bot_respond_issue")
        return { order_id: "partial-order", kind: "underpayment" };
      return f.backend.rpc(name, args);
    },
  };
  const [reply] = await processMessage(
    backend,
    input("issue_paid:partial-issue", true),
  );
  assert.match(reply.text, /debe verificar/);
  assert.equal(f.snapshot.session.context.orderId, "partial-order");
  assert.deepEqual(f.snapshot.session.context.items, items);
});

test("legacy Atrás retreats one selection across churros, drink and sauces without losing earlier steps", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  await chooseLegacy(f.backend, f.snapshot);
  assert.match(f.snapshot.session.context.prompt!.text, /primer churro/);
  assert.deepEqual(f.snapshot.session.context.draft!.selections, []);
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "product:cheese");
  await chooseLegacy(f.backend, f.snapshot);
  assert.match(f.snapshot.session.context.prompt!.text, /segundo churro/);
  assert.deepEqual(f.snapshot.session.context.draft!.selections, [
    { group_id: "churros", product_id: "cheese", quantity: 1 },
  ]);
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "product:drink");
  await chooseLegacy(f.backend, f.snapshot);
  assert.match(f.snapshot.session.context.prompt!.text, /Elige tu bebida/);
  assert.deepEqual(f.snapshot.session.context.draft!.selections, [
    { group_id: "churros", product_id: "cheese", quantity: 2 },
  ]);
  await choose(f.backend, f.snapshot, "product:drink");
  await choose(f.backend, f.snapshot, "product:sauce");
  await chooseLegacy(f.backend, f.snapshot);
  assert.match(f.snapshot.session.context.prompt!.text, /primera salsa/);
  assert.equal(f.snapshot.session.context.draft!.selections.length, 2);
  assert.equal(f.snapshot.orders.length, 0);
  assert.equal(f.calls.filter((c) => c.name === "bot_create_order").length, 0);
});

test("legacy Atrás undoes the actual last flavor for interleaved repeats and compacts only the finished item", async () => {
  const f = fake();
  f.catalog.products.push({
    id: "ham",
    category_id: "churros",
    name: "Churro de jamón",
    available: true,
    unit_total_cents: 500,
  });
  const churros = f.catalog.combos[0].groups[0];
  churros.quantity = 3;
  churros.options.push({ product_id: "ham", unit_total_cents: 500 });
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const product of ["cheese", "ham", "cheese"])
    await choose(f.backend, f.snapshot, `product:${product}`);
  await chooseLegacy(f.backend, f.snapshot);
  assert.deepEqual(f.snapshot.session.context.draft!.selections, [
    { group_id: "churros", product_id: "cheese", quantity: 1 },
    { group_id: "churros", product_id: "ham", quantity: 1 },
  ]);
  await chooseLegacy(f.backend, f.snapshot);
  assert.deepEqual(f.snapshot.session.context.draft!.selections, [
    { group_id: "churros", product_id: "cheese", quantity: 1 },
  ]);
  for (const product of ["ham", "cheese", "drink", "sauce", "sauce"])
    await choose(f.backend, f.snapshot, `product:${product}`);
  assert.equal(f.snapshot.session.state, "review");
  assert.deepEqual(f.snapshot.session.context.items![0].selections, [
    { group_id: "churros", product_id: "cheese", quantity: 2 },
    { group_id: "churros", product_id: "ham", quantity: 1 },
    { group_id: "drinks", product_id: "drink", quantity: 1 },
    { group_id: "sauces", product_id: "sauce", quantity: 2 },
  ]);
});

test("legacy Atrás at the first selection opens the combo picker and preserves other items and accepted orders", async () => {
  const f = fake();
  await build(f);
  const items = structuredClone(f.snapshot.session.context.items);
  const orders = [
    { id: "confirmed", status: "confirmed", kitchen_status: "queued" } as Order,
  ];
  f.snapshot.orders = structuredClone(orders);
  await choose(f.backend, f.snapshot, "add");
  await choose(f.backend, f.snapshot, "combo:combo");
  await chooseLegacy(f.backend, f.snapshot);
  assert.equal(f.snapshot.session.state, "combo");
  assert.deepEqual(f.snapshot.session.context.items, items);
  assert.deepEqual(f.snapshot.orders, orders);
  assert.equal(f.snapshot.session.context.draft!.selections.length, 0);
  assert.deepEqual(f.snapshot.session.context.prompt!.choices?.map((choice) => choice.value), ["combo:combo", "cancel_edit"]);
});

test("legacy Atrás preserves the original edited item until its replacement is complete", async () => {
  const f = fake();
  await build(f);
  f.snapshot.session.context.items![0].quantity = 2;
  const original = structuredClone(f.snapshot.session.context.items);
  await choose(f.backend, f.snapshot, "edit");
  await choose(f.backend, f.snapshot, "item:0");
  await choose(f.backend, f.snapshot, "customize");
  await choose(f.backend, f.snapshot, "confirm_customize");
  await choose(f.backend, f.snapshot, "product:cheese");
  await chooseLegacy(f.backend, f.snapshot);
  await chooseLegacy(f.backend, f.snapshot);
  assert.equal(f.snapshot.session.state, "combo");
  assert.equal(f.snapshot.session.context.editingIndex, 0);
  assert.deepEqual(f.snapshot.session.context.items, original);
  await choose(f.backend, f.snapshot, "combo:combo");
  for (const product of ["cheese", "cheese", "drink", "sauce", "sauce"])
    await choose(f.backend, f.snapshot, `product:${product}`);
  assert.equal(f.snapshot.session.context.items!.length, 1);
  assert.equal(f.snapshot.session.context.items![0].quantity, 2);
});

test("duplicate or stale legacy Atrás callbacks cannot remove an additional selection", async () => {
  const f = fake();
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "product:cheese");
  const back = savedLegacyChoice(f.snapshot);
  assert.ok(back);
  const command = input(back.id, true);
  await processMessage(f.backend, command);
  const draft = structuredClone(f.snapshot.session.context.draft);
  assert.deepEqual(await processMessage(f.backend, command), []);
  await processMessage(f.backend, input(back.id, true));
  assert.deepEqual(f.snapshot.session.context.draft, draft);
  assert.equal(draft!.selections[0].quantity, 1);
});

test("legacy Atrás skips fixed groups and makes the undone non-repeatable choice available again", async () => {
  const f = fake();
  f.catalog.products.push({
    id: "ham",
    category_id: "churros",
    name: "Churro de jamón",
    available: true,
    unit_total_cents: 500,
  });
  const churros = f.catalog.combos[0].groups[0];
  churros.allow_repeats = false;
  churros.options.push({ product_id: "ham", unit_total_cents: 500 });
  f.catalog.combos[0].groups.splice(1, 0, {
    id: "fixed",
    name: "Empaque",
    quantity: 1,
    selection_mode: "fixed",
    allow_repeats: false,
    options: [{ product_id: "package", unit_total_cents: 0 }],
  });
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  await choose(f.backend, f.snapshot, "product:ham");
  assert.match(f.snapshot.session.context.prompt!.text, /bebida/);
  await chooseLegacy(f.backend, f.snapshot);
  assert.match(f.snapshot.session.context.prompt!.text, /segundo churro/);
  assert.ok(
    f.snapshot.session.context.prompt!.choices!.some(
      (c) => c.value === "product:ham",
    ),
  );
  assert.ok(
    f.snapshot.session.context.prompt!.choices!.every(
      (c) => c.value !== "product:cheese",
    ),
  );
});

test("saved legacy navigation remains safe when choices run out but is no longer offered", async () => {
  const f = fake();
  f.catalog.combos[0].groups[0].allow_repeats = false;
  await processMessage(f.backend, input("PEDIDO"));
  await choose(f.backend, f.snapshot, "combo:combo");
  await choose(f.backend, f.snapshot, "product:cheese");
  assert.match(
    f.snapshot.session.context.prompt!.text,
    /No quedan opciones/,
  );
  await chooseLegacy(f.backend, f.snapshot);
  assert.match(f.snapshot.session.context.prompt!.text, /primer churro/);
  f.catalog.combos[0].groups[0].allow_repeats = true;
  await choose(f.backend, f.snapshot, "product:cheese");
  const back = savedLegacyChoice(f.snapshot);
  back.value = "cancel_edit";
  back.title = "Volver al pedido";
  await processMessage(f.backend, input(back.id, true));
  assert.equal(f.snapshot.session.state, "welcome");
  assert.equal(f.snapshot.session.context.draft, undefined);
});
