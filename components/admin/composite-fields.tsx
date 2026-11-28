"use client";
import { useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  FieldLegend,
  FieldDescription,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { Choice, FormField } from "./controls";
import { rows, text, number, dollars, type Row } from "@/lib/admin/format";
import type { FieldKind, Operation, Option } from "@/lib/admin/operations";
function RecordNavigator({
  labels,
  index,
  onChange,
  noun,
}: {
  labels: string[];
  index: number;
  onChange: (index: number) => void;
  noun: string;
}) {
  if (!labels.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="sr-only">
        {noun} {index + 1} of {labels.length} · edit one at a time
      </p>
      {labels.length > 1 && (
        <>
          <Choice
            label={`Choose ${noun.toLowerCase()}`}
            value={String(index)}
            onChange={(v) => onChange(Number(v))}
            options={labels.map((label, i) => ({ value: String(i), label }))}
          />
          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={index === 0}
              onClick={() => onChange(index - 1)}
            >
              Previous {noun.toLowerCase()}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={index === labels.length - 1}
              onClick={() => onChange(index + 1)}
            >
              Next {noun.toLowerCase()}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
function ProductOptions({
  group,
  products,
  onChange,
}: {
  group: Row;
  products: Row[];
  onChange: (options: Row[]) => void;
}) {
  const pageSize = useIsMobile() ? 2 : 4;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState("");
  const selected = rows(group.options);
  const filtered = products.filter((p) =>
    `${text(p.name)} ${text(p.sku, "")}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const count = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, count - 1);
  const edited = selected.find((option) => option.product_id === editing);
  if (edited)
    return (
      <FieldSet>
        <FieldLegend variant="label" className="sr-only">
          {text(products.find((p) => p.id === editing)?.name)}
        </FieldLegend>
        <FieldDescription>
          A blank supplement uses the product's configured supplement. This
          value stays in the current combo draft.
        </FieldDescription>
        <FieldGroup className="gap-4">
          <FormField
            spec={{
              key: "supplement_cents",
              label: `Supplement override for ${text(products.find((p) => p.id === editing)?.name)} (USD)`,
              kind: "money",
              required: false,
            }}
            value={
              edited.supplement_cents == null
                ? ""
                : typeof edited.supplement_cents === "string"
                  ? edited.supplement_cents
                  : dollars(edited.supplement_cents)
            }
            onChange={(value) =>
              onChange(
                selected.map((option) =>
                  option.product_id === editing
                    ? { ...option, supplement_cents: String(value) }
                    : option,
                ),
              )
            }
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditing("")}
          >
            Back to products
          </Button>
        </FieldGroup>
      </FieldSet>
    );
  return (
    <FieldSet>
      <FieldLegend variant="label" className="sr-only">
        Allowed products for {text(group.name)}
      </FieldLegend>
      <FieldDescription>
        {selected.length} selected. A blank supplement uses the product's
        configured supplement.
      </FieldDescription>
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor={`search-${text(group.id)}`}>
            Find a product for {text(group.name)}
          </FieldLabel>
          <Input
            id={`search-${text(group.id)}`}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Name or SKU"
          />
        </Field>
        {filtered
          .slice(current * pageSize, (current + 1) * pageSize)
          .map((p) => {
            const option = selected.find((o) => o.product_id === p.id);
            const id = `${text(group.id)}-${text(p.id)}`;
            return (
              <Field
                key={id}
                orientation="horizontal"
                className="rounded-lg border p-3"
              >
                <Checkbox
                  id={id}
                  checked={!!option}
                  onCheckedChange={(checked) =>
                    onChange(
                      checked
                        ? [
                            ...selected,
                            { product_id: p.id, supplement_cents: null },
                          ]
                        : selected.filter((o) => o.product_id !== p.id),
                    )
                  }
                />
                <FieldLabel htmlFor={id}>{text(p.name)}</FieldLabel>
                {option && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`Edit supplement for ${text(p.name)}`}
                    onClick={() => setEditing(text(p.id))}
                  >
                    Supplement
                  </Button>
                )}
              </Field>
            );
          })}
        {!filtered.length && (
          <p className="text-sm text-muted-foreground">
            No products match your search.
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            Previous products
          </Button>
          <span className="text-sm text-muted-foreground">
            {current + 1} / {count}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={current === count - 1}
            onClick={() => setPage(current + 1)}
          >
            Next products
          </Button>
        </div>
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
  components = [],
}: {
  kind: FieldKind;
  value: unknown;
  onChange: (v: unknown) => void;
  products: Row[];
  operation: Operation;
  components?: Row[];
}) {
  const items = rows(value);
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState("details");
  const current = Math.min(index, Math.max(0, items.length - 1));
  const item = items[current];
  const update = (patch: Row) =>
    onChange(
      items.map((row, i) => (i === current ? { ...row, ...patch } : row)),
    );
  const remove = () => {
    onChange(items.filter((_, i) => i !== current));
    setIndex(Math.max(0, current - 1));
    setTab("details");
  };
  const add = (row: Row) => {
    onChange([...items, row]);
    setIndex(items.length);
    setTab("details");
  };
  const select = (i: number) => {
    setIndex(i);
    setTab("details");
  };
  const options: Option[] =
    operation === "batch"
      ? components.map((c) => ({
          value: text(c.id),
          label: `#${text(c.order_number)} · ${text(c.name)} (${number(c.quantity)} units)`,
        }))
      : products.map((p) => ({ value: text(p.id), label: text(p.name) }));
  if (kind === "groups")
    return (
      <FieldSet>
        <FieldLegend className="sr-only">Selection groups</FieldLegend>
        {tab === "details" && (
          <FieldDescription>All groups are saved together.</FieldDescription>
        )}
        <FieldGroup className="gap-4">
          {tab === "details" && (
            <RecordNavigator
              noun="Group"
              labels={items.map(
                (g, i) => `${i + 1}. ${text(g.name, "New group")}`,
              )}
              index={current}
              onChange={select}
            />
          )}
          {item ? (
            <>
              <Tabs value={tab} onValueChange={setTab}>
                <TabsList>
                  <TabsTrigger value="details">Group details</TabsTrigger>
                  <TabsTrigger value="products">
                    Allowed products ({rows(item.options).length})
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="details">
                  <FieldGroup className="gap-4">
                    <FormField
                      spec={{
                        key: "name",
                        label: "Group name",
                        required: true,
                      }}
                      value={item.name}
                      onChange={(v) => update({ name: String(v) })}
                    />
                    <FormField
                      spec={{
                        key: "quantity",
                        label: "Required quantity",
                        kind: "integer",
                        required: true,
                      }}
                      value={item.quantity}
                      onChange={(v) => update({ quantity: Number(v) })}
                    />
                    <FormField
                      spec={{
                        key: "selection_mode",
                        label: "Selection mode",
                        kind: "select",
                        required: true,
                        options: [
                          { value: "customer", label: "Customer selects" },
                          { value: "fixed", label: "Fixed component" },
                        ],
                      }}
                      value={item.selection_mode}
                      onChange={(v) => update({ selection_mode: String(v) })}
                    />
                    <FormField
                      spec={{
                        key: "allow_repeats",
                        label: "Allow repeats",
                        kind: "boolean",
                      }}
                      value={item.allow_repeats}
                      onChange={(v) => update({ allow_repeats: Boolean(v) })}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setTab("products")}
                    >
                      Choose allowed products
                    </Button>
                  </FieldGroup>
                </TabsContent>
                <TabsContent value="products">
                  <ProductOptions
                    key={text(item.id)}
                    group={item}
                    products={products}
                    onChange={(options) => update({ options })}
                  />
                </TabsContent>
              </Tabs>
              <Button type="button" variant="ghost" onClick={remove}>
                Remove this group
              </Button>
            </>
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No selection groups yet</EmptyTitle>
                <EmptyDescription>
                  Add a group for churros, drinks, sauces, or other included
                  components.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              add({
                id: crypto.randomUUID(),
                name: "",
                quantity: 1,
                selection_mode: "customer",
                allow_repeats: true,
                sort_order: items.length,
                options: [],
              })
            }
          >
            Add selection group
          </Button>
        </FieldGroup>
      </FieldSet>
    );
  if (kind === "hours" || kind === "exceptions") {
    const weekdays = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    return (
      <FieldSet>
        <FieldLegend className="sr-only">
          {kind === "hours" ? "Weekly opening windows" : "Date exceptions"}
        </FieldLegend>
        <FieldGroup className="gap-4">
          <RecordNavigator
            noun="Window"
            labels={items.map(
              (row, i) =>
                `${i + 1}. ${kind === "hours" ? weekdays[number(row.weekday)] : text(row.local_date, "New date")}`,
            )}
            index={current}
            onChange={select}
          />
          {item && (
            <FieldGroup className="gap-4">
              {kind === "hours" ? (
                <FormField
                  spec={{
                    key: "weekday",
                    label: "Day",
                    kind: "select",
                    options: weekdays.map((label, i) => ({
                      label,
                      value: String(i),
                    })),
                  }}
                  value={String(number(item.weekday))}
                  onChange={(v) => update({ weekday: Number(v) })}
                />
              ) : (
                <>
                  <FormField
                    spec={{
                      key: "local_date",
                      label: "Date",
                      kind: "date",
                      required: true,
                    }}
                    value={item.local_date}
                    onChange={(v) => update({ local_date: String(v) })}
                  />
                  <FormField
                    spec={{
                      key: "closed",
                      label: "Closed all day",
                      kind: "boolean",
                    }}
                    value={item.closed}
                    onChange={(v) => update({ closed: Boolean(v) })}
                  />
                </>
              )}
              {(kind === "hours" || !item.closed) && (
                <>
                  <FormField
                    spec={{
                      key: "opens_at",
                      label: "Opens (California time)",
                      kind: "time",
                      required: true,
                    }}
                    value={item.opens_at}
                    onChange={(v) => update({ opens_at: String(v) })}
                  />
                  <FormField
                    spec={{
                      key: "closes_at",
                      label: "Closes (California time)",
                      kind: "time",
                      required: true,
                    }}
                    value={item.closes_at}
                    onChange={(v) => update({ closes_at: String(v) })}
                  />
                </>
              )}
              {kind === "exceptions" && (
                <FormField
                  spec={{ key: "reason", label: "Reason", required: true }}
                  value={item.reason}
                  onChange={(v) => update({ reason: String(v) })}
                />
              )}
              <Button type="button" variant="ghost" onClick={remove}>
                Remove this window
              </Button>
            </FieldGroup>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              add(
                kind === "hours"
                  ? { weekday: 1, opens_at: "09:00", closes_at: "14:00" }
                  : {
                      local_date: "",
                      closed: true,
                      opens_at: null,
                      closes_at: null,
                      reason: "",
                    },
              )
            }
          >
            {kind === "hours" ? "Add opening window" : "Add date exception"}
          </Button>
        </FieldGroup>
      </FieldSet>
    );
  }
  const batch = operation === "batch";
  const key = batch ? "component_id" : "product_id";
  return (
    <FieldSet>
      <FieldLegend className="sr-only">
        {batch
          ? "Churro components"
          : kind === "consumables"
            ? "Required consumables"
            : "Purchase lines"}
      </FieldLegend>
      <FieldGroup className="gap-4">
        <RecordNavigator
          noun="Line"
          labels={items.map(
            (row, i) =>
              `${i + 1}. ${options.find((o) => o.value === row[key])?.label ?? "New line"} · ${number(row.quantity)} units`,
          )}
          index={current}
          onChange={select}
        />
        {item && (
          <FieldGroup className="gap-4">
            <FormField
              spec={{
                key,
                label: batch ? "Order component" : "Product",
                kind: "select",
                required: true,
              }}
              options={options}
              value={item[key]}
              onChange={(v) => update({ [key]: String(v) })}
            />
            <FormField
              spec={{
                key: "quantity",
                label: "Quantity",
                kind: "integer",
                required: true,
              }}
              value={item.quantity}
              onChange={(v) => update({ quantity: Number(v) })}
            />
            {kind === "purchase-items" && !batch && (
              <FormField
                spec={{
                  key: "unit_cost_cents",
                  label: "Unit cost (USD)",
                  kind: "money",
                  required: true,
                }}
                value={item.unit_cost_cents}
                onChange={(v) => update({ unit_cost_cents: String(v) })}
              />
            )}
            <Button type="button" variant="ghost" onClick={remove}>
              Remove this line
            </Button>
          </FieldGroup>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            add({
              [key]: "",
              quantity: 1,
              ...(kind === "purchase-items" && !batch
                ? { unit_cost_cents: "0.00" }
                : {}),
            })
          }
        >
          Add line
        </Button>
      </FieldGroup>
    </FieldSet>
  );
}
