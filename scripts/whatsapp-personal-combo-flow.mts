// Draft creation only. This script cannot publish Flows or send messages.
import nextEnv from "@next/env";
import { writeFile } from "node:fs/promises";
import { createBackend } from "../bot/backend";
import type { Menu } from "../bot/types";
import { buildPersonalComboFlow, personalComboFlowName } from "../drafts/whatsapp/personal-combo-flow";

if (process.argv.slice(2).length !== 1 ||
    !["--export", "--create-draft"].includes(process.argv[2]))
  throw new Error("Use --export or --create-draft. Publishing and sending are not supported.");
nextEnv.loadEnvConfig(process.cwd());
const menu = await createBackend().rpc("get_menu", undefined as never) as unknown as Menu;
const definition = buildPersonalComboFlow(menu);
const json = JSON.stringify(definition, null, 2);
await writeFile(new URL("../drafts/whatsapp/personal-combo-flow.json", import.meta.url), `${json}\n`);
if (process.argv[2] === "--export") {
  console.log("Exported the catalog snapshot to drafts/whatsapp/personal-combo-flow.json. No Meta changes made.");
} else {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const account = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const version = process.env.WHATSAPP_API_VERSION;
  if (!token || !/^\d+$/.test(account ?? "") || !/^v\d+\.\d+$/.test(version ?? ""))
    throw new Error("Configure the Meta token, messaging account ID and API version.");
  async function graph(path: string, body?: Record<string, unknown> | FormData) {
    const multipart = body instanceof FormData;
    const response = await fetch(`https://graph.facebook.com/${version}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(multipart ? {} : { "Content-Type": "application/json" }) },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(`Meta rejected draft operation (HTTP ${response.status}, code ${result.error?.code ?? "unknown"}).`);
    return result;
  }
  type Flow = { id: string; name: string; status: string; validation_errors?: unknown[] };
  let flow: Flow | undefined;
  let after: string | undefined;
  do {
    const params = new URLSearchParams({ fields: "id,name,status,validation_errors", limit: "100" });
    if (after) params.set("after", after);
    const page = await graph(`${account}/flows?${params}`);
    flow = (page.data as Flow[]).find((item) => item.name === personalComboFlowName);
    after = page.paging?.next ? page.paging?.cursors?.after : undefined;
  } while (!flow && after);
  if (flow && flow.status !== "DRAFT") throw new Error("Refusing to change a non-draft Flow.");
  let result;
  if (!flow) {
    result = await graph(`${account}/flows`, {
      name: personalComboFlowName, categories: ["OTHER"], flow_json: json, publish: false,
    });
  } else {
    const form = new FormData();
    form.set("name", "flow.json");
    form.set("asset_type", "FLOW_JSON");
    form.set("file", new Blob([json], { type: "application/json" }), "flow.json");
    result = await graph(`${flow.id}/assets`, form);
  }
  const id = flow?.id ?? result.id;
  if (!/^\d+$/.test(id ?? "")) throw new Error("Meta returned no Flow ID; inspect the account before retrying.");
  const saved = await graph(`${id}?fields=id,name,status,validation_errors`) as Flow;
  if (saved.status !== "DRAFT") throw new Error("Expected the saved Flow to remain a draft.");
  if (result.validation_errors?.length || saved.validation_errors?.length)
    throw new Error(`Draft ${id} validation errors: ${JSON.stringify(result.validation_errors ?? saved.validation_errors)}`);
  console.log(JSON.stringify({ id: saved.id, name: saved.name, status: saved.status, validation_errors: saved.validation_errors ?? [], connected_to_bot: false }));
}
