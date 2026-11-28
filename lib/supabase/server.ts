import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { supabaseConfig } from "./config";

export async function createSupabaseServer() {
  const store = await cookies();
  const { url, key } = supabaseConfig();
  return createServerClient<Database, "api">(url, key, {
    db: { schema: "api" },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
    cookies: {
      getAll: () => store.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet)
            store.set(name, value, options);
        } catch {
          // Server Components cannot write cookies. Proxy refreshes the session;
          // actions and callback handlers persist their own auth changes.
        }
      },
    },
  });
}
