# WhatsApp ordering bot

The deterministic bot uses the same RPC-only backend as the admin panel. It does
not invent prices, verify Zelle transfers, bypass stock guards, or require an LLM.
Customer-facing conversation is Spanish, matching the existing transactional
message defaults; identifiers, operator tooling and documentation are English.

## Test locally without sending messages

Start the existing local Supabase stack and apply pending local migrations:

```bash
supabase migration up --local
npm run bot:chat
```

The console refuses hosted databases. It sends **no WhatsApp messages**, but writes
real local customer sessions, orders and stock reservations through the normal
RPCs. Use a dedicated test phone, optionally supplied as an argument:

```bash
npm run bot:chat -- +15550000999
```

Enter a choice number or `INICIO`, `MENU`, `INFO`, `PEDIDO`, `PEDIDOS`, `RETOMAR`,
`REPETIR`, `CONTINUAR`, or `/exit`. Console sessions persist between runs.
`CONTINUAR` repeats the current prompt; `INICIO` returns to the main menu without
cancelling already created orders or releasing reservations.

The bot never opens the business or manufactures stock. Open/configure it through
the admin panel to test checkout: active combo/products, valid tax configuration,
launch readiness, available inventory, enabled payment methods and available kitchen
capacity are still required. A closed business can still answer menu/information
queries and handle existing orders. Opening hours are informational.

## Connect actual WhatsApp

Configure the existing `.env.example` variables in server-side environment storage:

- `NEXT_PUBLIC_APP_URL`: customer-accessible HTTPS application origin for tracking buttons and poster images.
  For local development, set this to the HTTPS Tailscale Funnel origin, not localhost.
- `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY`: backend RPC access.
- `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`: Cloud API sender credentials.
- `WHATSAPP_APP_SECRET`: raw-body HMAC verification; this is NOT the access token.
- `WHATSAPP_VERIFY_TOKEN`: operator-chosen token for Meta's GET challenge.
- `WHATSAPP_API_VERSION`: explicit supported Graph API version, including `v`.
- `WHATSAPP_BUSINESS_ACCOUNT_ID`: available for account administration; not needed
  by the message sender.

Expose the app over HTTPS (a development tunnel can point to the Next.js server).
In the Meta app's WhatsApp webhook configuration, set the callback to
`https://<your-host>/api/whatsapp/webhook`, enter the same verification token and
subscribe to `messages`. Ensure the intended WhatsApp Business Account is subscribed
to the app and the test recipient is eligible in the Meta test-number setup.
Restart the development server after changing environment variables.

The handler verifies the unmodified request bytes with `X-Hub-Signature-256`,
checks the configured phone-number ID and ignores outbound status callbacks. It
accepts text and native button/list replies, with a 1 MiB streamed request limit.
No unsigned simulator HTTP endpoint is exposed. Configure additional edge rate
limits before public launch.

## Notification runtime

With sender credentials configured, Next.js owns notification delivery. Start
only the application:

```bash
pnpm run dev
# Or, for a persistent production Node.js server:
pnpm run build
pnpm run start
```

Successful admin mutations and signed inbound webhooks schedule a bounded
post-response drain with Next.js `after()`. A delivery failure never changes a
successfully committed order operation into an error. Node server startup also
starts a three-second poll of the existing durable outbox, so due surveys,
safe retries and pending messages from before a restart need no browser activity
or second terminal. A process-wide singleton coalesces startup/HMR/request drains;
database leases still arbitrate between processes and instances.

This sends **real messages**. Do not run the app against console/fixture data
expecting a dry run. `WHATSAPP_NOTIFICATIONS_ENABLED=false` disables outbox
delivery for tests or console-only work; signed webhook replies are separate.
Missing sender credentials leave delivery disabled. Production builds and Vercel
preview environments never start the notification dispatcher. Restart Next.js
after changing sender environment variables. The old `pnpm run bot:worker` and
`pnpm run bot:worker -- --once` commands remain optional operator diagnostics,
not a launch requirement.

### Vercel serverless deployment

Vercel does not run `next start` as a permanent Node.js server. There is no
in-memory polling loop in that environment. Post-commit actions still trigger
immediate delivery, but surveys and unattended retries require a scheduler
calling `GET /api/whatsapp/notifications`. The route uses the same dispatcher,
requires `Authorization: Bearer <CRON_SECRET>` (at least 32 random characters),
returns `no-store`, and never accepts browser Supabase credentials as authority.
It fails closed if the secret or sender is missing. Keep the secret server-side.

For Vercel **Pro**, add this to `vercel.json` and configure `CRON_SECRET` in the
production environment; Vercel supplies the authorization header automatically:

```json
{
  "crons": [{ "path": "/api/whatsapp/notifications", "schedule": "* * * * *" }]
}
```

The scheduler can add polling delay to an event's stored due time; delivery is
not guaranteed at an exact second. Legacy Vercel Cron Jobs on Hobby run only
daily, and the newer Schedules offering has a 15-minute minimum on Hobby. Neither
is suitable for prompt pickup notifications and reliably near-due surveys. Do
not claim unattended serverless delivery until a suitable scheduler is active.
The Pro cron config is intentionally not enabled in this Hobby project: doing so
would make Hobby deployments fail. A persistent `pnpm run dev/start` server does
not need `CRON_SECRET` or an external scheduler.

References: [Next.js after](https://nextjs.org/docs/app/api-reference/functions/after),
[Vercel Cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing),
[Vercel Schedules](https://vercel.com/docs/schedules).

Runtime verification: `pnpm run test:bot:runtime` copies the application without
`.env` files and runs real Next dev/build/start against fake RPC and Graph
endpoints. It never starts the developer app or sends real WhatsApp messages.

## Supported flow

- Current business status, menu, prices, published hours, pickup and payments.
- Combo selection using configured groups, quantities, repeat rules and product selling prices.
- Add, remove and replace combos; current RPC quote before checkout.
- Web-cart import using `CHURRU:<bearer-token>`; repricing requires fresh approval.
  The current storefront builder is still a placeholder and does not export this
  handoff yet. The import contract is implemented and integration-tested separately.
- Cash confirmation, Zelle declaration, last **verified** payer reuse, payer
  correction and pre-declaration payment-method changes.
- Multiple active orders, private tracking buttons in post-acceptance notifications,
  repetition of the last delivered order (no order-history browser), arrival with
  vehicle description and order-scoped correction requests.
- Transactional order notifications, native “Ya llegué” action and template rendering.

Unstaffed human handoff has been removed: the bot never promises a staffed inbox
or pauses indefinitely. Old help sessions are released without discarding bags.
Bank verification remains a staff action. Standard order-issue reports generate
specific instructions without requiring staff-written public prose; only `other`
requires a custom message. Internal notes remain optional and private.

Partial/excess reports record the cumulative amount checked in the bank today
against the pending declared payer, through the existing payment receipt ledger.
For a different bank date or payer, staff must use **Record payment** first.
Duplicate matches require normal payment review. A supplemental customer payment
is only a new declaration of the actual remaining balance, never verification.
Missing payments and possible duplicates never instruct another transfer.

## Concise text input

The welcome explains that buttons advance the flow and text replies should
contain only the requested value. Payer, vehicle, quantity and correction prompts
give a short example, including validation retries and resumed saved prompts.
Vehicle corrections ask only for the incorrect field. The admin preview, pending
database issue messages and repeated bot prompts use the same answer format.

Verified payer reuse is unchanged: when the last payment method was Zelle and a
verified payer exists, the customer gets **Sí, misma cuenta** / **Otra cuenta**.
Only a new/different payer requires typing a name; neither button verifies funds.

## Inactive personal-combo draft

`churru_personal_combo_draft` was created in Meta as **DRAFT**, with zero validation
errors. It previews exactly two churros, one drink and two sauces, followed by a
review screen. It is not published, sent or imported by the bot. It cannot place
an order, reserve inventory or charge a customer. All vehicle Flows also remain
disabled; normal ordering continues through chat buttons and text.

The snapshot is `drafts/whatsapp/personal-combo-flow.json`. Its generator uses the
real Combo Personal catalog and preserves sold-out choices as disabled, with no
invented availability or live-price promises. The setup script supports only
`--export` and `--create-draft`:

```sh
node --import tsx scripts/whatsapp-personal-combo-flow.mts --create-draft
```

Running it again updates only the same named draft; non-draft assets are refused.
No production webhook, message sender, payment workflow or configuration points
to this Flow.

## Vehicle forms

Current rollout: keep Flows disabled and collect all requested vehicle data by
text. Retain the validated Meta draft for future use; do not publish or activate
it without a new explicit request. `WHATSAPP_VEHICLE_FLOW_ID` stays empty.
Saved form prompts automatically revert to text when forms are disabled.

Only vehicle collection uses a native WhatsApp Flow. Payer names, payment-search
details and quantity inputs remain text-based. The form has color and brand
dropdowns (including conditional "other" fields) plus a short model field.
Arrival requests all three; vehicle correction reports request only the fields
that need correcting. Sending a correction never registers arrival.

The static definition and server-side allowlists live in `bot/vehicle-flow.ts`.
No data-exchange endpoint, encryption keys, database migration or new public
route is required. Completion arrives as `interactive.nfm_reply.response_json`
through the existing signature-verified webhook. A random token in the saved
prompt scopes submissions to the current customer, order and requested action.
Stale tokens, unrelated orders, incomplete/unknown values and duplicate provider
messages cannot update a vehicle. Structured input is retained in durable turn
recovery. Existing saved text prompts remain usable during rollout.

Publish to the **explicitly configured** `WHATSAPP_BUSINESS_ACCOUNT_ID`:

```sh
npm run bot:vehicle-flow -- --check
npm run bot:vehicle-flow -- --publish
```

The script reuses the content-addressed Flow name instead of creating duplicate
assets. It publishes only a valid draft and prints `WHATSAPP_VEHICLE_FLOW_ID`
only after verifying `PUBLISHED`. Set that server-only variable and restart the
app to activate forms. Leave it empty for text collection until publication is
available. `node --import tsx scripts/whatsapp-vehicle-flow.mts --json` exports
the exact definition without contacting Meta.

At implementation verification, Meta accepted the definition with zero
validation errors but refused publication with `139000 / 4233020` (Blocked by
Integrity). The valid draft was retained and activation was **not** enabled.
This is an account eligibility restriction, not a form validation failure.
The account's publish panel offers business verification OR sufficient
high-quality messaging activity; its conversation counter is not a published
eligibility threshold. Follow the account's pending requirements and contact
Meta Support if it remains blocked. Never work around it by sending a draft to
customers. See [Meta's Flow error reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/flows/reference/error-codes).

The local console supports `/vehicle {"color":"white","brand":"toyota","model":"Corolla"}`
when forms are enabled; it attaches the current test prompt token automatically
and never sends WhatsApp messages.

## Delivery and recovery

Provider IDs become hashed, bounded command keys. A CAS session lease serializes
customer turns before side effects, retaining the original input and random tracking
token for stable replay after interruption. A busy turn returns HTTP 503; the
provider should retry after the two-minute lease. The next inbound message can also
recover the previous interrupted turn first. Original provider timestamps control
the messaging window; duplicate/older deliveries cannot extend it or overwrite a
newer turn.

Conversation state and the processed receipt are committed **before** replying.
This deliberately prefers missing replies over blind duplicate sends after a timeout.
There is no exactly-once HTTP guarantee or durable reply-delivery queue. A customer
can send `CONTINUAR` or `PEDIDOS` after a lost reply; send failures log no private message
content. An interrupted turn does not recover until another inbound/retry arrives.

Order notifications use the durable database outbox, one two-minute lease at a time.
The worker renders actual order totals, uses the same private tracking token and checks the
24-hour deadline immediately before each HTTP send. Explicit provider rejection is
retry-safe only if no earlier chunk was accepted. Timeouts, unknown outcomes, expired
windows and acknowledgement failures require reconciliation rather than automatic
resends. Admin notification resolution handles those cases. No promotions or paid
Meta message templates are used.

## Verification

```bash
npm run test:bot
npm run test:bot:integration
```

Unit tests cover checkout, replay, concurrency, interrupted recovery, HMAC validation,
provider scoping, window guards, payload limits and notification rendering.
Integration tests create/drop a randomly named database in `supabase_db_churru`, apply
real domain migrations and exercise real RPCs with a fake sender. They never reset
the working database or contact WhatsApp. Managed Storage/Realtime/pg_cron are outside
this domain-only suite; existing full-stack tests cover those integrations.

Protocol references: [Meta webhook verification and signatures](https://developers.secure.facebook.com/docs/graph-api/webhooks/getting-started),
[Meta interactive message shapes](https://developers.facebook.com/docs/whatsapp/guides/interactive-messages).

## Spanish customer experience

The bootstrap inserts Spanish product/category/group names, public content, payment
instructions and the 18 formatted transactional defaults directly. There is no
runtime English-text translation table or old-conversation compatibility layer.
`bot/message-defaults.json` is the worker fallback; tests enforce parity with the
bootstrap messages. The data migration updates the existing test database without
resetting it, inventing stock, opening the business or changing bank recipients.

First-time customers see three native buttons: **Hacer pedido**, **Ver menú** and
**Más opciones**. Returning customers get **Ver pedido activo** when an order is
in progress, or **Repetir último** for the last delivered order. Information lives
under **Más opciones** and remains available through `INFO`, not repeated on the
purchase/payment path. An unfinished bag/draft is
resumable and replacement requires approval. Closed, paused, sold-out and reserved
availability have distinct messages. There are no human-help/contact-team buttons.
Information combines matching daily schedules, lists split shifts together and
omits contact text that merely repeats the pickup address. It has no pickup poster.

Customers can change a combo's selections/quantity, remove it or add another.
Combo descriptions include their configured contents and starting prices. Every
selection prompt shows option prices in the message body using the backend's
adjusted selling totals, never in the button/list-row labels. Lists do not repeat
each short option's title as its description. Receipts show combo quantity/total
and product names/quantities without duplicate numbering, per-unit equations or
upgrade comparisons. Zelle is recommended first when enabled, without changing
bank-verification requirements; its payment instructions do not repeat the receipt.
A single active order opens directly; multiple active orders use a selector.
Completed/cancelled orders cannot be browsed, including through saved selectors.
The most recent expired Zelle reservation remains recoverable through `PEDIDOS`
to report an already-sent transfer, never to request another payment.

Payment instructions and chat replies never contain tracking links. Notifications
use a native **Ver mi pedido** URL button only after actual kitchen acceptance;
reservation, payment-declaration and method-change notices never expose tracking.
The URL uses `NEXT_PUBLIC_APP_URL` and `?lang=es`, which opens tracking in Spanish
even with an English browser/cookie, without changing admin language preferences.
**Ya llegué** is offered only while ready for pickup and before arrival is recorded.
When combined with tracking it is a separate short reply-button message, since
Meta's URL CTA and reply buttons have different payload types.

The durable event log is retained. Events already answered in the bot are marked
skipped in the outbox in the same database transaction. A verified Zelle payment
that accepts an order uses the single canonical acceptance notification; old
kitchen-stage notifications are skipped when superseded by the current state.

Existing poster PNGs are sent at the relevant stages (see below); no images or QR
codes are generated. No fake clipboard button is sent: the Zelle identifier remains selectable text. Meta-approved
out-of-window templates are not activated; the existing 24-hour window guard stays
in place until the account has the required approved Spanish templates.

### Existing poster images

`bot/posters.ts` maps the existing `public/poster-*.png` assets to conversation stages:

| Stage                         | Poster                        |
| ----------------------------- | ----------------------------- |
| Welcome                       | `poster-how-to-order.png`     |
| Menu                          | `poster-menu.png`             |
| Combo picker                  | `poster-personal-combo.png`   |
| First churro selection        | `poster-churro-selection.png` |
| First drink selection         | `poster-drink-selection.png`  |
| First sauce selection         | `poster-sauce-selection.png`  |
| Payment method choice         | `poster-payment-methods.png`  |
| Ready-for-pickup notification | `poster-order-pickup.png`     |
| Delivered notification        | `poster-thank-you.png`        |

Selection posters appear only at the first slot of each group, not again for its
second churro or sauce. Unknown/mixed categories have no poster. The payment poster
advertises both Zelle and cash, so it is attached only while both are enabled.
The ready poster is omitted after arrival is registered. `CONTINUAR` repeats the
current prompt including its poster; provider duplicate suppression is unchanged.

`poster-personal-combo.png` advertises the **$15** standard combo and explicitly
shows **Malta +$3** as an optional drink upgrade, not an additional included drink.
Keep this artwork in sync when changing catalog prices. It is not used to calculate
or apply a surcharge; backend product prices remain authoritative. Posters are illustrative;
current availability, required selections, prices and payment instructions still
come from backend RPCs and remain fully visible in the accompanying text/options.

The Cloud sender resolves allowlisted image paths against `NEXT_PUBLIC_APP_URL`.
Reply-button and URL CTA messages include the poster as an image header, alongside
the text and action in one message. Plain poster replies use the text as an image
caption. Bodies/captions up to 1,024 characters fit without a separate text message;
longer text is preserved in separate text chunks, never silently truncated.

Lists support text headers only. First-slot churro, drink and sauce lists send
their captionless poster first, then the complete prompt, prices and selector.
The webhook sends the selector only after Meta reports the poster as `delivered`
or `read`: HTTP acceptance and `sent` do not guarantee delivery order. Other lists
without an explicit introduction still omit the poster.
The poster carries only an opaque digest in `biz_opaque_callback_data`. The signed,
business-phone-scoped callback must match the current persisted selection prompt.
The existing session CAS removes `introImage` before sending the selector, so
duplicate/read callbacks cannot repeat it, and stale callbacks cannot restore an
old selection. No in-memory wait, arbitrary sleep or database migration is needed.
If delivery is unconfirmed, `CONTINUAR` resends the poster; after the selector
checkpoint it recovers only the selector. Ambiguous HTTP outcomes are not retried
automatically, following the existing inbound-turn delivery policy.
All choices are retained instead of dropping navigation or limiting selection to
three buttons. Bodies above 1,024 characters still require separate text chunks,
and lists above ten options still require pagination without dropping options.
When tracking and arrival are both offered, the poster stays on the tracking CTA
and arrival remains a separate short reply-button message. Images are never
repeated across chunks or list pages. The local console prints the image path
without sending or downloading it.

Meta must be able to fetch each root-level PNG over public HTTPS without login.
Keep the Funnel/deployed app available; localhost is not a usable media origin.
No media upload, new secret or database migration is required. Include the PNGs
in deployments. The existing messaging-window and partial-send safeguards also
apply between the image and each subsequent payload. Test with a mocked sender
before sending real WhatsApp messages.

Payload references: [Meta reply-button messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-reply-buttons-messages),
[CTA URL messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-cta-url-messages),
[list messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-list-messages),
and [image captions](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/image-messages).
Sequencing references: [delivery sequence](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages#delivery-sequence-of-multiple-messages)
and [status callbacks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status).

### Tailscale development

Keep `tailscale funnel 3000` running (or deliberately configure background mode).
Check `tailscale serve status --json` as well as `tailscale funnel status`: a
foreground Funnel can be present in `Foreground` even if the latter says there is
no serve config. Do not replace an existing foreground listener to start another.
The Next development origin allowlist includes the configured public hostname.
Neither the webhook nor a real notification worker is exercised by unit tests.

## Action-first prompts and cart pickup estimates

Selection prompts start with the next action (for example, **Elige tu segundo
churro**), followed by applicable guidance and then an italic draft summary. The
combo name is secondary context, never the repeated heading. Category IDs/slugs
and configured group quantities determine Spanish selection grammar; custom group
names are not translated or matched against English text. Repetition guidance
appears only when allowed; product prices contribute to the calculated combo total.
Payment, payer and vehicle prompts follow the same action-first hierarchy.

The welcome/menu status does not promise a pickup time before the cart is known.
`api.quote_cart` returns `estimated_ready_at`, calculated from the actual quoted
churro components (including combo quantities and fixed selections) plus current
kitchen work, using the configured capacity and preparation times. The bot review
uses this field, not `get_menu.business.estimated_ready_at`, which only estimates
existing workload. No fixed client-side delay is added. Pricing fingerprints and
private cost filtering are unchanged. Actual acceptance still recalculates the
order estimate through the shared backend.

## Guided corrections, blocked customers and feedback

Apply `20261206100000_guided_customer_flow.sql` and restart Next.js when
updating an existing environment. This migration is additive, preserves receipts
and existing orders, and does not open the business or manufacture inventory.

Welcomes never use customer names. A customer with a completed order receives a
returning welcome. Repeated greetings and unrelated text preserve the current
choice IDs and draft, sending a concise nudge with native **Ver opciones** and
**Inicio** buttons instead of automatically repeating the poster or welcome.
**Ver opciones** replays the saved step; **Inicio** opens the welcome menu while
preserving the bag, partial combo and existing orders. These buttons reuse the
existing `CONTINUAR` and `INICIO` commands without replacing the saved prompt.
Text-entry nudges offer the same exits. No local-chat-deletion detection, new
session state or destructive reset is introduced. Expiry and blocking still apply.

Product selectors list all published options in the current combo group with
their actual option prices. A priced product with `available=false` is shown as
**Agotado**, not silently removed from the message. Missing prices are shown as
**Precio por confirmar · No disponible**, not asserted to be a stock shortage.
An already-chosen product in a non-repeatable group is shown as **Ya seleccionado**.
Only currently selectable products appear in native buttons/list rows. This
applies uniformly to churros, drinks and sauces, including later slots. Inactive
or archived products omitted by `get_menu` are not invented or reintroduced.

The existing **Report order issue** form has conditional fields and an automatic
customer-message preview. Standard reports cover a missing payment, re-requested
or mismatched payer, partial/excess/possible-duplicate/late payments, overdue
review, and vehicle color/model/full-description corrections. Only partial/excess
reports need the verified amount; only **Other** needs public prose. The order's
issue table displays the customer's response and timestamp.

Correction buttons carry issue IDs, not transient menu positions. The backend
checks ownership, order stage and whether the request is still unanswered.
A newly delivered request also accepts the customer's direct text reply without
an extra button press; explicit navigation away cancels that implicit routing.
Payer replies update only pending declarations. Vehicle replies update the active
pickup. Neither customer response verifies funds or records a refund.

Blocking is enforced before menu work and still enforced by the shared checkout
RPC. One notice is checkpointed per blocking period in the customer record, outside
the expiring conversation; later inbound messages receive no automated reply.
Notifications are also suppressed while blocked. Unblocking resets the notice
marker and restores ordering. No financial or order history is deleted.

Delivery creates one `feedback_requested` reminder scheduled at exactly
`delivered_at + 20 minutes`. Its deadline is persisted in `details.scheduled_at`;
delivery replays do not reschedule it. Pending legacy requests with no attempts
move to that same fixed deadline; sent, skipped, uncertain and retrying records
are not resurrected or reset. Polling, downtime and provider retries can delay
actual arrival; the scheduled deadline is not an exact delivery guarantee.

The customer tracking page shows an inline evaluation card five minutes after
delivery, without an automatic modal. It collects experience and taste (1–5) in
one submission through the same-origin `submitTrackingFeedback` Server Action,
which calls `submit_order_feedback` from Next.js with the publishable key. The RPC
is authorized only by the unrevoked, unexpired tracking bearer. Customer browsers
never need direct HTTP access to the internal Supabase host for this mutation. Public tracking returns only the two scores and the
computed availability timestamp, never the customer's identity or an order ID.
The card refreshes with the existing live tracking updates and safety poll.

At 20 minutes the dispatcher sends one native URL CTA containing the rating
poster, text and **Calificar mi pedido** button linking to `/track/<token>?lang=es#rating`,
only while feedback is incomplete. Completing the card cancels unclaimed reminders;
the worker also checks existing feedback before claiming and again before sending.
A send already in progress cannot be recalled. Missing/revoked/expired tracking
links never generate a broken reminder. Previously issued chat rating buttons
remain supported and share the same first-answer-wins table and order lock;
website submissions preserve any dimension already answered in chat. The admin
order detail reads the same ratings. No additional follow-up reminder is created.

The existing 24-hour messaging window still applies: an expired or blocked
recipient is skipped, not contacted with an unapproved template. Next.js must
remain running on a persistent Node host, or the authenticated scheduled route
must be active on Vercel, for unattended delayed surveys. Verification uses fake
senders and isolated databases; never run the real sender as a test.

Design and regression map: [Guided customer flow](whatsapp-flow-improvements.md).

## Step-by-step selection navigation

Each product selection offers **Atrás**, not a destructive return to the bag.
It removes exactly the last selected unit and opens that choice again: second
churro to first churro, drink to the last churro, first sauce to drink, and second
sauce to first sauce. At the first choice it opens the combo picker. Previously
completed bag items and already-created orders are never cancelled by this action.
The combo picker has an explicit **Volver al resumen** or **Inicio** exit.

The draft stores choices as chronological runs, so alternating repeated flavors
undo in the correct order. Only on completing the combo are these runs merged
into the unique group/product quantity lines required by the quote/checkout RPCs.
The on-screen draft summary remains grouped. No separate history, cursor, session
state, database migration or new order-cancellation operation is introduced.
Fixed groups are skipped, non-repeatable choices become available again after
undo, and depleted selectors still offer **Atrás**. Saved legacy selection buttons
map to the same safe undo behavior; stale and replayed callbacks cannot undo twice.
