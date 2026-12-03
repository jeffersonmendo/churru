import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/admin/auth";
import { homeFor } from "@/lib/admin/navigation";
import { loadSection, type Search } from "@/lib/admin/data";
import { SectionView } from "@/components/admin/section-view";
import { Skeleton } from "@/components/ui/skeleton";
async function Content({ searchParams }: { searchParams: Promise<Search> }) {
  const { role } = await requireStaff();
  if (role === "kitchen" || role === "pickup") redirect(homeFor(role));
  const data = await loadSection("dashboard", await searchParams);
  return <SectionView data={data} />;
}
export default function AdminPage(props: { searchParams: Promise<Search> }) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Content {...props} />
    </Suspense>
  );
}

export const instant = false;
