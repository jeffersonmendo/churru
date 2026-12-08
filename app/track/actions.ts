"use server";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/database.types";
import { supabaseConfig } from "@/lib/supabase/config";

const score = z.number().int().min(1).max(5);
const inputSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
    experience: score,
    taste: score,
  })
  .strict();
const feedbackSchema = z.object({ experience: score, taste: score });

export type FeedbackResult =
  | { ok: true; feedback: { experience: number; taste: number } }
  | {
      ok: false;
      error: "feedbackInvalid" | "feedbackUnavailable" | "feedbackError";
    };

export async function submitTrackingFeedback(
  input: unknown,
): Promise<FeedbackResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "feedbackInvalid" };
  try {
    // Reach internal Supabase from Next, not the customer's browser. Use only
    // the publishable key: the existing RPC still authorizes the tracking bearer.
    const { url, key } = supabaseConfig();
    const client = createClient<Database, "api">(url, key, {
      db: { schema: "api" },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            cache: "no-store",
            signal: AbortSignal.timeout(15_000),
          }),
      },
    });
    const { data, error } = await client.rpc("submit_order_feedback", {
      p_token: parsed.data.token,
      p_experience: parsed.data.experience,
      p_taste: parsed.data.taste,
    });
    if (error) {
      if (
        error.code === "P0002" ||
        (error.code === "P0001" && error.message === "Invalid bearer token")
      )
        return { ok: false, error: "feedbackUnavailable" };
      if (error.code === "P0001" && error.message === "Invalid rating")
        return { ok: false, error: "feedbackInvalid" };
      // Never log the bearer, RPC arguments or raw database/provider details.
      console.error(
        "Tracking feedback save failed; inspect RPC availability and server connectivity.",
      );
      return { ok: false, error: "feedbackError" };
    }
    const saved = feedbackSchema.safeParse(data);
    if (!saved.success) return { ok: false, error: "feedbackError" };
    return { ok: true, feedback: saved.data };
  } catch {
    return { ok: false, error: "feedbackError" };
  }
}
