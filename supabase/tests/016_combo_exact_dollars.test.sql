begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
set local timezone='America/Los_Angeles';
grant usage on schema extensions to anon,authenticated,service_role;
select no_plan();
\ir fixtures/backend.inc

-- Reproduce the reported Duo: four $5 churros plus two $5 drinks = $30.
update churru_private.combo_groups set quantity=quantity*2 where combo_id='30000000-0000-0000-0000-000000000001';
create function pg_temp.duo(p_qty integer default 1,p_drink uuid default '20000000-0000-0000-0000-000000000004')
returns jsonb language sql as $$
  select jsonb_set(jsonb_set(pg_temp.items(p_drink,p_qty),'{0,selections}',
    (select jsonb_agg(jsonb_set(x,'{quantity}',to_jsonb((x->>'quantity')::integer*2)))
      from jsonb_array_elements(pg_temp.items(p_drink,p_qty)->0->'selections') x)), '{0,quantity}',to_jsonb(p_qty))
$$;
grant execute on function pg_temp.duo(integer,uuid) to anon,authenticated,service_role;
select is(api.quote_cart(pg_temp.duo())->>'total_cents','3000','Reported Duo starts at exactly $30');
select set_config('test.dollar_before',api.quote_cart(pg_temp.duo())->>'fingerprint',true);
update churru_private.combos set price_adjustment_cents=-200 where id='30000000-0000-0000-0000-000000000001';
select is(api.quote_cart(pg_temp.duo())->>'total_cents','2800','Reported -$2 changes $30 to exactly $28, not a rounded percentage');
select is(churru_private.combo_min_price('30000000-0000-0000-0000-000000000001'),2800,'Catalog minimum applies the same exact dollar adjustment');
select is(api.quote_cart(pg_temp.duo(2))->>'total_cents','5600','Exact discount applies once per combo, not once per cart');
select is(api.quote_cart(pg_temp.duo())->>'price_adjustment_cents','-200','Quote exposes the explicit adjustment separately');
select is(api.quote_cart(pg_temp.duo(2))->>'price_adjustment_cents','-400','Cart adjustment multiplies by combo quantity');
select is(api.quote_cart(pg_temp.duo())->'items'->0->>'price_adjustment_cents','-200','Item snapshots carry the per-combo dollar amount');
select is(api.quote_cart(pg_temp.duo())->'items'->0->>'price_adjustment_bps','0','Dollar adjustment never approximates a percentage');
select is(api.quote_cart(pg_temp.duo())->'items'->0->'selections'->0->>'unit_total_cents','500','Product unit price is not rounded to allocate a combo discount');
select isnt(api.quote_cart(pg_temp.duo())->>'fingerprint',current_setting('test.dollar_before'),'Dollar edits invalidate previous approvals');
select is(api.quote_cart(pg_temp.duo(1,'20000000-0000-0000-0000-000000000007'))->>'total_cents','3400','Premium options still receive exactly $2 off, not a larger percentage discount');
select is(churru_private.build_quote(pg_temp.duo())->'items'->0->>'cost_cents','600','Dollar discounts do not reduce real component costs');
select is((select x->>'price_adjustment_cents' from jsonb_array_elements(api.get_menu()->'combos') x where x->>'id'='30000000-0000-0000-0000-000000000001'),'-200','Public menu includes the exact adjustment for draft receipts');

update churru_private.products set tax_rate_bps=1600 where sku='CH-CHEESE';
select is(api.quote_cart(pg_temp.duo())->>'total_cents','3120','Exact dollars are subtracted after added product taxes ($33.20 minus $2)');
select is(api.quote_cart(pg_temp.duo())->>'tax_cents','320','Post-tax dollar adjustment never silently changes configured product taxes');
select is(api.quote_cart(pg_temp.duo())->>'subtotal_cents','3000','Product subtotal and post-tax adjustment remain separate receipt lines');
select is(api.quote_cart(pg_temp.duo())->'items'->0->>'unit_price_cents','3120','Final combo total includes the exact adjustment');
update churru_private.products set tax_rate_bps=1000,tax_inclusive=true where sku='DR-COKE';
select is(api.quote_cart(pg_temp.duo())->>'total_cents','3120','Mixed included and added taxes still receive exactly $2 off the final amount');
select is(api.quote_cart(pg_temp.duo())->>'tax_cents','410','Included tax remains the accepted per-product tax amount');
update churru_private.combos set price_adjustment_cents=200 where id='30000000-0000-0000-0000-000000000001';
select is(api.quote_cart(pg_temp.duo())->>'total_cents','3520','Positive dollars add exactly $2 to the tax-inclusive combo total');
select throws_ok($$update churru_private.combos set price_adjustment_bps=1000 where id='30000000-0000-0000-0000-000000000001'$$,'23514',null,'Database rejects simultaneous dollar and percentage rules');
update churru_private.combos set price_adjustment_cents=-200 where id='30000000-0000-0000-0000-000000000001';

set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('dollars-inbound-001','+15550000001',now());
select api.bot_set_customer_name('dollars-name-001','+15550000001','Dollar customer');
select set_config('test.dollar_order',api.bot_create_order('dollars-order-001','+15550000001',pg_temp.duo(),api.quote_cart(pg_temp.duo())->>'fingerprint','cash',repeat('d',43))->>'order_id',true);
select set_config('test.dollar_context',api.bot_customer_context('+15550000001')::text,true);
reset role;
select is((select price_adjustment_cents from churru_private.order_items where order_id=current_setting('test.dollar_order')::uuid),-200,'Accepted item preserves the exact dollar rule');
select is((select price_adjustment_cents from churru_private.orders where id=current_setting('test.dollar_order')::uuid),-200,'Accepted order preserves the aggregate dollar adjustment');
select is(api.get_order_tracking(repeat('d',43))->'items'->0->>'price_adjustment_cents','-200','Tracking receipts expose the accepted adjustment line');
select is(api.get_order_tracking(repeat('d',43))->>'price_adjustment_cents','-200','Tracking aggregate reconciles subtotal, taxes and exact dollars');
select is(current_setting('test.dollar_context')::jsonb->'orders'->0->'items'->0->>'price_adjustment_cents','-200','Recovered WhatsApp receipt retains the exact accepted adjustment');
select ok(not ((api.get_order_tracking(repeat('d',43))->'items')::text ~ 'unit_cost_cents|cost_cents|tax_reserve'),'Dollar receipt reveals no internal costs');
select is((select reserved from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001'),4,'Exact dollar discount still reserves four full churros');
update churru_private.combos set price_adjustment_cents=300 where id='30000000-0000-0000-0000-000000000001';
select is(api.get_order_tracking(repeat('d',43))->>'total_cents','3120','Catalog edits never reprice an accepted exact-dollar order');
select is(api.get_order_tracking(repeat('d',43))->'items'->0->>'price_adjustment_cents','-200','Historical receipt never adopts a new catalog adjustment');
update churru_private.orders set status='completed',completed_at=now() where id=current_setting('test.dollar_order')::uuid;
set local role authenticated;
select pg_temp.owner_claims();
select is(api.admin_get_reports(current_date,current_date)->>'sales_ex_tax_cents','2710','Financial sales include the real dollar discount, excluding unchanged product taxes');
select is(api.admin_get_reports(current_date,current_date)->>'net_profit_estimate_cents','2110','Financial profit deducts exact dollar adjustment and real costs');
reset role;

update churru_private.combos set price_adjustment_cents=-4000 where id='30000000-0000-0000-0000-000000000001';
select throws_ok($$select api.quote_cart(pg_temp.duo())$$,'P0001','Combo adjustment exceeds total','Excessive discounts never produce a negative combo');
select is(churru_private.combo_min_price('30000000-0000-0000-0000-000000000001'),null::integer,'Invalid discounted minimum is not advertised as a negative selling price');
select is(churru_private.combo_available('30000000-0000-0000-0000-000000000001'),false,'Later product edits cannot leave an invalid discounted combo available');
update churru_private.combos set price_adjustment_cents=-3320 where id='30000000-0000-0000-0000-000000000001';
select throws_ok($$select api.quote_cart(pg_temp.duo())$$,'P0001','Order total must be positive','A post-tax dollar discount cannot create a zero-total order');
update churru_private.combos set price_adjustment_cents=0,price_adjustment_bps=-1000 where id='30000000-0000-0000-0000-000000000001';
select is(api.quote_cart(pg_temp.duo())->>'total_cents','2988','Independent percentage pricing retains its original before-tax behavior');
select * from finish();
rollback;
