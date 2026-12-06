begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
\ir fixtures/backend.inc
select is(api.quote_cart(pg_temp.items('20000000-0000-0000-0000-000000000004',2))->>'total_cents','3000','Multiple combos are priced by quantity');
select is(api.quote_cart(jsonb_set(pg_temp.items(),'{0,selections}',jsonb_build_array(
  jsonb_set(pg_temp.items()->0->'selections'->0,'{quantity}','1'),
  jsonb_set(jsonb_set(pg_temp.items()->0->'selections'->0,'{quantity}','1'),'{product_id}','"20000000-0000-0000-0000-000000000002"'),
  pg_temp.items()->0->'selections'->1,pg_temp.items()->0->'selections'->2)))->>'total_cents','1500','Two different churro selections satisfy the same group');

select ok(exists(select 1 from cron.job where jobname='churru-expire-reservations' and active and schedule='* * * * *'),'Reservation expiration is actually scheduled every minute');
select ok(not has_function_privilege('anon','churru_private.expire_reservations(integer)','EXECUTE') and not has_function_privilege('authenticated','churru_private.expire_reservations(integer)','EXECUTE'),'Internal scheduler function is not callable by clients');
update churru_private.products set tax_rate_bps=1000 where sale_price_cents>0;
select is(api.quote_cart(pg_temp.items())->>'tax_cents','150','Tax-exclusive pricing is calculated in cents');
select is(api.quote_cart(pg_temp.items())->>'total_cents','1650','Exclusive tax appears in accepted total');
update churru_private.products set tax_inclusive=true where sale_price_cents>0;
select is(api.quote_cart(pg_temp.items())->>'total_cents','1500','Inclusive pricing preserves the displayed total');
select is(api.quote_cart(pg_temp.items())->>'subtotal_cents','1365','Inclusive subtotal separates tax from revenue');
update churru_private.products set tax_rate_bps=0,tax_inclusive=false where id is not null;
select set_config('test.cost_fingerprint',api.quote_cart(pg_temp.items())->>'fingerprint',true);
update churru_private.products set unit_cost_cents=110 where id='20000000-0000-0000-0000-000000000001';
select is(api.quote_cart(pg_temp.items())->>'fingerprint',current_setting('test.cost_fingerprint'),'Private cost changes do not leak into the customer approval fingerprint');
update churru_private.products set unit_cost_cents=100 where id='20000000-0000-0000-0000-000000000001';
update churru_private.combo_groups set allow_repeats=false where id='40000000-0000-0000-0000-000000000001';
select throws_ok($$select api.quote_cart(pg_temp.items())$$,'P0001','Repeated selections are not allowed','No-repeat combo rule is enforced');
update churru_private.combo_groups set allow_repeats=true where id='40000000-0000-0000-0000-000000000001';
update churru_private.combo_groups set selection_mode='fixed' where id='40000000-0000-0000-0000-000000000003';
select is(api.quote_cart(jsonb_set(pg_temp.items(),'{0,selections}',(pg_temp.items()->0->'selections')-2))->>'total_cents','1500','Fixed sauce group is filled by the server without a customer choice');
update churru_private.combo_groups set selection_mode='customer' where id='40000000-0000-0000-0000-000000000003';

set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('edge-message-001','+15550000001',now()-interval '25 hours');
select api.bot_receive_message('edge-message-001','+15550000001',now());
select set_config('test.name_customer',api.bot_set_customer_name('customer-name-001','+15550000001','Test customer')->>'customer_id',true);
reset role;
select ok((select last_inbound_at<now()-interval '24 hours' from churru_private.customers where whatsapp_phone='+15550000001'),'Duplicate webhook cannot extend the messaging window');
select lives_ok($$select api.create_cart(repeat('j',43),pg_temp.items())$$,'A valid cart is exported');
select lives_ok($$select api.create_cart(repeat('j',43),pg_temp.items())$$,'Cart export can be retried within the same transaction');
select is((select count(*)::integer from churru_private.analytics_events where kind='cart_created'),1,'Cart retry does not duplicate funnel events');
update churru_private.products set active=false where id='20000000-0000-0000-0000-000000000001';
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select is(api.bot_claim_cart('+15550000001',repeat('j',43))->>'needs_revision','true','Bot recovers original bag even if a product was deactivated');
reset role;
update churru_private.products set active=true where id='20000000-0000-0000-0000-000000000001';

-- Fail on the final component and prove that earlier components were not held.
update churru_private.stock set on_hand=0 where product_id='20000000-0000-0000-0000-000000000099';
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select throws_ok($$select pg_temp.checkout('shortage-order-001',repeat('s',43))$$,'P0001','Insufficient inventory','An incomplete component set cannot be reserved');
reset role;
select is((select count(*)::integer from churru_private.orders),0,'Failed reservation leaves no order');
select is((select sum(reserved)::integer from churru_private.stock),0,'Failed reservation leaves no partial stock holds');
select is((select count(*)::integer from churru_private.inventory_movements),0,'Failed reservation leaves no journal artifacts');
update churru_private.stock set on_hand=2 where product_id='20000000-0000-0000-0000-000000000099';
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select set_config('test.held_order',pg_temp.checkout('held-order-001',repeat('h',43),'zelle')->>'order_id',true);
reset role;
select is(api.get_menu()->'business'->>'status','temporarily_unavailable','All sauce units reserved is temporary unavailability, not definitive sellout');
set local role authenticated;
select pg_temp.owner_claims();
select lives_ok($$select api.admin_cancel_order('release-held-001',current_setting('test.held_order')::uuid,'Customer changed mind',false,'customer_request')$$,'Unpaid cancellation releases all held components');
reset role;
select is(api.get_menu()->'business'->>'status','open','Released units restore menu availability automatically');

-- A late verified payment cannot be accepted until all stock is re-acquired.
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select set_config('test.late_order',pg_temp.checkout('late-order-edge-001',repeat('l',43),'zelle')->>'order_id',true);
reset role;
update churru_private.orders set reservation_expires_at=now()-interval '1 minute' where id=current_setting('test.late_order')::uuid;
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select set_config('test.late_declaration',api.bot_declare_zelle('late-declaration-edge-001','+15550000001',current_setting('test.late_order')::uuid,'Late Payer',1500)->>'declaration_id',true);
reset role;
set local role authenticated;
select pg_temp.owner_claims();
select lives_ok($$select api.admin_record_payment('verify-late-edge-001',current_setting('test.late_order')::uuid,1500,current_setting('test.late_declaration')::uuid,'Late Payer',(now() at time zone 'America/Los_Angeles')::date)$$,'Late verified funds are recorded without automatic acceptance');
reset role;
update churru_private.stock set on_hand=0 where product_id='20000000-0000-0000-0000-000000000099';
set local role authenticated;
select pg_temp.owner_claims();
select throws_ok($$select api.admin_resolve_payment_review('late-accept-fail-001',current_setting('test.late_order')::uuid,'accept','Review completed')$$,'P0001','Inventory unavailable; arrange refund or substitution','Late acceptance cannot oversell released units');
reset role;
select is((select sum(reserved)::integer from churru_private.stock),0,'Failed late re-acquisition is all-or-nothing');
update churru_private.stock set on_hand=10 where product_id='20000000-0000-0000-0000-000000000099';
set local role authenticated;
select pg_temp.owner_claims();
select lives_ok($$select api.admin_resolve_payment_review('late-accept-success-001',current_setting('test.late_order')::uuid,'accept','Stock checked and transfer verified')$$,'Owner may accept late paid order after restoring all stock');
select is(api.admin_get_order(current_setting('test.late_order')::uuid)->>'status','confirmed','Resolved late paid order becomes confirmed');
select lives_ok($$select api.admin_get_dashboard()$$,'Dashboard composes current operational metrics');
select lives_ok($$select api.admin_get_customer(current_setting('test.name_customer')::uuid)$$,'Customer profile includes recurrence and product metrics');
reset role;

-- Unknown notification outcomes require reconciliation rather than a blind retry.
update churru_private.customers set last_inbound_at=now();
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select set_config('test.edge_notifications',api.worker_claim_notifications(100)::text,true);
reset role;
update churru_private.notification_outbox set lease_until=now()-interval '1 second' where status='processing';
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select is(api.worker_claim_notifications(100),'[]'::jsonb,'Expired delivery leases are not blindly resent');
reset role;
select ok(exists(select 1 from churru_private.notification_outbox where status='uncertain'),'Lost sender leases are flagged for human reconciliation');
set local role authenticated;
select pg_temp.owner_claims();
select lives_ok($$select api.admin_resolve_notification('resolve-unknown-001',(current_setting('test.edge_notifications')::jsonb->0->>'notification_id')::uuid,'retry','Provider checked: message was not delivered')$$,'Owner can authorize a retry after checking the provider');
reset role;
select * from finish();
rollback;
