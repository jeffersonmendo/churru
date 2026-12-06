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
Restart an existing `npm run bot:worker` process to load the updated renderer.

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
- Applied the randomized scheduling migration to local Supabase only. Restart a
  running bot worker to load the poster renderer; no real messages were sent.
- Verification: 84 bot unit tests and 21 disposable-database integration tests
  pass; TypeScript and whitespace checks pass. Opening reminders remain an idea
  only and were not implemented.

## Follow-up: single-message drink selection

| Issue | Class | Root | Evidence |
| --- | --- | --- | --- |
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

| Issue | Class | Root | Evidence |
| --- | --- | --- | --- |
| Selection's return button discards the entire current combo | C: confirmed bug | Product selectors reused the edit-abandonment action | Replaying the previous engine with a saved return button at churro two yields `welcome` with no draft; the updated engine yields `selection`, retains the draft and asks for churro one |
| Move backward one choice, including across groups | D: approved feature | Derive the previous step from the draft instead of adding navigation state | `Atrás retreats one selection across churros, drink and sauces without losing earlier steps` |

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
