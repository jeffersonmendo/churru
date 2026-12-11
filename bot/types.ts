import type { Database, Json } from "../lib/database.types";
import type { PosterPath } from "./posters";
import type { VehicleMode, VehicleSubmission } from "./vehicle-flow";

export type Functions = Database["api"]["Functions"];
export interface Backend {
  rpc<N extends keyof Functions>(
    name: N,
    args: Functions[N]["Args"],
  ): Promise<Json>;
}
export interface Inbound {
  id: string;
  phone: string;
  timestamp: string;
  text: string;
  action?: boolean;
  vehicleForm?: VehicleSubmission;
}
export interface Choice {
  id: string;
  title: string;
  value: string;
  description?: string;
}
export interface Reply {
  text: string;
  image?: PosterPath;
  /** Explicit standalone introduction; native lists cannot have image headers. */
  introImage?: PosterPath;
  choices?: Choice[];
  urlButton?: { title: string; url: string };
  vehicleForm?: { mode: VehicleMode; token: string };
}
export interface Selection {
  group_id: string;
  product_id: string;
  quantity: number;
}
export interface Item {
  combo_id: string;
  quantity: number;
  selections: Selection[];
}
export interface Group {
  id: string;
  name: string;
  quantity: number;
  allow_repeats: boolean;
  selection_mode: string;
  options: { product_id: string; unit_total_cents: number | null }[];
}
export interface Combo {
  id: string;
  name: string;
  min_price_cents: number | null;
  price_adjustment_bps: number;
  price_adjustment_cents?: number;
  available: boolean;
  groups: Group[];
}
export interface Menu {
  business: {
    name: string;
    status: string;
    pickup_instructions: string;
    timezone: string;
    estimated_ready_at: string;
    content?: {
      contact?: string;
      allergen_notice?: string;
      cancellation_policy?: string;
    };
  };
  hours: { weekday: number; opens_at: string; closes_at: string }[];
  categories: { id: string; slug: string; name: string }[];
  exceptions?: {
    local_date: string;
    closed: boolean;
    reason: string | null;
    opens_at?: string | null;
    closes_at?: string | null;
  }[];
  payment_methods: string[];
  products: {
    unit_total_cents: number | null;
    id: string;
    category_id: string;
    name: string;
    available: boolean;
  }[];
  combos: Combo[];
}
export interface Quote {
  fingerprint: string;
  total_cents: number;
  estimated_ready_at: string;
  items: {
    name: string;
    quantity: number;
    unit_price_cents: number;
    price_adjustment_cents?: number;
    selections: (Selection & {
      name: string;
      unit_total_cents: number;
      price_difference_cents?: number;
    })[];
  }[];
}
export interface Order {
  received_cents?: number;
  refunded_cents?: number;
  balance_due_cents?: number;
  issues?: Issue[];
  feedback?: { experience: number | null; taste: number | null } | null;
  items?: Quote["items"];
  id: string;
  order_number: number;
  status: string;
  kitchen_status: string;
  payment_method: string;
  payment_status: string;
  total_cents: number;
  outstanding_cents: number;
  estimated_ready_at: string;
  reservation_expires_at: string;
  accepted_at?: string | null;
  arrived_at?: string | null;
  vehicle_description?: string | null;
  created_at?: string;
  tracking_token: string | null;
  pending_declaration_id?: string | null;
  payment_instructions: {
    recipient?: string;
    identifier?: string;
    instructions?: string;
    declaration_warning?: string;
  };
}
export interface Issue {
  id: string;
  kind: string;
  public_message: string;
  responded_at: string | null;
  resolved_at: string | null;
  notified_at?: string | null;
  details: { received_cents?: number };
}
export interface Context {
  items?: Item[];
  draft?: Item;
  itemIndex?: number;
  editingIndex?: number;
  pendingCartToken?: string;
  webCartToken?: string;
  quote?: Quote;
  source?: "web" | "whatsapp";
  orderId?: string;
  declarationId?: string;
  prompt?: Reply;
  issueId?: string;
  lastTimestamp?: string;
}
export interface Snapshot {
  customer: {
    name: string | null;
    last_verified_payer: string | null;
    last_payment_method: string | null;
    last_inbound_at: string;
    blocked?: boolean;
  };
  orders: Order[];
  last_order_items: Item[];
  session: {
    updated_at?: string;
    version: number;
    state: string;
    context: Context & { pending?: Pending };
    expires_at: string;
    human_requested: boolean;
  };
}
export interface Pending {
  input: Inbound;
  token: string;
  until: number;
}
export interface Turn {
  state: string;
  context: Context;
  replies: Reply[];
}
export class RpcError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const json = (value: unknown) => value as Json;
export const money = (cents: number) =>
  new Intl.NumberFormat("es-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
