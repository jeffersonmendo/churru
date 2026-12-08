# Guided customer flow

Owner: ordering bot and the existing admin order-issue operation.

| Request                                | Class      | Root / implementation                                                                   | Verification                            |
| -------------------------------------- | ---------- | --------------------------------------------------------------------------------------- | --------------------------------------- |
| Repeated greeting and lost selection   | C: bug     | Global greeting command bypasses the current prompt; preserve prompt choices and draft  | Greeting/selection regression tests     |
| Generic issue notification             | C: bug     | Worker ignores the domain event's public message                                        | Issue notification integration tests    |
| No name, returning welcome             | D: feature | Greeting presentation, delivered-order history remains authoritative                    | Greeting tests                          |
| Structured issue reports and responses | D: feature | One issue record owns request, response and admin visibility                            | Guided issue RPC tests                  |
| One blocked-customer notice            | D: feature | Durable customer marker, reset only when block changes; database checkout guard remains | Block/expiry/unblock tests              |
| Remove unstaffed human handoff         | D: feature | Remove help choices and release old human sessions                                      | Navigation tests                        |
| Two five-point ratings after delivery  | D: feature | Delivered event schedules one delayed outbox message; order-owned numeric feedback      | Delayed feedback/ownership/replay tests |

Two confirmed bugs and five features. New-order creation by blocked customers is
not established by the report: the database guard must continue to reject it.

## Shared rules and precedence

1. Keep receipt deduplication, CAS leases and original provider timestamps.
2. A blocked customer receives at most one notice per blocking period. No other
   automated customer messages are sent while blocked. Record the notice outside
   the expiring conversation. Existing financial/order records are not deleted.
3. Notification actions are order/issue scoped and revalidated by backend RPCs;
   they do not trust the active chat prompt. A stale, foreign or answered request
   must not mutate data. Unrelated drafts are preserved.
4. Standard reports generate public copy on the backend. Only `other` needs
   custom copy. Internal notes are never rendered in customer replies.
5. Reporting an actually received partial/excess amount records the difference
   through the existing verified-payment ledger. Do not create a second balance.
   Duplicate matches require normal payment review, not automatic acknowledgment.
   Correcting a payer or declaring a supplement never verifies funds itself.
6. Customer corrections persist on the issue; payer corrections update only
   pending declarations, vehicle corrections only an active pickup. Staff still
   resolves financial incidents explicitly.
7. Ratings are 1–5 for experience and taste, captured separately without text.
   Schedule once at delivered_at + a random 20–30 minutes, respecting the existing 24-hour
   messaging window and ambiguous-delivery safeguards. Never send real messages
   in tests or start the production worker as part of verification.

## Migration map

- Admin issue form/validation: same operation and RPC, conditional input fields,
  generated preview, optional internal note, response columns in order detail.
- Domain: additive issue response fields, block marker and feedback table;
  explicit RPC grants, ownership checks, idempotent commands and outbox schedule.
- Engine: state-aware nudges, anonymous returning greeting, no human-help mode,
  reusable issue-response prompt and stateless numeric-rating actions.
- Notification worker: render issue event content, attach scoped response actions,
  render delayed rating selector and skip obsolete/resolved requests.
- Documentation and tests: retire human-help instructions and replace old tests
  that asserted the behavior being removed.

## Verification and rollout

The new migration is applied to the working **local** Supabase instance. Existing
migrations were already applied; no hosted database was changed. No real WhatsApp
sender was started and no real customer messages were sent during verification.
The later integrated-runtime change below supersedes the separate-worker launch
requirement. Restart Next.js to load renderer/environment changes.

Regression evidence:

- The original engine fails all three new greeting regressions: `greetings are
anonymous and returning buyers get a distinct welcome`, `repeated greetings
and off-topic text preserve the original welcome choices without repeating it`,
  and `greeting during first or second churro selection cannot restart or discard
the draft`. They pass against the updated engine.
- `node --import tsx --test tests/bot.test.ts tests/admin.test.ts tests/i18n.test.ts`:
  144 passing tests, including conditional fields, translations, absent human-help
  actions, durable blocking and preservation of unrelated bags during callbacks.
- `npm run test:bot:integration`: 18 passing tests against real RPCs in a disposable
  database, with fake senders. Named coverage includes `guided reports render
specific instructions, accept direct payer corrections and keep internal notes
private`, `partial-payment reporting records only verified funds and declares
the exact remaining supplement without auto-verification`, `vehicle correction
reports update the active pickup and expose the customer's response to staff`,
  `blocked customers are silent after one durable notice across session expiry,
and unblocking restores ordering`, and the original fixed-delay feedback test
  (superseded by the randomized-delay coverage below).
- `node scripts/run-admin-e2e.mjs guided`: all 462 SQL assertions pass, an isolated
  production Next.js build succeeds, and browser assertions pass for desktop
  conditional fields, automatic previews, mobile submission without prose, and
  displaying a customer response. Mobile and order-detail screenshots were
  visually inspected. No uncaught browser runtime errors.
- `npx tsc --noEmit` and `git diff --check` pass.

Unrelated checks remain visible rather than being weakened to obtain a green run:

- The full admin unit command includes an existing pricing test expecting per-unit
  equations, while the pre-task receipt renderer already prints concise summaries.
  Neither `bot/presentation.ts` nor `tests/pricing.test.ts` was changed here.
- The full admin browser suite stops at its pre-existing overview heading assertion
  (`A little clarity. A better day.`), before reaching the new scenario. The same
  reusable issue assertion also runs independently through the `guided` suite.
- The installed TypeScript 7 / typescript-eslint combination throws before linting
  any file. Dependency versions/configuration were not changed to hide that issue.

The captured pre-task baseline plus new task files grew by approximately 1,929
lines (+2,065 / -136, before this verification note and excluding existing runner,
console and error-map edits). This is feature/schema/test growth, not a claim of a
deletion-only fix. The design reuses the current issue record, payment ledger,
outbox, sender, and worker; it adds no LLM, separate service, scheduler or second
balance representation. Survey callbacks are stateless, and one reusable response
step replaces the retired unstaffed-human mode for guided corrections.

## Follow-up: randomized survey timing

- `20261206110000_randomized_feedback_schedule.sql` selects a 1,200–1,800-second
  delay once per new delivery and persists it in the feedback event. Existing
  surveys keep their fixed 30-minute eligibility and are not rescheduled.
- Eligibility follows the event time, not outbox availability: finishing a send
  or scheduling a retry updates outbox availability and must not reject answers.
- Integration coverage verifies bounded seeded variation, replay stability,
  rejection before the selected time, answers before 30 minutes, legacy timing,
  first-answer-wins, ownership and restricted RPC grants. Tests use disposable
  databases and fake senders; no real WhatsApp worker is started.
- The first experience question includes the owner's `public/poster-rating.PNG`
  as one standalone introductory image. Taste and thank-you replies omit it;
  partial provider acceptance remains uncertain rather than automatically
  replaying the poster. Ordinary menu lists still omit posters.
- Applied the randomized scheduling migration to local Supabase only. Restart
  Next.js to load the poster renderer; no real messages were sent.
- Verification: 84 bot unit tests and 21 disposable-database integration tests
  pass; TypeScript and whitespace checks pass. Opening reminders remain an idea
  only and were not implemented.

## Follow-up: integrated notification runtime

- `pnpm run dev/start` owns the existing outbox dispatcher through Next.js startup
  instrumentation. No separate application or operator-run worker is needed on
  a persistent Node.js host.
- Admin commands and signed webhooks request bounded post-response delivery.
  Delivery errors do not roll back or misreport committed order commands.
- Keep CAS leases, 24-hour deadlines, safe-retry rules, unknown-outcome review,
  randomized survey times and the one-time rating poster unchanged.
- Vercel gets an authenticated scheduled route, not a fake permanent timer.
  A suitable production scheduler remains deployment configuration; a Pro-only
  cron is not silently enabled on the current Hobby plan.
- Builds, preview deployments and opted-out test/console environments do not
  start outbox delivery. Test the actual dev/build/start lifecycle using fake
  RPC and Graph endpoints in an env-free disposable app copy.
- Verification: 92 bot/runtime unit tests and 21 real-RPC integration tests pass.
  The isolated Next.js lifecycle test verifies startup delivery, unattended
  delayed surveys in both dev and start, no dispatch during build, post-response
  `after()` delivery without a serverless polling loop, and authenticated
  scheduled execution. TypeScript and whitespace checks pass. ESLint still
  exits before analysis because the installed typescript-eslint rejects TS 7.0;
  dependency/config versions were not changed to hide that existing failure.

## Follow-up: visible recovery exits and product availability

| Issue                                                      | Class                                             | Root / resolution                                                                                                                                           | Evidence                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A nudge points at options the customer can no longer see   | C: confirmed bug                                  | Preserve the saved prompt, but attach existing resume/home commands as native buttons to every nudge                                                        | `a cleared chat recovers the welcome through visible native buttons without typing commands`; `visible recovery exits preserve a partial draft, existing bag and active orders`; `text-entry nudges also offer visible recovery without interpreting buttons as customer data`; `recovery navigation obeys session expiry and customer blocking` |
| Sold-out products disappear from selection text            | C: confirmed bug                                  | Render published group products separately from selectable actions, using the existing menu availability flag                                               | `selectors disclose sold-out churros, drinks and sauces without making them selectable`; `missing prices and non-repeatable selections are not falsely described as sold out`; `real stock shortages remain visible but unselectable in every product selector`                                                                                  |
| Show the drink poster when the selector uses a native list | D: proposed behavior change, pending confirmation | Current single-message lists deliberately omit posters; image headers are unsupported. Proposed image followed by the complete list needs user confirmation | Existing `the real drink prompt keeps instruction, prices and all options in one message` remains unchanged                                                                                                                                                                                                                                      |

Two bug fixes, one pending media decision; no new financial/security gate. Three
recovery regressions failed against the original engine because no exits existed.
An isolated replay of the previous engine also hides a priced sold-out churro;
the same replay passes against the updated engine. No live app/DB was reverted to
obtain this comparison. Real RPC coverage includes persisted-session recovery and
stock shortages in a disposable database with fake senders.

No new state, schema, reset operation, inventory source or background service was
added. Resume/home navigation does not cancel orders, declare payments, release
reservations or overwrite a partial combo. Unpriced products are not called sold
out; non-repeatable choices are not confused with stock shortages. Products
omitted by the public catalog stay omitted. No production credentials, stock,
prices or business settings were changed; no real WhatsApp messages were sent.

Verification: 98 bot/runtime tests and 23 disposable-database integration tests
pass; TypeScript and whitespace checks pass. The shared engine change is
deletion-heavy for the availability renderer but net-positive overall because it
adds native recovery controls: +27/-17 lines (net +10).

## Follow-up: single-message drink selection (prior decision)

| Issue                                      | Class            | Root                                                                                                              | Evidence                                                                                                                                               |
| ------------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Drink prompt and options arrive separately | C: confirmed bug | The Cloud serializer sent a poster before every native list, replacing the list's body with a generic instruction | `the real drink prompt keeps instruction, prices and all options in one message` fails on the previous serializer (`2 !== 1`) and passes after the fix |

One bug, no urgent financial/security flags. Fix the shared serializer rather than
adding a drink-only exception: omit posters for native lists and retain their full
prompt and choices together. Reply-button images and tracking CTAs are unchanged.
Only provider-mandated long-text splitting and ten-row pagination remain.

Replaced the old test that explicitly expected the unwanted two-message behavior.
`native lists omit posters and retain the prompt and every choice within provider
limits` also verifies the 1,024-character boundary, lossless long bodies, pagination
and unchanged choice IDs. The real drink regression selects a returned drink ID
and reaches the sauce step. Mocked sender coverage verifies one POST for a short
list and preserves rejection, partial-send and expired-window guards for actual
multi-page lists. All 77 bot tests, TypeScript and whitespace checks pass; no real
WhatsApp messages were sent. Production code delta: +8/-18 (net -10); test delta:
+52/-35 (net +17), excluding this documentation.

## Follow-up: non-destructive step back

| Issue                                                       | Class               | Root                                                                       | Evidence                                                                                                                                                                                |
| ----------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Selection's return button discards the entire current combo | C: confirmed bug    | Product selectors reused the edit-abandonment action                       | Replaying the previous engine with a saved return button at churro two yields `welcome` with no draft; the updated engine yields `selection`, retains the draft and asks for churro one |
| Move backward one choice, including across groups           | D: approved feature | Derive the previous step from the draft instead of adding navigation state | `Atrás retreats one selection across churros, drink and sauces without losing earlier steps`                                                                                            |

One bug and one feature, one navigation change. No financial/security escalation:
the action never cancels an order or reserves/releases inventory. At the first
selection it opens the combo picker; the picker separately names its summary or
home exit. Existing completed items and edited originals remain intact until a
replacement is finished. The exhausted-options message and button were updated
together so it no longer promises a summary action it does not offer.

Draft selections use chronological runs rather than a second history/cursor. This
is necessary for interleaved repeats (`A, B, A`): decrementing the last unique
product line would undo `B` instead of the final `A`. Completed items are compacted
back into unique group/product quantity lines because the real quote RPC rejects
duplicate selection lines. The visual summary remains grouped throughout.

Verification: all 84 bot tests and 151 focused bot/admin/i18n tests pass, as do 19
real-RPC integration tests, TypeScript and whitespace checks. Named coverage also
includes `Atrás preserves the original edited item until its replacement is
complete`, `duplicate or stale Atrás callbacks cannot remove an additional
selection`, `Atrás skips fixed groups and makes the undone non-repeatable choice
available again`, and `step-back preserves chronological choices and produces a
valid compact cart for real RPC checkout`. Saved legacy return buttons are covered
without reintroducing the destructive behavior. No migration or real WhatsApp send
is required. Code delta: +36/-6 (net +30); tests: +253/-1 (net +252), documentation
excluded.

## Tracking evaluation and fixed reminder — 2026-12-07

This supersedes the randomized survey timing and two-message invitation described
above. `20261207100000_tracking_feedback_reminder.sql` uses one deadline at delivery

- 20 minutes and a tracking card available at delivery + 5 minutes. The bearer-only
  `submit_order_feedback` RPC shares `order_feedback` with legacy chat actions, keeps
  first answers immutable, and cancels pending/failed reminders after completion.
  Never-attempted pending legacy reminders move to the fixed deadline; retries and
  terminal delivery outcomes remain untouched.

The invitation is a single poster + text + external CTA to `#rating`, not a
poster followed by a chat selector. Browser tests cover automatic card appearance,
mobile layout, connection failure/retry, successful persistence, cancellation,
English and Spanish, and revoked tokens. Integration tests cover the exact
1,200-second schedule, replay, early/blocked/expired/revoked rejection and shared
chat/web immutability. Runtime tests still exercise unattended delivery without
request traffic or restarting Next; these use only fake provider sends.

Verification on 2026-12-07: all 24 disposable-database bot integration tests,
11 i18n tests, tracking browser QA (including rating error/retry and cancellation),
Next dev/build/start notification runtime checks, TypeScript and diff checks passed.
The full bot unit suite remains 97/98: the existing drink-list test expects an
introductory poster that the current engine does not produce. Re-running that test
with the pre-change notification module reproduces the failure; it is unrelated
to feedback. ESLint is blocked by the installed typescript-eslint/TypeScript 7
incompatibility. Only the new migration was applied to the working local Supabase;
no remote deployment, live test messages or commits were made.

## Fix rating saves through public Funnel — 2026-12-07

| Issue | Bucket | Root class | Evidence |
| --- | --- | --- | --- |
| Tracking evaluation displays a save error | C: new bug | Browser-to-internal-backend reachability | `scripts/test-tracking.mjs` fails before the fix and passes after it with all browser HTTP access to Supabase blocked |

The page was rendered by Next.js, but the initial submit used a browser Supabase
client pointing to `127.0.0.1`. On a phone or external HTTPS Funnel page this does
not reach the application server's database. The earlier browser test ran on the
same host and incorrectly assumed both origins were reachable by customers.

`app/track/actions.ts` now performs this mutation on the Next server with only the
publishable key and the existing bearer-scoped RPC. It validates unknown inputs,
returns only the actual stored scores, and distinguishes unavailable/invalid
feedback from transient service failures. No service key, extra database grants,
new domain state, schema change or public Supabase exposure is needed. Client
selections survive failed same-origin submissions.

Regression evidence: the blocked-Supabase browser scenario reproduced the original
error before the change and then passed, including retry, score persistence and
reminder cancellation. `tests/tracking-feedback.test.ts` covers malformed input,
publishable-key-only RPC requests, first-answer-wins response handling and safe
error mapping. The 13 focused bot/feedback/runtime tests and 14 feedback/i18n tests
pass, as do TypeScript and diff checks. A nonmutating public-Funnel POST with an
invalid token returned the expected validation error (HTTP 200 action response),
confirming the public proxy accepts the new action without changing real orders.
