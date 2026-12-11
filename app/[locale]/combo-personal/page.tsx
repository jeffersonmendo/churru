import { Suspense } from "react";
import { connection } from "next/server";
import { getCatalog } from "@/lib/storefront/server";
import { ComboBuilder } from "@/components/storefront/combo-builder";
import { StoreLoading } from "@/components/storefront/landing";
async function CatalogBuilder() {
  await connection();
  return <ComboBuilder initialCatalog={await getCatalog()} />;
}
export default function PersonalComboPage() {
  return (
    <Suspense fallback={<StoreLoading />}>
      <CatalogBuilder />
    </Suspense>
  );
}
