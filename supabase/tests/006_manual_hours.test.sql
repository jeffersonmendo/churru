begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
\ir fixtures/backend.inc

-- No schedule can contain now(): this reproduces sales outside published hours
-- without depending on the wall clock, weekday or timezone of the test runner.
delete from churru_private.business_hours;
select is(api.get_menu()->'business'->>'status','open','Manual opening works outside all published hours');
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select api.bot_receive_message('manual-hours-message','+15550000001',now());
select lives_ok($$select pg_temp.checkout('manual-hours-order',repeat('h',43))$$,'A real order can be created outside all published hours');
reset role;

update churru_private.business_settings set operating_mode='closed';
select is(api.get_menu()->'business'->>'status','closed','Owner closing is reflected publicly regardless of hours');
set local role service_role;
set local request.jwt.claims='{"role":"service_role"}';
select throws_ok($$select pg_temp.checkout('manual-hours-closed',repeat('c',43))$$,'P0001','Business is not accepting orders','Manual closure still rejects orders');
reset role;
update churru_private.business_settings set operating_mode='paused';
select is(api.get_menu()->'business'->>'status','paused','Manual pause remains enforced');
update churru_private.business_settings set operating_mode='sold_out';
select is(api.get_menu()->'business'->>'status','sold_out','Manual sold-out remains enforced');
update churru_private.business_settings set operating_mode='open',launch_ready=false;
select is(api.get_menu()->'business'->>'status','closed','Manual mode does not bypass launch readiness');
update churru_private.business_settings set launch_ready=true;
update churru_private.payment_methods set enabled=false;
select is(api.get_menu()->'business'->>'status','paused','Manual mode does not bypass missing payment methods');
update churru_private.payment_methods set enabled=true;
update churru_private.stock set on_hand=reserved+committed where product_id in
  (select id from churru_private.products where sku like 'CH-%');
select ok(api.get_menu()->'business'->>'status' in ('sold_out','temporarily_unavailable'),'Manual opening does not offer a combo without available inventory');

select * from finish();
rollback;
