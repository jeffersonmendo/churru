"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  sections,
  sectionHref,
  canAccess,
  type StaffRole,
} from "@/lib/admin/navigation";
import { AccountMenu } from "./account-menu";
import Image from "next/image";
const icons = [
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
function Navigation({ role }: { role: StaffRole }) {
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
            <SidebarGroupLabel>{group}</SidebarGroupLabel>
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
                      tooltip={item.name}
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
                      <span>{item.name}</span>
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
}: {
  children: React.ReactNode;
  email: string;
  role: StaffRole;
}) {
  const path = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const section = sections.find((s) =>
    s.key === "dashboard"
      ? path === "/admin"
      : path.startsWith(sectionHref(s.key)),
  );
  // Private RPC-backed server components are refreshed, never shared-cached.
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        !document.querySelector(
          '[data-slot="dialog-content"][data-open], [data-slot="drawer-popup"][data-open], [data-slot="sheet-content"][data-open]',
        )
      )
        startTransition(() => router.refresh());
    }, 30000);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <SidebarProvider>
      <a
        href="#admin-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:bg-background focus:p-4"
      >
        Skip to content
      </a>
      <Sidebar variant="sidebar" collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" render={<Link href="/admin" />}>
                <Image
                  src="/logo.svg"
                  alt="Next.js logo"
                  width={40}
                  height={40}
                  priority
                />
                <span className="flex flex-col">
                  <span className="text-lg font-semibold tracking-tight">
                    churru.
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Your daily workspace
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
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b px-4 md:px-7">
          <div className="flex items-center gap-3">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-5" />
            <span className="text-sm text-muted-foreground">Workspace</span>
            <span className="text-muted-foreground">/</span>
            <span className="text-sm font-medium">
              {section?.name ?? "Details"}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="outline" className="hidden sm:inline-flex">
              California time
            </Badge>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh workspace"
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
        </header>
        <main
          id="admin-content"
          className="flex flex-1 flex-col gap-7 p-4 md:p-7 lg:p-9"
        >
          {children}
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-3 px-7 pb-5 text-xs text-muted-foreground">
          <span>Made fresh. Managed simply.</span>
          <span>Churru Workspace · USD · America/Los_Angeles</span>
        </footer>
      </SidebarInset>
    </SidebarProvider>
  );
}
