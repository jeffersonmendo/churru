import { Suspense } from "react";
import { Landing, StoreLoading } from "@/components/storefront/landing";
export default function Home() {
  return (
    <Suspense fallback={<StoreLoading />}>
      <Landing />
    </Suspense>
  );
}
