import { Suspense } from "react";
import { AuthSkeleton } from "@/components/auth/auth-skeleton";
import { AuthForm } from "@/components/auth/auth-form";
async function Content({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  return <AuthForm mode="forgot" notice={(await searchParams).notice} />;
}
export default function ForgotPasswordPage(props: {
  searchParams: Promise<{ notice?: string }>;
}) {
  return (
    <Suspense fallback={<AuthSkeleton />}>
      <Content {...props} />
    </Suspense>
  );
}
