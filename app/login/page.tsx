import { Suspense } from "react";
import { AuthSkeleton } from "@/components/auth/auth-skeleton";
import { AuthForm } from "@/components/auth/auth-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";
async function Content({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const { notice } = await searchParams;
  if (!isSupabaseConfigured())
    return (
      <main className="p-8">
        Configure NEXT_PUBLIC_SUPABASE_URL and
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to enable staff sign-in.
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
