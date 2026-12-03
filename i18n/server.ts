import "server-only";

import { cookies, headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { hasLocale } from "next-intl";
import { routing } from "./routing";

/** Root params are unavailable in Server Actions; preserve the proxy-matched language. */
export async function getActionTranslations(namespace: "App") {
  const preferred = (await cookies()).get("NEXT_LOCALE")?.value;
  const matched = (await headers()).get("X-NEXT-INTL-LOCALE");
  const locale = hasLocale(routing.locales, preferred)
    ? preferred
    : hasLocale(routing.locales, matched)
      ? matched
      : routing.defaultLocale;
  return getTranslations({ locale, namespace });
}
