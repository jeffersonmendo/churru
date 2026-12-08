# Churru database backend

## Scope and boundaries

This backend implements the data foundation and business operations described in
`churru.md`: **40 private tables and 60 API RPCs**, plus internal functions, RLS,
indexes, one-time production catalog initialization, Realtime invalidations, and scheduled reservation
expiration. Next.js and the WhatsApp integration must use RPCs, never table queries.

The admin UI and customer tracking are now implemented; see `admin-panel.md`.
The WhatsApp webhook, conversation engine, sender and local console are implemented
separately; see [`whatsapp-bot.md`](whatsapp-bot.md). Banking integration and hosted
deployment are not implemented. Product photos and logos use
the public `product-images` and `brand-images` Storage buckets (migrations
`20261128124000` and `20261128140000`), with
active owner/admin-only inserts, user-ID folders, a 5 MB limit and a raster-image
MIME allowlist. See `admin-panel.md` for save/retry and image-retention behavior.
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
Combos have exact-quantity selection groups with product-derived selling prices,
repeat rules, fixed groups, and mandatory consumables. A product cannot appear in
multiple groups or both a group and consumables of one combo: disjoint pools make
single-combo availability exact. Products can be shared across different combos.

Money is integer USD cents; each product owns its selling price and tax in basis
points with explicit inclusive/exclusive pricing. Combos have no base prices or
option price overrides. Internal tax reserves are separate report estimates on
positive period profit; they never affect customer charges. See [product pricing](product-pricing.md). Snapshots retain accepted combo/product names, selections, prices, tax,
costs, tracking policy, and payment instructions. Catalog changes do not rewrite them.

## RPC surface

### Public (`anon`, `authenticated`, `service_role`)

- `get_menu`: public brand, hours, active catalog, availability and effective state.
- `quote_cart`: server-priced cart and acceptance fingerprint; no internal costs.
- `create_cart`: temporary one-hour web handoff; **does not reserve stock**.
- `get_order_tracking`: bearer-scoped, expiry/revocation-checked public projection;
  no phone, payer name, bank instructions, internal notes, or costs.
- `submit_order_feedback`: bearer-scoped write of two immutable 1–5 scores for a
  completed order, available five minutes after delivery. It shares chat feedback,
  cancels unsent reminders and never grants direct table access.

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

`admin_get_kitchen`, `admin_set_eta`,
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
can precede readiness. Preparation and packing advance directly, without basket
assignment or batch completion. Historical batch records are retained but inactive.

The ETA is a configurable, approximate capacity model: queued/preparing churro units,
basket capacity, cooking, recovery and packing. It is not a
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
outcome through `admin_resolve_notification`, with an optional reason. The sender must render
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
npm run test:setup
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
limit (maximum 1000) if needed. The WhatsApp outbox dispatcher now runs inside
Next.js during `pnpm run dev/start`, with post-commit delivery kicks. Serverless
Vercel deployments use the authenticated scheduled route for unattended work;
see [Notification runtime](whatsapp-bot.md#notification-runtime).

### First owner

Create the owner's Auth user through a trusted Supabase administrative interface
(public signup is disabled). Then run `scripts/provision_admin.sql` against the
intended database with `-v user_id=<existing-auth-user-uuid>`. No credentials or
owner are seeded. Provisioning an owner is deliberately an operator-only action.

### Launch checklist / provisional decisions

The seed is intentionally empty. Migration `20261128130000` initializes a pristine
business database with the operator-confirmed catalog, payments and pickup details.
No Auth user, staff grant, purchase or inventory quantity is created. The business
starts closed and not launch-ready, with products and combo inactive. Existing
operational configuration is preserved instead of reset.

Before accepting real purchases, confirm food costs, ingredients/allergens, opening
stock, napkins per combo and the tax rate, then activate the required products/combo
and explicitly set `launch_ready`. Published hours are informational: the owner
controls open/paused/closed/sold-out manually, with stock/payment/capacity guards intact.

Provisional defaults: 10-minute reservation, 30-minute review escalation, tracking
24 hours from creation, FIFO by acceptance time, 2 baskets × 4 churros, 300-second
cooking, 60-second recovery, 60-second packing, 60-minute wait limit. These are
**configurable development assumptions, not confirmed operational decisions**.
Tracking from completion is also supported: an active order's link then has no
expiry until finalization, followed by its snapshotted 24-hour window.
Review deadlines and cancellation/no-show/refund policies must be approved before launch.

### One-time production business initialization

The former owner-dependent SQL snippet has been retired. There is no bootstrap
button, public initialization RPC, startup hook or repeating seed. Normal deployment
applies pending migrations:

```bash
supabase db push --dry-run
supabase db push
```

Review the linked project before pushing. No hosted project is modified by local tests.
Migration history records `20261128130000_initialize_business.sql` once per database;
subsequent migrations/upgrades do not rerun it. Local `supabase start` applies it to a
fresh database. `supabase db reset` **destroys and recreates** the local database, so
that new database receives the initial catalog again. Never reset a production database
as a deployment procedure, and do not use `--include-seed` to load production settings.

`20261128125000_shared_business_commands.sql` extracts category/product/combo and
business/payment/message-template mutations into private domain commands. The existing `api.admin_*`
RPCs retain their staff authorization, request idempotency, actor attribution and audit
wrappers, delegating validation/mutation to those commands. The trusted initial migration
uses the same commands before any owner exists. Application roles have neither schema
access nor execute permission for these private commands. `require_staff` is unchanged:
there is no fake administrator, supplied JWT or special authorization bypass.
Bootstrap audit events have `actor_role = 'migration'`, no Auth user, and the migration
version in their details. All bootstrap mutations and audits are one atomic DO block.

The catalog contains three churros, four drinks, three sauces (Guasacaca, pink sauce,
corn sauce), four packaging products and one inactive $15 combo. The combo requires two
churros, one drink and two sauces; Maltín Polar adds $3. Confirmed consumables are one
insulated foil sleeve, one kraft bag and two 2 oz cup/lid sets per combo. Napkin count
remains pending and is not invented. IDs are generated by the shared commands, not
fixed test identities. Deterministic identities remain confined to test fixtures.

The initial configuration also includes all 18 supported transactional message texts in Spanish,
enabled and editable through `api.admin_set_message_template`. Bootstrap uses its
shared private domain command, not a second validator or invented staff identity.
Every default message preserves `{order_number}` and `{tracking_url}`; messages that
show the order total also preserve `{total}`. The defaults do not send WhatsApp messages
by themselves: the external sender must still render placeholders, obey the messaging
window and preserve mandatory payment-safety instructions. No promotion or paid Meta
template is created. Owner edits to messages survive subsequent upgrades/replays.
Migration `20261129182000_spanish_message_defaults.sql` translates only unchanged
original English defaults, including on fresh installs after bootstrap. Customized
text, disabled flags and intentionally deleted templates are preserved.

`public_content` starts with a factual headline, menu description, pickup contact,
allergen-review notice and the agreed cancellation/refund policy. The production
hostname, public support number, Instagram and new images were not supplied; no fake
URLs or repurposed private payment contact is invented. The known application logo
asset remains available to the storefront. Editing public policy copy does not change
the financial rules enforced below; the storefront must consume the public RPC content.

The operator supplied pickup and Zelle recipient/phone details, accepts cash, and
requested 20% tax **included** in the displayed price. Real public RPC quotes retain
final totals of $15/$18. This is **not a verified statutory rate**; verify it before
launch. Prices quoted for napkins (1000/$21.99), kraft bags (100/$22.09), cup/lid sets
(500/$19.93), and foil sleeves (200/$21.14) are retained in descriptions. Rounded integer
unit-cost estimates are 2, 22, 4 and 11 cents, respectively. These are estimates, not
purchase records or confirmation of stock, shipping, checkout tax or discounts.

A catalog-wide advisory lock serializes bootstrap and UI mutations. Freshness is checked
under that lock. Any existing catalog, orders, stock movements, audit history, schedule,
payment setup or non-default business configuration causes the data migration to leave
that business untouched. A manual/concurrent replay is therefore harmless too. The
migration does not top up stock or overwrite later owner changes. Use normal admin
operations for later business changes; never edit a migration already applied remotely.

Migration `20261128131000` removes schedule-clock restrictions from **both** menu status
and order creation. The published weekly/date windows remain editable information,
not automatic opening/closing. Migration `20261128160000` adds the confirmed published
windows, 07:00–10:00 and 15:00–18:00, on Monday, Wednesday, Thursday, Friday, Saturday
and Sunday in `America/Los_Angeles` (12 entries, none on Tuesday). Extending the morning
to 12:00 remains a manual edit, not a default. This separate data migration supports
fresh installs and existing databases without rewriting applied history. It leaves
existing weekly hours, date exceptions and any prior operator schedule edit (even an
intentional empty schedule) untouched. An audit marker prevents manual/concurrent
replays from repopulating cleared hours. It does not open the business, activate
products or change inventory. Daily per-shift activation controls are not introduced.

`npm run test:setup` applies real migration files with the Supabase CLI to disposable
local databases and checks migration history, concurrent bootstrap, rollback, security,
shared RPC validation, operator edits, inventory preservation and $15/$18 public quotes.
The isolated browser runner also executes all rollback-only pgTAP suites before testing
the production app. Fixed-ID fixtures temporarily replace the initial catalog in one
atomic block; SQL suites roll that replacement back and never cascade away history.

### Cancellation and completed-refund policy

Migration `20261128150000` requires a cancellation cause in both ordinary cancellation
and cancellation during declared-payment review. `customer_request` snapshots a 50%
standard refund before preparation and 0% once `preparation_started_at` is set;
`business_issue` snapshots 100% regardless of kitchen stage. Abuse/other cases use
`manual_review` and a specific private reason, not an automatic retention rule. Cash
collection still requires the exact outstanding balance; partial/excess transfer tests
use actual Zelle declarations and verified receipts, not fabricated cash payments.

Terms are snapshotted in the existing immutable cancellation event details. No new
order state, fake payment, automatic bank transfer or mutable refund-policy shadow
column is introduced. Public tracking does not expose these details or private abuse
reasons. Order preparation, cancellation, receipt recording and refund recording lock
the same order row, so classification and cumulative limits remain concurrency-safe.

The percentage applies to **actual verified receipts toward the order**, not declarations
or the nominal order total. Half-cent results round to cents. Excess/duplicate received
funds above the order total remain fully refundable even after preparation. Already
recorded refunds reduce the allowance cumulatively; splitting requests or double-clicking
cannot increase it. `admin_get_order.refund_policy` returns the snapshotted cause/rate,
eligible amount, remaining allowance and manual-review status for the admin UI.

Cancellation only releases recoverable stock or records prepared waste. It does **not**
create a refund, mark money as returned, or call a payment provider. `admin_record_refund`
records an externally completed refund. Normal requests cannot exceed policy. An
explicit `p_policy_exception=true` requires the **owner** and a specific reason, and
is audited along with the policy at recording. Even an exception can never exceed
net received funds or refund required payment while the order remains active.
Historical cancellations lacking a policy snapshot require an owner decision rather
than retroactively applying a guessed rate. The migration does not rewrite history.

The order page displays the remaining standard allowance and prefills that amount when
positive. Cancellation/refund forms include suggested reasons and accept custom text;
manual-review causes and owner-approved exceptions require an explanation. The public
policy text is an operator-specified business rule, not a legal compliance certification.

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


### Stage workflow migration (20261129190000)

The active workflow is queued → preparing → packing → ready → delivered.
`admin_advance_order` is the only preparation progression command. Existing batch
records are historical only; authenticated staff can no longer execute the start or
complete batch commands, and historical assignments never block packing or alter
wait estimates. Basket capacity still informs estimated cooking cycles.

`admin_find_customer` performs an exact, staff-only phone lookup. Manual checkout
accepts optional `p_customer_name`, saved atomically with order creation. Its command
replay cannot overwrite later profile edits. `admin_save_customer` edits the name
and a blocked flag with auditing; shared checkout enforces blocking before new
orders or stock holds. Existing orders remain operable.

After migration 20261129223000, declarations no longer update a customer-level
reported-payer reference. The legacy column is retained but ignored for defaults.
New declarations use the configured customer name; sender edits stay on the
specific declaration. Verified receipts and `last_verified_payer` remain separate
and unchanged. A declaration remains unverified. Kitchen responses omit all payer,
phone, balance, and tracking data. Product images are current catalog
references; accepted names, quantities, and costs remain historical snapshots.
