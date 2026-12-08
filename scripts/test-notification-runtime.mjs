// Exercise real Next dev/build/start with fake RPCs and a fake Graph sender.
// Never load project .env files or contact the real WhatsApp API.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { cp, mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
await mkdir(join(root, ".e2e"), { recursive: true });
const workdir = await mkdtemp(join(root, ".e2e", "notifications-"));
const appDir = join(workdir, "app");
await mkdir(appDir);
for (const path of [
  "app",
  "components",
  "hooks",
  "lib",
  "bot",
  "i18n",
  "messages",
  "public",
  "proxy.ts",
  "instrumentation.ts",
  "tsconfig.json",
  "package.json",
])
  await cp(join(root, path), join(appDir, path), { recursive: true });
await symlink(join(root, "node_modules"), join(appDir, "node_modules"), "dir");
await writeFile(
  join(appDir, "next.config.ts"),
  `import config from "../../../next.config";
export default { ...config, turbopack: { ...config.turbopack, root: ${JSON.stringify(root)} } };
`,
);
// Test-only request context; this route exists only in the disposable copy.
await mkdir(join(appDir, "app/api/test-notification-kick"), {
  recursive: true,
});
await writeFile(
  join(appDir, "app/api/test-notification-kick/route.ts"),
  `
import { scheduleNotifications } from "@/bot/notification-kick";
export async function POST() {
  scheduleNotifications();
  return Response.json({ committed: true });
}
`,
);

let queue = [];
let sent = [];
let claims = 0;
let finishes = 0;
let children = [];
const backend = createServer(async (request, response) => {
  try {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const params = raw ? JSON.parse(raw) : {};
    const path = new URL(request.url, "http://localhost").pathname;
    response.setHeader("Content-Type", "application/json");
    let result;
    if (path === "/test/provider") {
      assert.equal(request.headers.authorization, "Bearer fake-access-token");
      sent.push(params);
      result = { messages: [{ id: `fake-${sent.length}` }] };
    } else {
      assert.equal(request.headers.apikey, "fake-backend-secret");
      const rpc = path.split("/").at(-1);
      if (rpc === "worker_claim_notifications") {
        claims++;
        const item = queue.find(
          (n) => n.state === "pending" && n.dueAt <= Date.now(),
        );
        if (item) item.state = "processing";
        result = item
          ? [
              {
                notification_id: item.id,
                lease_token: `lease-${item.id}`,
                order_id: "test-order",
                order_number: 24,
                phone: "+15550000999",
                event_type: item.type,
                template: null,
                messaging_deadline: new Date(Date.now() + 60_000).toISOString(),
              },
            ]
          : [];
      } else if (rpc === "bot_customer_context") {
        result = {
          customer: { blocked: false },
          orders: [
            {
              id: "test-order",
              order_number: 24,
              status: "completed",
              kitchen_status: "delivered",
              total_cents: 1500,
              payment_method: "cash",
              feedback: null,
              tracking_token: "x".repeat(43),
            },
          ],
        };
      } else if (rpc === "get_menu") {
        result = { business: { timezone: "America/Los_Angeles" } };
      } else if (rpc === "worker_finish_notification") {
        assert.equal(params.p_error, undefined);
        const item = queue.find((n) => n.id === params.p_notification);
        assert.equal(item.state, "processing");
        item.state = "sent";
        finishes++;
        result = {};
      } else throw new Error(`Unexpected test RPC ${rpc}`);
    }
    response.end(JSON.stringify(result));
  } catch (error) {
    response.statusCode = 500;
    response.end(JSON.stringify({ message: String(error) }));
  }
});
backend.listen(0, "127.0.0.1");
await once(backend, "listening");
const backendUrl = `http://127.0.0.1:${backend.address().port}`;
const preload = join(workdir, "fake-graph.mjs");
await writeFile(
  preload,
  `const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.hostname === "graph.facebook.com") {
    return realFetch(${JSON.stringify(backendUrl + "/test/provider")}, init);
  }
  if (["localhost", "127.0.0.1", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
    return realFetch(input, init);
  }
  throw new Error("External request blocked by isolated notification test");
};
`,
);
const env = { ...process.env };
for (const key of Object.keys(env))
  if (
    /^(NEXT_PUBLIC_|SUPABASE_|WHATSAPP_|VERCEL|CRON_SECRET|NODE_ENV|NODE_OPTIONS|NEXT_PHASE)/.test(
      key,
    )
  )
    delete env[key];
Object.assign(env, {
  NEXT_PUBLIC_APP_URL: "https://churru.example.test",
  NEXT_PUBLIC_SUPABASE_URL: backendUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fake-publishable-key",
  SUPABASE_SECRET_KEY: "fake-backend-secret",
  WHATSAPP_ACCESS_TOKEN: "fake-access-token",
  WHATSAPP_PHONE_NUMBER_ID: "123",
  WHATSAPP_API_VERSION: "v27.0",
  WHATSAPP_NOTIFICATIONS_ENABLED: "true",
  CRON_SECRET: "test-only-scheduler-secret-".repeat(3),
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_OPTIONS: `--import ${pathToFileURL(preload)}`,
});

function next(args, label, overrides = {}) {
  const child = spawn(
    process.execPath,
    [join(root, "node_modules/next/dist/bin/next"), ...args],
    {
      cwd: appDir,
      env: { ...env, ...overrides },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      child.output += chunk.toString();
    });
  child.label = label;
  children.push(child);
  return child;
}
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, "exit");
  child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
  await done;
  clearTimeout(timeout);
}
async function waitFor(condition, child, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(`${child.label} exited:\n${child.output}`);
    if (Date.now() > until)
      throw new Error(`${child.label} timed out:\n${child.output}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
async function checkRuntime(mode) {
  sent = [];
  claims = 0;
  finishes = 0;
  queue = [
    {
      id: `${mode}-delivered`,
      type: "delivered",
      dueAt: Date.now(),
      state: "pending",
    },
  ];
  const app = next(
    [mode, appDir, "--hostname", "127.0.0.1", "--port", "0"],
    mode,
  );
  await waitFor(() => app.output.match(/http:\/\/127\.0\.0\.1:\d+/), app);
  const origin = app.output.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  // No request to the app has been made: startup alone must drain the outbox.
  await waitFor(() => finishes === 1, app);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].interactive.type, "cta_url");
  assert.match(sent[0].interactive.header.image.link, /poster-thank-you/);

  const unauthorized = await fetch(origin + "/api/whatsapp/notifications");
  assert.equal(unauthorized.status, 401);
  queue.push({
    id: `${mode}-survey`,
    type: "feedback_requested",
    dueAt: Date.now() + 1500,
    state: "pending",
  });
  // No HTTP wake-up: a scheduled survey is picked up by the same Next process.
  await waitFor(() => finishes === 2, app);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].interactive.type, "cta_url");
  assert.match(sent[1].interactive.header.image.link, /poster-rating\.PNG$/);
  assert.match(sent[1].interactive.action.parameters.url, /#rating$/);
  const flush = await fetch(origin + "/api/whatsapp/notifications", {
    headers: { authorization: `Bearer ${env.CRON_SECRET}` },
  });
  assert.equal(flush.status, 200);
  assert.deepEqual(await flush.json(), { processed: 0 });
  assert.equal(sent.length, 2);
  await stop(app);
  await writeFile(join(workdir, `${mode}.log`), app.output);
  console.log(
    `PASS: next ${mode} automatically sends startup and delayed notifications; no separate worker, real DB or WhatsApp sender`,
  );
}

async function checkServerlessRequests() {
  sent = [];
  claims = 0;
  finishes = 0;
  queue = [];
  const app = next(
    ["start", appDir, "--hostname", "127.0.0.1", "--port", "0"],
    "serverless",
    {
      VERCEL: "1",
      VERCEL_ENV: "production",
    },
  );
  await waitFor(() => app.output.match(/http:\/\/127\.0\.0\.1:\d+/), app);
  const origin = app.output.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  await new Promise((resolve) => setTimeout(resolve, 3500));
  assert.equal(claims, 0, "Serverless instances must not poll at startup");
  queue.push({
    id: "serverless-immediate",
    type: "delivered",
    dueAt: Date.now(),
    state: "pending",
  });
  const mutation = await fetch(origin + "/api/test-notification-kick", {
    method: "POST",
  });
  assert.equal(mutation.status, 200);
  assert.deepEqual(await mutation.json(), { committed: true });
  await waitFor(() => finishes === 1, app);
  assert.equal(sent.length, 1);
  queue.push({
    id: "serverless-delayed",
    type: "feedback_requested",
    dueAt: Date.now() + 1000,
    state: "pending",
  });
  await new Promise((resolve) => setTimeout(resolve, 3500));
  assert.equal(
    finishes,
    1,
    "Without a scheduler serverless does not pretend to run a permanent timer",
  );
  const unauthorized = await fetch(origin + "/api/whatsapp/notifications");
  assert.equal(unauthorized.status, 401);
  const scheduled = await fetch(origin + "/api/whatsapp/notifications", {
    headers: { authorization: `Bearer ${env.CRON_SECRET}` },
  });
  assert.equal(scheduled.status, 200);
  assert.deepEqual(await scheduled.json(), { processed: 1 });
  assert.equal(finishes, 2);
  assert.equal(sent.length, 2);
  await stop(app);
  await writeFile(join(workdir, "serverless.log"), app.output);
  console.log(
    "PASS: post-commit after() sends immediately without a polling loop; authenticated scheduler handles delayed work",
  );
}

try {
  await checkRuntime("dev");
  sent = [];
  claims = 0;
  queue = [
    {
      id: "build-must-not-send",
      type: "delivered",
      dueAt: Date.now(),
      state: "pending",
    },
  ];
  const build = next(["build", appDir], "build");
  const timeout = setTimeout(() => build.kill("SIGTERM"), 240_000);
  const [code] = await once(build, "exit");
  clearTimeout(timeout);
  await writeFile(join(workdir, "build.log"), build.output);
  assert.equal(code, 0, build.output);
  assert.equal(claims, 0, "Production builds must not claim or send messages");
  assert.equal(sent.length, 0);
  console.log("PASS: production build never starts notification delivery");
  await checkRuntime("start");
  await checkServerlessRequests();
  console.log(`Isolated logs: ${workdir}`);
} finally {
  for (const child of children) await stop(child);
  await new Promise((resolve) => backend.close(resolve));
}
