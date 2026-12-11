"use client";

import { createContext } from "react";
import type { Operation } from "@/lib/admin/operations";
import type { Row } from "@/lib/admin/format";

export type OrderWorkflowStep = {
  operation: Operation;
  initial: Record<string, unknown>;
  label: string;
};

/** Route order actions into the existing side panel instead of stacking overlays. */
export const OrderWorkflowContext = createContext<{
  order: Row;
  begin: (step: OrderWorkflowStep) => void;
} | null>(null);
