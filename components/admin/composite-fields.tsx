"use client";

import { useTranslations } from "next-intl";
import { useState, useId } from "react";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
  FieldDescription,
  FieldError,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Item,
  ItemGroup,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import { FormField } from "./controls";
import { ProductThumbnail } from "./product-thumbnail";
import { RecordCollection } from "./record-collection";
import { rows, text, number, dollars, type Row } from "@/lib/admin/format";
import type { FieldKind, Operation, Option } from "@/lib/admin/operations";

function ProductOptions({
  group,
  products,
  onChange,
  name,
  errors,
}: {
  group: Row;
  products: Row[];
  onChange: (options: Row[]) => void;
  name: string;
  errors: Record<string, string>;
}) {
  const t = useTranslations("App");
  const [query, setQuery] = useState("");
  const id = useId();
  const selected = rows(group.options);
  const fixed = group.selection_mode === "fixed";
  const filtered = products.filter((p) =>
    `${text(p.name)} ${text(p.sku, "")}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const error = errors[name];
  return (
    <FieldSet
      data-field-path={name}
      aria-invalid={!!error}
      aria-describedby={`${id}-help${error ? ` ${id}-error` : ""}`}
      tabIndex={-1}
    >
      <FieldLegend variant="label">
        {fixed
          ? t("defaultProduct")
          : t("allowedProductsForValue", { v0: text(group.name) })}
      </FieldLegend>
      <FieldDescription id={`${id}-help`}>
        {fixed ? t("defaultProductHelp") : t("catalogProductsHelp")}
      </FieldDescription>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor={`${id}-search`}>
            {t("findAProductForValue", { v0: text(group.name) })}
          </FieldLabel>
          <Input
            id={`${id}-search`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("nameOrSku")}
          />
        </Field>
        <ItemGroup>
          {filtered.map((p) => {
            const option = selected.find((o) => o.product_id === p.id);
            const index = option ? selected.indexOf(option) : -1;
            const inputId = `${id}-${text(p.id)}`;
            return (
              <Item key={text(p.id)} variant="outline" size="sm">
                <Field orientation="horizontal" className="min-w-0 flex-1">
                  <Checkbox
                    id={inputId}
                    checked={!!option}
                    onCheckedChange={(checked) =>
                      onChange(
                        checked
                          ? [
                              ...(fixed ? [] : selected),
                              { product_id: p.id, supplement_cents: null },
                            ]
                          : selected.filter((o) => o.product_id !== p.id),
                      )
                    }
                  />
                  <ProductThumbnail product={p} />
                  <FieldLabel htmlFor={inputId} className="min-w-0 flex-1">
                    {text(p.name)}
                  </FieldLabel>
                </Field>
                {option && (
                  <div className="w-full pl-7">
                    <FormField
                      spec={{
                        key: "supplement_cents",
                        label: t("supplementOverrideForValueUsd", {
                          v0: text(p.name),
                        }),
                        kind: "money",
                        required: false,
                      }}
                      name={`${name}.${index}.supplement_cents`}
                      error={errors[`${name}.${index}.supplement_cents`]}
                      value={
                        option.supplement_cents == null
                          ? ""
                          : typeof option.supplement_cents === "string"
                            ? option.supplement_cents
                            : dollars(option.supplement_cents)
                      }
                      onChange={(value) =>
                        onChange(
                          selected.map((o) =>
                            o.product_id === p.id
                              ? { ...o, supplement_cents: String(value) }
                              : o,
                          ),
                        )
                      }
                    />
                  </div>
                )}
              </Item>
            );
          })}
        </ItemGroup>
        {!filtered.length && (
          <FieldDescription>{t("noProductsMatchYourSearch")}</FieldDescription>
        )}
        <FieldDescription>
          {t("valueSelectedABlankSupplementUsesTheProductS", {
            v0: selected.length,
          })}
        </FieldDescription>
      </FieldGroup>
    </FieldSet>
  );
}

export function CompositeFields({
  kind,
  value,
  onChange,
  products,
  operation,
  name,
  label,
  description,
  errors,
  validationAttempt,
}: {
  name: string;
  label: string;
  description?: string;
  errors: Record<string, string>;
  validationAttempt: number;
  kind: FieldKind;
  value: unknown;
  onChange: (v: unknown) => void;
  products: Row[];
  operation: Operation;
}) {
  const t = useTranslations("App");
  const items = rows(value);
  const feedbackId = useId();
  const feedback = errors[name];
  const weekdays = [
    t("sunday"),
    t("monday"),
    t("tuesday"),
    t("wednesday"),
    t("thursday"),
    t("friday"),
    t("saturday"),
  ];
  const key = "product_id";
  const options: Option[] = products.map((p) => ({
    value: text(p.id),
    label: text(p.name),
  }));
  const create = (): Row => {
    if (kind === "groups")
      return {
        name: "",
        quantity: 1,
        selection_mode: "customer",
        allow_repeats: true,
        sort_order: items.length,
        options: [],
      };
    if (kind === "hours")
      return { weekday: 1, opens_at: "09:00", closes_at: "14:00" };
    if (kind === "exceptions")
      return {
        local_date: "",
        closed: true,
        opens_at: null,
        closes_at: null,
        reason: "",
      };
    return {
      [key]: "",
      quantity: 1,
      ...(kind === "purchase-items" ? { unit_cost_cents: "0.00" } : {}),
    };
  };
  const addLabel =
    kind === "groups"
      ? t("addSelectionGroup")
      : kind === "hours"
        ? t("addOpeningWindow")
        : kind === "exceptions"
          ? t("addDateException")
          : t("addLine");
  return (
    <FieldSet
      data-field-path={name}
      aria-invalid={!!feedback}
      aria-describedby={`${feedbackId}-help${feedback ? ` ${feedbackId}-error` : ""}`}
      tabIndex={-1}
      className="@md/field-group:col-span-2"
    >
      <FieldLegend variant="label">{label}</FieldLegend>
      <FieldDescription id={`${feedbackId}-help`}>
        {description}
      </FieldDescription>
      {feedback && (
        <FieldError id={`${feedbackId}-error`}>{feedback}</FieldError>
      )}
      <RecordCollection
        items={items}
        onChange={onChange}
        create={create}
        title={label}
        addLabel={addLabel}
        description={t("recordEditorDescription")}
        operation={operation}
        name={name}
        errors={errors}
        validationAttempt={validationAttempt}
        summary={(item, index) => {
          if (kind === "groups")
            return {
              title: text(item.name, `${t("newGroup")} ${index + 1}`),
              description: `${number(item.quantity)} · ${item.selection_mode === "fixed" ? t("includedAutomatically") : t("customerSelects")} · ${rows(
                item.options,
              )
                .map((o) =>
                  text(products.find((p) => p.id === o.product_id)?.name),
                )
                .join(", ")}`,
            };
          if (kind === "hours" || kind === "exceptions")
            return {
              title:
                kind === "hours"
                  ? weekdays[number(item.weekday)]
                  : text(item.local_date, t("newDate")),
              description: item.closed
                ? t("closedAllDay")
                : `${text(item.opens_at)} – ${text(item.closes_at)}`,
            };
          const product = products.find((p) => p.id === item.product_id);
          return {
            title:
              options.find((o) => o.value === item[key])?.label ?? t("newLine"),
            description: t("lineQuantity", { v0: number(item.quantity) }),
            media: <ProductThumbnail product={product} />,
          };
        }}
      >
        {(item, update, index, itemErrors) => {
          const path = (key: string) => `${name}.${index}.${key}`;
          const error = (key: string) => itemErrors[path(key)];
          const field = (key: string) => ({
            name: path(key),
            error: error(key),
            value: item[key],
            onChange: (value: unknown) => update({ [key]: value } as Row),
          });
          if (kind === "groups")
            return (
              <FieldGroup>
                <FormField
                  spec={{
                    key: "name",
                    label: t("groupName"),
                    placeholder: t("eGChooseYourDrinks"),
                    required: true,
                  }}
                  {...field("name")}
                />
                <FormField
                  spec={{
                    key: "selection_mode",
                    label: t("selectionMode"),
                    kind: "select",
                    required: true,
                    options: [
                      { value: "customer", label: t("customerSelects") },
                      { value: "fixed", label: t("fixedComponent") },
                    ],
                  }}
                  {...field("selection_mode")}
                  onChange={(value) =>
                    update({
                      selection_mode: String(value),
                      ...(value === "fixed"
                        ? {
                            options: rows(item.options).slice(0, 1),
                            allow_repeats: true,
                          }
                        : {}),
                    })
                  }
                />
                <FormField
                  spec={{
                    key: "quantity",
                    label: t("requiredQuantity"),
                    kind: "integer",
                    min: 1,
                    max: 100,
                    required: true,
                  }}
                  {...field("quantity")}
                  onChange={(value) => update({ quantity: Number(value) })}
                />
                {item.selection_mode !== "fixed" && (
                  <FormField
                    spec={{
                      key: "allow_repeats",
                      label: t("allowRepeats"),
                      kind: "boolean",
                    }}
                    {...field("allow_repeats")}
                  />
                )}
                <ProductOptions
                  group={item}
                  name={path("options")}
                  errors={itemErrors}
                  products={products}
                  onChange={(options) => update({ options })}
                />
              </FieldGroup>
            );
          if (kind === "hours" || kind === "exceptions")
            return (
              <FieldGroup>
                {kind === "hours" ? (
                  <FormField
                    spec={{
                      key: "weekday",
                      label: t("day"),
                      kind: "select",
                      required: true,
                      options: weekdays.map((label, i) => ({
                        label,
                        value: String(i),
                      })),
                    }}
                    {...field("weekday")}
                    value={String(number(item.weekday))}
                    onChange={(v) => update({ weekday: Number(v) })}
                  />
                ) : (
                  <>
                    <FormField
                      spec={{
                        key: "local_date",
                        label: t("date"),
                        kind: "date",
                        required: true,
                      }}
                      {...field("local_date")}
                    />
                    <FormField
                      spec={{
                        key: "closed",
                        label: t("closedAllDay"),
                        kind: "boolean",
                      }}
                      {...field("closed")}
                    />
                  </>
                )}
                {(kind === "hours" || !item.closed) && (
                  <>
                    <FormField
                      spec={{
                        key: "opens_at",
                        label: t("opensCaliforniaTime"),
                        kind: "time",
                        required: true,
                      }}
                      {...field("opens_at")}
                    />
                    <FormField
                      spec={{
                        key: "closes_at",
                        label: t("closesCaliforniaTime"),
                        kind: "time",
                        required: true,
                      }}
                      {...field("closes_at")}
                    />
                  </>
                )}
                {kind === "exceptions" && (
                  <FormField
                    spec={{
                      key: "reason",
                      label: t("reason"),
                      kind: "reason",
                      options: [
                        t("holiday"),
                        t("maintenance"),
                        t("privateEvent"),
                        t("specialHours"),
                      ].map((label) => ({ value: label, label })),
                    }}
                    {...field("reason")}
                  />
                )}
              </FieldGroup>
            );
          const product = products.find((p) => p.id === item.product_id);
          return (
            <FieldGroup>
              <FormField
                spec={{
                  key,
                  label: t("product"),
                  kind: "select",
                  required: true,
                }}
                options={options}
                {...field(key)}
              />
              {product && (
                <Item variant="muted" size="sm">
                  <ProductThumbnail product={product} />
                  <ItemContent>
                    <ItemTitle>{text(product.name)}</ItemTitle>
                    <ItemDescription>{text(product.sku, "")}</ItemDescription>
                  </ItemContent>
                </Item>
              )}
              <FormField
                spec={{
                  key: "quantity",
                  label: t("quantity"),
                  kind: "integer",
                  min: 1,
                  max: kind === "purchase-items" ? 100000 : 100,
                  required: true,
                }}
                {...field("quantity")}
                onChange={(v) => update({ quantity: Number(v) })}
              />
              {kind === "purchase-items" && (
                <FormField
                  spec={{
                    key: "unit_cost_cents",
                    label: t("unitCostUsd"),
                    kind: "money",
                    required: true,
                  }}
                  {...field("unit_cost_cents")}
                />
              )}
            </FieldGroup>
          );
        }}
      </RecordCollection>
    </FieldSet>
  );
}
