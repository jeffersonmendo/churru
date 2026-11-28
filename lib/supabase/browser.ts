"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/database.types";
import { supabaseConfig } from "./config";
export function createSupabaseBrowser() {
  const { url, key } = supabaseConfig();
  return createBrowserClient<Database, "api">(url, key, {
    db: { schema: "api" },
  });
}
