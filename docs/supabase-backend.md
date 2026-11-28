# Churru database backend

## Scope and boundaries

This backend implements the data foundation and business operations described in
`churru.md`: **40 private tables and 60 API RPCs**, plus internal functions, RLS,
indexes, development catalog seed, Realtime invalidations, and scheduled reservation
expiration. Next.js and the WhatsApp integration must use RPCs, never table queries.

The admin UI and customer tracking are now implemented; see `admin-panel.md`.
This database layer does **not** implement the WhatsApp webhook HTTP handler/message sender,
banking integration, media uploads/buckets, or deployment to a hosted project.
Zelle verification is a human action, not an automatic bank integration. Advanced
forecasting and product-level profit attribution are not implemented; the underlying
order, component, cost, production and demand events are preserved for future analysis.

Auth and Realtime APIs remain separate from database RPCs. The bot's service secret
is backend-only. Administrative RPCs require the owner's actual Auth JWT, not a
service-role client impersonating an administrator.

## Security model

- PostgREST exposes **only `api`**, containing functions and no tables/views.
- All business tables are in `churru_private`. No `anon`, `authenticated`, or
  `service_role` table/sequence privileges or private-schema usage are granted.
- Every business table has enabled and forced RLS. Its sole policy permits the
  `churru_api_owner` executor. That role is `NOLOGIN`, `NOINHERIT`, `NOBYPASSRLS`,
  and no application role is a member. The migration role is a member so it can
  transfer function ownership on Supabase, where `postgres` is not a superuser.
- API functions run as that constrained executor with `search_path = ''`.
  Public, backend, and staff capabilities receive explicit `EXECUTE` grants.
  Staff checks use an active `admin_members` record, never editable user metadata.
- Identity helpers read the JWT claims already verified by PostgREST, mirroring
  `auth.uid()`/`auth.jwt()` without granting access to Supabase-managed schemas.
- The only privileged bridge is `broadcast_change`, owned by the migration role
  to access Supabase-managed Realtime. It accepts an order UUID, looks up a valid
  topic, and sends only `{ "refresh": true }`; it cannot expose arbitrary rows.
- Payment receipts, refunds, inventory movements, production runs, analytics events,
  order events and audit logs are append-only for the runtime executor.
- Bearer tokens require 43–128 base64url characters; generate them using at least
  32 cryptographically random bytes. Length validation does not prove entropy.
  Token hashes are used for lookup. The original tracking token is also stored
  **privately** so owner tools and notification workers can reuse the same link.
  It is not returned by public tracking/quotes or written to command/audit payloads.
- Anonymous cart creation and quote/tracking requests still need HTTP rate limits
  and payload-size limits at the application/edge boundary. RLS is not rate limiting.

## Data model

| Domain | Tables |
| --- | --- |
| Access and operation | `admin_members`, `business_settings`, `business_hours`, `schedule_exceptions`, `payment_methods` |
| Catalog | `categories`, `products`, `combos`, `combo_groups`, `combo_options`, `combo_consumables` |
| Stock | `stock`, `allocations`, `inventory_movements` |
| Customers and handoff | `customers`, `carts`, `bot_sessions`, `inbound_messages` |
| Orders | `orders`, `order_items`, `order_components`, `order_events`, `tracking_tokens` |
| Money and exceptions | `payment_declarations`, `payment_receipts`, `refunds`, `order_issues` |
| Kitchen and production | `kitchen_batches`, `kitchen_batch_items`, `production_plans`, `production_runs` |
| Purchasing and expenses | `suppliers`, `purchases`, `purchase_items`, `expenses` |
| Messaging and observability | `message_templates`, `notification_outbox`, `analytics_events`, `commands`, `audit_log` |

Relationships use foreign keys. History is retained rather than cascade-deleted.
Combos have exact-quantity selection groups, optional per-option supplements,
repeat rules, fixed groups, and mandatory consumables. A product cannot appear in
multiple groups or both a group and consumables of one combo: disjoint pools make
single-combo availability exact. Products can be shared across different combos.

Money is integer USD cents; tax is basis points with explicit inclusive/exclusive
pricing. Snapshots retain accepted combo/product names, selections, prices, tax,
costs, tracking policy, and payment instructions. Catalog changes do not rewrite them.

## RPC surface

### Public (`anon`, `authenticated`, `service_role`)

- `get_menu`: public brand, hours, active catalog, availability and effective state.
- `quote_cart`: server-priced cart and acceptance fingerprint; no internal costs.
- `create_cart`: temporary one-hour web handoff; **does not reserve stock**.
- `get_order_tracking`: bearer-scoped, expiry/revocation-checked public projection;
  no phone, payer name, bank instructions, internal notes, or costs.

### Bot and workers (`service_role` only)

- `bot_receive_message`, `bot_save_session`, `bot_customer_context`,
  `bot_set_customer_name`, `bot_claim_cart`.
- `bot_create_order`, `bot_confirm_cash`, `bot_change_payment_method`,
  `bot_declare_zelle`, `bot_correct_payer`, `bot_arrive`.
- `bot_record_funnel_event`: record `checkout_started`/`unavailable` separately
  after a failed transaction, since failure rolls back its own writes.
- `worker_expire_reservations`, `worker_claim_notifications`,
  `worker_finish_notification`.

### Owner/admin (`authenticated` plus active staff record)

- Configuration: `admin_configure_business`, `admin_set_hours`,
  `admin_configure_payment`, `admin_get_configuration`, `admin_set_message_template`.
- Catalog: `admin_save_category`, `admin_save_product`, `admin_save_combo`.
- Stock and production: `admin_adjust_inventory`, `admin_get_inventory`,
  `admin_plan_production`, `admin_record_production`.
- Money and issues: `admin_record_payment`, `admin_resolve_payment_review`,
  `admin_record_refund`, `admin_report_issue`, `admin_resolve_issue`.
- Order control: `admin_create_manual_order`, `admin_accept_manual_cash`,
  `admin_cancel_order`, `admin_extend_reservation`, `admin_revoke_tracking`.
- Queries: `admin_list_orders`, `admin_get_order`, `admin_list_customers`,
  `admin_get_customer`, `admin_get_reports`, `admin_get_dashboard`, `admin_list_records`.
- Purchasing: `admin_save_supplier`, `admin_record_purchase`, `admin_record_expense`.
- Messaging review: `admin_resolve_notification`.

### Restricted staff operational access

`admin_get_kitchen`, `admin_set_eta`, `admin_start_batch`, `admin_complete_batch`,
and preparation/packing/ready transitions in `admin_advance_order` allow kitchen
staff as well as owner/admin. `admin_get_pickups`, cash collection through
`admin_record_payment`, and the delivered transition allow pickup staff as well as
owner/admin. Neither restricted role can read finances, bank settings, full order
history, or customer profiles. No public staff-registration RPC exists.

## Cart contract and pricing acceptance

```json
[
  {
    "combo_id": "<uuid>",
    "quantity": 1,
    "selections": [
      { "group_id": "<churros-group-uuid>", "product_id": "<cheese-uuid>", "quantity": 2 },
      { "group_id": "<drinks-group-uuid>", "product_id": "<drink-uuid>", "quantity": 1 },
      { "group_id": "<sauces-group-uuid>", "product_id": "<sauce-uuid>", "quantity": 2 }
    ]
  }
]
```

Send customer-selectable groups only. Fixed groups and consumables are expanded
by the server. Use a single selection line with `quantity: 2` for a repeated flavor;
duplicate product lines in the same group are rejected. Purchases are limited to
50 combos. A group can contain up to 100 units.

1. Web exports a cart using `create_cart` and a random bearer token.
2. A verified WhatsApp webhook calls `bot_receive_message` using the provider's
   original timestamp. Replays do not extend the messaging window. `duplicate`
   and `processed` distinguish replay from an interrupted, still-pending handler.
3. `bot_claim_cart` returns the original selections and a current quote. If a
   product was removed, it returns `needs_revision: true` rather than losing the bag.
4. Present the final quote and obtain customer approval.
5. Pass the exact fingerprint to `bot_create_order`. A changed customer-visible
   catalog, price or tax requires a fresh quote/approval. Private cost changes do
   not change this fingerprint. Stock is checked separately
   under row locks; a quote is not a stock reservation.
6. Cash requires `bot_confirm_cash`; Zelle requires a declaration and staff bank
   verification. Manual cash orders use the equivalent staff acceptance RPC.

Repeated purchases use historical selections returned by `bot_customer_context`,
then obtain a fresh quote. Never reuse a previous price or assume removed group IDs
remain valid. Do not forward arbitrary user-supplied RPC names or SQL to the bot.

## Stock and lifecycle invariants

`available = on_hand - reserved - committed`, enforced with nonnegative checks.
Checkout locks component rows in UUID order and reserves every tracked component
or none. Multiple lines/combos are aggregated before checking stock.

- Browsing/cart: no reservation.
- Checkout: reserved; unchanged physical `on_hand`.
- Verified exact Zelle/customer-accepted cash: reserved → committed.
- Start preparation: committed → consumed, reducing physical stock once.
- Delivery: no second stock decrement; requires verified funds covering the order.
- Cancel before preparation: release recoverable units.
- Cancel/no-show after preparation: no stock restoration; record waste. The current
  conservative rule treats **all prepared-order components** as unrecoverable.
- Unpaid expiration: release units atomically.
- Declared payment: never auto-release; overdue review creates a visible issue.
  The owner must accept or cancel it after resolving the money. A review deadline
  is an escalation deadline, not permission to abandon a transfer.
- Late declaration: flag for review without silently reclaiming stock. Accepting
  it later must re-acquire every component, otherwise arrange a refund/substitution.

Order status, kitchen status, payment status, and arrival timestamps are independent.
Kitchen transitions are queued → preparing → packing → ready → delivered. Arrival
can precede readiness. Batch allocation enforces basket capacity, no double-assigned
churros, recovery time and completion before packing. Manual kitchen transitions
remain available when not operating in batch mode.

The ETA is a configurable, approximate capacity model: queued churro units, basket
capacity, active-batch remaining time, cooking, recovery and packing. It is not a
measured safety/cooking guarantee. Delays of at least five minutes generate an update.

## Payment rules

The customer declaration is not a receipt. Staff record actual received amounts,
verified payer and California bank date. Partial receipts retain the reservation
and expose the remaining balance. Overpayment needs administrative resolution.
Duplicate detection spans all customers and compares **bank date + normalized name
+ amount**, with no required transfer time. A warning can be acknowledged with a
new idempotency key; it is deliberately not a unique constraint or automatic rejection.

Verified receipts/refunds cannot be edited through runtime APIs. Refunds cannot
exceed actual received money; cancel an active order before refunding required funds.
The database records a refund already executed outside the app; it does not move money.
Disabling a method does not invalidate existing orders or their instruction snapshots.

Production plans never add stock. Production runs, purchases, and inventory
adjustments are separate idempotent actions. Restocks with explicit costs update a
weighted-average current cost. Existing order costs remain snapshots.
Reports separate delivered revenue (excluding tax), actual cash receipts, refunds,
cost of sold orders, prepared-order losses, non-order waste and operating expenses.
Inventory purchases are **not** also subtracted as operating expenses. Do not enter
an inventory purchase a second time as an expense, or include the same operating
cost both in product costs and expenses. Product margin allocation, tax remittance,
accounting exports, and forecasting require later reporting/integration work.

## Idempotency and external delivery

Mutating business RPCs use an 8–200 character idempotency key, scoped to the actor.
The request is hashed and advisory-locked. Identical retries return the original
result; a changed operation/payload with the same key fails. Derive bot keys from
provider message ID + action, and keep them stable across network retries. A rejected
transaction writes no command result and may be retried after fixing its cause.

Order events and the unique outbox event key commit in the same transaction.
WhatsApp failures do not roll back orders. A worker claims a two-minute lease,
checks the returned `messaging_deadline` again **immediately before sending**, and
acknowledges with the lease token. No paid Meta templates or promotional sends are used.
Local `message_templates` are editable transactional text, not Meta paid templates.
Mandatory payment safety text comes from order instructions, not editable templates.

Exactly-once external HTTP delivery is not guaranteed by a database. A lost lease
or ambiguous send outcome becomes `uncertain`, not an automatic resend. Only mark a
failure `p_retry_safe: true` after knowing the provider did not accept it. Automatic
safe retries back off and stop at five attempts. The owner can reconcile an uncertain
outcome through `admin_resolve_notification`, with a reason. The sender must render
placeholders, always include the same tracking URL, and must not blindly retry network
timeouts. No sender HTTP service has been deployed by these migrations.

## Realtime without table subscriptions

`get_order_tracking` returns `realtime_topic`. Subscribe to that **public Broadcast**
channel and the `changed` event, then refetch the tracking RPC with the original token.
The opaque topic contains a token hash; events carry only `refresh: true`, never
order fields. Knowing the topic does not grant access to the tracking RPC. Treat
broadcasts as untrusted refresh hints; a public client can spoof a refresh event.
Expired/revoked links receive no further database invalidations. RPC polling is a
fallback for missed events or Realtime failure. Administrative screens can poll
their role-scoped RPCs; no business tables are in a Realtime publication.

## Local setup and verification

```bash
supabase start
# DESTRUCTIVE: only after explicitly accepting loss of this project's local data.
supabase db reset --local
supabase test db
supabase db lint --local --schema api,churru_private --level warning
python3 scripts/test_backend_concurrency.py
python3 scripts/test_backend_api.py
supabase gen types typescript --local --schema api > lib/database.types.ts
```

The concurrency script creates/removes a randomly named **local disposable**
database inside `supabase_db_churru`; it does not reset the working database. It
omits pg_cron in that disposable database because pg_cron runs only in its configured
`postgres` database. SQL tests check the real reservation-expiration job there.

After changing `[api].schemas` on an already running stack, run `supabase stop`
and `supabase start`; `db reset` alone recreates the database but keeps the old
PostgREST container environment. The HTTP smoke test verifies this boundary.

`churru-expire-reservations` runs every minute via pg_cron, without storing HTTP
credentials in SQL. Monitor `cron.job_run_details` for failures. A large backlog is
processed in batches of 100; call the worker RPC again or increase the bounded
limit (maximum 1000) if needed. Schedule/run the WhatsApp outbox worker externally.

### First owner

Create the owner's Auth user through a trusted Supabase administrative interface
(public signup is disabled). Then run `scripts/provision_admin.sql` against the
intended database with `-v user_id=<existing-auth-user-uuid>`. No credentials or
owner are seeded. Provisioning an owner is deliberately an operator-only action.

### Launch checklist / provisional decisions

The seed is closed, has zero stock and unknown tax, disables both payment methods,
and leaves the $15 combo **inactive** because sauce flavors/selection are undecided.
It seeds known products and the $3 Maltín supplement without inventing sauce flavors,
allergens, business costs, location, schedules, bank details or packaging quantities.

Before accepting real purchases, the owner must configure the actual sauce groups,
consumables, ingredients/allergens, costs, stock, tax/pricing, pickup details, hours,
and payment methods, then activate the combo and explicitly set `launch_ready`.
A zero tax rate must be an explicit confirmed configuration, not the unconfigured default.

Provisional defaults: 10-minute reservation, 30-minute review escalation, tracking
24 hours from creation, FIFO by acceptance time, 2 baskets × 4 churros, 300-second
cooking, 60-second recovery, 60-second packing, 60-minute wait limit. These are
**configurable development assumptions, not confirmed operational decisions**.
Tracking from completion is also supported: an active order's link then has no
expiry until finalization, followed by its snapshotted 24-hour window.
Review deadlines and cancellation/no-show/refund policies must be approved before launch.

### Hosted deployment

No hosted database was modified. Review migrations before applying to a new or
reconciled project. **Never reset or push these initial migrations onto a hosted
project with a divergent history.** Confirm a compatible PostgreSQL version, pg_cron,
Auth settings and JWT roles, expose only `api` in hosted Data API settings, provision
the owner, and rerun security tests. `supabase/config.toml` configures the local stack;
it does not automatically update the hosted project's exposed-schema setting.

Generated types in `lib/database.types.ts` describe only the public RPC surface.
A Supabase client can select `api` as its database schema or use
`client.schema('api').rpc('get_menu')`. Never put the service secret in browser code.
