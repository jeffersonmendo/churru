begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
grant usage on schema extensions to anon,authenticated,service_role;
select no_plan();
\ir fixtures/backend.inc

select ok(churru_private.valid_payment_search_response('Jefferson López; $18.00; 9:30 p. m.'),'A complete payment search is accepted');
select ok(churru_private.valid_payment_search_response(E'Alex Smith\n18,50\n21:30'),'Newlines and a decimal comma are supported');
select ok(churru_private.valid_payment_search_response('Alex Smith; 18; 9pm'),'Approximate time does not require exact minutes');
select ok(not churru_private.valid_payment_search_response(value),'Incomplete or invalid payment search: '||value)
  from (values('Jefferson López'),('Alex; $18'),('Alex; $0; 9pm'),('Alex; $18; 25:99'),('1234; $18; 9pm'),('Alex; -18; 9pm')) v(value);

set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('contextual-inbound','+15550000001',now());
select set_config('test.context_order',(pg_temp.checkout('contextual-order',repeat('c',43),'zelle')->>'order_id'),true);
reset role;
create temp table contextual_issues(kind text,id uuid default gen_random_uuid());
insert into contextual_issues(kind) select unnest(array['payer_request','payer_mismatch','payment_missing','underpayment','overpayment','possible_duplicate','late_payment','review_overdue','vehicle_color','vehicle_model','vehicle_details','other']);
grant select on contextual_issues to authenticated,service_role;
insert into churru_private.order_issues(id,order_id,kind,public_message,internal_note)
  select id,current_setting('test.context_order')::uuid,kind,'Customer-facing test message','STAFF-ONLY-SECRET' from contextual_issues;

set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select throws_ok(format('select api.bot_respond_issue(%L,%L,%L,%L)','search-incomplete','+15550000001',
  (select id from contextual_issues where kind='payment_missing'),'Jefferson López'),'P0001','Invalid payment search response','The backend rejects a name-only payment search');
select lives_ok(format('select api.bot_respond_issue(%L,%L,%L,%L)','search-complete','+15550000001',
  (select id from contextual_issues where kind='payment_missing'),'Jefferson López; $18.00; 9:30 p. m.'),'The backend records all payment search details in one response');
reset role;
select is((select count(*) from churru_private.payment_receipts where order_id=current_setting('test.context_order')::uuid),0::bigint,'Customer-provided data never verifies money');

set local role authenticated;
select pg_temp.owner_claims();
select lives_ok(format('select api.admin_resolve_issue(%L,%L,%L)','context-close-'||kind,id,'STAFF-ONLY-RESOLUTION'),'Manual closure preserves the type: '||kind) from contextual_issues;
reset role;
select is((select count(*) from churru_private.order_events e join contextual_issues i on i.id::text=e.details->>'issue_id'
  where e.event_type='issue_resolved' and e.details->>'kind'=i.kind),12::bigint,'All twelve manual closure events carry the exact issue ID and type');
select ok(not exists(select 1 from churru_private.order_events where order_id=current_setting('test.context_order')::uuid and event_type='issue_resolved'
  and (public_message||details::text like '%STAFF-ONLY%')),'Staff notes never enter customer-facing closure payloads');
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select set_config('test.context_notifications',api.worker_claim_notifications(100)::text,true);
select is((select count(*) from jsonb_array_elements(current_setting('test.context_notifications')::jsonb) n
  where n->>'event_type'='issue_resolved' and n->'details' ? 'kind'),12::bigint,'Resolved records still deliver their typed closure after leaving the active snapshot');
reset role;
select * from finish();
rollback;
