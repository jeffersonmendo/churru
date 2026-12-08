"use client";
import { useCopy } from "@/i18n/use-copy";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  DashboardSquare01Icon,
  ShoppingBag01Icon,
  KitchenUtensilsIcon,
  Car01Icon,
  CreditCardIcon,
  PackageIcon,
  MenuRestaurantIcon,
  Layers01Icon,
  Calendar03Icon,
  UserGroupIcon,
  ChartHistogramIcon,
  Wallet01Icon,
  DeliveryBox01Icon,
  Notification01Icon,
  Settings01Icon,
  Clock01Icon,
  RefreshIcon,
  Menu01Icon,
} from "@hugeicons/core-free-icons";
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  SidebarInset,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  sections,
  sectionHref,
  canAccess,
  homeFor,
  type StaffRole,
} from "@/lib/admin/navigation";
import { AccountMenu } from "./account-menu";
import { CaliforniaClock } from "./california-clock";
import { BusinessStatus } from "./business-status";
import { ModeToggle } from "@/components/mode-toggle";
import Image from "next/image";
const icons = [
  KitchenUtensilsIcon,
  DashboardSquare01Icon,
  ShoppingBag01Icon,
  KitchenUtensilsIcon,
  Car01Icon,
  CreditCardIcon,
  PackageIcon,
  MenuRestaurantIcon,
  Layers01Icon,
  Calendar03Icon,
  UserGroupIcon,
  ChartHistogramIcon,
  Wallet01Icon,
  DeliveryBox01Icon,
  Notification01Icon,
  Settings01Icon,
  Clock01Icon,
];
function MobileMenuButton() {
  const t = useTranslations("App");
  const { openMobile, toggleSidebar } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="icon"
      className="md:hidden"
      aria-label={t("toggleSidebar")}
      aria-expanded={openMobile}
      aria-haspopup="dialog"
      onClick={toggleSidebar}
    >
      <HugeiconsIcon
        icon={Menu01Icon}
        strokeWidth={1.7}
        data-icon="inline-start"
      />
    </Button>
  );
}
function Navigation({ role }: { role: StaffRole }) {
  const copy = useCopy();
  const path = usePathname();
  const { setOpenMobile, isMobile } = useSidebar();
  return (
    <SidebarContent>
      {["Workspace", "Catalog & stock", "Business", "Manage"].map((group) => {
        const entries = sections.filter(
          (item) => item.group === group && canAccess(role, item.key),
        );
        return entries.length ? (
          <SidebarGroup key={group}>
            <SidebarGroupLabel>{copy(group)}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {entries.map((item) => (
                  <SidebarMenuItem key={item.key}>
                    <SidebarMenuButton
                      isActive={
                        item.key === "dashboard"
                          ? path === "/admin"
                          : path.startsWith(sectionHref(item.key))
                      }
                      tooltip={copy(item.name)}
                      render={
                        <Link
                          href={sectionHref(item.key)}
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        />
                      }
                    >
                      <HugeiconsIcon
                        icon={icons[sections.indexOf(item)]}
                        strokeWidth={1.7}
                      />
                      <span>{copy(item.name)}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : null;
      })}
    </SidebarContent>
  );
}
export function AdminShell({
  children,
  email,
  role,
  businessStatus,
}: {
  children: React.ReactNode;
  email: string;
  role: StaffRole;
  businessStatus: string | null;
}) {
  const copy = useCopy();
  const t = useTranslations("App");
  const path = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const section = sections.find((s) =>
    s.key === "dashboard"
      ? path === "/admin"
      : path.startsWith(sectionHref(s.key)),
  );
  const boardWorkspace =
    section?.key === "service" || section?.key === "kitchen";
  return (
    <SidebarProvider
      className={boardWorkspace ? "h-dvh min-h-0 overflow-hidden" : undefined}
    >
      <a
        href="#admin-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:bg-background focus:p-4"
      >
        {t("skipToContent")}{" "}
      </a>
      <Sidebar variant="sidebar" collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                render={<Link href={homeFor(role)} />}
              >
                <Image
                  src="/logo.svg"
                  alt={t("nextJsLogo")}
                  width={40}
                  height={40}
                  priority
                />
                <span className="flex flex-col">
                  <span className="text-lg font-medium tracking-tight">
                    {t("churru2")}{" "}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("yourDailyWorkspace")}{" "}
                  </span>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <Navigation role={role} />
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <AccountMenu email={email} role={role} />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset
        className={boardWorkspace ? "h-dvh min-w-0 overflow-hidden" : "min-w-0"}
      >
        <header className="sticky top-0 z-20 flex h-16 bg-background shrink-0 items-center justify-between gap-3 border-b px-4 md:px-7">
          <Link
            href={homeFor(role)}
            className="flex items-center gap-2 md:hidden"
            aria-label={t("churruHome")}
          >
            <Image src="/logo.svg" alt="" width={32} height={32} />
            <span className="text-lg tracking-tight">{t("churru3")}</span>
          </Link>
          <div className="hidden items-center gap-3 md:flex">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-5" />
            <span className="text-sm text-muted-foreground">
              {t("workspace")}
            </span>
            <span className="text-muted-foreground">/</span>
            <span className="text-sm">
              {copy(section?.name ?? t("details"))}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <div className="hidden items-center gap-3 md:flex">
              <BusinessStatus
                key={businessStatus}
                initialStatus={businessStatus}
                canManage={canAccess(role, "settings")}
              />
              <CaliforniaClock />
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("refreshWorkspace")}
                disabled={pending}
                onClick={() => startTransition(() => router.refresh())}
              >
                <HugeiconsIcon
                  icon={RefreshIcon}
                  data-icon="inline-start"
                  className={pending ? "animate-spin" : undefined}
                />
              </Button>
            </div>
            <ModeToggle />
            <MobileMenuButton />
          </div>
        </header>
        <main
          id="admin-content"
          className={
            boardWorkspace
              ? "board-workspace flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-hidden p-4 md:p-6"
              : "flex min-w-0 flex-1 flex-col gap-7 p-4 md:p-7 lg:p-9"
          }
        >
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
