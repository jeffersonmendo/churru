"use client";
import type { Dispatch, SetStateAction } from "react";
import { useLocale } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { FieldGroup, FieldSet, FieldLegend } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { optionPriceIncrease } from "@/lib/pricing";
import {
  availableOptionsFirst,
  tapChoice,
  type Catalog,
  type Combo,
  type Picks,
} from "@/lib/storefront/cart";
import { storefrontCopy, price } from "@/lib/storefront/copy";
import { ProductImage } from "./shared";

export function ComboChoices({
  catalog,
  combo,
  picks,
  setPicks,
  disabled = false,
  onChange,
}: {
  catalog: Catalog;
  combo: Combo;
  picks: Picks;
  setPicks: Dispatch<SetStateAction<Picks>>;
  disabled?: boolean;
  onChange?: () => void;
}) {
  const locale = useLocale();
  const t = storefrontCopy(locale);
  const groups = combo.groups.filter(
    (group) => group.selection_mode !== "fixed",
  );
  return (
    <FieldGroup className="store-choice-sections">
      {groups.map((group, index) => {
        const selected = picks[group.id] ?? [];
        return (
          <FieldSet key={group.id} className="store-choice-section">
            <FieldLegend variant="label" className="store-group-legend">
              <span className="store-group-heading">
                <span className="store-choice-number">0{index + 1}</span>
                <span className="store-group-label">
                  {t.chooseGroup} {group.name.toLocaleLowerCase(locale)}
                </span>
                <span
                  className="store-group-count"
                  data-complete={selected.length === group.quantity}
                  aria-live="polite"
                >
                  {selected.length} {t.of} {group.quantity} {t.selected}
                </span>
              </span>
            </FieldLegend>
            <ToggleGroup
              multiple
              value={[...new Set(selected)]}
              onValueChange={() => {}}
              aria-label={`${group.name}: ${selected.length} ${t.of} ${group.quantity}`}
              className="store-choice-grid"
              data-single={group.quantity === 1}
              style={{
                gridTemplateColumns: `repeat(${Math.min(group.options.length, group.quantity === 1 ? 4 : 3)}, minmax(0, 1fr))`,
              }}
            >
              {availableOptionsFirst(group.options, catalog.products).map(
                (option) => {
                  const product = catalog.products.find(
                    (p) => p.id === option.product_id,
                  );
                  if (!product) return null;
                  const amount = selected.filter(
                    (id) => id === product.id,
                  ).length;
                  const extra = optionPriceIncrease(
                    option.unit_total_cents,
                    group.options
                      .filter((o) =>
                        catalog.products.some(
                          (p) => p.id === o.product_id && p.available,
                        ),
                      )
                      .map((o) => o.unit_total_cents),
                  );
                  return (
                    <ToggleGroupItem
                      key={product.id}
                      value={product.id}
                      className="store-choice-card"
                      disabled={!product.available || disabled}
                      aria-label={`${product.name}, ${amount} ${t.selected}`}
                      onClick={() => {
                        setPicks((old) => ({
                          ...old,
                          [group.id]: tapChoice(
                            old[group.id] ?? [],
                            product.id,
                            group.quantity,
                            group.allow_repeats,
                          ),
                        }));
                        onChange?.();
                      }}
                    >
                      <span
                        className="store-choice-indicator"
                        aria-hidden="true"
                      >
                        {amount > 0 ? amount : <span />}
                      </span>
                      <ProductImage product={product} />
                      <span className="store-choice-name">
                        {product.name.replace(/^Churro de /i, "")}
                      </span>
                      {!product.available ? (
                        <Badge variant="secondary">{t.sold_out}</Badge>
                      ) : extra !== null && extra > 0 ? (
                        <span className="store-choice-price">
                          +{price(extra, locale)}
                        </span>
                      ) : (
                        <span className="store-choice-price">
                          {group.quantity > 1 && amount > 0
                            ? `×${amount}`
                            : "\u00a0"}
                        </span>
                      )}
                    </ToggleGroupItem>
                  );
                },
              )}
            </ToggleGroup>
          </FieldSet>
        );
      })}
      <p className="store-allergy">
        {catalog.business.content?.allergen_notice || t.allergy}
      </p>
    </FieldGroup>
  );
}
