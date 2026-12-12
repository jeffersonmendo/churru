export const BAG_STALE_AFTER_MINUTES = 30;

// Legacy bags and invalid timestamps have an unknown age, not a fresh one.
export function bagAgeMinutes(modifiedAt: unknown, now: number): number | null {
  if (
    typeof modifiedAt !== "number" ||
    !Number.isFinite(modifiedAt) ||
    modifiedAt <= 0 ||
    modifiedAt > now
  )
    return null;
  return Math.floor((now - modifiedAt) / 60_000);
}

export function shouldConfirmBagAddition(
  count: number,
  modifiedAt: unknown,
  now: number,
): boolean {
  const age = bagAgeMinutes(modifiedAt, now);
  return count > 0 && (age === null || age >= BAG_STALE_AFTER_MINUTES);
}
