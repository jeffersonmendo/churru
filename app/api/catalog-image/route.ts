import { NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";

export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") ?? "";
  if (
    !/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+\.(png|webp|jpe?g)$/i.test(path) ||
    path.includes("..") ||
    /poster-/i.test(path)
  )
    return new Response(null, { status: 400 });
  try {
    const url = new URL(
      `/storage/v1/object/public/product-images/${path}`,
      supabaseConfig().url,
    );
    const result = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    const type = result.headers.get("content-type") ?? "";
    if (!result.ok || !/^image\/(png|webp|jpeg)(;|$)/i.test(type))
      return new Response(null, { status: 404 });
    return new Response(result.body, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
