"use client";
import { orderNumber } from "@/lib/order-number";
import { useCopy } from "@/i18n/use-copy";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  flexRender,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  sortFns,
  useTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  Download01Icon,
  Sorting05Icon,
  PackageIcon,
} from "@hugeicons/core-free-icons";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { csvCell, number, text, type Row } from "@/lib/admin/format";
import { statusTone } from "@/lib/admin/status";
import { selectIcon } from "./select-icons";

const features = tableFeatures({
  rowPaginationFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns,
});
export type Column = {
  key: string;
  label: string;
  kind?:
    | "label"
    | "money"
    | "date"
    | "status"
    | "boolean"
    | "order"
    | "customer"
    | "product";
};
export function StatusBadge({ value }: { value: unknown }) {
  const { label } = useAdminFormat();
  return (
    <Badge variant={statusTone(value)}>
      <HugeiconsIcon
        icon={selectIcon(text(value))}
        data-icon="inline-start"
        aria-hidden="true"
      />
      {label(value)}
    </Badge>
  );
}
const ActionsContext = createContext<((row: Row) => ReactNode) | undefined>(
  undefined,
);

// A stable cell type preserves open menus/forms across refreshed column definitions.
function ActionsCell({ row }: { row: { original: Row } }) {
  const actions = useContext(ActionsContext);
  return (
    <div className="flex justify-end gap-2">{actions?.(row.original)}</div>
  );
}

export function DataTable({
  data,
  columns,
  actions,
  empty = "Nothing here yet",
  description = "Records will appear here as your business starts operating.",
  exportName = "churru-records",
  filter = true,
}: {
  data: Row[];
  columns: Column[];
  actions?: (row: Row) => ReactNode;
  empty?: string;
  description?: string;
  exportName?: string;
  filter?: boolean;
}) {
  const copy = useCopy();
  const { money, dateTime, label } = useAdminFormat();
  const t = useTranslations("App");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [search, setSearch] = useState("");
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 10 });
  const defs = useMemo<ColumnDef<typeof features, Row>[]>(
    () => [
      ...columns.map((c) => ({
        accessorKey: c.key,
        header: ({
          column,
        }: {
          column: import("@tanstack/react-table").Column<typeof features, Row>;
        }) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
          >
            {copy(c.label)}
            <HugeiconsIcon icon={Sorting05Icon} data-icon="inline-end" />
          </Button>
        ),
        cell: ({
          row,
        }: {
          row: import("@tanstack/react-table").Row<typeof features, Row>;
        }) => {
          const value = row.original[c.key];
          if (c.kind === "product")
            return (
              <div className="flex items-center gap-3">
                {row.original.image_url ? (
                  // Product images can include existing external URLs.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={text(row.original.image_url)}
                    alt=""
                    loading="lazy"
                    width={40}
                    height={40}
                    className="size-10 shrink-0 rounded-md object-cover"
                  />
                ) : (
                  <div
                    className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
                    aria-hidden="true"
                  >
                    <HugeiconsIcon icon={PackageIcon} size={16} />
                  </div>
                )}
                <span className="max-w-72 truncate" title={text(value)}>
                  {text(value)}
                </span>
              </div>
            );
          if (c.kind === "label") return label(value);
          if (c.kind === "money") return value == null ? "—" : money(value);
          if (c.kind === "date") return dateTime(value);
          if (c.kind === "status") return <StatusBadge value={value} />;
          if (c.kind === "boolean")
            return (
              <Badge variant={value ? "success" : "secondary"}>
                {value ? t("yes") : t("no")}
              </Badge>
            );
          if (c.kind === "order")
            return (
              <Link
                href={`/admin/orders/${text(row.original.order_id ?? row.original.id)}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                #{orderNumber(value)}
              </Link>
            );
          if (c.kind === "customer")
            return (
              <Link
                href={`/admin/customers/${text(row.original.id)}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {text(value)}
              </Link>
            );
          return (
            <span className="block max-w-72 truncate" title={text(value)}>
              {text(value)}
            </span>
          );
        },
      })),
      ...(actions
        ? [
            {
              id: "actions",
              header: () => <span className="sr-only">{t("actions")}</span>,
              cell: ActionsCell,
            },
          ]
        : []),
    ],
    [columns, actions, copy, money, dateTime, label, t],
  );
  const filtered = useMemo(
    () =>
      data.filter((row) =>
        columns.some((c) =>
          text(row[c.key], "").toLowerCase().includes(search.toLowerCase()),
        ),
      ),
    [data, columns, search],
  );
  const table = useTable({
    features,
    data: filtered,
    columns: defs,
    getRowId: (row, index) =>
      row.id !== undefined
        ? text(row.id)
        : row.order_id && row.product_id
          ? `${text(row.order_id)}:${text(row.product_id)}`
          : text(row.order_id ?? row.product_id, String(index)),
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
  });
  const download = () => {
    const content = [
      columns
        .map((c) =>
          csvCell(c.kind === "money" ? `${copy(c.label)} (USD)` : c.label),
        )
        .join(","),
      ...table
        .getPrePaginatedRowModel()
        .rows.map((r) =>
          columns
            .map((c) =>
              csvCell(
                c.kind === "money"
                  ? number(r.original[c.key]) / 100
                  : r.original[c.key],
              ),
            )
            .join(","),
        ),
    ].join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${exportName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <ActionsContext value={actions}>
      <div className="flex min-w-0 flex-col gap-4">
        {filter && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <InputGroup className="max-w-sm">
              <InputGroupAddon>
                <HugeiconsIcon icon={Search01Icon} />
              </InputGroupAddon>
              <InputGroupInput
                aria-label={t("filterLoadedRecords")}
                placeholder={t("filterTheseRecords")}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPagination((p) => ({ ...p, pageIndex: 0 }));
                }}
              />
            </InputGroup>
            <Button
              variant="outline"
              onClick={download}
              disabled={!data.length}
            >
              <HugeiconsIcon icon={Download01Icon} data-icon="inline-start" />
              {t("exportCsv")}{" "}
            </Button>
          </div>
        )}
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id}>
                  {group.headers.map((header) => (
                    <TableHead key={header.id}>
                      {flexRender(
                        header.column.columnDef.header,
                        header.getContext(),
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getAllCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!table.getRowModel().rows.length && (
            <Empty className="py-14">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HugeiconsIcon icon={Search01Icon} />
                </EmptyMedia>
                <EmptyTitle>
                  {search ? t("noMatchingRecords") : copy(empty)}
                </EmptyTitle>
                <EmptyDescription>
                  {search
                    ? t("tryAnotherSearchOrClearTheFilter")
                    : copy(description)}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            {t("loadedRecords", {
              count: table.getPrePaginatedRowModel().rows.length,
            })}
          </span>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            >
              {t("previous")}{" "}
            </Button>
            <span>
              {t("pageValueOfValue", {
                v0: pagination.pageIndex + 1,
                v1: Math.max(1, table.getPageCount()),
              })}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            >
              {t("next")}{" "}
            </Button>
          </div>
        </div>
      </div>
    </ActionsContext>
  );
}
