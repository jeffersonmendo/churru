"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { money, dateTime, label, text } from "@/lib/admin/format";

export function useAdminFormat() {
  const locale = useLocale();
  const labels = useTranslations("Labels");
  return useMemo(
    () => ({
      money: (value: unknown) => money(value, locale),
      dateTime: (value: unknown) => dateTime(value, locale),
      label: (value: unknown) => {
        const key = text(value, "");
        return key && labels.has(key) ? labels(key) : label(value);
      },
    }),
    [locale, labels],
  );
}
