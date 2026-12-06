"use client";

import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { number } from "@/lib/admin/format";

/** A separate post-tax line, never a rounded allocation to product units. */
export function ComboAdjustmentLine({
  cents,
  quantity = 1,
}: {
  cents: unknown;
  quantity?: number;
}) {
  const t = useTranslations("App");
  const { money } = useAdminFormat();
  const total = number(cents) * quantity;
  if (!total) return null;
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span>{t("comboAdjustmentAmount")}</span>
      <span className="tabular-nums">
        {total > 0 ? "+" : ""}
        {money(total)}
      </span>
    </div>
  );
}
