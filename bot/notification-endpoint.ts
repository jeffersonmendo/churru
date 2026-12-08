import { equalSecret } from "./cloud";

export async function handleNotificationRequest(
  request: Request,
  options: {
    secret: string | undefined;
    run: () => Promise<number | null>;
  },
) {
  const headers = { "Cache-Control": "no-store" };
  if (!options.secret || options.secret.length < 32)
    return new Response("Notification scheduler not configured", {
      status: 503,
      headers,
    });
  if (
    !equalSecret(
      request.headers.get("authorization") ?? "",
      `Bearer ${options.secret}`,
    )
  )
    return new Response("Unauthorized", { status: 401, headers });
  try {
    const count = await options.run();
    if (count === null)
      return new Response("Notification sender not configured", {
        status: 503,
        headers,
      });
    return Response.json({ processed: count }, { headers });
  } catch {
    return new Response("Notification dispatch failed", {
      status: 503,
      headers,
    });
  }
}
