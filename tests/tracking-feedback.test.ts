import { test } from "node:test";
import assert from "node:assert/strict";
import { submitTrackingFeedback } from "../app/track/actions";

const valid = { token: "x".repeat(43), experience: 5, taste: 4 };

test("feedback action rejects malformed arguments before any network request", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Unexpected network request");
  };
  try {
    for (const input of [
      null,
      {},
      { ...valid, token: "bad" },
      { ...valid, experience: 6 },
      { ...valid, taste: 1.5 },
      { ...valid, taste: "4" },
      { ...valid, orderId: "other-order" },
    ]) {
      assert.deepEqual(await submitTrackingFeedback(input), {
        ok: false,
        error: "feedbackInvalid",
      });
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("feedback saves from the server with only the publishable key and returns actual stored scores", async () => {
  const originalFetch = globalThis.fetch;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://internal-supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    calls++;
    assert.equal(
      String(input),
      "http://internal-supabase.test/rest/v1/rpc/submit_order_feedback",
    );
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("apikey"), "test-publishable-key");
    assert.equal(headers.get("authorization"), "Bearer test-publishable-key");
    assert.equal(headers.get("content-profile"), "api");
    assert.equal(init?.cache, "no-store");
    assert.ok(init?.signal);
    assert.deepEqual(JSON.parse(String(init?.body)), {
      p_token: valid.token,
      p_experience: 5,
      p_taste: 4,
    });
    // The earlier experience answer wins; never echo optimistic client scores.
    return Response.json({ experience: 3, taste: 4 });
  };
  try {
    assert.deepEqual(await submitTrackingFeedback(valid), {
      ok: true,
      feedback: { experience: 3, taste: 4 },
    });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = oldKey;
  }
});

test("feedback action distinguishes unavailable links, invalid scores and server failures without exposing details", async () => {
  const originalFetch = globalThis.fetch;
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://internal-supabase.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  try {
    for (const [code, message, expected] of [
      ["P0002", "Feedback unavailable", "feedbackUnavailable"],
      ["P0001", "Invalid bearer token", "feedbackUnavailable"],
      ["P0001", "Invalid rating", "feedbackInvalid"],
      ["42501", "Private table permission detail", "feedbackError"],
      ["PGRST202", "Private schema detail", "feedbackError"],
    ]) {
      globalThis.fetch = async () =>
        Response.json({ code, message }, { status: 400 });
      assert.deepEqual(await submitTrackingFeedback(valid), {
        ok: false,
        error: expected,
      });
    }
    globalThis.fetch = async () => {
      throw new Error("Private network detail");
    };
    assert.deepEqual(await submitTrackingFeedback(valid), {
      ok: false,
      error: "feedbackError",
    });
    globalThis.fetch = async () => Response.json({});
    assert.deepEqual(await submitTrackingFeedback(valid), {
      ok: false,
      error: "feedbackError",
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = oldKey;
  }
});
