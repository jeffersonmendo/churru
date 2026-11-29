"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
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
import {
  csvCell,
  number,
  dateTime,
  money,
  text,
  label,
  type Row,
} from "@/lib/admin/format";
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
    "money" | "date" | "status" | "boolean" | "order" | "customer" | "product";
};
export function StatusBadge({ value }: { value: unknown }) {
  return (
    <Badge
      variant={
        ["cancelled", "expired", "no_show", "failed", "uncertain"].includes(
          text(value),
        )
          ? "destructive"
          : ["paid", "confirmed", "completed", "ready", "sent"].includes(
                text(value),
              )
            ? "default"
            : "secondary"
      }
    >
      {label(value)}
    </Badge>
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
            {c.label}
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
          if (c.kind === "money") return money(value);
          if (c.kind === "date") return dateTime(value);
          if (c.kind === "status") return <StatusBadge value={value} />;
          if (c.kind === "boolean")
            return (
              <Badge variant={value ? "default" : "secondary"}>
                {value ? "Yes" : "No"}
              </Badge>
            );
          if (c.kind === "order")
            return (
              <Link
                href={`/admin/orders/${text(row.original.order_id ?? row.original.id)}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                #{text(value)}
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
              header: () => <span className="sr-only">Actions</span>,
              cell: ({
                row,
              }: {
                row: import("@tanstack/react-table").Row<typeof features, Row>;
              }) => (
                <div className="flex justify-end gap-2">
                  {actions(row.original)}
                </div>
              ),
            },
          ]
        : []),
    ],
    [columns, actions],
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
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
  });
  const download = () => {
    const content = [
      columns
        .map((c) => csvCell(c.kind === "money" ? `${c.label} (USD)` : c.label))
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
    <div className="flex min-w-0 flex-col gap-4">
      {filter && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <InputGroup className="max-w-sm">
            <InputGroupAddon>
              <HugeiconsIcon icon={Search01Icon} />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Filter loaded records"
              placeholder="Filter these records…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPagination((p) => ({ ...p, pageIndex: 0 }));
              }}
            />
          </InputGroup>
          <Button variant="outline" onClick={download} disabled={!data.length}>
            <HugeiconsIcon icon={Download01Icon} data-icon="inline-start" />
            Export CSV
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
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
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
              <EmptyTitle>{search ? "No matching records" : empty}</EmptyTitle>
              <EmptyDescription>
                {search
                  ? "Try another search or clear the filter."
                  : description}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <span>
          {table.getPrePaginatedRowModel().rows.length} loaded record
          {table.getPrePaginatedRowModel().rows.length === 1 ? "" : "s"}
        </span>
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            Previous
          </Button>
          <span>
            Page {pagination.pageIndex + 1} of{" "}
            {Math.max(1, table.getPageCount())}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
