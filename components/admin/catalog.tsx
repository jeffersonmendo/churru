"use client";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { type AdminData } from "@/lib/admin/data";
import {
  rows,
  text,
  number,
  dollars,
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
    sale_price_cents:
      p.sale_price_cents == null ? "" : dollars(p.sale_price_cents),
    tax_rate_bps: String(number(p.tax_rate_bps) / 100),
    ingredients: Array.isArray(p.ingredients) ? p.ingredients : [],
    allergens: Array.isArray(p.allergens) ? p.allergens : [],
    archived_at: p.archived_at ? localDatetime(text(p.archived_at)) : "",
  };
}
export const localDatetime = californiaInput;
export function Catalog({ data }: { data: AdminData }) {
  const { money } = useAdminFormat();
  const t = useTranslations("App");
  const [search, setSearch] = useState("");
  const isProduct = data.section === "products";
  const cfg = data.configuration;
  const categories = rows(cfg.categories);
  const initialCombo = (c: Row) => ({
    ...c,
    p_id: c.id,
    price_adjustment_bps: dollars(c.price_adjustment_bps),
    price_adjustment_cents: dollars(c.price_adjustment_cents),
    p_groups: rows(c.groups).map((g) => ({
      ...g,
      options: rows(g.options).map((o) => ({
        product_id: o.product_id,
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
        title={isProduct ? t("sectionProductsTitle") : t("sectionCombosTitle")}
        description={
          isProduct
            ? t("sectionProductsDescription")
            : t("sectionCombosDescription")
        }
        actions={
          <>
            {isProduct && (
              <OperationDialog operation="category" label={t("addCategory")} />
            )}
            <OperationDialog
              operation={isProduct ? "product" : "combo"}
              configuration={cfg}
              label={isProduct ? t("addProduct") : t("createCombo")}
              variant="default"
            />
          </>
        }
      />
      {isProduct ? (
        <>
          <TablePanel
            title={t("products")}
            description={t(
              "deactivatingAProductRemovesItFromNewSelectionsWithout",
            )}
          >
            <DataTable
              data={data.records.map((p) => ({
                ...p,
                category_name:
                  categories.find((c) => c.id === p.category_id)?.name ?? "—",
              }))}
              columns={[
                { key: "name", label: t("product"), kind: "product" },
                { key: "sku", label: "SKU" },
                { key: "category_name", label: t("category") },
                { key: "unit_cost_cents", label: t("unitCost"), kind: "money" },
                {
                  key: "sale_price_cents",
                  label: t("sellingPrice"),
                  kind: "money",
                },
                { key: "active", label: t("active"), kind: "boolean" },
                {
                  key: "track_inventory",
                  label: t("stockTracked"),
                  kind: "boolean",
                },
              ]}
              actions={(p) => (
                <OperationDialog
                  operation="product"
                  initial={productInitial(p)}
                  configuration={cfg}
                  label={t("edit")}
                />
              )}
            />
          </TablePanel>
          <TablePanel
            title={t("categories")}
            description={t("organizeProductsAndControlTheirDisplayOrder")}
          >
            <DataTable
              data={categories}
              columns={[
                { key: "name", label: t("category") },
                { key: "slug", label: t("slug") },
                { key: "sort_order", label: t("displayOrder") },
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
                  label={t("edit")}
                />
              )}
            />
          </TablePanel>
        </>
      ) : (
        <>
          <InputGroup className="max-w-sm">
            <InputGroupInput
              aria-label={t("searchCombos")}
              placeholder={t("findACombo")}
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
                        {c.active ? t("active") : t("inactive")}
                      </Badge>
                    </div>
                    <CardDescription>
                      {text(
                        c.description,
                        t("configureSelectionGroupsAndComponents"),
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
                            {c.min_price_cents == null
                              ? t("priceNotConfigured")
                              : money(c.min_price_cents)}
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {t("calculatedFromProducts")}{" "}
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
                            {t("valueIncludedValueOptions", {
                              v0: number(g.quantity),
                              v1: rows(g.options).length,
                            })}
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
                      label={t("editCombo")}
                    />
                  </CardFooter>
                </Card>
              ))}
          </div>
          {!data.records.length && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t("createYourFirstCombo")}</EmptyTitle>
                <EmptyDescription>
                  {t("defineItsSelectionGroupsAndConsumables")}{" "}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </>
      )}
    </>
  );
}
