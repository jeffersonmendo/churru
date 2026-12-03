import { useTranslations } from "next-intl";
import Link from "next/link";
export default function TrackingNotFound() {
  const t = useTranslations("App");
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-8">
      <h1 className="text-2xl font-semibold">
        {t("thisTrackingLinkIsUnavailable")}{" "}
      </h1>
      <p className="text-muted-foreground">
        {t("itMayHaveExpiredOrBeenRevokedNoPrivate")}{" "}
      </p>
      <Link href="/" className="underline">
        {t("backToChurru")}{" "}
      </Link>
    </main>
  );
}
