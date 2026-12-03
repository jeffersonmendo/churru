"use client";
import type { AdminData } from "@/lib/admin/data";
import { Overview } from "./overview";
import { Catalog } from "./catalog";
import { OperationsView } from "./operations-view";
import { BusinessView } from "./business-view";
import { SettingsView } from "./settings-view";
import { ServiceView } from "./service-view";
export function SectionView({ data }: { data: AdminData }) {
  if (data.section === "service") return <ServiceView data={data} />;
  if (data.section === "dashboard") return <Overview data={data} />;
  if (data.section === "settings") return <SettingsView data={data} />;
  if (["products", "combos"].includes(data.section))
    return <Catalog data={data} />;
  if (
    [
      "orders",
      "inventory",
      "production",
      "kitchen",
      "pickups",
      "payments",
    ].includes(data.section)
  )
    return <OperationsView data={data} />;
  return <BusinessView data={data} />;
}
