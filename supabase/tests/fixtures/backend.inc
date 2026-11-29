insert into auth.users(id,email) values
 ('a0000000-0000-0000-0000-000000000001','owner@example.test'),
 ('a0000000-0000-0000-0000-000000000002','kitchen@example.test'),
 ('a0000000-0000-0000-0000-000000000003','pickup@example.test'),
 ('a0000000-0000-0000-0000-000000000004','outsider@example.test');
insert into churru_private.admin_members(user_id,role) values
 ('a0000000-0000-0000-0000-000000000001','owner'),
 ('a0000000-0000-0000-0000-000000000002','kitchen'),
 ('a0000000-0000-0000-0000-000000000003','pickup');


\ir catalog.inc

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

