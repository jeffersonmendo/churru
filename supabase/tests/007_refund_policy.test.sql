begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
\ir fixtures/backend.inc

set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('policy-message','+15550000001',now());
select set_config('test.policy_before',pg_temp.checkout('policy-before',repeat('a',43))->>'order_id',true);
select set_config('test.policy_after',pg_temp.checkout('policy-after',repeat('b',43),'zelle')->>'order_id',true);
select set_config('test.policy_business',pg_temp.checkout('policy-business',repeat('c',43))->>'order_id',true);
select set_config('test.policy_partial',pg_temp.checkout('policy-partial',repeat('d',43),'zelle')->>'order_id',true);
select set_config('test.policy_review',pg_temp.checkout('policy-review',repeat('e',43))->>'order_id',true);
select api.bot_confirm_cash('confirm-policy-before','+15550000001',current_setting('test.policy_before')::uuid);
select set_config('test.policy_after_declaration',api.bot_declare_zelle('declare-policy-after','+15550000001',current_setting('test.policy_after')::uuid,'After policy payer',1800)->>'declaration_id',true);
select api.bot_confirm_cash('confirm-policy-business','+15550000001',current_setting('test.policy_business')::uuid);
select set_config('test.policy_partial_declaration',api.bot_declare_zelle('declare-policy-partial','+15550000001',current_setting('test.policy_partial')::uuid,'Partial policy payer',501)->>'declaration_id',true);
select api.bot_confirm_cash('confirm-policy-review','+15550000001',current_setting('test.policy_review')::uuid);
reset role;
set local role authenticated;
select pg_temp.owner_claims();

select throws_ok($$select api.admin_cancel_order('cause-required',current_setting('test.policy_before')::uuid)$$,'P0001','Choose a cancellation cause','Cancellation requires an explicit cause, not a guessed refund policy');
select api.admin_record_payment('pay-policy-before',current_setting('test.policy_before')::uuid,1500);
select api.admin_cancel_order('cancel-policy-before',current_setting('test.policy_before')::uuid,'Customer changed plans',false,'customer_request');
select is(api.admin_get_order(current_setting('test.policy_before')::uuid)->'refund_policy'->>'remaining_cents','750','Customer cancellation before preparation allows 50% of actual paid funds');
select is(api.admin_get_order(current_setting('test.policy_before')::uuid)->>'refunded_cents','0','Cancelling does not fabricate a refund or transfer money');
select api.admin_record_refund('partial-policy-refund',current_setting('test.policy_before')::uuid,500);
select is(api.admin_get_order(current_setting('test.policy_before')::uuid)->'refund_policy'->>'remaining_cents','250','A partial refund reduces the remaining allowance');
select throws_ok($$select api.admin_record_refund('exceeds-policy-refund',current_setting('test.policy_before')::uuid,251)$$,'P0001','Refund exceeds cancellation policy; an owner must explicitly approve and explain an exception','Splitting refund requests cannot exceed the cumulative policy cap');
select set_config('test.policy_refund_id',api.admin_record_refund('finish-policy-refund',current_setting('test.policy_before')::uuid,250)->>'refund_id',true);
select is(api.admin_record_refund('finish-policy-refund',current_setting('test.policy_before')::uuid,250)->>'refund_id',current_setting('test.policy_refund_id'),'Refund retry returns the existing record, without another refund');
select throws_ok($$select api.admin_record_refund('empty-exception-reason',current_setting('test.policy_before')::uuid,750,p_policy_exception=>true)$$,'P0001','A specific reason is required for an owner-approved refund exception','A policy exception cannot be silently approved without a reason');
select lives_ok($$select api.admin_record_refund('owner-policy-exception',current_setting('test.policy_before')::uuid,750,'Owner approved goodwill exception',p_policy_exception=>true)$$,'The owner can explicitly approve and audit a full-refund exception');
select throws_ok($$select api.admin_record_refund('exception-excess-funds',current_setting('test.policy_before')::uuid,1,'Exception',p_policy_exception=>true)$$,'P0001','Refund exceeds received funds','Even an owner exception cannot exceed the money actually received');

select api.admin_record_payment('pay-policy-after',current_setting('test.policy_after')::uuid,1800,current_setting('test.policy_after_declaration')::uuid,'After policy payer',(now() at time zone 'America/Los_Angeles')::date);
select api.admin_resolve_payment_review('accept-policy-after',current_setting('test.policy_after')::uuid,'accept','Verified overpayment reviewed');
select api.admin_advance_order('prepare-policy-after',current_setting('test.policy_after')::uuid,'preparing');
select api.admin_cancel_order('cancel-policy-after',current_setting('test.policy_after')::uuid,'Customer cancellation',false,'customer_request');
select is(api.admin_get_order(current_setting('test.policy_after')::uuid)->'refund_policy'->>'rate_bps','0','Customer cancellation after preparation snapshots a zero standard rate');
select is(api.admin_get_order(current_setting('test.policy_after')::uuid)->'refund_policy'->>'remaining_cents','300','Overpayments remain fully refundable even after preparation');
select api.admin_record_refund('return-policy-overpayment',current_setting('test.policy_after')::uuid,300);
select throws_ok($$select api.admin_record_refund('prepared-standard-refund',current_setting('test.policy_after')::uuid,1)$$,'P0001','Refund exceeds cancellation policy; an owner must explicitly approve and explain an exception','Prepared customer orders have no further standard refund');

select api.admin_record_payment('pay-policy-business',current_setting('test.policy_business')::uuid,1500);
select api.admin_advance_order('prepare-policy-business',current_setting('test.policy_business')::uuid,'preparing');
select api.admin_cancel_order('cancel-policy-business',current_setting('test.policy_business')::uuid,'Equipment failure',false,'business_issue');
select is(api.admin_get_order(current_setting('test.policy_business')::uuid)->'refund_policy'->>'remaining_cents','1500','Business-caused cancellation is fully refundable even after preparation');
select lives_ok($$select api.admin_record_refund('refund-policy-business',current_setting('test.policy_business')::uuid,1500)$$,'A full business-caused refund does not require an exception');

select api.admin_record_payment('pay-policy-partial',current_setting('test.policy_partial')::uuid,501,current_setting('test.policy_partial_declaration')::uuid,'Partial policy payer',(now() at time zone 'America/Los_Angeles')::date);
select api.admin_resolve_payment_review('cancel-policy-partial',current_setting('test.policy_partial')::uuid,'cancel','Customer request','customer_request');
select is(api.admin_get_order(current_setting('test.policy_partial')::uuid)->'refund_policy'->>'remaining_cents','251','Half refunds use actual received funds, not the order total, rounded to cents');

select api.admin_record_payment('pay-policy-review',current_setting('test.policy_review')::uuid,1500);
select throws_ok($$select api.admin_cancel_order('no-review-reason',current_setting('test.policy_review')::uuid,'',false,'manual_review')$$,'P0001','A specific reason is required for abuse or other manual review','Abuse/other cancellation requires a specific auditable reason');
select api.admin_cancel_order('cancel-policy-review',current_setting('test.policy_review')::uuid,'Repeated abusive requests require review',false,'manual_review');
select is(api.admin_get_order(current_setting('test.policy_review')::uuid)->'refund_policy'->>'manual_review','true','Abuse is reviewed by a person, not an automatic retention rule');
select throws_ok($$select api.admin_record_refund('unreviewed-refund',current_setting('test.policy_review')::uuid,1500)$$,'P0001','Refund exceeds cancellation policy; an owner must explicitly approve and explain an exception','Manual-review refunds require explicit owner approval');
reset role;
insert into auth.users(id,email) values('a0000000-0000-0000-0000-000000000005','policy-admin@example.test');
insert into churru_private.admin_members(user_id,role) values('a0000000-0000-0000-0000-000000000005','admin');
set local role authenticated;
set local request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000005"}';
select throws_ok($$select api.admin_record_refund('admin-policy-exception',current_setting('test.policy_review')::uuid,1500,'Reviewed',p_policy_exception=>true)$$,'42501','Staff permission required','A non-owner administrator cannot approve a policy exception');
select pg_temp.owner_claims();
select lives_ok($$select api.admin_record_refund('reviewed-owner-refund',current_setting('test.policy_review')::uuid,1500,'Owner reviewed and returned payment',p_policy_exception=>true)$$,'Owner decisions for abuse/other cases remain explicit and auditable');
select ok(not (api.get_order_tracking(repeat('e',43))::text like '%Repeated abusive%'),'Private abuse reasons and policy details do not leak into public tracking');
select is(api.admin_get_order(current_setting('test.policy_after')::uuid)->'refund_policy'->>'rate_bps','0','Current order state does not rewrite the policy snapshotted at cancellation');
reset role;
select ok(exists(select 1 from churru_private.audit_log where operation='record_refund' and (details->>'policy_exception')::boolean),'Owner exceptions are visible in the immutable audit trail');
select * from finish();
rollback;
