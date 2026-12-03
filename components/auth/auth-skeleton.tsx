import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
export function AuthSkeleton() {
  const t = useTranslations("App");
  return (
    <main
      className="flex min-h-dvh items-center justify-center bg-muted/30 p-6"
      aria-busy="true"
    >
      <div className="flex w-full max-w-md flex-col gap-8">
        <p className="sr-only">{t("loadingStaffSignIn")}</p>
        <Skeleton className="mx-auto h-10 w-32" />
        <div className="flex flex-col gap-6 rounded-xl border bg-card p-6">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-5" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      </div>
    </main>
  );
}
