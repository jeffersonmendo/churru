import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireStaff } from "@/lib/admin/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { AdminShell } from "@/components/admin/shell";
import { AdminProviders } from "@/components/admin/providers";
import { Skeleton } from "@/components/ui/skeleton";
import { record, text } from "@/lib/admin/format";
async function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("App");
  await connection();
  if (!isSupabaseConfigured())
    return (
      <main className="p-8">
        {t("supabaseIsNotConfiguredSetTheUrlAndPublishable")}{" "}
      </main>
    );
  const { user, role, client } = await requireStaff();
  const menu = await client.rpc("get_menu");
  const businessStatus = menu.error
    ? null
    : text(record(record(menu.data).business).status, "") || null;
  return (
    <AdminProviders>
      <AdminShell
        email={user.email}
        role={role}
        businessStatus={businessStatus}
      >
        {children}
      </AdminShell>
    </AdminProviders>
  );
}
// Staff authorization cannot be validated by prerendering an anonymous prefetch.
export const instant = false;
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh gap-8 p-8">
          <Skeleton className="hidden w-56 md:block" />
          <div className="flex flex-1 flex-col gap-6">
            <Skeleton className="h-14" />
            <Skeleton className="h-48" />
            <Skeleton className="h-80" />
          </div>
        </div>
      }
    >
      <ProtectedLayout>{children}</ProtectedLayout>
    </Suspense>
  );
}

export async function generateMetadata() {
  const t = await getTranslations("Metadata");
  return { title: t("workspace"), robots: { index: false, follow: false } };
}
