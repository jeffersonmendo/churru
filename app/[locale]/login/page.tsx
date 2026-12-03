import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AuthSkeleton } from "@/components/auth/auth-skeleton";
import { AuthForm } from "@/components/auth/auth-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";
async function Content({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const t = await getTranslations("App");
  const { notice } = await searchParams;
  if (!isSupabaseConfigured())
    return (
      <main className="p-8">
        {t(
          "configureNext_public_supabase_urlAndNext_public_supabase_publishable_keyToEnableStaffSignIn",
        )}{" "}
      </main>
    );
  return <AuthForm mode="login" notice={notice} />;
}
export default function LoginPage(props: {
  searchParams: Promise<{ notice?: string }>;
}) {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}
