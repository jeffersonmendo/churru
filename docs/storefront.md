# Public storefront

The public routes are `/` and `/combo-personal`; `/create-combo` redirects to the builder.
The landing and builder follow the existing English/Spanish locale cookie. The storefront
has an isolated light brand palette; it does not change the staff dashboard theme.
Its header stays sticky at `top: 0`, below the modal drawer layer. The desktop
combo summary uses that same header-height token plus a 24px gap as its sticky
offset, so its heading does not slide behind the header while selecting products.

## Setup

- Apply `20261210100000_web_cart_handoff.sql` to the target database before enabling web checkout.
- Set server-only `WHATSAPP_ORDER_PHONE` to the actual customer-facing WhatsApp number,
  including country code (digits only). This is **not** `WHATSAPP_PHONE_NUMBER_ID`.
- Existing Supabase and bot webhook configuration must be operational. The website never
  sends a WhatsApp message automatically; the customer must send the prepared message.

## Ordering contract

- Read products, groups, availability and prices through `get_menu` and `quote_cart` with
  the publishable key. Never invent stock or activate disabled products for the UI.
  Available options appear first; sold-out options remain visible, disabled and last.
  Sorting is presentation-only and never changes selections or catalog configuration.
- Each card cycles from zero units up to the group's allowed quantity, then back
  to zero. Every tap adds exactly one unit; at capacity it removes the most recent
  unit of a different flavor. Two-unit groups therefore follow `0 → 1 → 2 → 0`;
  drinks and non-repeatable choices follow `0 → 1 → 0`. No tap implicitly replaces
  both units, and no selection remains permanently pinned.
- The bag uses a centered drawer on desktop and a bottom drawer on mobile, with a close button and
  swipe handle. It supports editing, removing and adding separate combos, up to 50 total.
- The last successful total stays visible while a replacement quote loads. That
  display-only value never enables checkout or adding a combo: actions require
  the current server quote. Before the first quote, the catalog minimum is labeled
  as a starting price rather than a final total; no dash placeholder is rendered.
  The bag reuses an exact matching saved-combo quote on first open.
- Reset is a secondary icon-only button next to the main action in both the desktop
  summary and mobile action bar; it clears the current selection, not saved bag items.
- Browser storage preserves selections. A per-tab cached export token reuses the same
  temporary reference for a retry of an unchanged bag.
- `create_cart` stores a hash of the reference and a one-hour initial claim deadline.
  No inventory is reserved by browsing, building, exporting or importing the bag.
- `Continuar <token>` (and legacy `CHURRU:<token>`) imports the bag into WhatsApp.
  The first successful claim binds it to that customer's phone. Once claimed, the
  chat can finish checkout after the reference's initial deadline.
- `bot_checkout_cart` locks the cart, creates the order through the existing shared
  checkout, and links the order in the same transaction. Concurrent retries return
  the same order. Reopening a converted reference cannot create another order.
- Payment, stock reservations and confirmation remain in the existing WhatsApp flow.
- A reference is not the public five-digit order number and must not be logged.

## Hero animation

The centered hero always retains two churro flavors, one drink and two sauces.
Every cycle changes all flavors and surrounding positions together with pop-out
and pop-in transitions; a separate gentle float continues between changes.
The pause control stops both motion and scheduled swaps. Reduced-motion preferences
freeze the composition, and hidden tabs stop cycling. Image variants are warmed
through Next's optimized image props, not full-resolution PNG preloads.

## Images

The flavor overview presents the three churros, four drinks and three sauces as
individual cutout images arranged in a fan, without playing-card frames or labels. It uses the complete brand artwork, not the current
inventory snapshot; the availability note makes that distinction explicit. The
builder continues to use only the live RPC catalog.

Only individual product images and the brand logo are used. No `poster-*` images are
loaded, generated from or embedded. `churru-mark.svg` uses the existing logo paths with
a tighter view box; the original asset is unchanged. `/api/catalog-image` serves only
allowlisted public product-storage image paths from the configured Supabase origin,
so local storage hostnames are not exposed as browser image destinations.

## Checks

```bash
node --import tsx --test tests/storefront.test.ts
npm run test:bot
npm run test:bot:integration
node scripts/test-storefront.mjs
npm run build
```

The integration suite creates and drops a disposable database; it never sends Meta
messages. The browser checks use the live catalog without placing orders and save
screenshots under ignored `.e2e/storefront/`.

## Theme bootstrap

The existing next-themes provider keeps its executable bootstrap in the initial
server HTML. When a locale change remounts it in the browser, `scriptProps.type`
marks that already-executed bootstrap as inert; next-themes effects continue to
manage the active theme, persistence, system preference and cross-tab updates.
The browser theme test covers locale changes and explicitly fails on React's
client-rendered executable-script warning, not only hydration errors.
