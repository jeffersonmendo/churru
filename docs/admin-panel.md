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

- Service: owner/admin home with inline cash acceptance, bank verification,
  separate preparation/packing lanes, cash collection, and paid delivery.
  Manual order creation stays in this workspace. Specialized workspaces remain
  available, including the restricted kitchen and pickup roles.
- Overview: real daily sales, received money, estimated profit, active orders,
  opening checklist, hourly order volume, and recent orders.
- Orders: server-side date/status/search filters, database batches, local sorting,
  CSV export, manual multi-combo order entry, exact quote approval, and full detail.
- Kitchen: role-scoped board with independent lane scrolling, capacity guidance,
  estimates, and validated stage transitions.
- Pickups: arrivals and vehicles, exact cash collection, and paid-order delivery.
- Payments: declarations, verified receipts, duplicate-transfer review, partial
  receipts, late/overpaid review, issues, and recording refunds already executed.
- Products/categories: names, descriptions, external image URLs, ingredients,
  allergens, costs, selling prices, product taxes, order, activation, and archival/unarchival.
- Combos: editable groups, fixed/customer selection, exact quantities, repeat rules,
  allowed products and mandatory consumables. Totals are calculated from selected products.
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
including daylight-saving boundaries. Date/time inputs represent business-local
wall time in California and are converted to UTC, never interpreted in the server's timezone.
Nonexistent spring-transition wall times are rejected.

## UI and data behavior

The existing official shadcn Base UI Vega preset, Hugeicons, and brand tokens are
preserved. The requested primitives are installed; forms use `FieldGroup`/`Field`
and native semantic forms, as recommended by current Base UI shadcn guidance.
Data Table is composed from the installed Table and the current TanStack Table 9
feature API; it is not a standalone registry component.
Charts retain their own Card header, title, description, and content, including
empty states, on Overview, Analytics, and Finances. Non-table sections use `Panel`
cards, including payment settings, business configuration, and order details.
Sections containing Data Tables use `TablePanel`, a flat section without an outer
Card; the table keeps its own frame. Form layouts do not remove chart cards.

Long forms use a desktop Sheet and a mobile Drawer; short desktop forms use Dialog.
Titles, descriptions, and footer actions stay outside the scroll container. Only
the form body scrolls, including at short viewport heights. Footers are not sticky
overlays over form controls.
Operation forms use one flat, scrollable `FieldGroup`, without decorative section
titles or introductory section descriptions. Per-field labels, help and errors
remain.
Semantic legends are retained for actual radio/checkbox collections, not added
for arbitrary form sections. Fields are never split every four inputs. Unit costs,
quantities, and short identifiers share columns when the overlay is wide enough;
descriptions and switches span the row.
Every editable operation field has linked help text, with linked inline errors and
focus recovery after a failed submission. Nested errors retain the exact row/input
path, reveal its editor/tab, and do not steal focus while the user corrects it.
Validation runs before confirmation or mutation. Invalid input values use inline errors; missing collections/setup and operation/network failures use toasts.
Combo groups, opening windows, and purchase lines retain their repeatable-record
navigation; product options remain searchable and paginated. Manual orders combine
customer, payment, and combo editing in one view; only the server-priced quote and
customer approval use a separate review stage. Navigation collapses into
a mobile sheet. The account dropdown includes role-scoped settings, password change,
storefront access, and sign-out. Primitives use flat borders without decorative
shadows; keyboard-focus and validation indicators are preserved. Product prices and taxes are edited in the product catalog, not overridden in combo groups.
Forms have labeled controls, validation feedback, progress states, and toast results.
All image URL fields use the shared `image` form kind and file-upload control:
product photos and the logo in Settings → Web & brand. Existing image URLs still
preview correctly; normal links such as Instagram remain URL inputs. Logos use
contain sizing to avoid cropping. Products show thumbnails in the products table,
and brand settings show the saved logo rather than a raw image URL.
Files upload only when saving: JPG, PNG, WebP or GIF, up to 5 MB. Upload failures
preserve the form for retry without saving the operation. Successful uploads are
reused per field if the RPC needs retrying. Cancel uploads nothing; removal sends
an explicit null for the image field, including `public_content.logo_url`.
Apply migration `20261128124000_product_images.sql` to provision the public
`product-images` bucket and `20261128140000_brand_images.sql` for the public
`brand-images` bucket. Only active owners/admins may upload, using their
own user-ID folder; no service key or public write policy is used. Objects are
immutable. Removing/replacing an image updates its URL, not the old object;
unused uploads are retained for operator-managed cleanup, avoiding deletion of
images still referenced by another product or an uncertain save.
Migration `20261128141000_configuration_singleton.sql` targets the settings row by
its singleton key, allowing brand and other settings to save through PostgREST's
safe-update guard. The guard stays enabled, with authorization/audit/idempotency
unchanged. Browser tests exercise the real HTTP guard; SQL tests check the targeted
write and saved content without relaxing Supabase's restricted library-loading rules.
Auth loading fallbacks are noninteractive skeletons, not replacement forms that
could discard typed credentials during hydration.
Tables clearly distinguish a server-loaded batch from client-side filtering and
pagination. CSV exports apply to the loaded/filtered batch or selected aggregate
report and escape spreadsheet formula injection. Currency exports use USD
amounts with explicit currency headers, not unlabeled internal cent values. Purchasing line totals are labeled
as loaded-line totals, not assumed to be complete purchase accounting.

Administrative pages receive private Realtime Broadcast invalidations after
business transactions and re-read authorized server-rendered data automatically.
Events carry no business data or tracking tokens. The channel's receive policy
checks active staff membership; each subsequent RPC independently checks its
section and operation permissions. No private tables are exposed or replicated.
Refreshes are coalesced and deferred while a form is open or the tab is hidden;
pending changes flush when the form closes or the tab becomes visible. Rejoining
the channel and returning to a cached page both trigger catch-up reads. Polling
is recovery only: every 30 seconds when disconnected, with a two-minute live
safety backstop. No manual page reload is required. Data is not shared-cached. Authenticated request-time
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
npm run test:service:e2e
npm run test:realtime:e2e
supabase test db
supabase db lint --local --schema api,churru_private --level warning
npx tsc --noEmit
npm run build
```

The installed TypeScript 7 currently prevents `typescript-eslint` from starting;
ESLint cannot run until its TypeScript compatibility is resolved. Type checking,
unit tests, browser tests, and builds are separate checks.

The browser smoke test starts its **own disposable local Supabase project and production
Next.js app copy**, with random project identity and separate ports/build output. It never uses
the working `supabase_db_churru` database or the app on port 3000. Temporary staff and
`Browser product…` fixtures exist only in that isolated stack, so they cannot appear
and disappear in the operator's catalog. Tests exercise access/navigation/catalog/stock,
take screenshots in `/tmp`, and check mobile overflow and restricted roles.

The runner stops only its own random project and deletes its volumes/app copy in
`finally`, also on SIGINT/SIGTERM. If forcibly killed with SIGKILL, its isolated resources
can remain, but still cannot pollute the working database; remove the printed project
with `supabase stop --project-id <printed-churru-e2e-id> --no-backup`.
Docker and Supabase CLI are required. Chrome's default macOS executable can be
overridden with `CHROME_PATH`. App/database targets are owned by the runner, not
overridable with `ADMIN_TEST_URL`. Running `scripts/test-admin.mjs` directly is rejected
with the runnable continuation `npm run test:admin:e2e`.

Fresh databases receive the initial business catalog through migration `20261128130000`,
not a setup button or manual snippet. Later migrations preserve operator data. See the
backend initialization instructions. The isolated runner executes pgTAP SQL suites
before building/testing the production app.

## Integration boundaries

No WhatsApp webhook or message sender has been built or deployed. Outbox entries
will not send themselves. No banking API moves money. Product photos and logos use
the `product-images` and `brand-images` Storage buckets; receipts still use URL/reference fields without
binary upload support.
Public brand settings are persisted, but the existing marketing storefront still
needs to consume those RPC fields. No public signup, hosted deployment, staff
management UI, demand forecasting, or automated production recommendations are added.
The database is not reset by this panel work; new migrations are additive.

## Forms and navigation caching

Forms compose shadcn Base UI Field/FieldGroup, accessible labels and inline FieldError
for validation. Optional reasons accept a common suggestion, custom text, or nothing.
Operation/network errors use the shared Base UI toaster; contextual warnings remain inline.
Purchases and combos still need actual products/components: empty arrays get actionable messages.

Visited page segments stay in Next.js's browser-local Router Cache for 120 seconds
(`experimental.staleTimes`). No private RPC response enters a shared server cache.
Server Actions invalidate the admin layout after successful mutations. The shared
private invalidation listener keeps both operational and administrative pages
current without exposing their data to other roles. Refresh remains available manually.
Auth cookie changes invalidate the client Router Cache on sign-in/sign-out.

Input types follow the data model: integer quantities use `number`/step 1, USD
amounts use `number`/step 0.01 with dollar-denominated limits, and percentages
range from 0 to 100. Numeric editing rejects exponent notation and pasted text;
server validation remains authoritative. Inventory deltas can still be negative.
Phones use `tel`; SKU/reference codes stay text to preserve formatting and leading
zeros. Contextual placeholders are examples only, never saved defaults. Date and date/time fields use React Aria segmented editing and an accessible
calendar popover, including report filters. Optional dates can be cleared.
Calendar popovers stay within their owning form overlay for focus containment;
date-only values remain ISO dates without timezone conversion. Time-only fields
retain native editing. Repetitive timezone suffixes are omitted from labels.

Phone fields compose a country/calling-code combobox and a `tel` input in one
InputGroup. Country names and prefixes remain accessible; flags are decorative.
Calling codes come from libphonenumber-js metadata, and submitted values use the
full international number. Currency/percentage units and email, URL, and search
icons use InputGroup addons; segmented dates have an icon-only calendar trigger. Select options and selected labels share icons.

Ingredients and allergens use inline removable chips, not comma-separated
strings. Enter commits one tag without submitting the form. Empty arrays remain
valid, and the database receives string arrays unchanged. No example tags are
preloaded. Emblor 1.4.8 declares React 18 peers; this React 19 project reuses its
existing Base UI chip primitives instead of forcing an incompatible dependency.

Local field validation precedes workflow prerequisites and network requests. The
global toast viewport uses the feedback layer above the z-50 overlay layer;
browser tests verify hit-testing and closing toasts while dialogs, sheets and
drawers remain open, not just their DOM visibility.

## Initial content and cancellation policy

Fresh databases get the real catalog, all 18 editable transactional messages in Spanish, known
brand content and the published cancellation policy through the initial data migration.
They are not loaded again on application startup or ordinary upgrades. The bot sender
and public storefront must still consume that data; defaults do not implement those
integrations or send messages by themselves.

From an order, choose a cancellation cause: customer cancellation/no-show, business
problem, or abuse/other manual review. Customer cancellations allow 50% of paid funds
before preparation and no standard refund after preparation starts; business problems
allow a full refund. Abuse/other cases require a specific private reason and owner
refund review. The same classification applies when cancelling payment review.

The order page shows the remaining allowance and prefills it in **Record refund**.
That action records money already returned outside Churru, not an automatic transfer.
Only an owner may approve a policy exception, with an explicit checkbox and reason;
received-funds limits and active-order payment protections cannot be overridden.

## Nested collection editors and checkout availability

Manual orders keep customer/payment details and compact combo summaries in the parent
sheet. Adding or editing a combo opens a separate sheet (a nested drawer on mobile),
with all selection groups visible in one scrollable form. Only complete, valid combos
can be saved to the order. Cancelling a child editor leaves the parent draft unchanged.
The final quote and customer approval remain explicit before creating the order.

Selection groups (including a single default/fixed product), consumables, purchase
lines, opening windows and date exceptions use the same
card-and-child-editor pattern. Child records validate with the command schema before
being added. Product thumbnails have an accessible fallback when no image is saved.

Checkout availability comes from the authorized configuration and inventory RPCs,
using `stock.available`, not `on_hand`. Draft demand includes repeated products,
identical combo quantities, other combo lines, fixed products and consumables.
Out-of-stock, inactive, archived and unknown products cannot be added to an order.
Explicitly untracked products remain selectable without a fabricated inventory count.

Open checkout forms refresh availability on private staff invalidations, window focus
and every 15 seconds as a recovery path, without replacing unsaved form fields. A
failed inventory read blocks selection until a successful retry. The database still
performs the final atomic stock reservation; browser availability is not a reservation.
Catalog and purchase configuration intentionally allow out-of-stock products so staff
can keep their catalog and restock inventory.

Isolated browser tests bind to `localhost`, matching Next's normalized locale rewrite
origin. Binding to `127.0.0.1` causes those rewrites to re-enter proxy over HTTP and
loop with prefix-free locale routing.


### Stage-based service and kitchen boards

Service has five horizontal lanes: confirmation, queued, preparing, packing, and
ready. Kitchen uses the same board and sequential actions without confirmation or
bank/customer data. Each lane scrolls independently, with touch-sized primary
actions and a contextual three-dot menu. Packing and preparation have distinct
semantic colors; badges retain their text and icons for accessibility.

Preparation consumes inventory once. Basket count × churros per basket informs
estimated wait and the capacity advisory, not a manual assignment workflow.
Historical batch data is retained, but batch commands are retired and cannot gate
packing. Delivery still requires verified payment. No historical orders are repaired.

Order rows and cards share the next appropriate action: record a reported transfer,
verify a pending declaration, accept cash, prepare, pack, mark ready, collect cash,
or deliver. Order menus link to details and an authorized tracking redirect; bearer
tokens are never added to board/list payloads. Customer rows/profile allow editing
the name and blocking new checkout without cancelling existing orders or editing sales.

Manual checkout looks up an exact phone number and suggests its saved editable
customer name. Reported and bank-verified payer names are separate from customer
identity. New declarations start with the configured customer name. A different
sender can be entered for that transfer only; it never becomes another order's
default or changes the customer profile. Bank verification still uses the actual
declaration and bank receipt, not an assumed match with the customer identity.


Transfer declarations show the outstanding order balance as a read-only summary.
Use **Change amount** only for a different reported transfer (for example, a partial
payment). An already fully paid order in review offers **Resolve payment review**,
not another declaration for zero. No additional reason is required on the normal
declaration path; bank verification remains a separate protected action.
