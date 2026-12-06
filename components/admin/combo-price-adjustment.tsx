"use client";

import { useTranslations } from "next-intl";
import type { FieldSpec } from "@/lib/admin/operations";
import { FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FormField } from "./controls";

export function ComboPriceAdjustment({
  spec,
  mode,
  value,
  onModeChange,
  onChange,
  error,
}: {
  spec: FieldSpec;
  mode: "percent" | "usd";
  value: unknown;
  onModeChange: (mode: "percent" | "usd") => void;
  onChange: (value: unknown) => void;
  error?: string;
}) {
  const t = useTranslations("App");
  return (
    <FieldSet className="@md/field-group:col-span-2">
      <FieldLegend variant="label">{t("comboAdjustmentTitle")}</FieldLegend>
      <FieldGroup className="gap-4">
        <ToggleGroup
          variant="outline"
          aria-label={t("comboAdjustmentUnit")}
          value={[mode]}
          onValueChange={(value) => {
            const next = value[0];
            if (next === "percent" || next === "usd") onModeChange(next);
          }}
        >
          <ToggleGroupItem value="percent">
            {t("comboAdjustmentPercentage")}
          </ToggleGroupItem>
          <ToggleGroupItem value="usd">
            {t("comboAdjustmentDollars")}
          </ToggleGroupItem>
        </ToggleGroup>
        <FormField
          spec={spec}
          value={value}
          onChange={onChange}
          error={error}
        />
      </FieldGroup>
    </FieldSet>
  );
}
