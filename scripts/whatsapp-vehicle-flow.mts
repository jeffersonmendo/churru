// Publish only the vehicle form to the explicitly configured messaging account.
import nextEnv from "@next/env";
import { vehicleFlowDefinition, vehicleFlowName } from "../bot/vehicle-flow";

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(vehicleFlowDefinition, null, 2));
} else {
  if (!process.argv.includes("--publish") && !process.argv.includes("--check"))
    throw new Error("Use --json, --check or --publish. No changes were made.");
  nextEnv.loadEnvConfig(process.cwd());
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const account = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const version = process.env.WHATSAPP_API_VERSION;
  if (!token || !/^\d+$/.test(account ?? "") || !/^v\d+\.\d+$/.test(version ?? ""))
    throw new Error("Configure the Meta access token, business account ID and API version.");
  type Flow = { id: string; name: string; status: string; validation_errors?: unknown[] };
  async function graph(path: string, body?: unknown) {
    const response = await fetch(`https://graph.facebook.com/${version}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json();
    if (!response.ok && data.error?.code === 139000)
      throw new Error("Meta blocked Flow publication (139000/4233020: Blocked by Integrity). Leave WHATSAPP_VEHICLE_FLOW_ID empty and resolve account eligibility with Meta Support; do not enable a draft.");
    if (!response.ok)
      throw new Error(`Meta rejected Flow operation (HTTP ${response.status}, code ${data.error?.code ?? "unknown"}, subcode ${data.error?.error_subcode ?? "none"}).`);
    return data;
  }
  let flow: Flow | undefined;
  let after: string | undefined;
  do {
    const params = new URLSearchParams({ fields: "id,name,status,validation_errors", limit: "100" });
    if (after) params.set("after", after);
    const page = await graph(`${account}/flows?${params}`);
    flow = (page.data as Flow[]).find((item) => item.name === vehicleFlowName);
    after = page.paging?.next ? page.paging?.cursors?.after : undefined;
  } while (!flow && after);
  if (!flow && process.argv.includes("--publish")) {
    const created = await graph(`${account}/flows`, {
      name: vehicleFlowName,
      categories: ["CUSTOMER_SUPPORT"],
      flow_json: JSON.stringify(vehicleFlowDefinition),
      publish: false,
    });
    if (created.validation_errors?.length)
      throw new Error(`Vehicle Flow validation errors: ${JSON.stringify(created.validation_errors)}`);
    if (!/^\d+$/.test(created.id ?? "")) throw new Error("Meta returned no Flow ID; inspect the configured account before retrying.");
    flow = await graph(`${created.id}?fields=id,name,status,validation_errors`) as Flow;
  }
  if (flow?.status === "DRAFT" && process.argv.includes("--publish")) {
    if (flow.validation_errors?.length) throw new Error("The vehicle Flow has validation errors; publication was not attempted.");
    await graph(`${flow.id}/publish`, {});
    flow = await graph(`${flow.id}?fields=id,name,status,validation_errors`) as Flow;
  }
  console.log(JSON.stringify({ name: vehicleFlowName, status: flow?.status ?? "MISSING", id: flow?.id }));
  if (flow?.status === "PUBLISHED") console.log(`WHATSAPP_VEHICLE_FLOW_ID=${flow.id}`);
  if (flow?.status !== "PUBLISHED") process.exitCode = 1;
}
