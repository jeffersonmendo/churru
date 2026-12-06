import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/database.types";
import { RpcError, type Backend } from "./types";

// Node-only module. Never import into a Client Component.
export function createBackend(): Backend {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key)
    throw new Error(
      "Configure Supabase URL and server secret before starting the bot.",
    );
  const client = createClient<Database>(url, key, {
    db: { schema: "api" },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
    },
  });
  return {
    async rpc(name, args) {
      const { data, error } = await client.rpc(name, args);
      if (error) throw new RpcError(error.code, error.message);
      return data;
    },
  };
}
