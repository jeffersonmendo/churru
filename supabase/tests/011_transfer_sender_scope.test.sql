begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
\ir fixtures/backend.inc

select ok(not exists(select 1 from pg_trigger where tgrelid='churru_private.payment_declarations'::regclass and tgname='remember_reported_payer'),'Declarations no longer overwrite a customer-level sender default');
set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.sender_a',api.admin_create_manual_order('sender-a-001','+15550000001',pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint','zelle',repeat('F',43),'Alice')->>'order_id',true);
select set_config('test.sender_b',api.admin_create_manual_order('sender-b-001','+15550000002',pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint','zelle',repeat('G',43),'Bob')->>'order_id',true);
reset role;
-- Reproduce old arbitrary sender references without rewriting real payment records.
update churru_private.customers set last_reported_payer='Legacy A',last_verified_payer='Verified A' where whatsapp_phone='+15550000001';
update churru_private.customers set last_reported_payer='Legacy B',last_verified_payer='Verified B' where whatsapp_phone='+15550000002';
set local role authenticated;
select pg_temp.owner_claims();
select lives_ok($$select api.admin_record_zelle_declaration('sender-declare-001',current_setting('test.sender_a')::uuid,'asdasd',1500)$$,'A different transfer sender is editable for this declaration');
select is(api.admin_get_order(current_setting('test.sender_a')::uuid)->'declarations'->0->>'payer_name','asdasd','Sender override is retained only on its declaration');
select is(api.admin_find_customer('+15550000001')->>'name','Alice','Sender override never changes this customer name');
select is(api.admin_find_customer('+15550000002')->>'name','Bob','Sender override never changes another customer name');
select ok(not (api.admin_find_customer('+15550000001') ? 'last_reported_payer'),'Checkout lookup does not expose a historical reported sender as customer data');
select is(api.admin_get_order(current_setting('test.sender_a')::uuid)->'customer'->>'last_reported_payer','Legacy A','Declaring a transfer no longer updates even the legacy sender reference');
select is(api.admin_get_order(current_setting('test.sender_b')::uuid)->'customer'->>'last_reported_payer','Legacy B','Another customer legacy reference is untouched');
select is(api.admin_get_order(current_setting('test.sender_a')::uuid)->'customer'->>'last_verified_payer','Verified A','Unverified sender does not overwrite verified bank reference');
select is(jsonb_array_length(api.admin_get_order(current_setting('test.sender_a')::uuid)->'receipts'),0,'Remembering the customer name never verifies a payment');
select set_config('test.sender_next',api.admin_create_manual_order('sender-next-001','+15550000001',pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint','zelle',repeat('H',43))->>'order_id',true);
select is(api.admin_get_order(current_setting('test.sender_next')::uuid)->'customer'->>'name','Alice','Later order uses the configured customer identity, not the last sender');
select is((select o->'customer'->>'name' from jsonb_array_elements(api.admin_get_service()->'orders') o where o->>'id'=current_setting('test.sender_next')),'Alice','Service cards receive the configured customer name for later orders');
select is(jsonb_array_length(api.admin_get_order(current_setting('test.sender_next')::uuid)->'declarations'),0,'New order never inherits an earlier declaration');
reset role;
select * from finish();
rollback;
