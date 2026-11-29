begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- All fixture writes roll back. The seed remains closed and contains no users.
insert into auth.users(id,email) values
 ('a0000000-0000-0000-0000-000000000001','owner@example.test'),
 ('a0000000-0000-0000-0000-000000000002','kitchen@example.test'),
 ('a0000000-0000-0000-0000-000000000003','pickup@example.test'),
 ('a0000000-0000-0000-0000-000000000004','outsider@example.test');
insert into churru_private.admin_members(user_id,role) values
 ('a0000000-0000-0000-0000-000000000001','owner'),
 ('a0000000-0000-0000-0000-000000000002','kitchen'),
 ('a0000000-0000-0000-0000-000000000003','pickup');

select ok(not exists(select 1 from pg_tables where schemaname='churru_private' and not rowsecurity),'RLS enabled on every domain table');
select ok(not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='churru_private' and c.relkind='r' and not c.relforcerowsecurity),'RLS forced on every domain table');
select ok(not exists(select 1 from pg_tables where schemaname='churru_private' and (has_table_privilege('anon',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('service_role',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE'))),'No API role has direct domain table privileges');
select ok(not (select rolbypassrls or rolcanlogin from pg_roles where rolname='churru_api_owner'),'Executor cannot log in or bypass RLS');
select ok(not pg_has_role('authenticated','churru_api_owner','MEMBER') and not pg_has_role('anon','churru_api_owner','MEMBER') and not pg_has_role('service_role','churru_api_owner','MEMBER'),'API roles cannot assume the executor role');
select ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('api','churru_private') and not ('search_path=""'=any(p.proconfig))),'All functions pin an empty search_path');
select is(api.get_menu()->'business'->>'status','closed','Fresh database cannot accept purchases');

set local role anon;
select throws_ok($$select * from churru_private.orders$$,'42501',null,'Anonymous table read denied');
select throws_ok($$select api.admin_get_configuration()$$,'42501',null,'Anonymous admin RPC denied');
select throws_ok($$select api.worker_expire_reservations()$$,'42501',null,'Anonymous worker RPC denied');
select throws_ok($$select api.bot_customer_context('+15550000001')$$,'42501',null,'Anonymous bot RPC denied');
select lives_ok($$select api.get_menu()$$,'Public menu works without a customer account');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000004"}';
select throws_ok($$select api.admin_get_configuration()$$,'42501','Staff permission required','Signed-in stranger cannot administer');
select throws_ok($$select * from churru_private.customers$$,'42501',null,'Signed-in stranger cannot read customer data');
reset role;

\ir fixtures/catalog.inc

-- Configure a complete TEST catalog, not a production sauce decision.
insert into churru_private.products(id,category_id,sku,name,unit_cost_cents) values
 ('20000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000003','TEST-SAUCE','Test sauce',25);
insert into churru_private.combo_options(group_id,product_id) values('40000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000099');
update churru_private.products set unit_cost_cents=100 where sku like 'CH-%';
update churru_private.products set unit_cost_cents=50 where sku like 'DR-%';
update churru_private.combos set active=(id='30000000-0000-0000-0000-000000000001');
insert into churru_private.stock(product_id,on_hand) select id,1000 from churru_private.products on conflict(product_id) do update set on_hand=1000;
update churru_private.business_settings set launch_ready=true,tax_rate_bps=0,tax_inclusive=false,operating_mode='open',max_wait_minutes=480;
insert into churru_private.business_hours(weekday,opens_at,closes_at) select d,'00:00','23:59:59.999999' from generate_series(0,6) d;
update churru_private.payment_methods set enabled=true,recipient='Test business',identifier='test@example.test';

create function pg_temp.items(p_drink uuid default '20000000-0000-0000-0000-000000000004',p_quantity integer default 1)
returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('combo_id','30000000-0000-0000-0000-000000000001','quantity',p_quantity,
  'selections',jsonb_build_array(
    jsonb_build_object('group_id','40000000-0000-0000-0000-000000000001','product_id','20000000-0000-0000-0000-000000000001','quantity',2),
    jsonb_build_object('group_id','40000000-0000-0000-0000-000000000002','product_id',p_drink,'quantity',1),
    jsonb_build_object('group_id','40000000-0000-0000-0000-000000000003','product_id','20000000-0000-0000-0000-000000000099','quantity',2)))) $$;
create function pg_temp.checkout(p_key text,p_token text,p_method text default 'cash',p_phone text default '+15550000001')
returns jsonb language sql as $$ select api.bot_create_order(p_key,p_phone,pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint',p_method,p_token) $$;
create function pg_temp.owner_claims() returns text language sql as $$select set_config('request.jwt.claims','{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000001"}',true)$$;
grant execute on function pg_temp.items(uuid,integer),pg_temp.checkout(text,text,text,text),pg_temp.owner_claims() to anon,authenticated,service_role;

select is(api.quote_cart(pg_temp.items())->>'total_cents','1500','Base combo is server-priced at 1500 cents');
select is(api.quote_cart(pg_temp.items('20000000-0000-0000-0000-000000000007'))->>'total_cents','1800','Special drink adds 300 cents');
select ok(not (api.quote_cart(pg_temp.items())->'items'->0 ? 'cost_cents'),'Public quote hides costs');
select ok(not (api.quote_cart(pg_temp.items()) ? 'components'),'Public quote hides inventory internals');
select throws_ok($$select api.quote_cart('[]')$$,'P0001','Items must contain between 1 and 50 combo lines','Empty purchase rejected');
select throws_ok($$select api.quote_cart(jsonb_set(pg_temp.items(),'{0,selections,0,quantity}','1'))$$,'P0001','Selection quantity does not match combo group','Missing component rejected');
select throws_ok($$select api.quote_cart(jsonb_set(pg_temp.items(),'{0,selections,0,product_id}','"20000000-0000-0000-0000-000000000004"'))$$,'P0001','Selected product unavailable','Product from another group rejected');
select throws_ok($$select api.create_cart('guessable',pg_temp.items())$$,'P0001','Invalid bearer token','Low-length bearer token rejected');
select lives_ok($$select api.create_cart(repeat('w',43),pg_temp.items())$$,'Web cart created without reserving');
select is((select sum(reserved)::integer from churru_private.stock),0,'Cart does not reserve stock');
select is(api.get_menu()->'business'->>'status','open','Fully configured business opens');

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(api.bot_receive_message('message-test-001','+15550000001',now())->>'duplicate','false','New provider message is recorded');
select is(api.bot_receive_message('message-test-001','+15550000001',now())->>'duplicate','true','Webhook retry is deduplicated');
select lives_ok($$select api.bot_receive_message('message-test-002','+15550000002',now())$$,'Second customer supported');
select lives_ok($$select api.bot_claim_cart('+15550000001',repeat('w',43))$$,'Bot imports the web cart');
select throws_ok($$select api.bot_claim_cart('+15550000002',repeat('w',43))$$,'P0001','Cart unavailable','Claimed cart cannot be taken by another customer');
select is(api.bot_save_session('+15550000001',1,'cart','{}')->>'version','2','Session version increments');
select throws_ok($$select api.bot_save_session('+15550000001',1,'cart','{}')$$,'40001','Session version conflict','Stale bot state cannot overwrite newer state');
select throws_ok($$select api.bot_create_order('changed-quote-001','+15550000001',pg_temp.items(),'old','cash',repeat('x',43))$$,'22023','Quote changed; customer approval required','Stale prices require explicit reapproval');
select set_config('test.cash_order',(pg_temp.checkout('cash-order-001',repeat('a',43))->>'order_id'),true);
select is(pg_temp.checkout('cash-order-001',repeat('a',43))->>'order_id',current_setting('test.cash_order'),'Repeated checkout returns the same order');
select throws_ok($$select pg_temp.checkout('cash-order-001',repeat('b',43))$$,'22023','Idempotency key reused with different request','Key cannot be reused for another request');
reset role;
select is((select reserved from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001'),2,'Only one reservation exists after retry');
select is((select status from churru_private.orders where id=current_setting('test.cash_order')::uuid),'awaiting_payment','Cash is not accepted before customer confirmation');
select is(api.get_order_tracking(repeat('a',43))->>'payment_method','cash','Bearer tracking retrieves only its order');
select ok(not (api.get_order_tracking(repeat('a',43)) ? 'customer'),'Tracking never exposes customer profile');
select ok(not (api.get_order_tracking(repeat('a',43)) ? 'payment_instructions'),'Tracking never exposes bank instructions');
select throws_ok($$select api.get_order_tracking(repeat('z',43))$$,'P0002','Tracking link unavailable','Unknown bearer cannot enumerate orders');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select throws_ok($$select api.bot_confirm_cash('wrong-customer-001','+15550000002',current_setting('test.cash_order')::uuid)$$,'P0001','Order unavailable','Customer cannot act on someone else\x27s order');
select lives_ok($$select api.bot_confirm_cash('cash-confirm-001','+15550000001',current_setting('test.cash_order')::uuid)$$,'Customer accepts cash order');
select lives_ok($$select api.bot_arrive('arrive-early-001','+15550000001',current_setting('test.cash_order')::uuid,'Blue sedan')$$,'Arrival can be recorded before food is ready');
reset role;
select is((select reserved from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001'),0,'Acceptance removes reserved units');
select is((select committed from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001'),2,'Acceptance commits the same units');
set local role authenticated;
select pg_temp.owner_claims();
select throws_ok($$select api.admin_advance_order('skip-state-001',current_setting('test.cash_order')::uuid,'ready')$$,'P0001','Invalid kitchen transition','Kitchen cannot skip required transitions');
select lives_ok($$select api.admin_advance_order('prepare-001',current_setting('test.cash_order')::uuid,'preparing')$$,'Kitchen starts preparation');
select lives_ok($$select api.admin_advance_order('prepare-001',current_setting('test.cash_order')::uuid,'preparing')$$,'Preparation retry is harmless');
select lives_ok($$select api.admin_advance_order('packing-001',current_setting('test.cash_order')::uuid,'packing')$$,'Kitchen moves to packing');
select lives_ok($$select api.admin_advance_order('ready-001',current_setting('test.cash_order')::uuid,'ready')$$,'Kitchen marks order ready');
select throws_ok($$select api.admin_advance_order('unpaid-delivery-001',current_setting('test.cash_order')::uuid,'delivered')$$,'P0001','Collect outstanding payment before delivery','Unpaid cash order cannot be delivered');
select lives_ok($$select api.admin_record_payment('collect-cash-001',current_setting('test.cash_order')::uuid,1500)$$,'Cash collection recorded');
select lives_ok($$select api.admin_record_payment('collect-cash-001',current_setting('test.cash_order')::uuid,1500)$$,'Cash retry does not collect twice');
select throws_ok($$select api.admin_record_payment('collect-cash-again',current_setting('test.cash_order')::uuid,1500)$$,'P0001','Collect the exact outstanding cash balance','New key cannot collect an already paid cash order');
select lives_ok($$select api.admin_advance_order('deliver-001',current_setting('test.cash_order')::uuid,'delivered')$$,'Paid ready order can be delivered');
reset role;
select is((select on_hand from churru_private.stock where product_id='20000000-0000-0000-0000-000000000001'),998,'Preparation and delivery decrement physical stock only once');
select is((select count(*)::integer from churru_private.payment_receipts where order_id=current_setting('test.cash_order')::uuid),1,'One receipt exists after payment retry');
select is((select cost_cents from churru_private.orders where id=current_setting('test.cash_order')::uuid),300,'Order cost snapshot includes both sauces');

-- Zelle declarations never verify themselves.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select set_config('test.zelle_order',(pg_temp.checkout('zelle-order-001',repeat('b',43),'zelle')->>'order_id'),true);
select set_config('test.declaration',(api.bot_declare_zelle('declare-001','+15550000001',current_setting('test.zelle_order')::uuid,'Jane Doe',1500)->>'declaration_id'),true);
select throws_ok($$select api.bot_change_payment_method('change-after-declaration','+15550000001',current_setting('test.zelle_order')::uuid,'cash')$$,'P0001','Payment method requires administrative review','Declared transfer cannot silently switch to cash');
reset role;
select is((select kitchen_status from churru_private.orders where id=current_setting('test.zelle_order')::uuid),'not_queued','Declared Zelle does not enter kitchen');
select is((select count(*)::integer from churru_private.payment_receipts where order_id=current_setting('test.zelle_order')::uuid),0,'Declaration is not a receipt');
set local role authenticated;
select pg_temp.owner_claims();
select throws_ok($$select api.admin_cancel_order('cancel-review-001',current_setting('test.zelle_order')::uuid,'Test')$$,'P0001','Resolve declared payment through payment review before cancellation','Declared payment cannot be silently released');
select lives_ok($$select api.admin_record_payment('verify-zelle-001',current_setting('test.zelle_order')::uuid,1500,current_setting('test.declaration')::uuid,'Jane Doe',(now() at time zone 'America/Los_Angeles')::date)$$,'Owner verifies actual Zelle funds');
reset role;
select is((select status from churru_private.orders where id=current_setting('test.zelle_order')::uuid),'confirmed','Verified exact Zelle accepts order');
select is((select last_verified_payer from churru_private.customers where whatsapp_phone='+15550000001'),'Jane Doe','Only verified payer is saved for reuse');
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select set_config('test.duplicate_order',(pg_temp.checkout('zelle-order-002',repeat('c',43),'zelle','+15550000002')->>'order_id'),true);
select set_config('test.duplicate_declaration',(api.bot_declare_zelle('declare-002','+15550000002',current_setting('test.duplicate_order')::uuid,' jane   DOE ',1500)->>'declaration_id'),true);
reset role;
set local role authenticated;
select pg_temp.owner_claims();
select is(api.admin_record_payment('verify-duplicate-001',current_setting('test.duplicate_order')::uuid,1500,current_setting('test.duplicate_declaration')::uuid,' jane   DOE ',(now() at time zone 'America/Los_Angeles')::date)->>'requires_duplicate_review','true','Duplicate warning spans customers and normalizes payer spacing/case');
select lives_ok($$select api.admin_record_payment('verify-duplicate-ack',current_setting('test.duplicate_order')::uuid,1500,current_setting('test.duplicate_declaration')::uuid,' jane   DOE ',(now() at time zone 'America/Los_Angeles')::date,null,true)$$,'Owner can accept a legitimate equal transfer');
select lives_ok($$select api.admin_cancel_order('cancel-before-prep',current_setting('test.duplicate_order')::uuid,'Customer cancelled',false,'customer_request')$$,'Cancellation before preparation releases recoverable units');
select lives_ok($$select api.admin_record_refund('refund-cancelled-001',current_setting('test.duplicate_order')::uuid,1500,'Owner approved full refund before preparation',p_policy_exception=>true)$$,'Owner can explicitly approve a full refund exception before preparation');
select throws_ok($$select api.admin_record_refund('refund-twice-001',current_setting('test.duplicate_order')::uuid,1,'Invalid second refund')$$,'P0001','Refund exceeds received funds','Refund cannot exceed funds actually received');
select lives_ok($$select api.admin_advance_order('prepare-zelle-001',current_setting('test.zelle_order')::uuid,'preparing')$$,'Verified order starts preparation');
select lives_ok($$select api.admin_cancel_order('cancel-after-prep',current_setting('test.zelle_order')::uuid,'Prepared food cannot be recovered',true,'customer_request')$$,'No-show after preparation records a loss');
reset role;
select is((select count(*)::integer from churru_private.allocations where order_id=current_setting('test.zelle_order')::uuid and state='wasted'),3,'Prepared components become waste rather than available stock');
select is((select count(*)::integer from churru_private.inventory_movements where order_id=current_setting('test.zelle_order')::uuid and kind='waste'),3,'Waste journal records each consumed tracked component');

-- Expiration is atomic and a late declaration must not steal released stock.
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select set_config('test.expired_order',(pg_temp.checkout('expire-order-001',repeat('d',43),'zelle')->>'order_id'),true);
reset role;
update churru_private.orders set reservation_expires_at=now()-interval '1 minute' where id=current_setting('test.expired_order')::uuid;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(api.worker_expire_reservations()->>'expired','1','Unpaid reservation expires');
select is(api.worker_expire_reservations()->>'expired','0','Expiration retry does not release twice');
select is(api.bot_declare_zelle('late-declare-001','+15550000001',current_setting('test.expired_order')::uuid,'Late Payer',1500)->>'late','true','Late declaration is explicitly flagged for review');
reset role;
select is((select count(*)::integer from churru_private.allocations where order_id=current_setting('test.expired_order')::uuid and state='reserved'),0,'Late declaration does not re-reserve without review');
update churru_private.orders set review_due_at=now()-interval '1 minute' where id=current_setting('test.expired_order')::uuid;
set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select is(api.worker_expire_reservations()->>'reviews_escalated','1','Overdue payment review is escalated');
select is(api.worker_expire_reservations()->>'reviews_escalated','0','Review escalation is deduplicated');
reset role;
select is((select status from churru_private.orders where id=current_setting('test.expired_order')::uuid),'payment_review','Review deadline does not silently cancel declared money');

-- Role separation and immutable journals.
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000002"}';
select lives_ok($$select api.admin_get_kitchen()$$,'Kitchen staff sees operational queue');
select throws_ok($$select api.admin_get_reports(current_date,current_date)$$,'42501','Staff permission required','Kitchen staff cannot read finances');
select throws_ok($$select api.admin_get_configuration()$$,'42501','Staff permission required','Kitchen staff cannot read bank configuration');
set local request.jwt.claims = '{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000003"}';
select lives_ok($$select api.admin_get_pickups()$$,'Pickup staff sees pickup queue');
select throws_ok($$select api.admin_get_order(current_setting('test.cash_order')::uuid)$$,'42501','Staff permission required','Pickup staff cannot read full customer/payment history');
reset role;
set local role churru_api_owner;
select throws_ok($$delete from churru_private.payment_receipts$$,'42501',null,'Runtime cannot delete verified payment history');
select throws_ok($$update churru_private.audit_log set details='{}'$$,'42501',null,'Runtime cannot rewrite audit history');
reset role;
set local role authenticated;
select pg_temp.owner_claims();
select is(api.admin_get_reports((now() at time zone 'America/Los_Angeles')::date,(now() at time zone 'America/Los_Angeles')::date)->>'sales_ex_tax_cents','1500','Reports recognize delivered sales, not pending/cancelled transfers');
select is(api.admin_get_reports((now() at time zone 'America/Los_Angeles')::date,(now() at time zone 'America/Los_Angeles')::date)->>'waste_and_internal_use_cents','300','Prepared cancellation is expensed exactly once');
select lives_ok($$select api.admin_revoke_tracking('revoke-link-001',current_setting('test.cash_order')::uuid,'Privacy request')$$,'Owner can revoke bearer tracking');
reset role;
select throws_ok($$select api.get_order_tracking(repeat('a',43))$$,'P0002','Tracking link unavailable','Revoked link exposes no private details');
select * from finish();
rollback;
