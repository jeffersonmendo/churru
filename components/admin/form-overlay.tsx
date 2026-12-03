"use client";
import { useTranslations } from "next-intl";
import {
  createContext,
  useContext,
  type ReactElement,
  type ReactNode,
} from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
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
const OverlayModeContext = createContext<"dialog" | "sheet" | "drawer">(
  "dialog",
);
const OverlayDepthContext = createContext(0);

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
  const mode = useContext(OverlayModeContext);
  const Footer =
    mode === "drawer"
      ? DrawerFooter
      : mode === "sheet"
        ? SheetFooter
        : DialogFooter;
  return (
    <Footer
      data-slot="form-overlay-footer"
      className="flex shrink-0 flex-row flex-wrap items-center justify-between gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:justify-between sm:px-6 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:whitespace-normal"
    >
      {children}
    </Footer>
  );
}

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
  description: string;
  trigger?: ReactElement;
  children: ReactNode;
}) {
  const t = useTranslations("App");
  const mobile = useIsMobile();
  const depth = useContext(OverlayDepthContext);
  const change = (value: boolean) => {
    if (!pending) onOpenChange(value);
  };
  if (mobile)
    return (
      <OverlayDepthContext value={depth + 1}>
        <OverlayModeContext value="drawer">
          <Drawer open={open} onOpenChange={change} showSwipeHandle>
            {trigger && <DrawerTrigger render={trigger} />}
            <DrawerContent className="overflow-clip">
              <DrawerHeader className="shrink-0">
                <DrawerTitle>{title}</DrawerTitle>
                <DrawerDescription>{description}</DrawerDescription>
                <DrawerClose
                  render={<Button variant="ghost" disabled={pending} />}
                >
                  {t("closeForm")}{" "}
                </DrawerClose>
              </DrawerHeader>
              {children}
            </DrawerContent>
          </Drawer>
        </OverlayModeContext>
      </OverlayDepthContext>
    );
  if (long)
    return (
      <OverlayDepthContext value={depth + 1}>
        <OverlayModeContext value="sheet">
          <Sheet open={open} onOpenChange={change}>
            {trigger && <SheetTrigger render={trigger} />}
            <SheetContent
              side="right"
              showCloseButton={!pending}
              className={cn(
                "gap-0 overflow-clip data-[side=right]:w-full",
                depth
                  ? "data-[side=right]:sm:max-w-lg"
                  : "data-[side=right]:sm:max-w-xl",
              )}
            >
              <SheetHeader className="shrink-0 pr-12">
                <SheetTitle>{title}</SheetTitle>
                <SheetDescription>{description}</SheetDescription>
              </SheetHeader>
              {children}
            </SheetContent>
          </Sheet>
        </OverlayModeContext>
      </OverlayDepthContext>
    );
  return (
    <OverlayDepthContext value={depth + 1}>
      <OverlayModeContext value="dialog">
        <Dialog open={open} onOpenChange={change}>
          {trigger && <DialogTrigger render={trigger} />}
          <DialogContent
            showCloseButton={!pending}
            className="flex max-h-[90dvh] flex-col gap-0 overflow-clip p-0 sm:max-w-lg"
          >
            <DialogHeader className="shrink-0 px-4 pt-6 pb-2 pr-12 sm:pl-6">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </DialogHeader>
            {children}
          </DialogContent>
        </Dialog>
      </OverlayModeContext>
    </OverlayDepthContext>
  );
}
