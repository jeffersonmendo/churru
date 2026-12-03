"use server";

import { hasLocale } from "next-intl";
import { cookies } from "next/headers";
import { routing } from "./routing";

export async function setLocale(locale: string) {
  if (!hasLocale(routing.locales, locale))
    throw new Error("Unsupported locale");
  (await cookies()).set("NEXT_LOCALE", locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
  });
}
