"use client";

import { useTranslations } from "next-intl";
import { useAdminFormat } from "@/i18n/use-admin-format";
import { number, text, type Row } from "@/lib/admin/format";
import { orderCardComponents, orderComboGroups } from "@/lib/admin/service";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ProductThumbnail } from "./product-thumbnail";

function Products({ components }: { components: Row[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {components.map((component, index) => (
        <li
          key={text(component.product_id ?? component.id, String(index))}
          className="flex items-center justify-between gap-3 text-sm"
          data-product-category={text(
            component.category ?? component.category_slug,
            "",
          )}
        >
          <ProductThumbnail
            product={{
              ...component,
              name: component.name ?? component.product_name,
            }}
          />
          <span className="min-w-0 flex-1 break-words">
            {text(component.name ?? component.product_name)}
          </span>
          <Badge variant="outline">×{number(component.quantity)}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** One contents view for operational cards and the drawer, without duplicated lists. */
export function OrderContents({
  order,
  showPrices = false,
}: {
  order: Row;
  showPrices?: boolean;
}) {
  const t = useTranslations("App");
  const { money } = useAdminFormat();
  const groups = orderComboGroups(order);
  return groups.length ? (
    <ul
      className="flex flex-col gap-3"
      aria-label={t("orderContents")}
      data-order-combos
    >
      {groups.map((group, index) => (
        <li
          key={group.id}
          className="flex flex-col gap-2"
          data-order-combo={group.id}
        >
          {index > 0 && <Separator />}
          <div className="flex justify-between gap-3 text-sm">
            <strong>
              {group.quantity} × {group.name}
            </strong>
            {showPrices && (
              <span className="shrink-0">
                {money(group.unitPriceCents * group.quantity)}
              </span>
            )}
          </div>
          <Products components={group.components} />
        </li>
      ))}
    </ul>
  ) : (
    <Products components={orderCardComponents(order)} />
  );
}
