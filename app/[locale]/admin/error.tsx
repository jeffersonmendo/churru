"use client";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
export default function AdminError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const t = useTranslations("App");
  return (
    <div className="flex flex-col gap-4 p-8">
      <Alert variant="destructive">
        <AlertTitle>{t("weCouldnTLoadTheWorkspace")}</AlertTitle>
        <AlertDescription>
          {t("checkThatSupabaseIsRunningAndTheLatestMigrations")}{" "}
        </AlertDescription>
      </Alert>
      <Button className="self-start" onClick={reset}>
        {t("tryAgain")}{" "}
      </Button>
    </div>
  );
}
