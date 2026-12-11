/** Public display only: preserve the sequential number and never wrap or truncate it. */
export function orderNumber(value: unknown): string {
  const digits =
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : typeof value === "string" && /^\d+$/.test(value)
        ? value
        : "";
  return digits ? digits.padStart(5, "0") : "—";
}
