"use client";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useTransition } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  Settings01Icon,
  Logout01Icon,
  Store01Icon,
  LockPasswordIcon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import { ThemeMenuItems } from "@/components/mode-toggle";
import { SidebarMenuButton, useSidebar } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { signOut } from "@/app/auth/actions";
import { canAccess, type StaffRole } from "@/lib/admin/navigation";
export function AccountMenu({
  email,
  role,
}: {
  email: string;
  role: StaffRole;
}) {
  const { label } = useAdminFormat();
  const t = useTranslations("App");
  const { isMobile, setOpenMobile } = useSidebar();
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarMenuButton size="lg" aria-label={t("openAccountMenu")} />
        }
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted font-medium">
          {email[0]?.toUpperCase()}
        </span>
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span className="truncate">{email}</span>
          <span className="text-xs capitalize text-muted-foreground">
            {label(role)}
          </span>
        </span>
        <HugeiconsIcon icon={ArrowDown01Icon} className="ml-auto" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={isMobile ? "bottom" : "right"}
        align="end"
        sideOffset={8}
        className="min-w-60"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block truncate">{email}</span>
            <span className="capitalize">
              {t("valueAccount", { v0: label(role) })}
            </span>
          </DropdownMenuLabel>
          {canAccess(role, "settings") && (
            <DropdownMenuItem
              render={<Link href="/admin/settings" />}
              onClick={() => setOpenMobile(false)}
            >
              <HugeiconsIcon icon={Settings01Icon} />
              {t("settings")}{" "}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            render={<Link href="/reset-password" />}
            onClick={() => setOpenMobile(false)}
          >
            <HugeiconsIcon icon={LockPasswordIcon} />
            {t("changePassword")}{" "}
          </DropdownMenuItem>
          <DropdownMenuItem
            render={<Link href="/" target="_blank" rel="noreferrer" />}
          >
            <HugeiconsIcon icon={Store01Icon} />
            {t("viewStorefront")}{" "}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <HugeiconsIcon icon={Sun03Icon} />
              {t("appearance")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-40">
              <ThemeMenuItems />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                await signOut();
              })
            }
          >
            {pending ? <Spinner /> : <HugeiconsIcon icon={Logout01Icon} />}
            {t("signOut")}{" "}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
