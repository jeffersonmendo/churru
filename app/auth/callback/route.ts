import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const client = await createSupabaseServer();
  if (code) {
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) {
      const target =
        request.nextUrl.searchParams.get("next") === "/reset-password"
          ? "/reset-password"
          : "/admin";
      return NextResponse.redirect(new URL(target, request.url), {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
  }
  return NextResponse.redirect(
    new URL("/forgot-password?notice=expired", request.url),
  );
}
