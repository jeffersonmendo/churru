"use client";

import { useLocale } from "next-intl";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

const makeFormatter = (locale: string) =>
  new Intl.DateTimeFormat(locale, {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export function CaliforniaClock() {
  const locale = useLocale();
  const formatter = makeFormatter(locale);
  const t = useTranslations("App");
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <time
      className="hidden text-sm tabular-nums text-muted-foreground sm:block"
      dateTime={now?.toISOString()}
      aria-label={t("currentDateAndTimeInCalifornia")}
    >
      {now ? formatter.format(now) : "--:--"}
    </time>
  );
}
