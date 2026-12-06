begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
\ir fixtures/backend.inc

set local role authenticated;
select pg_temp.owner_claims();
select set_config('test.tracking_order',api.admin_create_manual_order('tracking-photo-order','+15550000001',pg_temp.items(),api.quote_cart(pg_temp.items())->>'fingerprint','cash',repeat('T',43),'Private Customer')->>'order_id',true);
select api.admin_accept_manual_cash('tracking-photo-accept',current_setting('test.tracking_order')::uuid);
select api.admin_advance_order('tracking-photo-prepare',current_setting('test.tracking_order')::uuid,'preparing');
reset role;

-- Current photography can change without rewriting the customer's ordered names.
update churru_private.products set image_url='https://example.test/churro.jpg',name='Renamed catalog product' where id='20000000-0000-0000-0000-000000000001';
select set_config('test.ordered_name',(select selections->0->>'name' from churru_private.order_items where order_id=current_setting('test.tracking_order')::uuid),true);
select churru_private.order_event(current_setting('test.tracking_order')::uuid,'internal_only',null,'{"private_note":"Do not expose this note"}');
select churru_private.order_event(current_setting('test.tracking_order')::uuid,'eta_updated','Preparation estimate updated');

set local role anon;
select set_config('test.tracking_payload',api.get_order_tracking(repeat('T',43))::text,true);
select is(current_setting('test.tracking_payload')::jsonb->'items'->0->'selections'->0->>'image_url','https://example.test/churro.jpg','Anonymous bearer tracking returns ordered product photography');
select is(current_setting('test.tracking_payload')::jsonb->'items'->0->'selections'->0->>'name',current_setting('test.ordered_name'),'Tracking preserves the historical ordered product name');
select ok(current_setting('test.tracking_payload')::jsonb->>'created_at' is not null,'Tracking includes order receipt time');
select ok(current_setting('test.tracking_payload')::jsonb->>'accepted_at' is not null,'Tracking includes actual confirmation time');
select ok(current_setting('test.tracking_payload')::jsonb->>'preparation_started_at' is not null,'Tracking includes actual preparation time');
select ok(current_setting('test.tracking_payload')::jsonb->>'ready_at' is null,'Future stages have no invented timestamps');
select is(current_setting('test.tracking_payload')::jsonb->'events'->0->>'type','eta_updated','Equal-time events are returned newest ID first');
select ok(not (current_setting('test.tracking_payload') ~ 'Private Customer|Do not expose|internal_only|unit_cost_cents|payment_instructions|whatsapp_phone'),'Tracking does not expose private identity, internal events, costs or bank details');
select throws_ok($$select api.get_order_tracking(repeat('U',43))$$,'P0002','Tracking link unavailable','Unknown tokens cannot enumerate orders');
reset role;
update churru_private.orders set tracking_expires_at=now()-interval '1 second' where id=current_setting('test.tracking_order')::uuid;
set local role anon;
select throws_ok($$select api.get_order_tracking(repeat('T',43))$$,'P0002','Tracking link unavailable','Expired tokens cannot view photos or order progress');
reset role;
update churru_private.orders set tracking_expires_at=null where id=current_setting('test.tracking_order')::uuid;
update churru_private.tracking_tokens set revoked_at=now() where order_id=current_setting('test.tracking_order')::uuid;
set local role anon;
select throws_ok($$select api.get_order_tracking(repeat('T',43))$$,'P0002','Tracking link unavailable','Revoked tokens remain inaccessible');
reset role;
select * from finish();
rollback;
