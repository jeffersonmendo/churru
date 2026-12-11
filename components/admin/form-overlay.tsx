"use client";

import { useTranslations } from "next-intl";
import { type ComponentProps, type ReactElement, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
  DrawerClose,
} from "@/components/ui/drawer";

export function FormOverlayBody({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="form-overlay-body"
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6"
    >
      {children}
    </div>
  );
}

export function FormOverlayFooter({ children }: { children: ReactNode }) {
  return (
    <DrawerFooter
      data-slot="form-overlay-footer"
      className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:justify-between sm:px-6 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:whitespace-normal"
    >
      {children}
    </DrawerFooter>
  );
}

/** The same right-side Drawer owns forms on desktop and mobile. */
export function FormOverlay({
  open,
  onOpenChange,
  pending = false,
  long = false,
  title,
  description,
  trigger,
  children,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  pending?: boolean;
  long?: boolean;
  title: string;
  description?: string;
  trigger?: ReactElement;
  children: ReactNode;
}) {
  const t = useTranslations("App");
  const change: ComponentProps<typeof Drawer>["onOpenChange"] = (
    value,
    details,
  ) => {
    if (pending) {
      details.cancel();
      return;
    }
    onOpenChange(value);
  };
  return (
    <Drawer open={open} onOpenChange={change} swipeDirection="right">
      {trigger && <DrawerTrigger render={trigger} />}
      <DrawerContent
        className={cn(
          "overflow-clip data-[swipe-axis=x]:[--drawer-content-height:100dvh] data-[swipe-axis=x]:[--drawer-content-width:100%]",
          long
            ? "data-[swipe-axis=x]:sm:[--drawer-content-width:36rem]"
            : "data-[swipe-axis=x]:sm:[--drawer-content-width:32rem]",
        )}
      >
        <DrawerHeader className="relative shrink-0 px-4 pt-5 pb-2 pr-14 sm:pl-6">
          <DrawerTitle>{title}</DrawerTitle>
          {description && <DrawerDescription>{description}</DrawerDescription>}
          <DrawerClose
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={pending}
                className="absolute top-4 right-4"
              />
            }
          >
            <HugeiconsIcon icon={Cancel01Icon} aria-hidden="true" />
            <span className="sr-only">{t("close")}</span>
          </DrawerClose>
        </DrawerHeader>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
