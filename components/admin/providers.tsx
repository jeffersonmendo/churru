"use client";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AdminLiveUpdates } from "./live-updates";
export function AdminProviders({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider>
      <AdminLiveUpdates>{children}</AdminLiveUpdates>
    </TooltipProvider>
  );
}
