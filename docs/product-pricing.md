# Product-driven pricing

## Contract

Products own `sale_price_cents`, `tax_rate_bps`, and `tax_inclusive`. Product
rates allow fractional basis points to preserve thousandths of a percent, such as
9.875%, without rounding the configured rate. A null selling
price is unconfigured; an explicit zero is a free component. Tax defaults to zero
for local testing, not a determination that a product is legally exempt.

Combos define selection groups, quantities, required consumables, and either a
signed `price_adjustment_bps` percentage or an exact post-tax `price_adjustment_cents`
amount. Remove
combo base prices, product supplements, and option price overrides; there is no
legacy pricing mode. The backend quotes the sum of selected products, including
fixed groups, multiplied by quantities. Consumables affect inventory and cost only.

Calculate tax in integer cents per product unit, then multiply by quantity.
Added tax increases the selling price; included tax separates tax from that price.
Mixed rates and modes can coexist in one combo. Catalog previews show a calculated
minimum, respecting fixed groups and no-repeat choices, never a writable combo price.

Order creation saves product prices, tax rates, tax modes, quantities, net amounts,
and taxes in the selection snapshot. Catalog edits invalidate previous quote
fingerprints but never reprice existing orders. Private costs and the internal
reserve must not enter public menus, quotes, tracking, or customer fingerprints.

## Internal tax reserve

`tax_reserve_bps` is a configurable budgeting estimate, initially 20%, not sales tax
and not an operating expense. Reports calculate it on the positive net estimated
profit of the selected period, after sale refunds, component costs, waste, and
operating expenses. Show profit before reserve, estimated reserve, and available
after reserve separately. Changing the setting recalculates estimates for reports;
it does not record a bank transfer, tax payment, or change customer charges.

## Migration and verification

An additive migration replaces live functions and removes retired pricing columns.
Do not derive selling prices from private costs or allocate old combo prices
arbitrarily: existing products require explicit selling prices. Close service until
prices and applicable taxes have been reviewed. Preserve authentication and order
history; no compatibility adapter or parallel price representation is retained.

Verify product/quantity sums, multiple and included/added tax rates, fixed groups,
cost-only consumables, no-repeat minimums, zero vs missing prices, quote approval
invalidation, immutable orders, authorization, and internal-only profit reserves.

## Local verification

Run `npm run test:pricing:e2e` for a production build, all SQL suites, and browser
coverage of product price/tax editing, derived combo totals, reserve settings,
customer tracking, and financial reports in a disposable Supabase stack.
The runner never points its fixtures at the working database.

## Combo percentage adjustment

In percentage mode: 0 keeps
product prices unchanged, negative percentages discount them, positive percentages
mark them up. The supported range is -100% through +100%. There is no fixed combo
price or product price override. Apply the percentage to each selected product unit
and round its adjusted selling price to cents, then apply its own tax policy and
quantities. This follows the same per-unit rounding contract as product taxation;
small sub-cent differences are not a separate fixed-price adjustment.

Previews, selectable unit prices, quotes, and checkout use the same backend helper.
Cost-only consumables are never discounted or marked up. Costs and inventory do not
change. Accepted order items store the percentage and both catalog/charged product
prices; later catalog or adjustment edits never change accepted orders. An all-free
cart is still rejected by the existing positive-total order invariant.

Apply schema/RPC changes before exposing a new pricing read-model field in the
local UI. The manual combo editor reads `options[].unit_total_cents`, not the
standalone product total, so that combo discounts and per-product taxes agree with
checkout. Existing open editors must reload after that contract changes; do not
fall back to unadjusted catalog totals or label configured products as unpriced.

### Exact dollar adjustment (independent of percentage)

The dollar mode stores signed integer `price_adjustment_cents`, not a converted
percentage. The rules are mutually exclusive: at least one of the dollar or
basis-point fields must be zero. Switching input units clears the prior rule;
nonzero saved dollar adjustments reopen in dollar mode.

Sum selected product prices and their configured taxes first, then add the exact
fixed amount once per combo. For example, -$2 changes a $30 final combo to $28,
including with mixed taxes, free sauces, or premium options. Two combos receive
-$4 in total. Positive dollars add exactly the entered amount. Product prices,
product taxes, costs, and inventory quantities remain unchanged. A separate signed
receipt line explains the difference between product totals and the final combo.
This is a post-tax commercial adjustment, not a determination of fiscal treatment.

Orders snapshot the per-combo and aggregate dollar adjustments. The order equation
is `subtotal_cents + tax_cents + price_adjustment_cents = total_cents`. Financial
reports include the adjustment in net sales and profit. Negative combo totals and
nonpositive order totals are rejected, never silently clamped or approximated.
Previews, quotes, checkout, tracking, and recovered WhatsApp receipts all use the
same saved rule; catalog changes never rewrite accepted orders. Old orders receive
zero adjustment without changing any historical amounts.

## Itemized order summaries

Draft manual orders use the latest server-priced group options. Approval summaries
and tracking use quoted or accepted `unit_total_cents`, multiplied by selected
units and combo quantity. These detailed views display names, quantities, final
unit prices, line totals and combo totals; internal costs/reserves are never
customer invoice lines. WhatsApp selection messages disclose the adjusted option
prices before purchase, while chat receipts show only combo totals and product
names/quantities, without per-unit equations or upgrade comparisons. Payment
instructions do not repeat the receipt.

Option increases compare final adjusted unit totals against the cheapest configured
active option in that selection group, not an invented supplement. Quote snapshots
retain `price_difference_cents` so later catalog changes cannot change the historical
comparison. Receipts are order summaries, not a claim of fiscal-invoice compliance.
