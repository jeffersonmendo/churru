"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  MoreVerticalIcon,
  ViewIcon,
  Edit02Icon,
} from "@hugeicons/core-free-icons";
import { text, type Row } from "@/lib/admin/format";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { OperationDialog } from "./operation-dialog";

export function CustomerActions({ customer: c }: { customer: Row }) {
  const t = useTranslations("App");
  const [editing, setEditing] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={t("customerActions")}
            />
          }
        >
          <HugeiconsIcon icon={MoreVerticalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem
            className="min-h-11"
            render={<Link href={`/admin/customers/${text(c.id)}`} />}
          >
            <HugeiconsIcon icon={ViewIcon} />
            {t("viewCustomer")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="min-h-11"
            onClick={() => setEditing(true)}
          >
            <HugeiconsIcon icon={Edit02Icon} />
            {t("editCustomer")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <OperationDialog
        operation="customer"
        initial={{
          p_customer: c.id,
          p_name: text(c.name, ""),
          p_blocked: !!c.blocked,
        }}
        hideTrigger
        open={editing}
        onOpenChange={setEditing}
      />
    </>
  );
}
