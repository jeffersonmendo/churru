import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNotificationDispatcher } from "../bot/notification-dispatcher";
import { handleNotificationRequest } from "../bot/notification-endpoint";
import { notificationsConfigured } from "../bot/notification-runtime";
import type { Backend, Reply } from "../bot/types";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fixture() {
  const sent: Reply[] = [];
  let due = false;
  let claimed = false;
  let calls = 0;
  let fail = false;
  const backend: Backend = {
    async rpc(name) {
      if (name === "worker_claim_notifications") {
        calls++;
        if (fail) throw new Error("Private failure details");
        if (!due || claimed) return [];
        claimed = true;
        return [{
          notification_id: "test-notification",
          lease_token: "test-lease",
          order_id: "test-order",
          order_number: 24,
          phone: "+15550000999",
          event_type: "delivered",
          template: null,
          messaging_deadline: new Date(Date.now() + 60_000).toISOString(),
        }];
      }
      if (name === "bot_customer_context")
        return {
          customer: { blocked: false },
          orders: [{
            id: "test-order",
            order_number: 24,
            status: "completed",
            kitchen_status: "delivered",
            total_cents: 1500,
            payment_method: "cash",
          }],
        };
      if (name === "get_menu")
        return { business: { timezone: "America/Los_Angeles" } };
      if (name === "worker_finish_notification") return {};
      throw new Error(`Unexpected RPC ${name}`);
    },
  };
  const dispatcher = createNotificationDispatcher({
    backend,
    send: async (_, reply) => {
      sent.push(reply);
      return "fake-provider-id";
    },
    appUrl: "https://churru.example.test",
    pollMs: 5,
  });
  return {
    backend,
    dispatcher,
    sent,
    get calls() { return calls; },
    set due(value: boolean) { due = value; },
    set fail(value: boolean) { fail = value; },
  };
}

test("post-commit flush sends immediately and concurrent kicks share one drain", async () => {
  const f = fixture();
  f.due = true;
  const first = f.dispatcher.flush();
  assert.equal(f.dispatcher.flush(), first);
  assert.equal(await first, 1);
  assert.equal(f.sent.length, 1);
  assert.equal(await f.dispatcher.flush(), 0);
  assert.equal(f.sent.length, 1);
});

test("Next-owned polling delivers later without another request and startup is idempotent", async () => {
  const f = fixture();
  f.dispatcher.start();
  f.dispatcher.start();
  await pause(15);
  assert.equal(f.sent.length, 0);
  f.due = true;
  for (let i = 0; i < 100 && !f.sent.length; i++) await pause(5);
  await f.dispatcher.stop();
  assert.equal(f.sent.length, 1);
  const stoppedAt = f.calls;
  await pause(20);
  assert.equal(f.calls, stoppedAt);
});

test("failed drains release the process lock for recovery", async () => {
  const f = fixture();
  f.fail = true;
  await assert.rejects(f.dispatcher.flush(), /Private failure/);
  f.fail = false;
  f.due = true;
  assert.equal(await f.dispatcher.flush(), 1);
});

test("a commit during an empty in-flight claim triggers another claim", async () => {
  const f = fixture();
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  let first = true;
  const backend: Backend = {
    async rpc(name, args) {
      if (name === "worker_claim_notifications" && first) {
        first = false;
        await blocked;
        return [];
      }
      return f.backend.rpc(name, args);
    },
  };
  const dispatcher = createNotificationDispatcher({
    backend,
    send: async (_, reply) => { f.sent.push(reply); return "fake-provider-id"; },
    appUrl: "https://churru.example.test",
  });
  const drain = dispatcher.flush();
  f.due = true;
  assert.equal(dispatcher.flush(), drain);
  release();
  assert.equal(await drain, 1);
  assert.equal(f.sent.length, 1);
});

test("each invocation stops claiming when its time budget is exhausted", async () => {
  let clock = 0;
  let claims = 0;
  const backend: Backend = {
    async rpc(name) {
      assert.equal(name, "worker_claim_notifications");
      claims++;
      clock = 100;
      return [];
    },
  };
  const dispatcher = createNotificationDispatcher({
    backend,
    send: async () => { throw new Error("Must not send"); },
    appUrl: "https://churru.example.test",
    now: () => clock,
    maxDurationMs: 10,
  });
  assert.equal(await dispatcher.flush(), 0);
  assert.equal(claims, 1);
});

test("builds, preview deployments and explicit opt-outs cannot dispatch", () => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SECRET_KEY: "test-secret",
    NEXT_PUBLIC_APP_URL: "https://churru.example.test",
    WHATSAPP_ACCESS_TOKEN: "test-token",
    WHATSAPP_PHONE_NUMBER_ID: "123",
    WHATSAPP_API_VERSION: "v27.0",
  };
  assert.equal(notificationsConfigured(env), true);
  assert.equal(notificationsConfigured({ ...env, VERCEL_ENV: "production" }), true);
  assert.equal(notificationsConfigured({ ...env, VERCEL_ENV: "preview" }), false);
  assert.equal(notificationsConfigured({ ...env, NEXT_PHASE: "phase-production-build" }), false);
  assert.equal(notificationsConfigured({ ...env, WHATSAPP_NOTIFICATIONS_ENABLED: "false" }), false);
  assert.equal(notificationsConfigured({ ...env, SUPABASE_SECRET_KEY: "" }), false);
});

test("scheduler fails closed and never dispatches unauthorized requests", async () => {
  let calls = 0;
  const secret = "s".repeat(64);
  const run = async () => { calls++; return 3; };
  const request = (authorization?: string) => new Request(
    "https://churru.example.test/api/whatsapp/notifications",
    { headers: authorization ? { authorization } : {} },
  );
  assert.equal((await handleNotificationRequest(request(), { secret: undefined, run })).status, 503);
  assert.equal((await handleNotificationRequest(request(), { secret: "weak", run })).status, 503);
  assert.equal((await handleNotificationRequest(request(), { secret, run })).status, 401);
  assert.equal((await handleNotificationRequest(request("Bearer wrong"), { secret, run })).status, 401);
  assert.equal(calls, 0);
  const result = await handleNotificationRequest(request(`Bearer ${secret}`), { secret, run });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { processed: 3 });
  assert.equal(calls, 1);
  const disabled = await handleNotificationRequest(request(`Bearer ${secret}`), {
    secret, run: async () => null,
  });
  assert.equal(disabled.status, 503);
  const failed = await handleNotificationRequest(request(`Bearer ${secret}`), {
    secret, run: async () => { throw new Error("secret provider details"); },
  });
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /secret provider details/);
});

test("both admin mutations kick notifications only after a successful RPC", () => {
  const source = readFileSync(new URL("../app/admin/actions.ts", import.meta.url), "utf8");
  for (const name of ["executeOperation", "createManualOrder"]) {
    const body = source.split(`export async function ${name}(`)[1].split("export async function")[0];
    assert.equal((body.match(/scheduleNotifications\(\)/g) ?? []).length, 1);
    assert.ok(body.indexOf("scheduleNotifications()") > body.indexOf("if (result.error)"));
  }
});
