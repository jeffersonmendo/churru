begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
\ir fixtures/backend.inc

select ok(not has_function_privilege('anon','api.admin_can_receive_updates(text)','execute'),'Anonymous cannot authorize staff broadcasts');
select ok(not has_function_privilege('authenticated','churru_private.broadcast_staff_change()','execute'),'Clients cannot emit workspace invalidations');
select set_config('test.staff_messages_before',(select count(*)::text from realtime.messages where topic='churru:staff:updates'),true);
select set_config('churru.staff_change_sent','false',true);
update churru_private.business_settings set operating_mode='paused';
update churru_private.stock set on_hand=on_hand+1;
select is((select count(*)::integer from realtime.messages where topic='churru:staff:updates'),current_setting('test.staff_messages_before')::integer+1,'Multiple business writes emit one committed invalidation per transaction');
-- realtime.send adds its own random transport ID, never a business entity ID.
select ok((select bool_and(private and event='changed' and payload-'id'='{"refresh":true}'::jsonb) from realtime.messages where topic='churru:staff:updates'),'Private broadcasts contain only a refresh flag and the transport ID');
select set_config('realtime.topic','churru:staff:updates',true);
set local role authenticated;
select pg_temp.owner_claims();
select ok(api.admin_can_receive_updates('churru:staff:updates'),'Owner can subscribe');
select ok(not api.admin_can_receive_updates('arbitrary-topic'),'Staff authorization is scoped to the exact workspace topic');
select ok((select count(*)>0 from realtime.messages where topic='churru:staff:updates'),'Owner receives authorized private broadcasts under RLS');
set local request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000002"}';
select ok(api.admin_can_receive_updates('churru:staff:updates'),'Kitchen staff receive only opaque invalidations and still use restricted reads');
set local request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000003"}';
select ok(api.admin_can_receive_updates('churru:staff:updates'),'Pickup staff can subscribe');
set local request.jwt.claims='{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000004","user_metadata":{"role":"owner"}}';
select ok(not api.admin_can_receive_updates('churru:staff:updates'),'User metadata cannot grant a private subscription');
select is((select count(*)::integer from realtime.messages where topic='churru:staff:updates'),0,'Non-staff users cannot receive staff messages under RLS');
reset role;
update churru_private.admin_members set active=false where user_id='a0000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.owner_claims();
select ok(not api.admin_can_receive_updates('churru:staff:updates'),'Revoked staff cannot reauthorize their subscription');
reset role;
select * from finish();
rollback;
