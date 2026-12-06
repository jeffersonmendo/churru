"use client";

import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { selectionAmounts } from "@/lib/pricing";

/** Use quoted or accepted unit totals; never infer selling prices from costs. */
export function SelectionPrice({
  unitTotal,
  units,
  combos,
  increase,
}: {
  unitTotal: unknown;
  units: number;
  combos: number;
  increase?: unknown;
}) {
  const t = useTranslations("App");
  const { money } = useAdminFormat();
  const amounts = selectionAmounts(unitTotal, units, combos);
  return (
    <div className="flex items-start justify-between gap-4 text-sm text-muted-foreground">
      <div className="flex min-w-0 flex-col gap-1">
        <span>
          {amounts
            ? t("quantityAtUnitPrice", {
                v0: amounts.quantity,
                v1: money(amounts.unitTotal),
              })
            : `× ${units * combos}`}
        </span>
        {typeof increase === "number" && increase > 0 && (
          <span className="text-xs">
            {t("increaseFromLowest", { v0: money(increase) })}
          </span>
        )}
      </div>
      <span className="shrink-0 tabular-nums">
        {amounts ? money(amounts.total) : "—"}
      </span>
    </div>
  );
}
