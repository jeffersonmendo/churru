// Local, disposable PostgreSQL only. Never reset or populate the working DB.
import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { processMessage } from "../bot/service";
import { webCartMessage } from "../lib/cart-handoff";
import { deliverAfterPoster, sendConversationReply } from "../bot/conversation-delivery";
import { posters } from "../bot/posters";
import defaults from "../bot/message-defaults.json";
import type { VehicleSubmission } from "../bot/vehicle-flow";
import { deliverNotifications } from "../bot/notifications";
import { createNotificationDispatcher } from "../bot/notification-dispatcher";
import { issuePreview } from "../lib/order-issues";
import { issueAcknowledgement, issueResolutionText } from "../bot/issues";
import {
  RpcError,
  json,
  type Backend,
  type Inbound,
  type Item,
  type Order,
  type Reply,
  type Snapshot,
} from "../bot/types";

// This suite uses a disposable DB and mocked sends, never the Meta API.
process.env.WHATSAPP_VEHICLE_FLOW_ID = "123456";
const root = resolve(import.meta.dirname, "..");
const container = "supabase_db_churru";
const database = `churru_bot_${randomBytes(6).toString("hex")}`;
let created = false;
function sql(statement: string, db = database) {
  return execFileSync(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-X",
      "-U",
      "postgres",
      "-d",
      db,
      "-v",
      "ON_ERROR_STOP=1",
      "-Atq",
    ],
    {
      input: `\\set VERBOSITY verbose\nset client_min_messages=error;\nset time zone 'America/Los_Angeles';\n${statement}`,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 90_000,
    },
  ).trim();
}
const literal = (value: unknown) =>
  value === null
    ? "NULL"
    : `'${String(typeof value === "object" ? JSON.stringify(value) : value).replace(/'/g, "''")}'`;
const backend: Backend = {
  async rpc(name, args) {
    const params = Object.entries(args ?? {})
      .map(([key, value]) => `${key} => ${literal(value)}`)
      .join(",");
    try {
      return JSON.parse(
        sql(
          `set role service_role; set request.jwt.claims='{"role":"service_role"}'; select api.${name}(${params});`,
        ),
      );
    } catch (error) {
      const stderr = String((error as { stderr?: Buffer }).stderr ?? "");
      const match = stderr.match(/ERROR:\s+([A-Z0-9]{5}):\s+([^\n]+)/);
      if (match) throw new RpcError(match[1], match[2]);
      throw error;
    }
  },
};
const snapshot = async (phone: string) =>
  (await backend.rpc("bot_customer_context", {
    p_phone: phone,
  })) as unknown as Snapshot;
const message = (phone: string, text: string, action = false): Inbound => ({
  id: `integration:${randomUUID()}`,
  phone,
  timestamp: new Date().toISOString(),
  text,
  action,
});
const send = (phone: string, text: string) =>
  processMessage(backend, message(phone, text));
async function submitVehicle(phone: string, data: Partial<VehicleSubmission>) {
  const current = await snapshot(phone);
  assert.ok(current.session.context.prompt?.vehicleForm);
  return processMessage(backend, { ...message(phone, "", true), vehicleForm: {
    flow_token: current.session.context.prompt.vehicleForm.token, ...data,
  } });
}
function staffRpc(name: string, args: Record<string, unknown>) {
  const params = Object.entries(args)
    .map(([key, value]) => `${key} => ${literal(value)}`)
    .join(",");
  return JSON.parse(
    sql(
      `set role authenticated; set request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000001"}'; select api.${name}(${params});`,
    ),
  );
}
const reportIssue = (
  order: Order,
  kind: string,
  extra: Record<string, unknown> = {},
) =>
  staffRpc("admin_report_issue", {
    p_key: `report:${randomUUID()}`,
    p_order: order.id,
    p_kind: kind,
    ...extra,
  });
async function flushNotifications() {
  const sent: { phone: string; reply: Reply }[] = [];
  const dispatcher = createNotificationDispatcher({
    backend,
    send: async (phone, reply) => {
      sent.push({ phone, reply });
      return `test-provider:${randomUUID()}`;
    },
    appUrl: "https://churru.example.test",
    maxNotifications: 100,
    maxDurationMs: 60_000,
  });
  await dispatcher.flush();
  return sent;
}
async function choice(phone: string, prefix: string) {
  const current = await snapshot(phone);
  const option = current.session.context.prompt?.choices?.find((c) =>
    c.value.startsWith(prefix),
  );
  assert.ok(
    option,
    `Missing choice ${prefix} in ${current.session.state}: ${current.session.context.prompt?.text}`,
  );
  return processMessage(backend, message(phone, option.id, true));
}
function cartItems(quantity = 1): Item[] {
  return [
    {
      combo_id: "30000000-0000-0000-0000-000000000001",
      quantity,
      selections: [
        {
          group_id: "40000000-0000-0000-0000-000000000001",
          product_id: "20000000-0000-0000-0000-000000000001",
          quantity: 2,
        },
        {
          group_id: "40000000-0000-0000-0000-000000000002",
          product_id: "20000000-0000-0000-0000-000000000004",
          quantity: 1,
        },
        {
          group_id: "40000000-0000-0000-0000-000000000003",
          product_id: "20000000-0000-0000-0000-000000000099",
          quantity: 2,
        },
      ],
    },
  ];
}
async function build(phone: string, method: string) {
  await send(phone, "PEDIDO");
  await choice(phone, "combo:");
  for (let i = 0; i < 5; i++) await choice(phone, "product:");
  await choice(phone, "checkout");
  await choice(phone, `method:${method}`);
  return (await snapshot(phone)).orders[0];
}
async function declaredZelle(phone: string) {
  await send(phone, "INICIO");
  const quote = (await backend.rpc("quote_cart", {
    p_items: json(cartItems()),
  })) as { fingerprint: string };
  const created = (await backend.rpc("bot_create_order", {
    p_key: randomUUID(),
    p_phone: phone,
    p_items: json(cartItems()),
    p_quote_fingerprint: quote.fingerprint,
    p_payment_method: "zelle",
    p_tracking_token: randomBytes(32).toString("base64url"),
  })) as { order_id: string };
  await backend.rpc("bot_declare_zelle", {
    p_key: randomUUID(),
    p_phone: phone,
    p_order: created.order_id,
    p_payer_name: `Guided Payer ${phone}`,
    p_amount_cents: 1500,
  });
  return (await snapshot(phone)).orders[0];
}
before(
  () => {
    sql(`create database "${database}" template template0;`, "postgres");
    created = true;
    sql(
      "create schema auth; create table auth.users(id uuid primary key,email text); create schema extensions;",
    );
    for (const file of readdirSync(
      resolve(root, "supabase/migrations"),
    ).sort()) {
      if (
        !file.endsWith(".sql") ||
        /_(scheduler|product_images|brand_images|staff_realtime)\.sql$/.test(
          file,
        )
      )
        continue;
      sql(readFileSync(resolve(root, "supabase/migrations", file), "utf8"));
    }
    const fixtures = resolve(root, "supabase/tests/fixtures");
    for (const file of ["018_contextual_issue_messages.test.sql", "019_contextual_service_cards.test.sql", "021_concise_customer_input_prompts.test.sql"]) {
      const contracts = readFileSync(resolve(root, "supabase/tests", file), "utf8")
        .replace("\\ir fixtures/backend.inc", () => readFileSync(resolve(fixtures, "backend.inc"), "utf8"))
        .replace("\\ir catalog.inc", () => readFileSync(resolve(fixtures, "catalog.inc"), "utf8"));
      const tap = sql(contracts);
      assert.doesNotMatch(tap, /not ok/, tap);
    }
    sql(
      readFileSync(resolve(fixtures, "backend.inc"), "utf8").replace(
        "\\ir catalog.inc",
        readFileSync(resolve(fixtures, "catalog.inc"), "utf8"),
      ),
    );
  },
  { timeout: 120_000 },
);
after(() => {
  if (created) sql(`drop database "${database}" with (force);`, "postgres");
});

test("real persisted sessions recover missing chat options through buttons without losing a draft", async () => {
  const phone = "+15550000820";
  const [original] = await send(phone, "hola");
  const [recovered] = await send(phone, "hola");
  assert.deepEqual(
    recovered.choices?.map((c) => c.title),
    original.choices?.map((c) => c.title),
  );
  assert.equal(recovered.text, original.text);
  assert.doesNotMatch(recovered.text, /Ver opciones/);
  await choice(phone, "new");
  await choice(phone, "combo:");
  await choice(phone, "product:");
  const before = await snapshot(phone);
  const [reminder] = await send(phone, "hola");
  const [resumed] = await processMessage(
    backend,
    message(phone, reminder.choices![0].id, true),
  );
  assert.deepEqual(resumed, before.session.context.prompt);
  await processMessage(backend, message(phone, reminder.choices![1].id, true));
  const home = await snapshot(phone);
  assert.equal(home.session.state, "welcome");
  assert.deepEqual(home.session.context.draft, before.session.context.draft);
  assert.deepEqual(home.orders, []);
  await choice(phone, "bag");
  const continued = await snapshot(phone);
  assert.equal(continued.session.state, "selection");
  assert.deepEqual(
    continued.session.context.draft,
    before.session.context.draft,
  );
});

test("real stock shortages remain visible but unselectable in every product selector", async () => {
  const phone = "+15550000821";
  const churro = "20000000-0000-0000-0000-000000000002";
  const drink = "20000000-0000-0000-0000-000000000007";
  const sauce = "20000000-0000-0000-0000-000000000098";
  const sauceGroup = "40000000-0000-0000-0000-000000000003";
  const stocks = JSON.parse(
    sql(
      `select jsonb_object_agg(product_id,on_hand) from churru_private.stock where product_id in (${literal(churro)},${literal(drink)});`,
    ),
  ) as Record<string, number>;
  sql(`update churru_private.stock set on_hand=0 where product_id in (${literal(churro)},${literal(drink)});
    insert into churru_private.products(id,category_id,sku,name,sale_price_cents)
      values(${literal(sauce)},'10000000-0000-0000-0000-000000000003','TEST-SOLD-OUT-SAUCE','Salsa de maíz',100);
    insert into churru_private.stock(product_id,on_hand) values(${literal(sauce)},0);
    insert into churru_private.combo_options(group_id,product_id) values(${literal(sauceGroup)},${literal(sauce)});`);
  try {
    await send(phone, "PEDIDO");
    await choice(phone, "combo:");
    for (const [id, name, selections] of [
      [
        churro,
        "Jamón con queso",
        [
          "20000000-0000-0000-0000-000000000001",
          "20000000-0000-0000-0000-000000000001",
        ],
      ],
      [drink, "Maltín Polar", ["20000000-0000-0000-0000-000000000004"]],
      [
        sauce,
        "Salsa de maíz",
        [
          "20000000-0000-0000-0000-000000000099",
          "20000000-0000-0000-0000-000000000099",
        ],
      ],
    ] as const) {
      for (const selected of selections) {
        const prompt = (await snapshot(phone)).session.context.prompt!;
        assert.ok(
          prompt.text
            .split("\n")
            .some((line) => line.includes(name) && line.includes("Agotado")),
        );
        assert.ok(prompt.choices?.every((c) => c.value !== `product:${id}`));
        await choice(phone, `product:${selected}`);
      }
    }
    assert.equal((await snapshot(phone)).session.state, "review");
    assert.deepEqual((await snapshot(phone)).orders, []);
  } finally {
    for (const [id, onHand] of Object.entries(stocks))
      sql(
        `update churru_private.stock set on_hand=${onHand} where product_id=${literal(id)};`,
      );
    sql(`delete from churru_private.combo_options where product_id=${literal(sauce)};
      delete from churru_private.stock where product_id=${literal(sauce)};
      delete from churru_private.products where id=${literal(sauce)};`);
  }
});

test("real JSONB sessions send drink options directly without a poster receipt", async () => {
  const phone = "+15550000870";
  await send(phone, "PEDIDO");
  await choice(phone, "combo:");
  await choice(phone, "product:20000000-0000-0000-0000-000000000001");
  const [reply] = await choice(phone, "product:20000000-0000-0000-0000-000000000001");
  assert.equal(reply.image, undefined);
  assert.equal(reply.introImage, undefined);
  const sent: Reply[] = [];
  let callbackData = "";
  const sender = async (_phone: string, actual: Reply, _deadline: number, callback?: string) => {
    sent.push(actual);
    if (callback) callbackData = callback;
    return `provider-${sent.length}`;
  };
  await sendConversationReply(sender, phone, reply, Date.now() + 10000);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], reply);
  assert.ok(sent[0].choices?.length);
  assert.equal(callbackData, "");
  const draft = (await snapshot(phone)).session.context.draft;
  await deliverAfterPoster(backend, sender, { phone, callbackData });
  assert.equal(sent.length, 1);
  assert.deepEqual((await snapshot(phone)).session.context.draft, draft);
  const [resumed] = await send(phone, "CONTINUAR");
  assert.deepEqual(resumed, reply);
});

test("real quote includes idle-kitchen preparation, scales with cart size and keeps prices/cost privacy", async () => {
  const one = literal(cartItems());
  const full = literal(cartItems(4));
  const large = literal(cartItems(5));
  const result = JSON.parse(
    sql(`select jsonb_build_object(
    'queue_seconds',extract(epoch from (churru_private.estimate_ready()-now())),
    'one_seconds',extract(epoch from ((api.quote_cart(${one})->>'estimated_ready_at')::timestamptz-now())),
    'full_seconds',extract(epoch from ((api.quote_cart(${full})->>'estimated_ready_at')::timestamptz-now())),
    'large_seconds',extract(epoch from ((api.quote_cart(${large})->>'estimated_ready_at')::timestamptz-now())),
    'fingerprint_unchanged',api.quote_cart(${one})->>'fingerprint'=churru_private.build_quote(${one})->>'fingerprint',
    'private_cost_exposed',api.quote_cart(${one})::text ~ 'cost_cents|components'
  );`),
  );
  assert.equal(result.queue_seconds, 60);
  assert.equal(result.one_seconds, 420);
  assert.equal(result.full_seconds, 420);
  assert.equal(result.large_seconds, 780);
  assert.equal(result.fingerprint_unchanged, true);
  assert.equal(result.private_cost_exposed, false);
  assert.equal(sql("select count(*) from churru_private.orders;"), "0");
  assert.equal(sql("select sum(reserved) from churru_private.stock;"), "0");
});

test("real RPC flow: cash acceptance, kitchen progression, pickup and tracking", async () => {
  const phone = "+15550000801";
  const order = await build(phone, "cash");
  assert.equal(order.status, "awaiting_payment");
  assert.equal(order.total_cents, 1500);
  assert.ok(order.tracking_token);
  assert.equal(
    sql(
      `select reserved from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001';`,
    ),
    "2",
  );
  await choice(phone, "cash_confirm");
  assert.equal((await snapshot(phone)).orders[0].kitchen_status, "queued");
  assert.equal(
    sql(
      `select committed from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001';`,
    ),
    "2",
  );
  sql(`set role authenticated; set request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000001"}';
    select api.admin_advance_order('integration-prepare-001',${literal(order.id)},'preparing');
    select api.admin_advance_order('integration-packing-001',${literal(order.id)},'packing');
    select api.admin_advance_order('integration-ready-001',${literal(order.id)},'ready');`);
  await send(phone, "PEDIDOS");
  const state = await snapshot(phone);
  assert.match(state.session.context.prompt!.text, /Listo/);
  assert.equal(
    state.session.context.prompt!.text.includes(order.tracking_token!),
    false,
  );
  await choice(phone, "arrive");
  await submitVehicle(phone, { color: "blue", brand: "toyota", model: "Corolla" });
  assert.equal(
    sql(
      `select vehicle_description from churru_private.orders where id=${literal(order.id)};`,
    ),
    "Toyota Corolla Azul",
  );
});

test("real RPC flow: Zelle never verifies bank funds; pending payer survives session reset", async () => {
  const phone = "+15550000802";
  const order = await build(phone, "zelle");
  await choice(phone, "paid");
  await send(phone, "Jane Test");
  let current = await snapshot(phone);
  assert.equal(current.orders[0].status, "payment_review");
  assert.ok(current.orders[0].pending_declaration_id);
  assert.equal(
    sql(
      `select count(*) from churru_private.payment_receipts where order_id=${literal(order.id)};`,
    ),
    "0",
  );
  sql(
    `update churru_private.bot_sessions set context='{}',state='welcome' where customer_id=(select id from churru_private.customers where whatsapp_phone=${literal(phone)});`,
  );
  await send(phone, "PEDIDOS");
  await choice(phone, "correct");
  await send(phone, "Correct Test Payer");
  current = await snapshot(phone);
  assert.equal(
    sql(
      `select payer_name from churru_private.payment_declarations where id=${literal(current.orders[0].pending_declaration_id)};`,
    ),
    "Correct Test Payer",
  );
  assert.equal(current.customer.last_verified_payer, null);
  assert.equal(current.orders[0].tracking_token, order.tracking_token);
});

test("real RPC flow: web handoff retains bag and requires current price approval", async () => {
  const phone = "+15550000803";
  const token = randomBytes(32).toString("base64url");
  const items = cartItems();
  await backend.rpc("create_cart", { p_token: token, p_items: json(items) });
  await send(phone, `CHURRU:${token}`);
  assert.equal((await snapshot(phone)).session.state, "review");
  await choice(phone, "checkout");
  sql(
    "update churru_private.products set sale_price_cents=600 where sku='DR-COKE';",
  );
  const rejected = await choice(phone, "method:cash");
  assert.match(rejected[0].text, /aprobar un nuevo total/);
  assert.equal((await snapshot(phone)).orders.length, 0);
  await send(phone, "RETOMAR");
  await choice(phone, "checkout");
  await choice(phone, "method:cash");
  const createdOrder = (await snapshot(phone)).orders[0];
  assert.equal(createdOrder.total_cents, 1600);
  assert.equal(
    sql(
      `select source from churru_private.orders where id=${literal(createdOrder.id)};`,
    ),
    "web",
  );
  sql(
    "update churru_private.products set sale_price_cents=500 where sku='DR-COKE';",
  );
});

test("web references expire before first claim, bind one customer and atomically create only one order", async () => {
  const phone = "+15550000751";
  const otherPhone = "+15550000752";
  const expiredToken = randomBytes(32).toString("base64url");
  const token = randomBytes(32).toString("base64url");
  const items = cartItems();
  await send(phone,"hola");
  await send(otherPhone,"hola");
  await backend.rpc("create_cart",{p_token:expiredToken,p_items:json(items)});
  sql(`update churru_private.carts set expires_at=now()-interval '1 minute' where token_hash=churru_private.validate_token(${literal(expiredToken)});`);
  await assert.rejects(backend.rpc("bot_claim_cart",{p_phone:phone,p_token:expiredToken}),/Cart expired/);
  const expiredReply = await send(phone,`Continuar ${expiredToken}`);
  assert.match(expiredReply[0].text,/referencia venció/);
  assert.equal((await snapshot(phone)).orders.length,0);
  await backend.rpc("create_cart",{p_token:token,p_items:json(items)});
  await send(phone,`Continuar ${token}`);
  assert.equal((await snapshot(phone)).session.context.webCartToken,token);
  await send(phone,"Continuar al pago");
  assert.equal((await snapshot(phone)).session.state,"method","Ordinary payment navigation is not parsed as a cart reference");
  await assert.rejects(backend.rpc("bot_claim_cart",{p_phone:otherPhone,p_token:token}),/Cart unavailable/);
  const quote = await backend.rpc("quote_cart",{p_items:json(items)}) as {fingerprint:string};
  // Once transferred into chat, the reference TTL does not end that checkout.
  sql(`update churru_private.carts set expires_at=now()-interval '1 minute' where token_hash=churru_private.validate_token(${literal(token)});`);
  const args = {p_phone:phone,p_cart_token:token,p_items:json(items),p_quote_fingerprint:quote.fingerprint,p_payment_method:"cash",p_tracking_token:randomBytes(32).toString("base64url")};
  const concurrentCheckout = (key: string) => new Promise<{order_id:string}>((resolve,reject) => {
    const child = spawn("docker",["exec","-i",container,"psql","-X","-U","postgres","-d",database,"-v","ON_ERROR_STOP=1","-Atq"]);
    let output = ""; let errors = "";
    child.stdout.on("data",(chunk) => { output += String(chunk); });
    child.stderr.on("data",(chunk) => { errors += String(chunk); });
    child.on("error",reject);
    child.on("close",(code) => { if(code !== 0) reject(new Error(errors)); else { try { resolve(JSON.parse(output.trim())); } catch(error) { reject(error); } } });
    const parameters = Object.entries({...args,p_key:key}).map(([name,value]) => `${name} => ${literal(value)}`).join(",");
    // Independent database connections genuinely race on the same cart row.
    child.stdin.end(`set role service_role; set request.jwt.claims='{"role":"service_role"}'; begin; select api.bot_checkout_cart(${parameters}); select pg_sleep(0.2); commit;`);
  });
  const [one,two] = await Promise.all([concurrentCheckout(`web-one:${randomUUID()}`),concurrentCheckout(`web-two:${randomUUID()}`)]);
  assert.equal(one.order_id,two.order_id);
  assert.equal((await snapshot(phone)).orders.length,1);
  const recovered = await backend.rpc("bot_claim_cart",{p_phone:phone,p_token:token}) as {order_id:string};
  assert.equal(recovered.order_id,one.order_id);
  const repeats = await send(phone,`Continuar ${token}`);
  assert.match(repeats[0].text,/Pedido #/);
  assert.equal((await snapshot(phone)).orders.length,1);
  assert.equal((await snapshot(phone)).session.context.items?.length,1,"Reopening an existing order does not destroy an unfinished bag");
  await assert.rejects(backend.rpc("bot_checkout_cart",{...args,p_phone:otherPhone,p_key:`wrong-owner:${randomUUID()}`}),/Cart unavailable/);
  assert.equal(sql("select has_function_privilege('anon','api.bot_checkout_cart(text,text,text,jsonb,text,text,text)','execute');"),"f");
});

test("real worker renders notifications and records provider IDs without contacting WhatsApp", async () => {
  const sent: Reply[] = [];
  for (let i = 0; i < 30; i++) {
    const count = await deliverNotifications(
      backend,
      async (_, reply) => {
        sent.push(reply);
        return `test-provider:${randomUUID()}`;
      },
      "http://localhost:3000",
    );
    if (!count) break;
  }
  assert.equal(sent.length, 1);
  assert.ok(sent.every((reply) => !reply.text.includes("/track/")));
  assert.ok(sent.every((reply) => reply.urlButton?.url.includes("/track/")));
  assert.ok(sent.every((reply) => reply.urlButton?.url.endsWith("?lang=es")));
  assert.ok(
    sent.every(
      (reply) => !reply.choices?.some((c) => c.id.startsWith("arrive:")),
    ),
  );
  assert.equal(
    sql(
      "select count(*) from churru_private.notification_outbox where status='sent';",
    ),
    String(sent.length),
  );
  assert.equal(
    sql(
      "select count(*) from churru_private.notification_outbox where status='uncertain';",
    ),
    "0",
  );
});

test("bot context capability is backend-only and cannot expose another customer's tokens", async () => {
  assert.throws(
    () =>
      sql(
        "set role anon; set request.jwt.claims='{}'; select api.bot_customer_context('+15550000801');",
      ),
    /Command failed/,
  );
  const a = await snapshot("+15550000801"),
    b = await snapshot("+15550000802");
  assert.notEqual(a.orders[0].tracking_token, b.orders[0].tracking_token);
  assert.equal(
    a.orders.some((o: Order) => o.id === b.orders[0].id),
    false,
  );
  sql(
    `update churru_private.tracking_tokens set revoked_at=now() where order_id=${literal(a.orders[0].id)};`,
  );
  assert.equal((await snapshot("+15550000801")).orders[0].tracking_token, null);
});

test("verified Zelle acceptance emits one notification, not payment plus acceptance duplicates", async () => {
  const phone = "+15550000802";
  const order = (await snapshot(phone)).orders[0];
  assert.equal(order.status, "payment_review");
  sql(`set role authenticated; set request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000001"}';
    select api.admin_record_payment('integration-verify-zelle',${literal(order.id)},${order.total_cents},${literal(order.pending_declaration_id)},'Correct Test Payer',current_date);`);
  const current = (await snapshot(phone)).orders[0];
  assert.equal(current.kitchen_status, "queued");
  assert.equal(
    sql(
      `select extract(epoch from ((api.quote_cart(${literal(cartItems(4))})->>'estimated_ready_at')::timestamptz-now()));`,
    ),
    "780.000000",
  );
  assert.equal(current.payment_status, "paid");
  assert.equal(
    sql(
      `select count(*) from churru_private.order_events where order_id=${literal(order.id)} and event_type in ('confirmed','payment_verified');`,
    ),
    "2",
  );
  assert.equal(
    sql(
      `select status from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id where ob.order_id=${literal(order.id)} and e.event_type='payment_verified';`,
    ),
    "skipped",
  );
  const sent: Reply[] = [];
  await deliverNotifications(
    backend,
    async (_, reply) => {
      sent.push(reply);
      return `test-provider:${randomUUID()}`;
    },
    "https://example.ts.net",
  );
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Zelle verificado/);
  assert.equal(sent[0].urlButton?.title, "Ver mi pedido");
  assert.ok(sent[0].urlButton?.url.includes(order.tracking_token!));
  assert.doesNotMatch(sent[0].text, /\/track\//);
});

test("arrival RPC is idempotent across distinct clicks and does not overwrite the vehicle", async () => {
  const phone = "+15550000801";
  const order = (await snapshot(phone)).orders[0];
  const count = sql(
    `select count(*) from churru_private.order_events where order_id=${literal(order.id)} and event_type='customer_arrived';`,
  );
  await backend.rpc("bot_arrive", {
    p_key: "integration-arrival-second",
    p_phone: phone,
    p_order: order.id,
    p_vehicle: "Otro vehículo",
  });
  assert.equal(
    sql(
      `select vehicle_description from churru_private.orders where id=${literal(order.id)};`,
    ),
    "Toyota Corolla Azul",
  );
  assert.equal(
    sql(
      `select count(*) from churru_private.order_events where order_id=${literal(order.id)} and event_type='customer_arrived';`,
    ),
    count,
  );
});

test("shared checkout still blocks a blocked customer without reserving stock", async () => {
  const phone = "+15550000804";
  await send(phone, "INICIO");
  sql(
    `update churru_private.customers set blocked=true where whatsapp_phone=${literal(phone)};`,
  );
  const quote = (await backend.rpc("quote_cart", {
    p_items: json(cartItems()),
  })) as { fingerprint: string };
  const reserved = sql("select sum(reserved) from churru_private.stock;");
  await assert.rejects(
    backend.rpc("bot_create_order", {
      p_key: "integration-blocked-customer",
      p_phone: phone,
      p_items: json(cartItems()),
      p_quote_fingerprint: quote.fingerprint,
      p_payment_method: "cash",
      p_tracking_token: randomBytes(32).toString("base64url"),
      p_source: "whatsapp",
    }),
    (error: unknown) =>
      error instanceof RpcError && error.message === "Customer is blocked",
  );
  assert.equal((await snapshot(phone)).orders.length, 0);
  assert.equal(
    sql("select sum(reserved) from churru_private.stock;"),
    reserved,
  );
});

test("WhatsApp discloses option prices before selection and keeps accepted receipts concise", async () => {
  const phone = "+15550000805";
  await send(phone, "PEDIDO");
  await choice(phone, "combo:");
  await choice(phone, "product:20000000-0000-0000-0000-000000000001");
  await choice(phone, "product:20000000-0000-0000-0000-000000000001");
  const drinkPrompt = (await snapshot(phone)).session.context.prompt!.text;
  assert.match(drinkPrompt, /Maltín Polar — \$8\.00/);
  assert.ok(
    (await snapshot(phone)).session.context.prompt!.choices?.every(
      (c) => !c.title.includes("$"),
    ),
  );
  await choice(phone, "product:20000000-0000-0000-0000-000000000007");
  await choice(phone, "product:20000000-0000-0000-0000-000000000099");
  await choice(phone, "product:20000000-0000-0000-0000-000000000099");
  const review = (await snapshot(phone)).session.context.prompt!.text;
  assert.match(review, /• 2 × Churro de queso/);
  assert.match(review, /• Maltín Polar/);
  assert.doesNotMatch(review, /c\/u|\/unidad| = |\*1\. 1 ×/);
  assert.match(review, /Total: \$18\.00/);
  assert.doesNotMatch(review, /unit_cost|cost_cents|tax_reserve/);
  await choice(phone, "checkout");
  await choice(phone, "method:cash");
  const current = await snapshot(phone);
  assert.equal(
    current.orders[0].items?.[0].selections[1].unit_total_cents,
    800,
  );
  await send(phone, "PEDIDOS");
  const receipt = (await snapshot(phone)).session.context.prompt!.text;
  assert.match(receipt, /• Maltín Polar/);
  assert.match(receipt, /\$18\.00/);
  assert.doesNotMatch(receipt, /c\/u|\/unidad| = /);
});

test("guided reports render specific instructions, accept direct payer corrections and keep internal notes private", async () => {
  const phone = "+15550000806";
  const order = await declaredZelle(phone);
  await send(phone, "PEDIDOS");
  for (const kind of [
    "payer_request",
    "payer_mismatch",
    "payment_missing",
    "possible_duplicate",
    "late_payment",
    "review_overdue",
  ]) {
    const report = reportIssue(order, kind, {
      p_internal_note: "STAFF-ONLY-SECRET",
      p_public_message: "Ignored standard-report override",
    });
    assert.equal(
      report.message,
      issuePreview(kind, order.order_number, order.total_cents),
    );
    const delivered = await flushNotifications();
    const notice = delivered.find(
      (s) => s.phone === phone && s.reply.text === report.message,
    )?.reply;
    assert.ok(notice, kind);
    assert.doesNotMatch(
      notice.text,
      /STAFF-ONLY|Ignored standard|El equipo revisará la incidencia/,
    );
    assert.equal(notice.choices, undefined, kind);
    if (["payer_request", "payer_mismatch", "payment_missing"].includes(kind)) {
      if (kind === "payer_request") {
        const [prompt] = await send(phone, "hola");
        assert.match(prompt.text, /Corrige el titular/);
        assert.equal(prompt.choices, undefined);
      }
      if (kind === "payment_missing") {
        const [incomplete] = await send(phone, "Jane Corrected");
        assert.match(incomplete.text, /importe.*hora/);
        assert.equal(staffRpc("admin_get_order", { p_order: order.id }).issues.find((i: { id: string }) => i.id === report.issue_id).responded_at, null);
        await assert.rejects(backend.rpc("bot_respond_issue", {
          p_key: randomUUID(), p_phone: phone, p_issue: report.issue_id, p_response: "Jane Corrected",
        }), /Invalid payment search response/);
      }
      const response = kind === "payment_missing" ? "Jane Corrected; $15.00; 9:30 p. m." : "Jane Corrected";
      const [answer] = await send(phone, response);
      assert.equal(answer.text, issueAcknowledgement(kind));
      const admin = staffRpc("admin_get_order", { p_order: order.id });
      assert.equal(
        admin.issues.find((i: { id: string }) => i.id === report.issue_id)
          .customer_response,
        response,
      );
      assert.equal(
        admin.declarations.find(
          (d: { status: string }) => d.status === "pending",
        ).payer_name,
        "Jane Corrected",
      );
      assert.equal(admin.receipts.length, 0);
      await assert.rejects(
        backend.rpc("bot_respond_issue", {
          p_key: randomUUID(),
          p_phone: "+15550000801",
          p_issue: report.issue_id,
          p_response: "Foreign Payer",
        }),
        /Issue unavailable/,
      );
    }
    staffRpc("admin_resolve_issue", {
      p_key: randomUUID(),
      p_issue: report.issue_id,
      p_resolution: "STAFF-ONLY-RESOLUTION",
    });
    const closures = (await flushNotifications()).filter((item) => item.phone === phone);
    assert.equal(closures.length, 1, kind);
    assert.equal(closures[0].reply.text, issueResolutionText(kind, (await snapshot(phone)).orders[0]));
    assert.doesNotMatch(closures[0].reply.text, /STAFF-ONLY|Resolvimos la incidencia/);
  }
});

test("partial-payment reporting records only verified funds and declares the exact remaining supplement without auto-verification", async () => {
  const phone = "+15550000806";
  const order = (await snapshot(phone)).orders[0];
  const args = {
    p_key: randomUUID(),
    p_order: order.id,
    p_kind: "underpayment",
    p_received_cents: 1200,
  };
  const report = staffRpc("admin_report_issue", args);
  assert.deepEqual(staffRpc("admin_report_issue", args), report);
  assert.equal(
    report.message,
    issuePreview("underpayment", order.order_number, 1500, 1200),
  );
  let admin = staffRpc("admin_get_order", { p_order: order.id });
  assert.equal(admin.received_cents, 1200);
  assert.equal(admin.balance_due_cents, 300);
  assert.equal(admin.receipts.length, 1);
  assert.equal(admin.status, "payment_review");
  const notice = (await flushNotifications()).find(
    (s) => s.phone === phone && s.reply.text === report.message,
  )!.reply;
  const paid = notice.choices!.find((c) => c.id.startsWith("issue_paid:"))!;
  const [response] = await processMessage(
    backend,
    message(phone, paid.id, true),
  );
  assert.match(response.text, /debe verificar/);
  admin = staffRpc("admin_get_order", { p_order: order.id });
  assert.equal(admin.received_cents, 1200);
  const supplement = admin.declarations.find(
    (d: { status: string }) => d.status === "pending",
  );
  assert.equal(supplement.amount_cents, 300);
  await processMessage(backend, message(phone, paid.id, true));
  assert.equal(
    staffRpc("admin_get_order", { p_order: order.id }).declarations.length,
    admin.declarations.length,
  );
  staffRpc("admin_record_payment", {
    p_key: randomUUID(),
    p_order: order.id,
    p_amount_cents: 300,
    p_declaration: supplement.id,
    p_payer_name: supplement.payer_name,
    p_bank_date: sql(
      "select (now() at time zone 'America/Los_Angeles')::date;",
    ),
  });
  admin = staffRpc("admin_get_order", { p_order: order.id });
  assert.equal(admin.status, "confirmed");
  assert.equal(admin.received_cents, 1500);
  assert.equal(admin.balance_due_cents, 0);
  assert.ok(
    admin.issues
      .filter((i: { kind: string }) => i.kind === "underpayment")
      .every((i: { resolved_at: string }) => i.resolved_at),
  );
});

test("vehicle correction reports update the active pickup and expose the customer's response to staff", async () => {
  const phone = "+15550000801";
  const order = (await snapshot(phone)).orders[0];
  for (const [kind, response] of [
    ["vehicle_color", "Blanco"],
    ["vehicle_model", "Toyota Corolla"],
    ["vehicle_details", "Toyota Corolla Blanco"],
  ]) {
    const report = reportIssue(order, kind);
    assert.equal(
      report.message,
      issuePreview(kind, order.order_number, order.total_cents),
    );
    const notices = await flushNotifications();
    const notice = notices.find((item) => item.phone === phone && item.reply.text === report.message)!.reply;
    assert.equal(notice.choices?.[0].id, `issue:${report.issue_id}`);
    assert.equal(notice.urlButton, undefined);
    await processMessage(backend, message(phone, `issue:${report.issue_id}`, true));
    const [ack] = await submitVehicle(phone, { color: "white", brand: "toyota", model: "Corolla" });
    assert.equal(ack.text, issueAcknowledgement(kind));
    const admin = staffRpc("admin_get_order", { p_order: order.id });
    assert.ok(admin.vehicle_description.includes(response));
    assert.equal(
      admin.issues.find((i: { id: string }) => i.id === report.issue_id)
        .customer_response,
      response,
    );
    const before = admin.vehicle_description;
    await assert.rejects(
      backend.rpc("bot_respond_issue", {
        p_key: randomUUID(),
        p_phone: phone,
        p_issue: report.issue_id,
        p_response: "Different data",
      }),
      /Issue unavailable/,
    );
    assert.equal(
      staffRpc("admin_get_order", { p_order: order.id }).vehicle_description,
      before,
    );
    assert.equal((await flushNotifications()).filter((item) => item.phone === phone).length, 0, "The acknowledgement must not also be sent as a notification");
    const resolve = { p_key: randomUUID(), p_issue: report.issue_id };
    staffRpc("admin_resolve_issue", resolve);
    staffRpc("admin_resolve_issue", resolve);
    const closures = (await flushNotifications()).filter((item) => item.phone === phone);
    assert.equal(closures.length, 1);
    assert.equal(closures[0].reply.text, issueResolutionText(kind, (await snapshot(phone)).orders[0]));
  }
});

test("blocked customers are silent after one durable notice across session expiry, and unblocking restores ordering", async () => {
  const phone = "+15550000804";
  let [notice] = await send(phone, "hola");
  assert.match(notice.text, /No puedes realizar nuevos pedidos/);
  for (const text of ["hola", "PEDIDO", "INICIO", "AYUDA"])
    assert.deepEqual(await send(phone, text), []);
  sql(
    `update churru_private.bot_sessions set expires_at=now()-interval '1 day' where customer_id=(select id from churru_private.customers where whatsapp_phone=${literal(phone)});`,
  );
  assert.deepEqual(await send(phone, "PEDIDO"), []);
  assert.equal((await snapshot(phone)).orders.length, 0);
  const id = sql(
    `select id from churru_private.customers where whatsapp_phone=${literal(phone)};`,
  );
  staffRpc("admin_save_customer", {
    p_key: randomUUID(),
    p_customer: id,
    p_name: "Customer",
    p_blocked: false,
  });
  [notice] = await send(phone, "hola");
  assert.ok(notice.choices?.some((c) => c.value === "new"));
  staffRpc("admin_save_customer", {
    p_key: randomUUID(),
    p_customer: id,
    p_name: "Customer",
    p_blocked: true,
  });
  [notice] = await send(phone, "hola");
  assert.match(notice.text, /No puedes realizar nuevos pedidos/);
  assert.deepEqual(await send(phone, "hola"), []);
});

test("feedback reminder is scheduled once at exactly 20 minutes and sends one tracking CTA", async () => {
  const phone = "+15550000801";
  const order = (await snapshot(phone)).orders[0];
  // An earlier capability test revoked this fixture's token. Issue a new test
  // capability rather than weakening production handling of revoked links.
  const token = randomBytes(32).toString("base64url");
  sql(
    `update churru_private.tracking_tokens set token_hash=churru_private.validate_token(${literal(token)}),token_value=${literal(token)},revoked_at=null where order_id=${literal(order.id)};`,
  );
  staffRpc("admin_record_payment", {
    p_key: randomUUID(),
    p_order: order.id,
    p_amount_cents: order.total_cents,
  });
  const deliveryArgs = {
    p_key: randomUUID(),
    p_order: order.id,
    p_target: "delivered",
  };
  staffRpc("admin_advance_order", deliveryArgs);
  const scheduleQuery = `select ob.available_at from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id where e.order_id=${literal(order.id)} and e.event_type='feedback_requested';`;
  const scheduledAt = sql(scheduleQuery);
  const eventQuery = `select details->>'scheduled_at' from churru_private.order_events where order_id=${literal(order.id)} and event_type='feedback_requested';`;
  assert.equal(Date.parse(sql(eventQuery)), Date.parse(scheduledAt));
  staffRpc("admin_advance_order", deliveryArgs);
  assert.equal(
    sql(scheduleQuery),
    scheduledAt,
    "Delivery replay must not reschedule",
  );
  assert.equal(
    sql(
      `select count(*) from churru_private.order_events where order_id=${literal(order.id)} and event_type='feedback_requested';`,
    ),
    "1",
  );
  assert.equal(
    Number(
      sql(
        `select extract(epoch from (ob.available_at-o.delivered_at)) from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id join churru_private.orders o on o.id=ob.order_id where o.id=${literal(order.id)} and e.event_type='feedback_requested';`,
      ),
    ),
    1200,
  );
  const isReminder = (s: { reply: Reply }) =>
    s.reply.urlButton?.url.endsWith("#rating");
  assert.ok((await flushNotifications()).every((s) => !isReminder(s)));
  await assert.rejects(
    backend.rpc("bot_rate_order", {
      p_key: randomUUID(),
      p_phone: phone,
      p_order: order.id,
      p_dimension: "experience",
      p_rating: 5,
    }),
    /Feedback unavailable/,
  );
  sql(`update churru_private.orders set delivered_at=now()-interval '21 minutes' where id=${literal(order.id)};
    update churru_private.order_events set details=jsonb_set(details,'{scheduled_at}',to_jsonb(now()-interval '1 minute')) where order_id=${literal(order.id)} and event_type='feedback_requested';
    update churru_private.notification_outbox ob set available_at=now()-interval '1 minute' from churru_private.order_events e where ob.event_id=e.id and e.order_id=${literal(order.id)} and e.event_type='feedback_requested';`);
  const reminders = (await flushNotifications()).filter(isReminder);
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].reply.image, "/poster-rating.PNG");
  assert.equal(reminders[0].reply.introImage, undefined);
  assert.equal(reminders[0].reply.choices, undefined);
  assert.match(reminders[0].reply.urlButton!.url, /\/track\/[^/?]+\?lang=es#rating$/);
  assert.equal((await flushNotifications()).length, 0);
  // Already-issued chat buttons remain valid and cannot overwrite ratings.
  await assert.rejects(
    backend.rpc("bot_rate_order", {
      p_key: randomUUID(),
      p_phone: "+15550000802",
      p_order: order.id,
      p_dimension: "experience",
      p_rating: 1,
    }),
    /Feedback unavailable/,
  );
  await assert.rejects(
    backend.rpc("bot_rate_order", {
      p_key: randomUUID(),
      p_phone: phone,
      p_order: order.id,
      p_dimension: "taste",
      p_rating: 5,
    }),
    /Experience rating required/,
  );
  await assert.rejects(
    backend.rpc("bot_rate_order", {
      p_key: randomUUID(),
      p_phone: phone,
      p_order: order.id,
      p_dimension: "experience",
      p_rating: 6,
    }),
    /Invalid rating/,
  );
  const [taste] = await processMessage(
    backend,
    message(phone, `rate:${order.id}:experience:5`, true),
  );
  assert.equal(taste.choices?.length, 5);
  await processMessage(
    backend,
    message(phone, `rate:${order.id}:experience:1`, true),
  );
  const [thanks] = await processMessage(
    backend,
    message(phone, `rate:${order.id}:taste:4`, true),
  );
  assert.match(thanks.text, /Gracias por calificarnos/);
  const admin = staffRpc("admin_get_order", { p_order: order.id });
  assert.equal(admin.feedback.experience, 5);
  assert.equal(admin.feedback.taste, 4);
});

test("every new delivery uses a fixed 1200-second reminder delay", async () => {
  const order = (await snapshot("+15550000801")).orders[0];
  const result = JSON.parse(
    sql(`begin;
    do $$ declare delays integer[]:='{}'; seconds integer; begin
      for i in 1..5 loop
        delete from churru_private.notification_outbox where event_id in
          (select id from churru_private.order_events where order_id=${literal(order.id)} and event_type='feedback_requested');
        delete from churru_private.order_events where order_id=${literal(order.id)} and event_type='feedback_requested';
        perform churru_private.order_event(${literal(order.id)},'delivered');
        select extract(epoch from (ob.available_at-o.delivered_at))::integer into strict seconds
          from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id
          join churru_private.orders o on o.id=e.order_id
          where e.order_id=${literal(order.id)} and e.event_type='feedback_requested';
        delays:=array_append(delays,seconds);
      end loop;
      perform set_config('test.feedback_delays',to_jsonb(delays)::text,true);
    end $$;
    select current_setting('test.feedback_delays');
    rollback;`),
  ) as number[];
  assert.deepEqual(result, [1200, 1200, 1200, 1200, 1200]);
});

test("tracking ratings accept the bearer at five minutes, preserve chat answers and cancel unsent reminders", async () => {
  const phone = "+15550000801";
  const order = (await snapshot(phone)).orders[0];
  const token = order.tracking_token!;
  const result = JSON.parse(
    sql(`begin;
    delete from churru_private.order_feedback where order_id=${literal(order.id)};
    update churru_private.orders set delivered_at=now()-interval '5 minutes' where id=${literal(order.id)};
    update churru_private.notification_outbox ob set status='pending',available_at=now()+interval '15 minutes'
      from churru_private.order_events e where ob.event_id=e.id and e.order_id=${literal(order.id)} and e.event_type='feedback_requested';
    set local role service_role;
    set local request.jwt.claims='{"role":"service_role"}';
    do $$ begin perform api.bot_rate_order(${literal(randomUUID())},${literal(phone)},${literal(order.id)},'experience',5); end $$;
    set local role anon;
    do $$ begin
      perform api.submit_order_feedback(${literal(token)},1,4);
      perform api.submit_order_feedback(${literal(token)},2,2);
    end $$;
    select api.get_order_tracking(${literal(token)});
    rollback;`),
  );
  assert.deepEqual(result.feedback, { experience: 5, taste: 4 });
  assert.equal(
    Date.parse(result.feedback_available_at) - Date.parse(result.delivered_at),
    300_000,
  );
  assert.ok(!JSON.stringify(result.feedback).includes(order.id));
  // Rollback-only test of cancellation and first-write-wins for fresh ratings.
  const cancelled = sql(`begin;
    delete from churru_private.order_feedback where order_id=${literal(order.id)};
    update churru_private.orders set delivered_at=now()-interval '6 minutes' where id=${literal(order.id)};
    update churru_private.notification_outbox ob set status='pending',available_at=now()+interval '14 minutes'
      from churru_private.order_events e where ob.event_id=e.id and e.order_id=${literal(order.id)} and e.event_type='feedback_requested';
    set local role anon;
    do $$ begin perform api.submit_order_feedback(${literal(token)},3,4); end $$;
    reset role;
    select ob.status from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id
      where e.order_id=${literal(order.id)} and e.event_type='feedback_requested';
    rollback;`);
  assert.equal(cancelled, "skipped");
});

test("tracking feedback rejects invalid, revoked, expired, blocked and undelivered bearers without exposing private data", async () => {
  const order = (await snapshot("+15550000801")).orders[0];
  const token = order.tracking_token!;
  const publicCall = (
    bearer: string,
    experience: number | null = 5,
    taste = 4,
  ) =>
    `set role anon; select api.submit_order_feedback(${literal(bearer)},${literal(experience)},${taste});`;
  assert.throws(() => sql(publicCall("?".repeat(43))));
  assert.throws(() => sql(publicCall("X".repeat(43))), /Feedback unavailable/);
  assert.throws(() => sql(publicCall(token, 6)), /Invalid rating/);
  assert.throws(() => sql(publicCall(token, null)), /Invalid rating/);
  for (const update of [
    `update churru_private.orders set delivered_at=now()-interval '4 minutes 59 seconds' where id=${literal(order.id)};`,
    `update churru_private.orders set status='confirmed' where id=${literal(order.id)};`,
    `update churru_private.orders set tracking_expires_at=now()-interval '1 second' where id=${literal(order.id)};`,
    `update churru_private.tracking_tokens set revoked_at=now() where order_id=${literal(order.id)};`,
    `update churru_private.customers set blocked=true where whatsapp_phone='+15550000801';`,
  ])
    assert.throws(
      () => sql(`begin; ${update} ${publicCall(token)} rollback;`),
      /Feedback unavailable/,
    );
  // Staff logins do not bypass the bearer boundary.
  assert.throws(() =>
    sql(
      `set role authenticated; select api.submit_order_feedback(${literal("Z".repeat(43))},5,4);`,
    ),
  );
});

test("guided RPCs and feedback storage cannot be called by public or ordinary authenticated clients", () => {
  for (const role of ["anon", "authenticated"]) {
    for (const expression of [
      "api.bot_block_notice('test-block-notice','+15550000801')",
      "api.bot_respond_issue('test-response','+15550000801','00000000-0000-0000-0000-000000000001','response')",
      "api.bot_rate_order('test-rating','+15550000801','00000000-0000-0000-0000-000000000001','taste',5)",
    ])
      assert.throws(() => sql(`set role ${role}; select ${expression};`));
    assert.throws(() =>
      sql(`set role ${role}; select * from churru_private.order_feedback;`),
    );
  }
});

test("excess-payment reports record the real excess without promising refunds, and custom reports require instructions", async () => {
  const order = await declaredZelle("+15550000807");
  assert.throws(() =>
    reportIssue(order, "underpayment", { p_received_cents: 1500 }),
  );
  assert.throws(() => reportIssue(order, "other", { p_public_message: "" }));
  const overpayment = reportIssue(order, "overpayment", {
    p_received_cents: 1700,
  });
  assert.equal(
    overpayment.message,
    issuePreview("overpayment", order.order_number, 1500, 1700),
  );
  const admin = staffRpc("admin_get_order", { p_order: order.id });
  assert.equal(admin.received_cents, 1700);
  assert.equal(admin.overpaid_cents, 200);
  assert.equal(admin.refunds.length, 0);
  assert.match(overpayment.message, /no confirma un reembolso/);
  const custom = reportIssue(order, "other", {
    p_public_message: "Por favor confirma el dato {especial} del pedido.",
    p_internal_note: "Private detail",
  });
  const sent = await flushNotifications();
  const notice = sent.find((s) => s.reply.text === custom.message)!.reply;
  assert.match(notice.text, /\{especial\}/);
  assert.doesNotMatch(notice.text, /Private detail/);
  assert.equal(notice.choices, undefined);
  for (const [report, kind] of [[overpayment, "overpayment"], [custom, "other"]] as const) {
    const resolve = { p_key: randomUUID(), p_issue: report.issue_id };
    staffRpc("admin_resolve_issue", resolve);
    staffRpc("admin_resolve_issue", resolve);
    const closures = (await flushNotifications()).filter((item) => item.phone === "+15550000807");
    assert.equal(closures.length, 1);
    assert.equal(closures[0].reply.text, issueResolutionText(kind, (await snapshot("+15550000807")).orders[0]));
    assert.doesNotMatch(closures[0].reply.text, /Private detail|Reembolsos registrados/);
    if (kind === "overpayment") assert.match(closures[0].reply.text, /Excedente registrado:.*\$2\.00/);
  }
});

test("manual underpayment closure never verifies missing funds or requires an explanation", async () => {
  const phone = "+15550000831";
  const order = await declaredZelle(phone);
  const report = reportIssue(order, "underpayment", { p_received_cents: 1200 });
  staffRpc("admin_resolve_issue", { p_key: randomUUID(), p_issue: report.issue_id });
  const closures = (await flushNotifications()).filter((item) => item.phone === phone);
  assert.equal(closures.length, 1, "An unsent superseded report is not sent before its closure");
  assert.match(closures[0].reply.text, /Saldo pendiente registrado:.*\$3\.00/);
  assert.doesNotMatch(closures[0].reply.text, /Tu pago está completo|pedido está confirmado/);
  assert.equal(closures[0].reply.choices, undefined);
  const admin = staffRpc("admin_get_order", { p_order: order.id });
  assert.equal(admin.received_cents, 1200);
  assert.equal(admin.balance_due_cents, 300);
  assert.equal(admin.status, "payment_review");
  assert.equal(admin.issues.find((issue: { id: string }) => issue.id === report.issue_id).resolution, null);
});

test("operational reports follow every kitchen stage and vehicle corrections do not register arrival", async () => {
  const phone = "+15550000832";
  const original = await declaredZelle(phone);
  const admin = staffRpc("admin_get_order", { p_order: original.id });
  const declaration = admin.declarations.find((item: { status: string }) => item.status === "pending");
  staffRpc("admin_record_payment", {
    p_key: randomUUID(), p_order: original.id, p_declaration: declaration.id,
    p_amount_cents: 1500, p_payer_name: declaration.payer_name,
    p_bank_date: sql("select (now() at time zone 'America/Los_Angeles')::date;"),
  });
  await flushNotifications();
  for (const [stage, specific, target] of [
    ["queued", "preparation_issue", "preparing"],
    ["preparing", "preparation_issue", "packing"],
    ["packing", "packing_issue", "ready"],
    ["ready", "pickup_issue", "delivered"],
  ]) {
    const order = (await snapshot(phone)).orders[0];
    assert.equal(order.kitchen_status, stage);
    const wrongKind = stage === "ready" ? "packing_issue" : "pickup_issue";
    assert.throws(() => reportIssue(order, wrongKind), /Issue type is not available for this order/);
    assert.throws(() => reportIssue(order, "payment_missing"), /Issue type is not available for this order/);
    for (const kind of ["order_delay", specific]) {
      const report = reportIssue(order, kind);
      assert.equal(report.message, issuePreview(kind, order.order_number, order.total_cents, undefined, stage));
      const sent = (await flushNotifications()).filter((item) => item.phone === phone);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].reply.text, report.message);
      assert.equal(sent[0].reply.choices, undefined, "Informational reports do not ask for a customer response");
      assert.equal(sent[0].reply.urlButton?.title, "Ver mi pedido");
      await assert.rejects(backend.rpc("bot_respond_issue", { p_key: randomUUID(), p_phone: phone, p_issue: report.issue_id, p_response: "hola" }), /Issue does not accept a response/);
      assert.throws(() => staffRpc("admin_advance_order", { p_key: randomUUID(), p_order: order.id, p_target: target }), /Resolve open order issues before advancing/);
      const replies = await send(phone, "hola");
      assert.ok(replies.every((reply) => !reply.text.includes("Elige una opción para continuar")));
      staffRpc("admin_resolve_issue", { p_key: randomUUID(), p_issue: report.issue_id });
      const closures = (await flushNotifications()).filter((item) => item.phone === phone);
      assert.equal(closures.length, 1);
      assert.equal(closures[0].reply.text, issueResolutionText(kind, (await snapshot(phone)).orders[0], stage));
    }
    if (stage !== "ready") {
      staffRpc("admin_advance_order", { p_key: randomUUID(), p_order: order.id, p_target: target });
      await flushNotifications();
    }
  }
  for (const [kind, response] of [["vehicle_color", "Azul"], ["vehicle_model", "Toyota Corolla"], ["vehicle_details", "Toyota Corolla Azul"]]) {
    const order = (await snapshot(phone)).orders[0];
    const report = reportIssue(order, kind);
    await flushNotifications();
    await processMessage(backend, message(phone, `issue:${report.issue_id}`, true));
    const [ack] = await submitVehicle(phone, { color: "blue", brand: "toyota", model: "Corolla" });
    assert.equal(ack.text, issueAcknowledgement(kind));
    const updated = staffRpc("admin_get_order", { p_order: order.id });
    assert.equal(updated.arrived_at, null);
    assert.ok(updated.vehicle_description.includes(response));
    assert.equal(updated.events.filter((event: { event_type: string }) => event.event_type === "customer_arrived").length, 0);
    assert.equal((await flushNotifications()).filter((item) => item.phone === phone).length, 0);
    staffRpc("admin_resolve_issue", { p_key: randomUUID(), p_issue: report.issue_id });
    await flushNotifications();
  }
});

test("worker suppresses all automated notifications while blocked and skips feedback outside the messaging window", async () => {
  const order = (await snapshot("+15550000801")).orders[0];
  sql(
    `update churru_private.customers set blocked=true where whatsapp_phone='+15550000801';`,
  );
  reportIssue(order, "other", {
    p_public_message: "Suppressed blocked notification",
  });
  assert.ok(
    (await flushNotifications()).every((s) => s.phone !== "+15550000801"),
  );
  sql(`update churru_private.customers set blocked=false,last_inbound_at=now()-interval '25 hours' where whatsapp_phone='+15550000801';
    delete from churru_private.order_feedback where order_id=${literal(order.id)};
    update churru_private.notification_outbox ob set status='pending',available_at=now()-interval '1 minute'
      from churru_private.order_events e where ob.event_id=e.id and e.order_id=${literal(order.id)} and e.event_type='feedback_requested';`);
  assert.ok(
    (await flushNotifications()).every((s) => s.phone !== "+15550000801"),
  );
  assert.equal(
    sql(
      `select ob.status from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id where ob.order_id=${literal(order.id)} and e.event_type='feedback_requested';`,
    ),
    "skipped",
  );
});

test("a legacy step-back callback preserves chronological choices and produces a valid compact cart for real RPC checkout", async () => {
  const phone = "+15550000809";
  const group = "40000000-0000-0000-0000-000000000001";
  const cheese = "20000000-0000-0000-0000-000000000001";
  const ham = "20000000-0000-0000-0000-000000000002";
  sql(
    `update churru_private.combo_groups set quantity=3 where id=${literal(group)};`,
  );
  try {
    const before = sql("select sum(reserved) from churru_private.stock;");
    await send(phone, "PEDIDO");
    await choice(phone, "combo:");
    for (const id of [cheese, ham, cheese])
      await choice(phone, `product:${id}`);
    const legacy = await snapshot(phone);
    assert.ok(legacy.session.context.prompt?.choices?.every((choice) => choice.value !== "back"));
    const back = { id: `legacy:${randomUUID()}`, value: "back", title: "Atrás" };
    legacy.session.context.prompt!.choices!.push(back);
    await backend.rpc("bot_save_session", {
      p_phone: phone,
      p_expected_version: legacy.session.version,
      p_state: legacy.session.state,
      p_context: json(legacy.session.context),
      p_human_requested: false,
    });
    await processMessage(backend, message(phone, back.id, true));
    assert.deepEqual(
      (await snapshot(phone)).session.context.draft!.selections,
      [
        { group_id: group, product_id: cheese, quantity: 1 },
        { group_id: group, product_id: ham, quantity: 1 },
      ],
    );
    assert.equal(
      sql("select sum(reserved) from churru_private.stock;"),
      before,
    );
    assert.equal((await snapshot(phone)).orders.length, 0);
    for (const id of [
      cheese,
      "20000000-0000-0000-0000-000000000004",
      "20000000-0000-0000-0000-000000000099",
      "20000000-0000-0000-0000-000000000099",
    ])
      await choice(phone, `product:${id}`);
    const state = await snapshot(phone);
    assert.equal(state.session.state, "review");
    const selections = state.session.context.items![0].selections;
    assert.equal(
      selections.filter((s) => s.group_id === group && s.product_id === cheese)
        .length,
      1,
    );
    assert.equal(
      selections.find((s) => s.group_id === group && s.product_id === cheese)!
        .quantity,
      2,
    );
    await choice(phone, "checkout");
    await choice(phone, "method:cash");
    assert.equal((await snapshot(phone)).orders[0].status, "awaiting_payment");
  } finally {
    sql(
      `update churru_private.combo_groups set quantity=2 where id=${literal(group)};`,
    );
  }
});

test("a web bag replaces the chat draft directly, without changing a confirmed order or reserving before payment", async () => {
  const phone = "+15550000753";
  const confirmed = await build(phone, "cash");
  await choice(phone, "cash_confirm");
  await send(phone, "PEDIDO");
  await choice(phone, "combo:");
  await choice(phone, "product:");
  assert.ok((await snapshot(phone)).session.context.draft);
  const stock = () => sql("select jsonb_agg(to_jsonb(s) order by product_id) from churru_private.stock s;");
  const before = stock();
  const token = randomBytes(32).toString("base64url");
  const items = cartItems(2);
  await backend.rpc("create_cart", { p_token: token, p_items: json(items) });
  const [review] = await send(phone, webCartMessage(token));
  assert.match(review.text, /^\*Revisa tu pedido\*/);
  assert.doesNotMatch(review.text, /conservarlo|reemplazar|sin terminar/);
  let current = await snapshot(phone);
  assert.equal(current.session.state, "review");
  assert.deepEqual(current.session.context.items, items);
  assert.equal(current.session.context.draft, undefined);
  assert.equal(current.session.context.orderId, undefined);
  assert.equal(current.session.context.webCartToken, token);
  assert.equal(current.orders.length, 1);
  assert.equal(current.orders.find((o) => o.id === confirmed.id)?.status, "confirmed");
  assert.equal(stock(), before, "Import and review never reserve extra stock");
  await choice(phone, "checkout");
  assert.equal((await snapshot(phone)).session.state, "method");
  assert.equal(stock(), before);
  await choice(phone, "method:zelle");
  current = await snapshot(phone);
  assert.equal(current.orders.length, 2);
  assert.equal(current.orders.find((o) => o.id === confirmed.id)?.status, "confirmed");
  const created = current.orders.find((o) => o.id !== confirmed.id)!;
  assert.equal(created.status, "awaiting_payment");
  assert.equal(created.total_cents, 3000);
  assert.equal(sql(`select source from churru_private.orders where id=${literal(created.id)};`), "web");
  assert.equal(sql(`select count(*) from churru_private.payment_receipts where order_id=${literal(created.id)};`), "0");
});

test("payment verification records the receipt but sends no separate payment-verified notification", async () => {
  const phone = "+15550000754";
  const order = await build(phone, "cash");
  await choice(phone, "cash_confirm");
  const confirmations = await flushNotifications();
  assert.ok(confirmations.some((notice) => notice.phone === phone && /está confirmado/.test(notice.reply.text)), "Kitchen acceptance is still notified");
  staffRpc("admin_record_payment", {
    p_key: randomUUID(),
    p_order: order.id,
    p_amount_cents: order.total_cents,
  });
  assert.equal((await snapshot(phone)).orders[0].payment_status, "paid");
  assert.equal(sql(`select count(*) from churru_private.payment_receipts where order_id=${literal(order.id)};`), "1");
  assert.equal(sql(`select count(*) from churru_private.order_events where order_id=${literal(order.id)} and event_type='payment_verified';`), "1", "The financial event remains in the timeline");
  const sent = await flushNotifications();
  assert.ok(!sent.some((notice) => notice.phone === phone), "No separate payment-verified message is sent");
  assert.equal(sql(`select ob.status from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id where ob.order_id=${literal(order.id)} and e.event_type='payment_verified';`), "skipped");
  assert.equal(sql("select enabled from churru_private.message_templates where event_type='payment_verified';"), "f");
});

test("cash confirmation is silent and ready sends only the arrival action", async () => {
  const phone = "+15550000755";
  const order = await build(phone, "cash");
  assert.deepEqual(await choice(phone, "cash_confirm"), []);
  const current = await snapshot(phone);
  assert.equal(current.orders[0].status, "confirmed");
  assert.equal(current.orders[0].kitchen_status, "queued");
  assert.equal(current.session.state, "order");
  assert.equal(current.session.context.prompt, undefined);
  const confirmations = (await flushNotifications()).filter((notice) => notice.phone === phone);
  assert.equal(confirmations.length, 1);
  assert.match(confirmations[0].reply.text, /está confirmado/);
  for (const stage of ["preparing", "packing", "ready"])
    staffRpc("admin_advance_order", { p_key: randomUUID(), p_order: order.id, p_target: stage });
  const notices = (await flushNotifications()).filter((notice) => notice.phone === phone);
  assert.equal(notices.length, 1);
  assert.match(notices[0].reply.text, /listo para recoger/);
  assert.equal(notices[0].reply.image, posters.pickup);
  assert.equal(notices[0].reply.urlButton, undefined);
  assert.deepEqual(notices[0].reply.choices?.map((choice) => choice.title), ["Ya llegué"]);
  await processMessage(backend, message(phone, `arrive:${order.id}`, true));
  const [arrival] = await submitVehicle(phone, { color: "blue", brand: "toyota", model: "Corolla" });
  assert.equal(arrival.text, defaults.customer_arrived);
  assert.doesNotMatch(arrival.text, /Por tu seguridad|para ubicar/);
  assert.equal(arrival.choices, undefined);
  assert.ok((await snapshot(phone)).orders[0].arrived_at);
  staffRpc("admin_record_payment", { p_key: randomUUID(), p_order: order.id, p_amount_cents: order.total_cents });
  staffRpc("admin_advance_order", { p_key: randomUUID(), p_order: order.id, p_target: "delivered" });
  const deliveries = (await flushNotifications()).filter((notice) => notice.phone === phone);
  assert.equal(deliveries.length, 1);
  assert.match(deliveries[0].reply.text, /¡Que disfrutes tus churros!/);
  assert.doesNotMatch(deliveries[0].reply.text, /Entregamos tu pedido/);
  assert.equal(deliveries[0].reply.image, posters.thanks);
  assert.equal(deliveries[0].reply.urlButton, undefined);
});

test("compact selectors keep product IDs and receipts intact without Inicio or Atrás buttons", async () => {
  const phone = "+15550000756";
  const before = sql("select sum(reserved) from churru_private.stock;");
  const [combos] = await send(phone, "PEDIDO");
  assert.deepEqual(combos.choices?.map((choice) => choice.title), ["Combo Churru"]);
  const [churros] = await choice(phone, "combo:");
  assert.deepEqual(churros.choices?.map((choice) => choice.title), ["Queso", "Jamón con queso", "Bocadillo con queso"]);
  assert.doesNotMatch(churros.text, /Churro de/);
  for (const product of [
    "20000000-0000-0000-0000-000000000001",
    "20000000-0000-0000-0000-000000000002",
    "20000000-0000-0000-0000-000000000004",
    "20000000-0000-0000-0000-000000000099",
    "20000000-0000-0000-0000-000000000099",
  ]) {
    assert.ok((await snapshot(phone)).session.context.prompt?.choices?.every((choice) => !["back", "cancel_edit"].includes(choice.value)));
    await choice(phone, `product:${product}`);
  }
  const current = await snapshot(phone);
  assert.equal(current.session.state, "review");
  assert.match(current.session.context.prompt!.text, /Churro de queso/);
  assert.match(current.session.context.prompt!.text, /Churro de jamón con queso/);
  assert.equal(current.orders.length, 0);
  assert.equal(sql("select sum(reserved) from churru_private.stock;"), before);
});

test("five total combos include quantities, additions and edits, and cancellation preserves the bag", async () => {
  const phone = "+15550000757";
  const picks = [
    "20000000-0000-0000-0000-000000000001",
    "20000000-0000-0000-0000-000000000001",
    "20000000-0000-0000-0000-000000000004",
    "20000000-0000-0000-0000-000000000099",
    "20000000-0000-0000-0000-000000000099",
  ];
  const fill = async () => { for (const product of picks) await choice(phone, `product:${product}`); };
  const stock = sql("select sum(reserved) from churru_private.stock;");
  await send(phone, "PEDIDO");
  await choice(phone, "combo:");
  await fill();
  await choice(phone, "edit");
  let [preview] = await choice(phone, "item:0");
  assert.match(preview.text, /1 × Combo Churru/);
  await choice(phone, "quantity");
  await send(phone, "4");
  let [adding] = await choice(phone, "add");
  assert.match(adding.text, /Agrega otro combo/);
  assert.match(adding.text, /4 de 5 combos/);
  await choice(phone, "cancel_edit");
  assert.equal((await snapshot(phone)).session.context.items![0].quantity, 4);
  [adding] = await choice(phone, "add");
  await choice(phone, "combo:");
  await fill();
  let current = await snapshot(phone);
  assert.equal(current.session.context.items!.reduce((sum, item) => sum + item.quantity, 0), 5);
  assert.equal(current.session.context.items!.length, 2);
  assert.ok(current.session.context.prompt?.choices?.every((choice) => choice.value !== "add"));
  const original = structuredClone(current.session.context.items);
  await choice(phone, "edit");
  [preview] = await choice(phone, "item:1");
  assert.ok(preview.choices?.every((choice) => choice.value !== "quantity"), "A single combo cannot change quantity at the cap");
  await choice(phone, "cancel_edit");
  await choice(phone, "edit");
  [preview] = await choice(phone, "item:0");
  assert.match(preview.text, /4 × Combo Churru/);
  assert.ok(preview.choices?.some((choice) => choice.title === "Reducir cantidad"));
  [preview] = await choice(phone, "customize");
  assert.deepEqual(preview.choices?.map((choice) => choice.title), ["Empezar cambios", "Cancelar"]);
  assert.deepEqual((await snapshot(phone)).session.context.items, original);
  assert.equal((await snapshot(phone)).session.context.draft, undefined);
  await choice(phone, "cancel_edit");
  await choice(phone, "edit");
  await choice(phone, "item:0");
  await choice(phone, "customize");
  await choice(phone, "confirm_customize");
  await choice(phone, `product:${picks[0]}`);
  assert.ok((await snapshot(phone)).session.context.prompt?.choices?.every((choice) => choice.value !== "cancel_edit"));
  await send(phone, "CANCELAR");
  assert.deepEqual((await snapshot(phone)).session.context.items, original);
  await choice(phone, "edit");
  await choice(phone, "item:0");
  const [quantity] = await choice(phone, "quantity");
  assert.match(quantity.text, /1–4/);
  const [overLimit] = await send(phone, "5");
  assert.match(overLimit.text, /tendría 6 combos y el máximo es 5/);
  assert.deepEqual((await snapshot(phone)).session.context.items, original);
  await choice(phone, "cancel_edit");
  assert.deepEqual((await snapshot(phone)).session.context.items, original);
  await choice(phone, "edit");
  await choice(phone, "item:0");
  await choice(phone, "quantity");
  await send(phone, "3");
  current = await snapshot(phone);
  assert.equal(current.session.context.items!.reduce((sum, item) => sum + item.quantity, 0), 4);
  assert.equal(current.session.context.items!.length, 2);
  assert.equal(current.orders.length, 0);
  const beforeRemoval = structuredClone(current.session.context.items);
  await choice(phone, "edit");
  await choice(phone, "item:0");
  [preview] = await choice(phone, "remove_item");
  assert.match(preview.text, /eliminar estos 3 combos/);
  assert.deepEqual(preview.choices?.map((choice) => choice.title), ["Sí, eliminar", "Cancelar"]);
  assert.deepEqual((await snapshot(phone)).session.context.items, beforeRemoval);
  await choice(phone, "cancel_edit");
  assert.deepEqual((await snapshot(phone)).session.context.items, beforeRemoval);
  assert.equal(sql("select sum(reserved) from churru_private.stock;"), stock);
  await choice(phone, "checkout");
  await choice(phone, "method:cash");
  const order = (await snapshot(phone)).orders[0];
  assert.equal(sql(`select sum(quantity) from churru_private.order_items where order_id=${literal(order.id)};`), "4");
});

test("customer checkout enforces five total units in the database while manual orders retain their allowance", async () => {
  const phone = "+15550000758";
  await send(phone, "hola");
  const reserve = () => sql("select sum(reserved) from churru_private.stock;");
  const before = reserve();
  for (const items of [cartItems(6), [...cartItems(4), ...cartItems(2)]]) {
    const quote = await backend.rpc("quote_cart", { p_items: json(items) }) as { fingerprint: string };
    for (const source of ["whatsapp", "web"])
      await assert.rejects(backend.rpc("bot_create_order", {
        p_key: randomUUID(), p_phone: phone, p_items: json(items), p_quote_fingerprint: quote.fingerprint,
        p_payment_method: "cash", p_tracking_token: randomBytes(32).toString("base64url"), p_source: source,
      }), /Customer order exceeds 5 combos/);
    const token = randomBytes(32).toString("base64url");
    await backend.rpc("create_cart", { p_token: token, p_items: json(items) });
    await backend.rpc("bot_claim_cart", { p_phone: phone, p_token: token });
    await assert.rejects(backend.rpc("bot_checkout_cart", {
      p_key: randomUUID(), p_phone: phone, p_cart_token: token, p_items: json(items),
      p_quote_fingerprint: quote.fingerprint, p_payment_method: "cash", p_tracking_token: randomBytes(32).toString("base64url"),
    }), /Customer order exceeds 5 combos/);
  }
  assert.equal((await snapshot(phone)).orders.length, 0);
  assert.equal(reserve(), before);
  const items = [...cartItems(4), ...cartItems(1)];
  const quote = await backend.rpc("quote_cart", { p_items: json(items) }) as { fingerprint: string };
  const args = { p_key: randomUUID(), p_phone: phone, p_items: json(items), p_quote_fingerprint: quote.fingerprint,
    p_payment_method: "cash", p_tracking_token: randomBytes(32).toString("base64url"), p_source: "whatsapp" };
  const order = await backend.rpc("bot_create_order", args) as { order_id: string };
  assert.deepEqual(await backend.rpc("bot_create_order", args), order);
  assert.equal(sql(`select sum(quantity) from churru_private.order_items where order_id=${literal(order.order_id)};`), "5");
  assert.equal((await snapshot(phone)).orders.length, 1);
  const manualItems = cartItems(6);
  const manualQuote = await backend.rpc("quote_cart", { p_items: json(manualItems) }) as { fingerprint: string };
  const manual = staffRpc("admin_create_manual_order", { p_key: randomUUID(), p_phone: "+15550000759", p_items: manualItems,
    p_quote_fingerprint: manualQuote.fingerprint, p_payment_method: "cash", p_tracking_token: randomBytes(32).toString("base64url") });
  assert.equal(sql(`select sum(quantity) from churru_private.order_items where order_id=${literal(manual.order_id)};`), "6");
});
