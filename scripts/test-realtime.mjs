// Transport verification without depending on the app's routing or translations.
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const workdir = process.env.CHURRU_E2E_WORKDIR;
const projectId = process.env.CHURRU_E2E_PROJECT_ID;
if (!workdir || !/^churru-e2e-[0-9a-f]{12}$/.test(projectId ?? "")) throw new Error("Use the isolated realtime test runner.");
if (!readFileSync(join(workdir, "supabase/config.toml"), "utf8").includes(`project_id = "${projectId}"`)) throw new Error("Isolated project identity mismatch.");
const config = JSON.parse(execFileSync("supabase", ["status", "--workdir", workdir, "--output", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
if (!["localhost", "127.0.0.1"].includes(new URL(config.API_URL).hostname) || ["54321", "54322"].includes(new URL(config.API_URL).port) || new URL(config.DB_URL).port === "54322") throw new Error("Refusing the working database.");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const root = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
const clients = [];
const sql = (query) => execFileSync("docker", ["exec", "-i", `supabase_db_${projectId}`, "psql", "-X", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"], { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
async function user(role) {
  const email = `live-${role}-${randomUUID()}@example.test`;
  const password = randomUUID() + "Aa!9";
  const created = await root.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  if (role !== "outsider") sql(`insert into churru_private.admin_members(user_id,role) values('${created.data.user.id}','${role}');`);
  const client = createClient(config.API_URL, config.ANON_KEY, options);
  clients.push(client);
  const auth = await client.auth.signInWithPassword({ email, password });
  if (auth.error) throw auth.error;
  return { client, id: created.data.user.id };
}
async function subscription(client, allowed = true, privateChannel = true) {
  await client.realtime.setAuth();
  const messages = [];
  let waiter;
  const channel = client.channel("churru:staff:updates", { config: { private: privateChannel } }).on("broadcast", { event: "changed" }, ({ payload }) => {
    messages.push(payload);
    waiter?.(payload);
  });
  const status = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve("timeout"), 10000);
    channel.subscribe((state) => {
      if (["SUBSCRIBED", "CHANNEL_ERROR", "TIMED_OUT"].includes(state)) { clearTimeout(timer); resolve(state); }
    });
  });
  if (status !== (allowed ? "SUBSCRIBED" : "CHANNEL_ERROR")) throw new Error(`Unexpected channel authorization: ${status}`);
  return {
    channel,
    messages,
    next() { return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiter = undefined; reject(new Error("No websocket invalidation within five seconds")); }, 5000);
      waiter = (value) => { clearTimeout(timer); waiter = undefined; resolve(value); };
    }); },
  };
}
try {
  const owner = await user("owner");
  const kitchen = await user("kitchen");
  const pickup = await user("pickup");
  const outsider = await user("outsider");
  const ownerLive = await subscription(owner.client);
  const kitchenLive = await subscription(kitchen.client);
  const pickupLive = await subscription(pickup.client);
  await subscription(outsider.client, false);
  await outsider.client.removeAllChannels();
  const publicChannel = await subscription(outsider.client, true, false);
  const before = ownerLive.messages.length;
  const waiting = [ownerLive.next(), kitchenLive.next(), pickupLive.next()];
  sql("begin; update churru_private.stock set on_hand=on_hand+1; update churru_private.business_settings set operating_mode='paused'; commit;");
  const payloads = await Promise.all(waiting);
  await new Promise((resolve) => setTimeout(resolve, 300));
  if (ownerLive.messages.length !== before + 1) throw new Error("One transaction emitted duplicate messages");
  if (publicChannel.messages.length) throw new Error("Private invalidation leaked to a public channel");
  for (const payload of payloads) {
    const { id, ...businessPayload } = payload;
    if (JSON.stringify(businessPayload) !== '{"refresh":true}') throw new Error("Business data leaked into the websocket payload");
    if (id && !/^[0-9a-f-]{36}$/.test(id)) throw new Error("Invalid transport identifier");
  }
  console.log("PASS: real private websocket delivery to owner/kitchen/pickup in under five seconds; no public or non-staff access; one opaque invalidation per transaction");
  const committed = ownerLive.messages.length;
  sql("begin; update churru_private.stock set on_hand=on_hand+1; rollback;");
  await new Promise((resolve) => setTimeout(resolve, 300));
  if (ownerLive.messages.length !== committed) throw new Error("Rolled-back changes emitted an invalidation");
  const next = ownerLive.next();
  sql(`update churru_private.admin_members set active=false where user_id='${kitchen.id}';`);
  await next;
  await kitchen.client.removeChannel(kitchenLive.channel);
  await subscription(kitchen.client, false);
  const denied = await kitchen.client.schema("api").rpc("admin_get_kitchen");
  if (!denied.error || denied.error.code !== "42501") throw new Error("Revocation did not block protected reads");
  console.log("PASS: rollback safety, membership-change broadcasts, revoked subscription denial, and protected reads after revocation");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await Promise.all(clients.map((client) => client.removeAllChannels()));
}
