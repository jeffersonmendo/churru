begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
\ir fixtures/backend.inc

set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.clock_order',api.admin_create_manual_order('clock-manual-001','+15550000001',pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint','cash',repeat('x',43),'Clock Customer')->>'order_id',true);
select api.admin_accept_manual_cash('clock-accept-001',current_setting('test.clock_order')::uuid);
select api.admin_advance_order('clock-prepare-001',current_setting('test.clock_order')::uuid,'preparing');
select set_config('test.clock_service',api.admin_get_service()::text,true);
reset role;
select is((select (o->>'preparation_started_at')::timestamptz from jsonb_array_elements(current_setting('test.clock_service')::jsonb->'orders') o where o->>'id'=current_setting('test.clock_order')),
  (select preparation_started_at from churru_private.orders where id=current_setting('test.clock_order')::uuid),'Service clock uses the actual preparation start');

set local role authenticated;
select pg_temp.owner_claims();
select api.admin_advance_order('clock-pack-001',current_setting('test.clock_order')::uuid,'packing');
select set_config('test.clock_service',api.admin_get_service()::text,true);
set local request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000002"}';
select set_config('test.clock_kitchen',api.admin_get_kitchen()::text,true);
select throws_ok($$select api.admin_get_order(current_setting('test.clock_order')::uuid)$$,'42501','Staff permission required','Kitchen cannot open the full financial order RPC');
reset role;
select is((select (o->>'packing_at')::timestamptz from jsonb_array_elements(current_setting('test.clock_service')::jsonb->'orders') o where o->>'id'=current_setting('test.clock_order')),
  (select packing_at from churru_private.orders where id=current_setting('test.clock_order')::uuid),'Service clock uses the actual packing start');
select is((select (o->>'packing_at')::timestamptz from jsonb_array_elements(current_setting('test.clock_kitchen')::jsonb->'queue') o where o->>'id'=current_setting('test.clock_order')),
  (select packing_at from churru_private.orders where id=current_setting('test.clock_order')::uuid),'Kitchen receives the same true stage clock');
select ok(not (current_setting('test.clock_kitchen') ~ 'whatsapp_phone|payer|tracking|balance_due|total_cents'),'Stage clocks do not expose private data to kitchen');
select ok(churru_private.issue_message('payment_missing',42,1500) like '%Pedido #00042%','Payment reports use the same five-digit public number');
select ok(churru_private.operational_issue_message('packing_issue',42,'packing') like '%Pedido #00042%','Operational reports use the same public number');
select ok(churru_private.issue_message('payment_missing',100000,1500) like '%Pedido #100000%','Public formatting never truncates a larger sequence number');
select is((select o->'customer'->>'name' from jsonb_array_elements(current_setting('test.clock_kitchen')::jsonb->'queue') o where o->>'id'=current_setting('test.clock_order')),
  'Clock Customer','Kitchen cards receive only the customer name as shared operational identity');
select * from finish();
rollback;
