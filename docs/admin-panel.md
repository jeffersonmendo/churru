# Churru Admin

## Start locally

```bash
supabase start
supabase migration up --local
npm install
npm run dev
```

Open `http://localhost:3000/admin`. Configure `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_APP_URL` in `.env.local`.
The admin panel **never uses the service secret**. Business reads and writes use
only the exposed `api` RPCs with the current staff member's verified Auth session.

### First owner

For a new local database, run this in an interactive terminal:

```bash
npm run admin:create-owner
```

The trusted local-only script prompts for email and a hidden 12+ character password,
creates a confirmed Auth user, and provisions the owner through the local database.
No password is seeded, printed, passed in command-line arguments, or committed.
It refuses non-local Supabase URLs. It does not modify an existing user's password.
For an existing Auth user, use `scripts/provision_admin.sql` instead.

Sign in at `/login`. Password recovery uses `/forgot-password`, the PKCE callback
at `/auth/callback`, and `/reset-password`. Local email is visible in Mailpit at
`http://127.0.0.1:54324`. On a hosted project, configure an actual mail provider and
allow the exact callback URL in Auth settings before enabling recovery.

**Auth configuration gotcha (Supabase CLI v2):** `[auth.email].enable_signup` is
actually the email-provider switch; setting it false also disables existing-user
email login. Keep it true while `[auth].enable_signup = false` blocks all public
registration. CLI v3 renames the provider switch to `enabled`. After changing local
Auth configuration, restart `supabase stop` / `supabase start` (no database reset).
Restart Next.js after dependency installations or environment changes as well.

## Modules

- Overview: real daily sales, received money, estimated profit, active orders,
  opening checklist, hourly order volume, and recent orders.
- Orders: server-side date/status/search filters, database batches, local sorting,
  CSV export, manual multi-combo order entry, exact quote approval, and full detail.
- Kitchen: role-scoped queue, basket assignments, capacity limits, batch completion,
  estimates, and validated stage transitions.
- Pickups: arrivals and vehicles, exact cash collection, and paid-order delivery.
- Payments: declarations, verified receipts, duplicate-transfer review, partial
  receipts, late/overpaid review, issues, and recording refunds already executed.
- Products/categories: names, descriptions, external image URLs, ingredients,
  allergens, costs, supplements, order, activation, and archival/unarchival.
- Combos: editable groups, fixed/customer selection, exact quantities, repeat rules,
  allowed products, per-option supplements, and mandatory consumables.
- Inventory: physical/available/reserved/committed stock, adjustments with reasons,
  held-order references, reservation extension, and recent movement history.
- Production: plans distinct from actual stock-adding production and its costs.
- Customers: phone/name search, recurrence references, spend, usual products,
  verified payer reference, no-shows, and recent order detail.
- Analytics: date-scoped actual sales, channels, hourly demand, product units and
  historical costs, observable funnel events, and service timing.
- Finances: delivered revenue excluding tax, actual received money, refunds,
  cost of sales, losses, expenses, estimated profit, and report CSV export.
- Purchasing: suppliers, inventory purchases, historical line costs, and receipt
  references. Inventory purchases are not entered again as operating expenses.
- Notifications: outbox status and safe reconciliation of uncertain delivery.
- Settings: operation, tax, hours/date exceptions, Zelle/cash, equipment, reservation
  and tracking policies, public content, and local transactional message text.
- Activity log: immutable sensitive-operation history.

## Security and state

The shell uses `admin_get_session`, backed by active `admin_members`, not user-editable
metadata. Each page independently checks its section permission. Every server action
rechecks the session and operation role, validates a strict input schema, calls a
whitelisted RPC, and refreshes private server-rendered data. SQL repeats the final
permission and business-rule checks. There is no generic caller-controlled RPC endpoint.

Owner/admin can use all modules. Kitchen staff see only the kitchen workspace;
pickup staff see only pickups and permitted cash/delivery actions. No staff role
registration or editing endpoint is public. Revoking membership stops existing
sessions from accessing staff operations.

Mutation forms keep one idempotency key for unchanged retries and issue a new key
only when values change. Destructive operations require confirmation. A possible
bank duplicate stays in the form and requires explicit acknowledgement with a new
request key; it is not silently accepted as a successful verification.

Manual Zelle orders can record the customer's reported transfer through
`admin_record_zelle_declaration`. This uses the same private declaration logic as
the bot and creates **no verified receipt**. Staff must separately check received
funds and record verification. Cash orders require explicit acceptance before
joining the kitchen and cash collection before delivery.

All amounts are exact integer cents at the server boundary; UI inputs use USD.
Tax percentage converts to basis points. Date-only reports use California days,
including daylight-saving boundaries. Date/time inputs are explicitly California
wall time and converted to UTC, never interpreted in the server's timezone.
Nonexistent spring-transition wall times are rejected.

## UI and data behavior

The existing official shadcn Base UI Vega preset, Hugeicons, and brand tokens are
preserved. The requested primitives are installed; forms use `FieldGroup`/`Field`
and native semantic forms, as recommended by current Base UI shadcn guidance.
Data Table is composed from the installed Table and the current TanStack Table 9
feature API; it is not a standalone registry component.

Long forms use a desktop Sheet and a mobile Drawer; short desktop forms use Dialog.
Titles, descriptions, and footer actions stay outside the scroll container. Only
the form body scrolls, including at short viewport heights. Overlay sections use
spacing rather than decorative separators; footers are not sticky overlays over
form controls.
Overlay bodies omit visible section headings and step labels. Field labels and
functional navigation remain visible; legends and step announcements stay available
to assistive technology.
Multi-step forms retain all values when moving Back/Next and only mutate on final
submission. Combo groups, opening windows, and purchase lines are edited one at a
time; allowed products are searchable and paginated (four per page on desktop,
two on mobile). Manual orders separate customer
details, combo configuration, and exact quote approval. Navigation collapses into
a mobile sheet. The account dropdown includes role-scoped settings, password change,
storefront access, and sign-out. Primitives use flat borders without decorative
shadows; keyboard-focus and validation indicators are preserved. Product supplements
open a focused substep instead of adding an input to every selected product.
Forms have labeled controls, validation feedback, progress states, and toast results.
Auth loading fallbacks are noninteractive skeletons, not replacement forms that
could discard typed credentials during hydration.
Tables clearly distinguish a server-loaded batch from client-side filtering and
pagination. CSV exports apply to the loaded/filtered batch or selected aggregate
report and escape spreadsheet formula injection. Currency exports use USD
amounts with explicit currency headers, not unlabeled internal cent values. Purchasing line totals are labeled
as loaded-line totals, not assumed to be complete purchase accounting.

Operational server-rendered data refreshes every 30 seconds while visible, and
immediately after mutations. It is not shared-cached. Authenticated request-time
reads live under Suspense boundaries for this project's Next.js Cache Components.
The proxy refreshes validated claims and sets private/no-store response headers.

## Customer tracking

The admin can copy/open/revoke the private `/track/<token>` link. The tracking page
calls only `get_order_tracking`, hides bank/personal/internal data, refreshes from
opaque Broadcast invalidations with polling fallback, and rejects expired/revoked
links. It disables indexing and referrer propagation. Treat bearer URLs as secrets
in any external proxy/access-log setup.

## Verification

```bash
npm run test:admin
npm run test:admin:e2e
supabase test db
supabase db lint --local --schema api,churru_private --level warning
npx tsc --noEmit
npm run build
```

The installed TypeScript 7 currently prevents `typescript-eslint` from starting;
ESLint cannot run until its TypeScript compatibility is resolved. Type checking,
unit tests, browser tests, and builds are separate checks.

The browser smoke test uses local Supabase only. It creates temporary staff accounts
and uniquely named catalog fixtures, exercises access/navigation/catalog/stock, takes
screenshots in `/tmp`, checks mobile overflow and restricted roles, and removes its
own fixtures in `finally`. Chrome's default macOS executable can be overridden with
`CHROME_PATH`. `ADMIN_TEST_URL` can override the local application URL.

## Integration boundaries

No WhatsApp webhook or message sender has been built or deployed. Outbox entries
will not send themselves. No banking API moves money. Product photos and receipts
use URL/reference fields; binary upload/storage buckets are not implemented here.
Public brand settings are persisted, but the existing marketing storefront still
needs to consume those RPC fields. No public signup, hosted deployment, staff
management UI, demand forecasting, or automated production recommendations are added.
The database is not reset by this panel work; new migrations are additive.
