begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
\ir fixtures/backend.inc

set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.combo_order',api.admin_create_manual_order(
  'combo-content-order','+15550000001',pg_temp.items('20000000-0000-0000-0000-000000000004',2),
  api.quote_cart(pg_temp.items('20000000-0000-0000-0000-000000000004',2))->>'fingerprint',
  'cash',repeat('z',43),'Combo Customer')->>'order_id',true);
select api.admin_accept_manual_cash('combo-content-accept',current_setting('test.combo_order')::uuid);
select set_config('test.combo_service',api.admin_get_service()::text,true);
set local request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000002"}';
select set_config('test.combo_kitchen',api.admin_get_kitchen()::text,true);
reset role;

select is((select (i->>'quantity')::integer from jsonb_array_elements(current_setting('test.combo_service')::jsonb->'orders') o,
  jsonb_array_elements(o->'items') i where o->>'id'=current_setting('test.combo_order')),2,'Service keeps the number of combos, not only flattened products');
select is((select i->>'combo_name' from jsonb_array_elements(current_setting('test.combo_kitchen')::jsonb->'queue') o,
  jsonb_array_elements(o->'items') i where o->>'id'=current_setting('test.combo_order')),
  'Combo Churru','Kitchen receives the historical combo name');
select ok((select bool_and(c->>'order_item_id'=i->>'id')
  from jsonb_array_elements(current_setting('test.combo_kitchen')::jsonb->'queue') o,
  jsonb_array_elements(o->'items') i,jsonb_array_elements(o->'components') c
  where o->>'id'=current_setting('test.combo_order')),'Kitchen components link to their own combo line');
select ok((select bool_and(c->>'order_item_id'=i->>'id')
  from jsonb_array_elements(current_setting('test.combo_service')::jsonb->'orders') o,
  jsonb_array_elements(o->'items') i,jsonb_array_elements(o->'components') c
  where o->>'id'=current_setting('test.combo_order')),'Service components link to their own combo line');
select ok(not (current_setting('test.combo_kitchen') ~ 'whatsapp_phone|payer|tracking|balance_due|price|cost|total_cents'),
  'Combo context never exposes financial or private customer data to kitchen');
select is((select sum((c->>'quantity')::integer)::integer
  from jsonb_array_elements(current_setting('test.combo_kitchen')::jsonb->'queue') o,jsonb_array_elements(o->'components') c
  where o->>'id'=current_setting('test.combo_order') and c->>'category'='churros'),4,
  'Historical quantities remain totals; presentation alone splits them per combo');
select * from finish();
rollback;
