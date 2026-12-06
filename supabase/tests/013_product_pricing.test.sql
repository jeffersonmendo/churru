begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
set local timezone='America/Los_Angeles';
grant usage on schema extensions to anon,authenticated,service_role;
select no_plan();
\ir fixtures/backend.inc

select is(api.quote_cart(pg_temp.items())->>'subtotal_cents','1500','Combo subtotal is selected product selling prices, not costs');
select is(api.quote_cart(pg_temp.items())->>'total_cents','1500','Internal reserve never increases a customer total');
select is(api.quote_cart(pg_temp.items('20000000-0000-0000-0000-000000000007'))->>'total_cents','1800','Changing drink uses its full product price');
select is(api.quote_cart(pg_temp.items('20000000-0000-0000-0000-000000000004',2))->>'total_cents','3000','Combo quantities multiply all selected product quantities');
select ok(not exists(select 1 from information_schema.columns where table_schema='churru_private' and column_name in ('supplement_cents','base_price_cents')),'Retired combo prices and supplements are removed, not supported in parallel');
select ok(not exists(select 1 from information_schema.columns where table_schema='churru_private' and table_name='business_settings' and column_name in ('tax_rate_bps','tax_inclusive')),'No business-wide sales tax fallback remains');
select is(churru_private.combo_min_price('30000000-0000-0000-0000-000000000001'),1500,'Menu minimum is derived from configured products');
select set_config('test.price_fingerprint',api.quote_cart(pg_temp.items())->>'fingerprint',true);
update churru_private.products set sale_price_cents=600 where sku='CH-CHEESE';
select is(api.quote_cart(pg_temp.items())->>'total_cents','1700','Changing one product reprices all of its units automatically');
select isnt(api.quote_cart(pg_temp.items())->>'fingerprint',current_setting('test.price_fingerprint'),'Product repricing invalidates customer approval');
update churru_private.products set sale_price_cents=500 where sku='CH-CHEESE';
update churru_private.products set tax_rate_bps=1600 where sku='CH-CHEESE';
select is(api.quote_cart(pg_temp.items())->>'tax_cents','160','A product tax applies only to selected units of that product');
update churru_private.products set tax_rate_bps=987.5 where sku='CH-CHEESE';
select is(api.quote_cart(pg_temp.items())->>'tax_cents','98','A 9.875 percent product rate is not rounded to 9.88 percent');
select is((api.quote_cart(pg_temp.items())->'items'->0->'selections'->0->>'tax_rate_bps')::numeric,987.5::numeric,'Fractional basis points are retained in the accepted selection snapshot');
update churru_private.products set tax_rate_bps=1600 where sku='CH-CHEESE';

select is(api.quote_cart(pg_temp.items())->>'total_cents','1660','Example 16 percent product tax is added to the combo total');
select is(api.quote_cart(pg_temp.items('20000000-0000-0000-0000-000000000004',2))->>'tax_cents','320','Added product taxes multiply by combo quantity');
update churru_private.products set tax_rate_bps=1000 where sku='DR-COKE';
select is(api.quote_cart(pg_temp.items())->>'tax_cents','210','Different product tax rates sum within one combo');
update churru_private.products set tax_inclusive=true where sku='CH-CHEESE';
select is(api.quote_cart(pg_temp.items())->>'total_cents','1550','Included and added product taxes coexist');
select is(api.quote_cart(pg_temp.items())->>'subtotal_cents','1362','Included tax is separated per unit using integer cents');
select is(api.quote_cart(pg_temp.items())->>'tax_cents','188','Mixed-mode tax preserves subtotal plus tax equals total');
select ok(not (api.quote_cart(pg_temp.items())::text ~ 'unit_cost_cents|cost_cents|tax_reserve'),'Quote never exposes costs or internal reserves');
select ok(not (api.get_menu()::text ~ 'unit_cost_cents|cost_cents|tax_reserve'),'Menu never exposes costs or internal reserves');
select is((api.quote_cart(pg_temp.items())->'items'->0->'selections'->0->>'tax_rate_bps')::numeric,1600::numeric,'Selection snapshot records the accepted product rate');
select is(api.quote_cart(pg_temp.items())->'items'->0->'selections'->0->>'sale_price_cents','500','Selection snapshot records the accepted selling price');
update churru_private.products set tax_rate_bps=0,tax_inclusive=false where id is not null;
select set_config('test.private_fingerprint',api.quote_cart(pg_temp.items())->>'fingerprint',true);
update churru_private.products set unit_cost_cents=101 where sku='CH-CHEESE';
update churru_private.business_settings set tax_reserve_bps=3500 where id=true;
select is(api.quote_cart(pg_temp.items())->>'fingerprint',current_setting('test.private_fingerprint'),'Costs and reserve changes do not alter customer approval');
update churru_private.products set unit_cost_cents=100 where sku='CH-CHEESE';
update churru_private.business_settings set tax_reserve_bps=2000 where id=true;

-- Required packaging is cost-only even if it has a selling price and tax configured.
insert into churru_private.combo_consumables(combo_id,product_id,quantity) values('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000008',1);
update churru_private.products set sale_price_cents=9999,tax_rate_bps=1600,unit_cost_cents=50 where sku='PK-THERMAL';
select is(api.quote_cart(pg_temp.items())->>'total_cents','1500','Consumable prices and taxes never add customer charges');
select is(churru_private.build_quote(pg_temp.items())->'items'->0->>'cost_cents','350','Required packaging is included in cost');

-- Missing prices are unavailable, not silently treated as free items.
update churru_private.products set sale_price_cents=null where sku='CH-CHEESE';
select throws_ok($$select api.quote_cart(pg_temp.items())$$,'P0001','Product selling price is not configured','Unpriced selections cannot be quoted');
select is((select x->>'available' from jsonb_array_elements(api.get_menu()->'products') x where x->>'id'='20000000-0000-0000-0000-000000000001'),'false','Unpriced product is unavailable in the public menu');
update churru_private.products set sale_price_cents=0 where sku='CH-CHEESE';
select is(api.quote_cart(pg_temp.items())->>'total_cents','500','Explicit free product is different from a missing price');
update churru_private.products set sale_price_cents=500 where sku='CH-CHEESE';
update churru_private.combo_groups set allow_repeats=false where name='Churros';
update churru_private.products set sale_price_cents=700 where sku in ('CH-HAM-CHEESE','CH-GUAVA-CHEESE');
select is(churru_private.combo_min_price('30000000-0000-0000-0000-000000000001'),1700,'No-repeat minimum sums distinct cheapest choices');
update churru_private.combo_groups set allow_repeats=true where name='Churros';
update churru_private.products set sale_price_cents=500 where sku like 'CH-%';
update churru_private.combo_groups set selection_mode='fixed' where name='Salsas';
update churru_private.products set sale_price_cents=100 where sku='TEST-SAUCE';
select is(api.quote_cart(jsonb_set(pg_temp.items(),'{0,selections}',(pg_temp.items()->0->'selections')-2))->>'total_cents','1700','Fixed group product prices are included without a customer selection');
update churru_private.combo_groups set selection_mode='customer' where name='Salsas';
update churru_private.products set sale_price_cents=0 where sku='TEST-SAUCE';

-- Quotes are server-authoritative and accepted order snapshots never reprice.
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('pricing-inbound-001','+15550000001',now());
select api.bot_set_customer_name('pricing-name-001','+15550000001','Pricing customer');
select set_config('test.pricing_order',pg_temp.checkout('pricing-checkout-001',repeat('p',43))->>'order_id',true);
reset role;
select set_config('test.accepted_selections',(select selections::text from churru_private.order_items where order_id=current_setting('test.pricing_order')::uuid),true);
update churru_private.products set sale_price_cents=900,tax_rate_bps=1600 where sku='CH-CHEESE';
select is((select total_cents from churru_private.orders where id=current_setting('test.pricing_order')::uuid),1500,'Existing order total remains unchanged after a catalog edit');
select is((select selections::text from churru_private.order_items where order_id=current_setting('test.pricing_order')::uuid),current_setting('test.accepted_selections'),'Existing product price and tax snapshot remains unchanged');
select is(api.get_order_tracking(repeat('p',43))->>'total_cents','1500','Tracking uses accepted totals, not current catalog prices');
select ok(not (api.get_order_tracking(repeat('p',43))::text ~ 'unit_cost_cents|cost_cents|tax_reserve'),'Tracking never exposes costs or the internal reserve');
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select throws_ok($$select api.bot_create_order('pricing-stale-001','+15550000001',pg_temp.items(),current_setting('test.price_fingerprint'),'cash',repeat('q',43))$$,'22023','Quote changed; customer approval required','Checkout rejects a stale quote after product changes');
reset role;

-- Reserve is a report-only allocation from positive profit, not an expense or tax.
update churru_private.orders set status='completed',completed_at=now() where id=current_setting('test.pricing_order')::uuid;
set local role authenticated;
select pg_temp.owner_claims();
select is(api.admin_get_reports(current_date,current_date)->>'net_profit_estimate_cents','1150','Profit deducts actual item and consumable costs');
select is(api.admin_get_reports(current_date,current_date)->>'tax_reserve_estimate_cents','230','Internal reserve is 20 percent of positive profit, not sales');
select is(api.admin_get_reports(current_date,current_date)->>'available_after_reserve_cents','920','Available after reserve is separate from accounting profit');
select api.admin_record_expense('pricing-expense-001','other','Test operating expense',150,current_date);
select is(api.admin_get_reports(current_date,current_date)->>'tax_reserve_estimate_cents','200','Reserve accounts for operating expenses in the selected period');
select api.admin_configure_business('pricing-reserve-zero','{"tax_reserve_bps":0}');
select is(api.admin_get_reports(current_date,current_date)->>'tax_reserve_estimate_cents','0','Reserve can be disabled independently of product tax');
select api.admin_configure_business('pricing-reserve-reset','{"tax_reserve_bps":2000}');
select api.admin_record_expense('pricing-expense-loss','other','Loss test',2000,current_date);
select is(api.admin_get_reports(current_date,current_date)->>'tax_reserve_estimate_cents','0','A loss never generates a negative reserve');
select throws_ok($$select api.admin_configure_business('pricing-no-global-tax','{"tax_rate_bps":1600}')$$,'P0001','Unknown configuration field','Retired global tax input is rejected');
select throws_ok($$select api.admin_save_product('pricing-no-supplement',null,'{"supplement_cents":300}')$$,'P0001','Unknown product field','Retired supplement input is rejected');
select throws_ok($$select api.admin_save_combo('pricing-no-base-price',null,'{"base_price_cents":1500}','[]')$$,'P0001','Invalid combo configuration','Retired combo base price input is rejected');
reset role;
select ok(not has_function_privilege('anon','churru_private.product_total(integer,numeric,boolean)','EXECUTE'),'Anonymous callers cannot invoke internal price helpers');
select * from finish();
rollback;
