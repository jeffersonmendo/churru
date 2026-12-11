begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
grant usage on schema extensions to anon,authenticated,service_role;
select no_plan();
\ir fixtures/backend.inc

set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('card-inbound','+15550000001',now());
select set_config('test.card_order',(pg_temp.checkout('card-order',repeat('j',43),'zelle')->>'order_id'),true);
reset role;
select ok('payment_missing'=any(churru_private.reportable_issue_kinds(current_setting('test.card_order')::uuid)),'Unverified Zelle orders offer payment reports');
select ok(not ('payer_request'=any(churru_private.reportable_issue_kinds(current_setting('test.card_order')::uuid))),'No payer correction is offered without a declaration');
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_declare_zelle('card-declare','+15550000001',current_setting('test.card_order')::uuid,'Test Card Payer',1500);
reset role;
select ok('payer_request'=any(churru_private.reportable_issue_kinds(current_setting('test.card_order')::uuid)),'A pending declaration enables payer correction reports');
select set_config('test.card_declaration',(select id::text from churru_private.payment_declarations where order_id=current_setting('test.card_order')::uuid and status='pending'),true);
set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.card_payer_issue',(api.admin_report_issue('card-payer-request',current_setting('test.card_order')::uuid,'payer_request')->>'issue_id'),true);
select set_config('test.card_missing_issue',(api.admin_report_issue('card-missing-request',current_setting('test.card_order')::uuid,'payment_missing')->>'issue_id'),true);
select set_config('test.card_unmatched_issue',(api.admin_report_issue('card-unmatched-request',current_setting('test.card_order')::uuid,'payment_missing')->>'issue_id'),true);
reset role;
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_respond_issue('card-payer-response','+15550000001',current_setting('test.card_payer_issue')::uuid,'Verified  Card Payer');
select api.bot_respond_issue('card-missing-response','+15550000001',current_setting('test.card_missing_issue')::uuid,E'Verified Card Payer\n15.00\n21:30');
select api.bot_respond_issue('card-unmatched-response','+15550000001',current_setting('test.card_unmatched_issue')::uuid,'Different Payer; $99.00; 22:00');
reset role;
select is((select count(*) from churru_private.payment_receipts where order_id=current_setting('test.card_order')::uuid),0::bigint,'Customer responses alone do not verify any money');
set local role authenticated;
select pg_temp.owner_claims();
select api.admin_record_payment('card-verify',current_setting('test.card_order')::uuid,1500,
  current_setting('test.card_declaration')::uuid,
  'Verified Card Payer',(now() at time zone 'America/Los_Angeles')::date);
reset role;
select is((select count(*) from churru_private.order_issues where id in(current_setting('test.card_payer_issue')::uuid,current_setting('test.card_missing_issue')::uuid)
  and resolved_at is not null and details ? 'resolved_receipt_id'),2::bigint,'Verifying the matching bank receipt closes its data requests without another operator action');
select is((select count(*) from churru_private.order_events where order_id=current_setting('test.card_order')::uuid and event_type='issue_resolved'),0::bigint,'Automatic data closure does not duplicate the payment or confirmation message');
select ok((select resolved_at is null from churru_private.order_issues where id=current_setting('test.card_unmatched_issue')::uuid),'A verified receipt never closes a request about a different transfer');
set local role authenticated;
select pg_temp.owner_claims();
select api.admin_resolve_issue('card-close-unmatched',current_setting('test.card_unmatched_issue')::uuid);
reset role;

update churru_private.orders set status='confirmed',kitchen_status='preparing' where id=current_setting('test.card_order')::uuid;
select is(churru_private.reportable_issue_kinds(current_setting('test.card_order')::uuid),array['order_delay','preparation_issue','other'],'Preparing orders offer preparation reports, not payment or pickup reports');
set local role authenticated;
select pg_temp.owner_claims();
select throws_ok($$select api.admin_report_issue('card-stale-payment',current_setting('test.card_order')::uuid,'payment_missing')$$,
  'P0001','Issue type is not available for this order','A stale or bypassed selector cannot report a missing payment after acceptance');
reset role;
select is((select count(*) from churru_private.order_issues where order_id=current_setting('test.card_order')::uuid and resolved_at is null),0::bigint,'Rejected reports leave no new issue or financial side effects');
update churru_private.orders set kitchen_status='ready' where id=current_setting('test.card_order')::uuid;
select is(churru_private.reportable_issue_kinds(current_setting('test.card_order')::uuid),array['vehicle_color','vehicle_model','vehicle_details','order_delay','pickup_issue','other'],'Ready orders offer vehicle corrections before arrival');
select is(churru_private.reportable_issue_kinds(current_setting('test.card_order')::uuid),array['vehicle_color','vehicle_model','vehicle_details','order_delay','pickup_issue','other'],'Pickup reports include delivery delay and vehicle data');
set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.card_issue',(api.admin_report_issue('card-vehicle',current_setting('test.card_order')::uuid,'vehicle_color')->>'issue_id'),true);
reset role;
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_respond_issue('card-reply','+15550000001',current_setting('test.card_issue')::uuid,'Blue');
reset role;
select ok((select arrived_at is null from churru_private.orders where id=current_setting('test.card_order')::uuid),'Vehicle corrections before arrival never mark the customer as arrived');
select is((select count(*) from churru_private.order_events where order_id=current_setting('test.card_order')::uuid and event_type='customer_arrived'),0::bigint,'Correcting a vehicle does not invent an arrival event');
set local role authenticated;
select pg_temp.owner_claims();
select throws_ok($$select api.admin_advance_order('card-blocked-delivery',current_setting('test.card_order')::uuid,'delivered')$$,
  'P0001','Resolve open order issues before advancing','An unresolved vehicle report blocks delivery even when bypassing the card');
select set_config('test.card_service',api.admin_get_service()::text,true);
reset role;
select is((select i->>'customer_response' from jsonb_array_elements(current_setting('test.card_service')::jsonb->'orders') o,
  jsonb_array_elements(o->'issues') i where i->>'id'=current_setting('test.card_issue')),'Blue','The service card receives the customer response, not only the outgoing warning');
select ok((select i->>'responded_at' is not null from jsonb_array_elements(current_setting('test.card_service')::jsonb->'orders') o,
  jsonb_array_elements(o->'issues') i where i->>'id'=current_setting('test.card_issue')),'The card receives the response timestamp');
select is((select count(*) from churru_private.payment_receipts where order_id=current_setting('test.card_order')::uuid),1::bigint,'Reading or updating card context adds no receipt beyond the explicit bank verification');

set local role authenticated;
select pg_temp.owner_claims();
select api.admin_resolve_issue('card-close-car',current_setting('test.card_issue')::uuid);
reset role;
do $$ declare stage text; kind text; result jsonb; v_order uuid:=current_setting('test.card_order')::uuid; begin
  foreach stage in array array['queued','preparing','packing','ready'] loop
    update churru_private.orders set kitchen_status=stage,payment_method='cash' where id=v_order;
    if stage in ('queued','preparing') then
      perform set_config('test.stage_kind','preparation_issue',true);
    elsif stage='packing' then perform set_config('test.stage_kind','packing_issue',true);
    else perform set_config('test.stage_kind','pickup_issue',true); end if;
    perform set_config('test.stage',stage,true);
    -- RPC security is exercised under the authenticated owner claims, not bypassed.
    execute 'set local role authenticated';
    perform pg_temp.owner_claims();
    foreach kind in array array['order_delay',current_setting('test.stage_kind')] loop
      result:=api.admin_report_issue('stage-report-'||stage||kind,v_order,kind);
      perform set_config('test.stage_issue',result->>'issue_id',true);
      execute 'reset role';
      if (select details->>'stage' from churru_private.order_issues where id=(result->>'issue_id')::uuid) is distinct from stage then
        raise exception 'Report did not retain its reporting stage'; end if;
      execute 'set local role authenticated';
      perform api.admin_resolve_issue('stage-resolve-'||stage||kind,(result->>'issue_id')::uuid);
    end loop;
    execute 'reset role';
  end loop;
end $$;
select is((select count(*) from churru_private.order_issues where order_id=current_setting('test.card_order')::uuid and kind in ('order_delay','preparation_issue','packing_issue','pickup_issue') and resolved_at is not null),8::bigint,'Each operational stage supports its own standard reports and optional-note closures, including cash orders');
select is((select count(*) from churru_private.order_events where order_id=current_setting('test.card_order')::uuid and event_type='issue_resolved' and details->>'kind' in ('order_delay','preparation_issue','packing_issue','pickup_issue') and details ? 'stage'),8::bigint,'Every operational closure carries its original reporting stage');
select ok((select bool_and(public_message is not null and length(public_message)>30) from churru_private.order_issues where order_id=current_setting('test.card_order')::uuid and kind='order_delay'),'Delay reports have stage-specific customer copy');
select is((select count(distinct public_message) from churru_private.order_issues where order_id=current_setting('test.card_order')::uuid and kind='order_delay'),4::bigint,'Queue, preparation, packing and pickup delays use four different messages');

select * from finish();
rollback;
