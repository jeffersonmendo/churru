/** One semantic palette for status badges, lanes, and business availability. */
export function statusTone(value: unknown) {
  const status = String(value ?? "");
  if (
    [
      "cancelled",
      "expired",
      "no_show",
      "failed",
      "uncertain",
      "closed",
      "blocked",
    ].includes(status)
  )
    return "destructive";
  if (
    [
      "paid",
      "confirmed",
      "completed",
      "ready",
      "sent",
      "delivered",
      "open",
      "active",
    ].includes(status)
  )
    return "success";
  if (
    [
      "awaiting_payment",
      "payment_review",
      "review",
      "queued",
      "pending",
      "partial",
      "unpaid",
      "paused",
      "sold_out",
      "temporarily_unavailable",
      "overpaid",
    ].includes(status)
  )
    return "warning";
  if (status === "preparing") return "info";
  if (status === "packing") return "packing";
  return "secondary";
}
