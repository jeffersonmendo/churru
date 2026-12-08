# Churru

Product scope: [`churru.md`](churru.md).

Admin setup, modules, owner provisioning, and tests: [`docs/admin-panel.md`](docs/admin-panel.md).

WhatsApp bot, local chat console, webhook configuration and tests:
[`docs/whatsapp-bot.md`](docs/whatsapp-bot.md). Run `npm run bot:chat` to try the
conversation against local Supabase without sending WhatsApp messages.

Database architecture, RPC contracts, setup, security, tests, and launch checklist:
[`docs/supabase-backend.md`](docs/supabase-backend.md).

The database is RPC-only: business tables are private and the exposed `api` schema
contains no tables. Generated TypeScript contracts are in `lib/database.types.ts`.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

With WhatsApp credentials configured, `pnpm run dev` (or `pnpm run build` followed
by `pnpm run start`) also runs notification delivery inside the Next.js server.
No second terminal or worker application is required. Admin changes trigger an
immediate post-commit delivery attempt; the server polls the durable outbox for
scheduled surveys and retries. Builds do not send notifications. Set
`WHATSAPP_NOTIFICATIONS_ENABLED=false` for tests or console-only development.
Serverless Vercel deployments additionally need the authenticated scheduled
endpoint described in [the bot deployment guide](docs/whatsapp-bot.md#notification-runtime).

You can start editing the page by modifying `app/[locale]/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Internationalization

The app uses [next-intl](https://next-intl.dev/) with English and Spanish catalogs
in `messages/`. Change the interface language in **Settings → Language**; the
`NEXT_LOCALE` cookie persists that browser preference for one year. New visitors
use browser language detection with English as the fallback.

Routes live under `app/[locale]`, but `localePrefix: "never"` preserves public URLs
such as `/admin/settings`, `/login`, and `/track/<token>`. The proxy composes locale
rewrites with Supabase session refresh; `/auth/callback` is never rewritten.
`next/root-params` supplies the locale to the root layout without reading cookies
in the prerendered shell. Server Actions use the validated preference cookie or the proxy-matched locale
instead because root params are not available there.

Use `useTranslations("App")` / `getTranslations("App")` for UI messages.
`i18n/copy.ts` adapts existing app-owned form descriptors without changing RPC
field keys, enum values, or validation paths. Never apply it to customer-entered
text, product names, saved business content, or historical order snapshots.
Money stays in USD and operational dates stay in `America/Los_Angeles` while their
display format follows the selected language. Section headings use functional
names and brief task descriptions, not promotional copy.

Run `npm run test:i18n` for catalog parity, ICU, form, validation, and rendering
checks. `node --import tsx --test tests/i18n.test.ts` also works when an environment
blocks the tsx CLI's local IPC socket.
