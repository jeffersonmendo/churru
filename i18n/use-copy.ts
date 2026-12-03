"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { createCopy } from "./copy";

export function useCopy() {
  const t = useTranslations("App");
  return useMemo(() => createCopy(t), [t]);
}
