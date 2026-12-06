"use client";

import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/i18n/use-admin-format";
import {
  availableUnits,
  cartDemand,
  stockShortages,
  completeLine,
  canConfigureCombo,
  type CartLine,
} from "@/lib/admin/cart-inventory";
import { rows, number, text, type Row } from "@/lib/admin/format";
import {
  FormOverlay,
  FormOverlayBody,
  FormOverlayFooter,
} from "./form-overlay";
import { optionPriceIncrease } from "@/lib/pricing";
import { ProductThumbnail } from "./product-thumbnail";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
  FieldDescription,
} from "@/components/ui/field";
import {
  Item,
  ItemGroup,
  ItemContent,
  ItemTitle,
  ItemDescription,
  ItemActions,
} from "@/components/ui/item";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";

export function OrderComboEditor({
  line,
  others,
  combos,
  products,
  ready,
  onChange,
  onClose,
  onSave,
}: {
  line: CartLine | null;
  others: CartLine[];
  combos: Row[];
  products: Row[];
  ready: boolean;
  onChange: (line: CartLine) => void;
  onClose: () => void;
  onSave: (line: CartLine) => void;
}) {
  const t = useTranslations("App");
  const { money, label } = useAdminFormat();
  const combo = combos.find((c) => c.id === line?.combo_id);
  const demand = cartDemand(line ? [...others, line] : others, combos);
  const shortages = line
    ? stockShortages([...others, line], combos, products)
    : [];
  const maxQuantity =
    50 - others.reduce((total, line) => total + line.quantity, 0);
  const valid =
    ready &&
    !!line &&
    line.quantity <= maxQuantity &&
    completeLine(line, combos, products) &&
    !shortages.length;
  const chooseCombo = (c: Row) => {
    if (!line || !canConfigureCombo(c, line.quantity, others, combos, products))
      return;
    onChange({
      ...line,
      combo_id: text(c.id),
      slots: Object.fromEntries(
        rows(c.groups)
          .filter((g) => g.selection_mode === "customer")
          .map((g) => [text(g.id), []]),
      ),
    });
  };
  return (
    <FormOverlay
      open={!!line}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      long
      title={t("configureThisCombo")}
      description={t("configureComboDescription")}
    >
      {line && (
        <>
          <FormOverlayBody>
            <FieldGroup>
              {!ready && (
                <Alert variant="destructive">
                  <AlertDescription>
                    {t("inventoryLoadFailed")}
                  </AlertDescription>
                </Alert>
              )}
              <FieldSet disabled={!ready}>
                <FieldLegend variant="label">{t("comboType")}</FieldLegend>
                <ItemGroup>
                  {combos.map((c) => {
                    const available =
                      ready &&
                      canConfigureCombo(
                        c,
                        line.quantity,
                        others,
                        combos,
                        products,
                      );
                    return (
                      <Item key={text(c.id)} variant="outline" size="sm">
                        <ItemContent>
                          <ItemTitle>{text(c.name)}</ItemTitle>
                          <ItemDescription>
                            {c.min_price_cents == null
                              ? t("priceNotConfigured")
                              : money(c.min_price_cents)}
                            {!available && ` · ${t("notEnoughStock")}`}
                          </ItemDescription>
                        </ItemContent>
                        <ItemActions>
                          <Button
                            type="button"
                            variant={
                              c.id === line.combo_id ? "secondary" : "outline"
                            }
                            disabled={!available}
                            aria-pressed={c.id === line.combo_id}
                            aria-label={t("chooseComboNamed", {
                              v0: text(c.name),
                            })}
                            onClick={() => chooseCombo(c)}
                          >
                            {c.id === line.combo_id
                              ? t("selected")
                              : t("select")}
                          </Button>
                        </ItemActions>
                      </Item>
                    );
                  })}
                </ItemGroup>
              </FieldSet>
              {combo && (
                <>
                  <Field>
                    <FieldLabel htmlFor="combo-quantity">
                      {t("numberOfIdenticalCombos")}
                    </FieldLabel>
                    <Input
                      id="combo-quantity"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={maxQuantity}
                      aria-invalid={
                        !Number.isInteger(line.quantity) ||
                        line.quantity < 1 ||
                        line.quantity > maxQuantity
                      }
                      value={line.quantity || ""}
                      disabled={!ready}
                      onChange={(e) => {
                        const quantity = Number(e.target.value);
                        onChange({ ...line, quantity });
                      }}
                    />
                    <FieldDescription>
                      {t("inventoryCountsIncludeOrder")}
                    </FieldDescription>
                  </Field>
                  {rows(combo.groups).map((group) => {
                    const groupId = text(group.id);
                    const fixed = group.selection_mode === "fixed";
                    const selected = line.slots[groupId] ?? [];
                    return (
                      <FieldSet key={groupId} disabled={!ready}>
                        <FieldLegend variant="label">
                          {text(group.name)}{" "}
                          <Badge variant="secondary">
                            {fixed
                              ? t("includedAutomatically")
                              : `${selected.length}/${number(group.quantity)}`}
                          </Badge>
                        </FieldLegend>
                        {!fixed && (
                          <FieldDescription>
                            {group.allow_repeats
                              ? t("repeatedFlavorsAreAllowed")
                              : t("chooseDifferentOptionsInThisGroup")}
                          </FieldDescription>
                        )}
                        <ItemGroup>
                          {rows(group.options).map((option) => {
                            const id = text(option.product_id);
                            const product = products.find((p) => p.id === id);
                            const count = fixed
                              ? number(group.quantity)
                              : selected.filter((p) => p === id).length;
                            const stock = availableUnits(product);
                            const left = Math.max(0, stock - (demand[id] ?? 0));
                            const canAdd =
                              ready &&
                              product?.sale_price_cents != null &&
                              Number.isInteger(line.quantity) &&
                              line.quantity > 0 &&
                              selected.length < number(group.quantity) &&
                              (group.allow_repeats || count === 0) &&
                              left >= line.quantity;
                            const productPrice = option.unit_total_cents;
                            const increase = optionPriceIncrease(
                              productPrice,
                              rows(group.options).map(
                                (o) => o.unit_total_cents,
                              ),
                            );
                            const changeCount = (add: boolean) => {
                              if (add && !canAdd) return;
                              const next = [...selected];
                              if (add) next.push(id);
                              else next.splice(next.lastIndexOf(id), 1);
                              onChange({
                                ...line,
                                slots: { ...line.slots, [groupId]: next },
                              });
                            };
                            return (
                              <Item key={id} variant="outline" size="sm">
                                <ProductThumbnail product={product} />
                                <ItemContent className="min-w-0">
                                  <ItemTitle>{text(product?.name)}</ItemTitle>
                                  <ItemDescription>
                                    {stock === Infinity
                                      ? t("inventoryNotTracked")
                                      : t("stockRemaining", { v0: left })}
                                    {stock === 0 && ` · ${label("sold_out")}`}
                                    {` · ${productPrice == null ? t("priceNotConfigured") : money(productPrice)}`}
                                    {increase != null && increase > 0 && (
                                      <span className="block">
                                        {t("increaseFromLowest", {
                                          v0: money(increase),
                                        })}
                                      </span>
                                    )}
                                  </ItemDescription>
                                </ItemContent>
                                <ItemActions>
                                  {fixed ? (
                                    <Badge variant="secondary">× {count}</Badge>
                                  ) : (
                                    <>
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="outline"
                                        disabled={!count}
                                        aria-label={t("removeProductNamed", {
                                          v0: text(product?.name),
                                        })}
                                        onClick={() => changeCount(false)}
                                      >
                                        −
                                      </Button>
                                      <span
                                        aria-live="polite"
                                        className="min-w-4 text-center"
                                      >
                                        {count}
                                      </span>
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="outline"
                                        disabled={!canAdd}
                                        aria-label={t("addProductNamed", {
                                          v0: text(product?.name),
                                        })}
                                        onClick={() => changeCount(true)}
                                      >
                                        +
                                      </Button>
                                    </>
                                  )}
                                </ItemActions>
                              </Item>
                            );
                          })}
                        </ItemGroup>
                      </FieldSet>
                    );
                  })}
                  {!!rows(combo.consumables).length && (
                    <FieldSet>
                      <FieldLegend variant="label">
                        {t("requiredConsumables")}
                      </FieldLegend>
                      <ItemGroup>
                        {rows(combo.consumables).map((item) => {
                          const product = products.find(
                            (p) => p.id === item.product_id,
                          );
                          const stock = availableUnits(product);
                          return (
                            <Item
                              key={text(item.product_id)}
                              variant="muted"
                              size="sm"
                            >
                              <ProductThumbnail product={product} />
                              <ItemContent>
                                <ItemTitle>
                                  {text(product?.name)} ×{" "}
                                  {number(item.quantity) * line.quantity}
                                </ItemTitle>
                                <ItemDescription>
                                  {stock === Infinity
                                    ? t("inventoryNotTracked")
                                    : t("stockRemaining", {
                                        v0: Math.max(
                                          0,
                                          stock -
                                            (demand[text(item.product_id)] ??
                                              0),
                                        ),
                                      })}
                                </ItemDescription>
                              </ItemContent>
                            </Item>
                          );
                        })}
                      </ItemGroup>
                    </FieldSet>
                  )}
                  {!!shortages.length && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {t("orderInventoryChanged")}{" "}
                        {shortages
                          .map(([id]) =>
                            text(products.find((p) => p.id === id)?.name),
                          )
                          .join(", ")}
                      </AlertDescription>
                    </Alert>
                  )}
                </>
              )}
            </FieldGroup>
          </FormOverlayBody>
          <FormOverlayFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={!valid}
              onClick={() => {
                if (valid) onSave(line);
              }}
            >
              {t("saveComboToOrder")}
            </Button>
          </FormOverlayFooter>
        </>
      )}
    </FormOverlay>
  );
}
