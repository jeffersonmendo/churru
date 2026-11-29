"use client";
import { useState } from "react";
import { type AdminData } from "@/lib/admin/data";
import {
  rows,
  text,
  number,
  dollars,
  money,
  record,
  californiaInput,
  type Row,
} from "@/lib/admin/format";
import { PageHeading, TablePanel } from "./shared";
import { DataTable, type Column } from "./data-table";
import { OperationDialog } from "./operation-dialog";
import { InputGroup, InputGroupInput } from "@/components/ui/input-group";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { HugeiconsIcon } from "@hugeicons/react";
import { PackageIcon } from "@hugeicons/core-free-icons";
export function productInitial(p: Row) {
  return {
    ...p,
    p_id: p.id,
    unit_cost_cents: dollars(p.unit_cost_cents),
    supplement_cents: dollars(p.supplement_cents),
    ingredients: Array.isArray(p.ingredients) ? p.ingredients : [],
    allergens: Array.isArray(p.allergens) ? p.allergens : [],
    archived_at: p.archived_at ? localDatetime(text(p.archived_at)) : "",
  };
}
export const localDatetime = californiaInput;
export function Catalog({ data }: { data: AdminData }) {
  const [search, setSearch] = useState("");
  const isProduct = data.section === "products";
  const cfg = data.configuration;
  const categories = rows(cfg.categories);
  const initialCombo = (c: Row) => ({
    ...c,
    p_id: c.id,
    base_price_cents: dollars(c.base_price_cents),
    p_groups: rows(c.groups).map((g) => ({
      ...g,
      options: rows(g.options).map((o) => ({
        product_id: o.product_id,
        supplement_cents: o.supplement_cents ?? null,
      })),
    })),
    p_consumables: rows(c.consumables).map((c) => ({
      product_id: c.product_id,
      quantity: c.quantity,
    })),
    archived_at: c.archived_at ? localDatetime(text(c.archived_at)) : "",
  });
  return (
    <>
      <PageHeading
        title={
          isProduct
            ? "A catalog worth coming back for."
            : "Good things come together."
        }
        description={
          isProduct
            ? "Manage your churros, drinks, sauces, and everyday essentials."
            : "Flexible combos. Clear pricing. Real components."
        }
        actions={
          <>
            {isProduct && (
              <OperationDialog operation="category" label="Add category" />
            )}
            <OperationDialog
              operation={isProduct ? "product" : "combo"}
              configuration={cfg}
              label={isProduct ? "Add product" : "Create combo"}
              variant="default"
            />
          </>
        }
      />
      {isProduct ? (
        <>
          <TablePanel
            title="Products"
            description="Deactivating a product removes it from new selections without touching history."
          >
            <DataTable
              data={data.records.map((p) => ({
                ...p,
                category_name:
                  categories.find((c) => c.id === p.category_id)?.name ?? "—",
              }))}
              columns={[
                { key: "name", label: "Product", kind: "product" },
                { key: "sku", label: "SKU" },
                { key: "category_name", label: "Category" },
                { key: "unit_cost_cents", label: "Unit cost", kind: "money" },
                { key: "supplement_cents", label: "Supplement", kind: "money" },
                { key: "active", label: "Active", kind: "boolean" },
                {
                  key: "track_inventory",
                  label: "Stock tracked",
                  kind: "boolean",
                },
              ]}
              actions={(p) => (
                <OperationDialog
                  operation="product"
                  initial={productInitial(p)}
                  configuration={cfg}
                  label="Edit"
                />
              )}
            />
          </TablePanel>
          <TablePanel
            title="Categories"
            description="Organize products and control their display order."
          >
            <DataTable
              data={categories}
              columns={[
                { key: "name", label: "Category" },
                { key: "slug", label: "Slug" },
                { key: "sort_order", label: "Display order" },
              ]}
              actions={(c) => (
                <OperationDialog
                  operation="category"
                  initial={{
                    p_id: c.id,
                    p_name: c.name,
                    p_slug: c.slug,
                    p_sort_order: c.sort_order,
                  }}
                  label="Edit"
                />
              )}
            />
          </TablePanel>
        </>
      ) : (
        <>
          <InputGroup className="max-w-sm">
            <InputGroupInput
              aria-label="Search combos"
              placeholder="Find a combo…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </InputGroup>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {data.records
              .filter((c) =>
                text(c.name).toLowerCase().includes(search.toLowerCase()),
              )
              .map((c) => (
                <Card key={text(c.id)}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-3">
                      <CardTitle>{text(c.name)}</CardTitle>
                      <Badge variant={c.active ? "default" : "secondary"}>
                        {c.active ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                    <CardDescription>
                      {text(
                        c.description,
                        "Configure selection groups and components.",
                      )}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <AspectRatio ratio={16 / 7}>
                      <div className="flex size-full items-center justify-center rounded-xl bg-muted">
                        <div className="flex flex-col items-center gap-2">
                          <HugeiconsIcon
                            icon={PackageIcon}
                            size={32}
                            className="text-primary"
                          />
                          <span className="text-3xl font-medium tracking-tight">
                            {money(c.base_price_cents)}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            base price · supplements apply
                          </span>
                        </div>
                      </div>
                    </AspectRatio>
                    <ul className="mt-5 flex flex-col gap-2 text-sm">
                      {rows(c.groups).map((g) => (
                        <li
                          key={text(g.id)}
                          className="flex justify-between gap-4"
                        >
                          <span>{text(g.name)}</span>
                          <span className="text-muted-foreground">
                            {number(g.quantity)} included ·{" "}
                            {rows(g.options).length} options
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                  <CardFooter>
                    <OperationDialog
                      operation="combo"
                      initial={initialCombo(c)}
                      configuration={cfg}
                      label="Edit combo"
                    />
                  </CardFooter>
                </Card>
              ))}
          </div>
          {!data.records.length && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Create your first combo</EmptyTitle>
                <EmptyDescription>
                  Define its base price, selection groups, and consumables.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </>
      )}
    </>
  );
}
