import "server-only";
import { connection } from "next/server";
import { requireSection } from "./auth";
import {
  businessDate,
  record,
  rows,
  nextDate,
  californiaMidnight,
  type Row,
} from "./format";
import type { Section } from "./navigation";
import type { Database, Json } from "@/lib/database.types";
import { z } from "zod";
export type Search = { [key: string]: string | string[] | undefined };
export type AdminData = {
  section: Section;
  records: Row[];
  extra: Row;
  configuration: Row;
  from: string;
  until: string;
  search: string;
  page: number;
};
export async function loadSection(
  section: Section,
  query: Search,
): Promise<AdminData> {
  await connection();
  const { client, role } = await requireSection(section);
  const today = businessDate();
  const from = z.iso.date().safeParse(query.from);
  const until = z.iso.date().safeParse(query.until);
  const end = until.success ? until.data : today;
  const start =
    from.success &&
    from.data <= end &&
    Date.parse(end) - Date.parse(from.data) <= 366 * 86400000
      ? from.data
      : businessDate(new Date(Date.parse(end + "T12:00:00Z") - 6 * 86400000));
  const search =
    typeof query.search === "string" ? query.search.slice(0, 100) : "";
  const page = Math.max(0, Math.min(10000, Number(query.page) || 0));
  const data: AdminData = {
    section,
    records: [],
    extra: {},
    configuration: {},
    from: start,
    until: end,
    search,
    page,
  };
  type Functions = Database["api"]["Functions"];
  async function call<K extends keyof Functions>(
    name: K,
    args?: Functions[K]["Args"],
  ): Promise<Json> {
    const result = await client.rpc(name, args as never);
    if (result.error) throw new Error(`${name}: ${result.error.message}`);
    return result.data;
  }
  const needsConfiguration = [
    "service",
    "dashboard",
    "products",
    "combos",
    "inventory",
    "production",
    "purchases",
    "settings",
    "orders",
  ].includes(section);
  if (needsConfiguration)
    data.configuration = record(await call("admin_get_configuration"));
  const list = async (module: string) =>
    rows(
      await call("admin_list_records", {
        p_module: module,
        p_limit: 100,
        p_offset: page * 100,
      }),
    );
  switch (section) {
    case "service":
      data.extra = record(await call("admin_get_service"));
      data.records = rows(data.extra.orders);
      break;
    case "dashboard": {
      data.extra = record(await call("admin_get_dashboard"));
      data.records = rows(await call("admin_list_orders", { p_limit: 8 }));
      break;
    }
    case "orders":
      data.records = rows(
        await call("admin_list_orders", {
          p_search: search || undefined,
          p_status:
            typeof query.status === "string" && query.status !== "all"
              ? query.status
              : undefined,
          p_limit: 50,
          p_offset: page * 50,
          p_from: californiaMidnight(start),
          p_until: new Date(
            Date.parse(californiaMidnight(nextDate(end))) - 1,
          ).toISOString(),
        }),
      );
      if (
        data.records.some((order) =>
          ["awaiting_payment", "payment_review", "confirmed"].includes(
            String(order.status),
          ),
        )
      ) {
        const service = rows(record(await call("admin_get_service")).orders);
        const active = new Map(service.map((order) => [order.id, order]));
        data.records = data.records.map((order) => ({
          ...order,
          ...active.get(order.id),
        }));
      }
      break;
    case "kitchen":
      data.extra = {
        ...record(await call("admin_get_kitchen")),
        can_manage_orders: ["owner", "admin"].includes(role),
      };
      data.records = rows(data.extra.queue);
      break;
    case "pickups":
      data.records = rows(await call("admin_get_pickups"));
      break;
    case "payments":
      data.records = await list(
        typeof query.view === "string" &&
          ["payments", "refunds", "issues"].includes(query.view)
          ? query.view
          : "declarations",
      );
      break;
    case "products":
      data.records = rows(data.configuration.products);
      break;
    case "combos":
      data.records = rows(data.configuration.combos);
      break;
    case "inventory":
      data.extra = record(await call("admin_get_inventory"));
      data.records = rows(data.extra.balances);
      break;
    case "production":
      data.records = await list("plans");
      data.extra.runs = await list("production");
      break;
    case "customers":
      data.records = rows(
        await call("admin_list_customers", {
          p_search: search || undefined,
          p_limit: 50,
          p_offset: page * 50,
        }),
      );
      break;
    case "analytics":
    case "finances":
      data.extra = record(
        await call("admin_get_reports", { p_from: start, p_until: end }),
      );
      if (section === "finances") data.records = await list("expenses");
      break;
    case "purchases":
      data.records = await list(
        query.view === "suppliers" ? "suppliers" : "purchases",
      );
      data.extra.suppliers = await list("suppliers");
      data.extra.items = await list("purchase_items");
      break;
    case "notifications":
      data.records = await list("notifications");
      break;
    case "settings":
      data.extra = data.configuration;
      break;
    case "audit":
      data.records = await list("audit");
      break;
  }
  return data;
}
