import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, supabaseConfig } from "@/lib/supabase/config";

import createMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";

const handleI18nRouting = createMiddleware(routing);
const handleSpanishTracking = createMiddleware({
  ...routing,
  defaultLocale: "es",
  localeDetection: false,
  localeCookie: false,
});

export async function proxy(request: NextRequest) {
  const response = request.nextUrl.pathname.startsWith("/auth/")
    ? NextResponse.next({ request })
    : request.nextUrl.pathname.startsWith("/track/") &&
        request.nextUrl.searchParams.get("lang") === "es"
      ? handleSpanishTracking(request)
      : handleI18nRouting(request);
  response.headers.set("Cache-Control", "private, no-store");
  if (!isSupabaseConfigured()) return response;
  const { url, key } = supabaseConfig();
  const client = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet)
          request.cookies.set(name, value);
        const overridden = new Set(
          (response.headers.get("x-middleware-override-headers") ?? "")
            .split(",")
            .filter(Boolean),
        );
        overridden.add("cookie");
        response.headers.set(
          "x-middleware-override-headers",
          [...overridden].join(","),
        );
        response.headers.set(
          "x-middleware-request-cookie",
          request.headers.get("cookie") ?? "",
        );
        for (const { name, value, options } of cookiesToSet)
          response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers))
          response.headers.set(name, value);
        response.headers.set("Cache-Control", "private, no-store");
      },
    },
  });
  // Signature-validated claims, not the unverified cookie session object.
  await client.auth.getClaims();
  return response;
}
export const config = {
  matcher: ["/((?!api|auth|_next|_vercel|.*\\..*).*)", "/auth/:path*"],
};
