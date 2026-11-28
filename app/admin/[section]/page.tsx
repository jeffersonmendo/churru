import { Suspense } from "react";
import { notFound } from "next/navigation";
import { sections } from "@/lib/admin/navigation";
import { loadSection, type Search } from "@/lib/admin/data";
import { SectionView } from "@/components/admin/section-view";
import { Skeleton } from "@/components/ui/skeleton";
type Props = {
  params: Promise<{ section: string }>;
  searchParams: Promise<Search>;
};
async function Content({ params, searchParams }: Props) {
  const { section } = await params;
  const definition = sections.find(
    (s) => s.key === section && s.key !== "dashboard",
  );
  if (!definition) notFound();
  const data = await loadSection(definition.key, await searchParams);
  return (
    <SectionView
      key={`${section}-${data.from}-${data.until}-${data.search}-${data.page}`}
      data={data}
    />
  );
}
export default function SectionPage(props: Props) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Content {...props} />
    </Suspense>
  );
}

export const instant = false;
