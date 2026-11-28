-- Churru owns its data privately. Only api functions are exposed to PostgREST.
create schema if not exists churru_private;
create schema if not exists api;
create extension if not exists pgcrypto with schema extensions;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'churru_api_owner') then
    create role churru_api_owner nologin noinherit nobypassrls;
  end if;
end $$;
-- Supabase's postgres is not a superuser; function ownership changes require
-- explicit membership. No application role receives this membership.
grant churru_api_owner to postgres;

revoke all on schema churru_private from public, anon, authenticated, service_role;
revoke all on schema api from public;
grant usage on schema api to anon, authenticated, service_role, churru_api_owner;
grant usage on schema churru_private, extensions to churru_api_owner;
alter default privileges for role postgres in schema churru_private revoke all on tables from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema api revoke all on functions from anon, authenticated, service_role;
alter default privileges for role postgres revoke execute on functions from public;

create table churru_private.admin_members (
  user_id uuid primary key references auth.users(id) on delete restrict,
  role text not null default 'owner' check (role in ('owner','admin','kitchen','pickup')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table churru_private.business_settings (
  id boolean primary key default true check (id),
  name text not null default 'Churru',
  timezone text not null default 'America/Los_Angeles' check (timezone = 'America/Los_Angeles'),
  operating_mode text not null default 'closed' check (operating_mode in ('open','paused','closed','sold_out')),
  launch_ready boolean not null default false,
  tax_rate_bps integer check (tax_rate_bps between 0 and 10000),
  tax_inclusive boolean not null default false,
  reservation_minutes integer not null default 10 check (reservation_minutes between 1 and 120),
  review_minutes integer not null default 30 check (review_minutes between 1 and 1440),
  tracking_hours integer not null default 24 check (tracking_hours between 1 and 168),
  tracking_starts_at text not null default 'created_at' check (tracking_starts_at in ('created_at','completed_at')),
  queue_policy text not null default 'accepted_at' check (queue_policy in ('accepted_at','created_at')),
  basket_count integer not null default 2 check (basket_count between 1 and 20),
  basket_capacity integer not null default 4 check (basket_capacity between 1 and 100),
  cook_seconds integer not null default 300 check (cook_seconds between 1 and 7200),
  recovery_seconds integer not null default 60 check (recovery_seconds between 0 and 3600),
  pack_seconds integer not null default 60 check (pack_seconds between 0 and 3600),
  max_wait_minutes integer not null default 60 check (max_wait_minutes between 1 and 480),
  pickup_instructions text not null default '',
  public_content jsonb not null default '{}' check (jsonb_typeof(public_content) = 'object'),
  updated_at timestamptz not null default now()
);
insert into churru_private.business_settings(id) values (true);

create table churru_private.business_hours (
  id uuid primary key default gen_random_uuid(),
  weekday integer not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  check (closes_at > opens_at),
  unique (weekday, opens_at)
);
create table churru_private.schedule_exceptions (
  local_date date primary key,
  closed boolean not null default true,
  opens_at time,
  closes_at time,
  reason text not null,
  check (closed or (opens_at is not null and closes_at is not null and closes_at > opens_at))
);
create table churru_private.payment_methods (
  code text primary key check (code in ('zelle','cash')),
  enabled boolean not null default false,
  recipient text,
  identifier text,
  instructions text not null default '',
  updated_at timestamptz not null default now(),
  check (code <> 'zelle' or not enabled or (length(trim(recipient)) > 0 and length(trim(identifier)) > 0 and recipient is not null and identifier is not null))
);
insert into churru_private.payment_methods(code) values ('zelle'), ('cash');

create table churru_private.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  name text not null check (length(trim(name)) between 1 and 120),
  sort_order integer not null default 0
);
create table churru_private.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references churru_private.categories(id),
  sku text not null unique,
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '',
  image_url text,
  ingredients text[] not null default '{}',
  allergens text[] not null default '{}',
  active boolean not null default true,
  archived_at timestamptz,
  track_inventory boolean not null default true,
  unit_cost_cents integer not null default 0 check (unit_cost_cents >= 0),
  supplement_cents integer not null default 0 check (supplement_cents >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (archived_at is null or not active)
);
create index products_category_idx on churru_private.products(category_id);
create table churru_private.combos (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '',
  base_price_cents integer not null check (base_price_cents >= 0),
  active boolean not null default false,
  archived_at timestamptz,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  check (archived_at is null or not active)
);
create table churru_private.combo_groups (
  id uuid primary key default gen_random_uuid(),
  combo_id uuid not null references churru_private.combos(id),
  name text not null,
  quantity integer not null check (quantity between 1 and 100),
  allow_repeats boolean not null default true,
  selection_mode text not null default 'customer' check (selection_mode in ('customer','fixed')),
  sort_order integer not null default 0,
  unique (id, combo_id)
);
create index combo_groups_combo_idx on churru_private.combo_groups(combo_id);
create table churru_private.combo_options (
  group_id uuid not null references churru_private.combo_groups(id),
  product_id uuid not null references churru_private.products(id),
  supplement_cents integer check (supplement_cents >= 0),
  primary key (group_id, product_id)
);
create index combo_options_product_idx on churru_private.combo_options(product_id);
create table churru_private.combo_consumables (
  combo_id uuid not null references churru_private.combos(id),
  product_id uuid not null references churru_private.products(id),
  quantity integer not null check (quantity between 1 and 100),
  primary key (combo_id, product_id)
);
create index combo_consumables_product_idx on churru_private.combo_consumables(product_id);

create table churru_private.stock (
  product_id uuid primary key references churru_private.products(id),
  on_hand integer not null default 0 check (on_hand >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  committed integer not null default 0 check (committed >= 0),
  available integer generated always as (on_hand - reserved - committed) stored,
  updated_at timestamptz not null default now(),
  check (on_hand >= reserved + committed)
);
create table churru_private.customers (
  id uuid primary key default gen_random_uuid(),
  whatsapp_phone text not null unique check (whatsapp_phone ~ '^\+[1-9][0-9]{7,14}$'),
  name text,
  last_verified_payer text,
  last_payment_method text references churru_private.payment_methods(code),
  last_inbound_at timestamptz,
  created_at timestamptz not null default now()
);
create table churru_private.carts (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique,
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
  expires_at timestamptz not null default (now() + interval '1 hour'),
  created_at timestamptz not null default now(),
  claimed_customer_id uuid references churru_private.customers(id)
);
create index carts_expiry_idx on churru_private.carts(expires_at);
create table churru_private.bot_sessions (
  customer_id uuid primary key references churru_private.customers(id),
  state text not null default 'welcome',
  context jsonb not null default '{}' check (jsonb_typeof(context) = 'object'),
  version integer not null default 1 check (version > 0),
  human_requested boolean not null default false,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  updated_at timestamptz not null default now()
);
create table churru_private.inbound_messages (
  provider_message_id text primary key,
  customer_id uuid not null references churru_private.customers(id),
  received_at timestamptz not null,
  processed_at timestamptz,
  payload jsonb not null default '{}'
);
create index inbound_customer_idx on churru_private.inbound_messages(customer_id, received_at desc);

create table churru_private.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity unique,
  customer_id uuid not null references churru_private.customers(id),
  source text not null check (source in ('web','whatsapp','manual')),
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment','payment_review','confirmed','cancelled','expired','completed','no_show')),
  kitchen_status text not null default 'not_queued' check (kitchen_status in ('not_queued','queued','preparing','packing','ready','delivered','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','review','partial','paid','overpaid','partially_refunded','refunded')),
  payment_method text not null references churru_private.payment_methods(code),
  payment_instructions jsonb not null,
  subtotal_cents integer not null check (subtotal_cents >= 0),
  tax_cents integer not null check (tax_cents >= 0),
  total_cents integer not null check (total_cents > 0),
  tax_rate_bps integer not null check (tax_rate_bps between 0 and 10000),
  tax_inclusive boolean not null,
  cost_cents integer not null check (cost_cents >= 0),
  reservation_expires_at timestamptz not null,
  review_due_at timestamptz,
  accepted_at timestamptz,
  preparation_started_at timestamptz,
  packing_at timestamptz,
  ready_at timestamptz,
  arrived_at timestamptz,
  vehicle_description text,
  delivered_at timestamptz,
  completed_at timestamptz,
  estimated_ready_at timestamptz,
  tracking_expires_at timestamptz,
  tracking_hours integer not null,
  tracking_starts_at text not null check (tracking_starts_at in ('created_at','completed_at')),
  cancellation_reason text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  check (subtotal_cents + tax_cents = total_cents)
);
create index orders_customer_idx on churru_private.orders(customer_id, created_at desc);
create index orders_queue_idx on churru_private.orders(accepted_at, id) where status = 'confirmed';
create index orders_expiry_idx on churru_private.orders(reservation_expires_at) where status = 'awaiting_payment';
create index orders_review_idx on churru_private.orders(review_due_at) where status = 'payment_review';
create index orders_created_idx on churru_private.orders(created_at);
create table churru_private.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references churru_private.orders(id),
  combo_id uuid not null references churru_private.combos(id),
  combo_name text not null,
  quantity integer not null check (quantity between 1 and 50),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  cost_cents integer not null check (cost_cents >= 0),
  selections jsonb not null,
  unique (id, order_id)
);
create index order_items_order_idx on churru_private.order_items(order_id);
create table churru_private.order_components (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references churru_private.orders(id),
  order_item_id uuid not null,
  product_id uuid not null references churru_private.products(id),
  product_name text not null,
  category_slug text not null,
  quantity integer not null check (quantity > 0),
  unit_cost_cents integer not null check (unit_cost_cents >= 0),
  tracked boolean not null,
  foreign key (order_item_id, order_id) references churru_private.order_items(id, order_id),
  unique (order_item_id, product_id)
);
create index order_components_order_idx on churru_private.order_components(order_id);
create index order_components_product_idx on churru_private.order_components(product_id);
create table churru_private.allocations (
  order_id uuid not null references churru_private.orders(id),
  product_id uuid not null references churru_private.products(id),
  quantity integer not null check (quantity > 0),
  state text not null default 'reserved' check (state in ('reserved','committed','consumed','released','wasted')),
  primary key (order_id, product_id)
);
create index allocations_product_idx on churru_private.allocations(product_id);
create table churru_private.inventory_movements (
  id bigint generated always as identity primary key,
  product_id uuid not null references churru_private.products(id),
  order_id uuid references churru_private.orders(id),
  kind text not null check (kind in ('restock','adjustment','reserve','release','commit','consume','waste','internal_use')),
  on_hand_delta integer not null default 0,
  reserved_delta integer not null default 0,
  committed_delta integer not null default 0,
  quantity integer not null check (quantity > 0),
  unit_cost_cents integer not null check (unit_cost_cents >= 0),
  reason text not null,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index inventory_movements_product_idx on churru_private.inventory_movements(product_id, created_at desc);
create index inventory_movements_order_idx on churru_private.inventory_movements(order_id);
create table churru_private.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references churru_private.orders(id),
  event_type text not null,
  public_message text,
  details jsonb not null default '{}',
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index order_events_order_idx on churru_private.order_events(order_id, id);
create table churru_private.tracking_tokens (
  token_hash bytea primary key,
  token_value text not null,
  order_id uuid not null unique references churru_private.orders(id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table churru_private.payment_declarations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references churru_private.orders(id),
  payer_name text not null check (length(trim(payer_name)) between 3 and 180),
  amount_cents integer not null check (amount_cents > 0),
  declared_at timestamptz not null default now(),
  late boolean not null default false,
  status text not null default 'pending' check (status in ('pending','resolved','rejected')),
  note text
);
create index payment_declarations_order_idx on churru_private.payment_declarations(order_id);
create table churru_private.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references churru_private.orders(id),
  declaration_id uuid references churru_private.payment_declarations(id),
  method text not null references churru_private.payment_methods(code),
  amount_cents integer not null check (amount_cents > 0),
  payer_name text,
  payer_normalized text generated always as (regexp_replace(lower(trim(payer_name)), '\s+', ' ', 'g')) stored,
  bank_date date,
  bank_reference text,
  duplicate_acknowledged boolean not null default false,
  verified_by uuid not null references auth.users(id),
  verified_at timestamptz not null default now(),
  check (method <> 'zelle' or (payer_name is not null and length(trim(payer_name)) >= 3 and bank_date is not null))
);
create index payment_receipts_order_idx on churru_private.payment_receipts(order_id);
-- Deliberately NOT unique: equal transfers on the same bank date are a warning.
create index payment_receipts_duplicate_idx on churru_private.payment_receipts(bank_date, payer_normalized, amount_cents) where method = 'zelle';
create table churru_private.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references churru_private.orders(id),
  amount_cents integer not null check (amount_cents > 0),
  reason text not null check (length(trim(reason)) > 0),
  reference text,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index refunds_order_idx on churru_private.refunds(order_id);
create table churru_private.order_issues (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references churru_private.orders(id),
  kind text not null check (kind in ('payment_missing','payer_mismatch','underpayment','overpayment','possible_duplicate','late_payment','review_overdue','other')),
  public_message text not null,
  internal_note text,
  resolved_at timestamptz,
  resolution text,
  created_at timestamptz not null default now()
);
create index order_issues_order_idx on churru_private.order_issues(order_id);

create table churru_private.kitchen_batches (
  id uuid primary key default gen_random_uuid(),
  basket_number integer not null check (basket_number > 0),
  capacity integer not null check (capacity > 0),
  started_at timestamptz not null default now(),
  expected_done_at timestamptz not null,
  completed_at timestamptz,
  created_by uuid not null references auth.users(id)
);
create unique index kitchen_active_basket_idx on churru_private.kitchen_batches(basket_number) where completed_at is null;
create table churru_private.kitchen_batch_items (
  batch_id uuid not null references churru_private.kitchen_batches(id),
  order_component_id uuid not null references churru_private.order_components(id),
  quantity integer not null check (quantity > 0),
  primary key (batch_id, order_component_id)
);
create index kitchen_batch_component_idx on churru_private.kitchen_batch_items(order_component_id);
create table churru_private.production_plans (
  id uuid primary key default gen_random_uuid(),
  local_date date not null,
  product_id uuid not null references churru_private.products(id),
  planned_quantity integer not null check (planned_quantity >= 0),
  note text,
  unique (local_date, product_id)
);
create table churru_private.production_runs (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references churru_private.production_plans(id),
  product_id uuid not null references churru_private.products(id),
  quantity integer not null check (quantity > 0),
  unit_cost_cents integer not null check (unit_cost_cents >= 0),
  produced_by uuid not null references auth.users(id),
  produced_at timestamptz not null default now()
);
create index production_runs_product_idx on churru_private.production_runs(product_id);
create index production_runs_plan_idx on churru_private.production_runs(plan_id);

create table churru_private.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact jsonb not null default '{}',
  active boolean not null default true
);
create table churru_private.purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references churru_private.suppliers(id),
  purchased_on date not null,
  reference text,
  receipt_path text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index purchases_supplier_idx on churru_private.purchases(supplier_id);
create table churru_private.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references churru_private.purchases(id),
  product_id uuid not null references churru_private.products(id),
  quantity integer not null check (quantity > 0),
  unit_cost_cents integer not null check (unit_cost_cents >= 0)
);
create index purchase_items_purchase_idx on churru_private.purchase_items(purchase_id);
create index purchase_items_product_idx on churru_private.purchase_items(product_id);
create table churru_private.expenses (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('ingredients','oil','gas','maintenance','permits','insurance','infrastructure','other')),
  description text not null,
  amount_cents integer not null check (amount_cents > 0),
  spent_on date not null,
  receipt_path text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index expenses_date_idx on churru_private.expenses(spent_on);
create table churru_private.analytics_events (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('cart_created','checkout_started','unavailable','order_created','order_completed')),
  source text not null check (source in ('web','whatsapp','manual')),
  customer_id uuid references churru_private.customers(id),
  order_id uuid references churru_private.orders(id),
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index analytics_events_created_idx on churru_private.analytics_events(created_at, kind);
create table churru_private.message_templates (
  event_type text primary key,
  body text not null check (length(body) between 1 and 4000),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
create table churru_private.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  event_id bigint not null unique references churru_private.order_events(id),
  order_id uuid not null references churru_private.orders(id),
  customer_id uuid not null references churru_private.customers(id),
  status text not null default 'pending' check (status in ('pending','processing','sent','failed','skipped','uncertain')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  provider_message_id text unique,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index outbox_pending_idx on churru_private.notification_outbox(available_at) where status in ('pending','failed','processing');
create index outbox_order_idx on churru_private.notification_outbox(order_id);
create table churru_private.commands (
  actor text not null,
  key text not null check (length(key) between 8 and 200),
  operation text not null,
  request_hash bytea not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor, key)
);
create table churru_private.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id),
  actor_role text not null,
  operation text not null,
  entity_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on churru_private.audit_log(created_at);

-- Every table is protected even if someone accidentally exposes the schema.
-- The non-login, non-bypass executor is accessible ONLY through checked RPCs.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'churru_private' loop
    execute format('alter table churru_private.%I enable row level security', t.tablename);
    execute format('alter table churru_private.%I force row level security', t.tablename);
    execute format('create policy executor_only on churru_private.%I to churru_api_owner using (true) with check (true)', t.tablename);
  end loop;
end $$;
grant select, insert, update, delete on all tables in schema churru_private to churru_api_owner;
grant usage, select on all sequences in schema churru_private to churru_api_owner;
revoke update, delete on churru_private.audit_log, churru_private.inventory_movements,
  churru_private.order_events, churru_private.payment_receipts, churru_private.refunds,
  churru_private.production_runs, churru_private.analytics_events from churru_api_owner;
