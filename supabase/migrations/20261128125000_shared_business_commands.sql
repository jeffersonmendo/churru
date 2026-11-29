-- Shared domain commands: the UI keeps its existing authorization/idempotency/audit
-- wrappers; trusted migrations reuse exactly the same validation and mutation code.
-- No application role can invoke these private commands directly.

create function churru_private.configure_business(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings;
begin
  if jsonb_typeof(p_patch) is distinct from 'object' then raise exception 'Invalid configuration patch'; end if;
  if exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('name','operating_mode','launch_ready','tax_rate_bps','tax_inclusive','reservation_minutes','review_minutes',
    'tracking_hours','tracking_starts_at','queue_policy','basket_count','basket_capacity','cook_seconds','recovery_seconds','pack_seconds','max_wait_minutes','pickup_instructions','public_content')) then raise exception 'Unknown configuration field'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings for update;
  s:=jsonb_populate_record(s,p_patch);
  if s.launch_ready and s.tax_rate_bps is null then raise exception 'Tax configuration must be confirmed before launch'; end if;
  update churru_private.business_settings set name=s.name,operating_mode=s.operating_mode,launch_ready=s.launch_ready,tax_rate_bps=s.tax_rate_bps,tax_inclusive=s.tax_inclusive,
    reservation_minutes=s.reservation_minutes,review_minutes=s.review_minutes,tracking_hours=s.tracking_hours,tracking_starts_at=s.tracking_starts_at,queue_policy=s.queue_policy,
    basket_count=s.basket_count,basket_capacity=s.basket_capacity,cook_seconds=s.cook_seconds,recovery_seconds=s.recovery_seconds,pack_seconds=s.pack_seconds,
    max_wait_minutes=s.max_wait_minutes,pickup_instructions=s.pickup_instructions,public_content=s.public_content,updated_at=now();
  return jsonb_build_object('updated',true);
end $$;

create or replace function api.admin_configure_business(p_key text,p_patch jsonb,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('patch',p_patch,'reason',p_reason); prev jsonb; result jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'configure_business',req); if prev is not null then return prev; end if;
  result:=churru_private.configure_business(p_patch);
  perform churru_private.audit('configure_business','singleton',req);
  return churru_private.end_command(p_key,'configure_business',req,result);
end $$;

create function churru_private.configure_payment(p_method text,p_enabled boolean,p_recipient text,p_identifier text,p_instructions text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  update churru_private.payment_methods set enabled=p_enabled,recipient=p_recipient,identifier=p_identifier,instructions=p_instructions,updated_at=now() where code=p_method;
  if not found then raise exception 'Unknown payment method'; end if;
  return jsonb_build_object('updated',true);
end $$;

create or replace function api.admin_configure_payment(p_key text,p_method text,p_enabled boolean,p_recipient text,p_identifier text,p_instructions text,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('method',p_method,'enabled',p_enabled,'recipient',p_recipient,'identifier',p_identifier,'instructions',p_instructions,'reason',p_reason); prev jsonb; result jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'configure_payment',req); if prev is not null then return prev; end if;
  result:=churru_private.configure_payment(p_method,p_enabled,p_recipient,p_identifier,p_instructions);
  perform churru_private.audit('configure_payment',p_method,req);
  return churru_private.end_command(p_key,'configure_payment',req,result);
end $$;

create function churru_private.save_category(p_id uuid,p_slug text,p_name text,p_sort_order integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  insert into churru_private.categories(id,slug,name,sort_order) values(coalesce(p_id,gen_random_uuid()),p_slug,p_name,p_sort_order)
    on conflict(id) do update set slug=excluded.slug,name=excluded.name,sort_order=excluded.sort_order returning id into v_id;
  return jsonb_build_object('id',v_id);
end $$;

create or replace function api.admin_save_category(p_key text,p_id uuid,p_slug text,p_name text,p_sort_order integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'slug',p_slug,'name',p_name,'sort',p_sort_order); prev jsonb; result jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'save_category',req); if prev is not null then return prev; end if;
  result:=churru_private.save_category(p_id,p_slug,p_name,p_sort_order);
  perform churru_private.audit('save_category',result->>'id',req);
  return churru_private.end_command(p_key,'save_category',req,result);
end $$;

create function churru_private.save_product(p_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p churru_private.products; v_id uuid:=coalesce(p_id,gen_random_uuid());
begin
  if jsonb_typeof(p_data) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_data) k where k not in
    ('category_id','sku','name','description','image_url','ingredients','allergens','active','archived_at','track_inventory','unit_cost_cents','supplement_cents','sort_order')) then raise exception 'Unknown product field'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into p from churru_private.products where id=v_id;
  if not found then p:=jsonb_populate_record(null::churru_private.products,'{"description":"","ingredients":[],"allergens":[],"active":true,"track_inventory":true,"unit_cost_cents":0,"supplement_cents":0,"sort_order":0}'); end if;
  if p.track_inventory is distinct from coalesce((p_data->>'track_inventory')::boolean,p.track_inventory)
    and exists(select 1 from churru_private.allocations where product_id=v_id and state in ('reserved','committed')) then raise exception 'Cannot change inventory tracking with active allocations'; end if;
  p:=jsonb_populate_record(p,p_data);
  insert into churru_private.products(id,category_id,sku,name,description,image_url,ingredients,allergens,active,archived_at,track_inventory,unit_cost_cents,supplement_cents,sort_order)
  values(v_id,p.category_id,p.sku,p.name,p.description,p.image_url,p.ingredients,p.allergens,p.active,p.archived_at,p.track_inventory,p.unit_cost_cents,p.supplement_cents,p.sort_order)
  on conflict(id) do update set category_id=excluded.category_id,sku=excluded.sku,name=excluded.name,description=excluded.description,image_url=excluded.image_url,
    ingredients=excluded.ingredients,allergens=excluded.allergens,active=excluded.active,archived_at=excluded.archived_at,track_inventory=excluded.track_inventory,
    unit_cost_cents=excluded.unit_cost_cents,supplement_cents=excluded.supplement_cents,sort_order=excluded.sort_order,updated_at=now();
  insert into churru_private.stock(product_id) values(v_id) on conflict do nothing;
  return jsonb_build_object('id',v_id);
end $$;

create or replace function api.admin_save_product(p_key text,p_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'data',p_data); prev jsonb; result jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'save_product',req); if prev is not null then return prev; end if;
  result:=churru_private.save_product(p_id,p_data);
  perform churru_private.audit('save_product',result->>'id',req);
  return churru_private.end_command(p_key,'save_product',req,result);
end $$;

create function churru_private.save_combo(p_id uuid,p_data jsonb,p_groups jsonb,p_consumables jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid:=coalesce(p_id,gen_random_uuid()); v_group uuid; g jsonb; op jsonb; c churru_private.combos;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_groups) is distinct from 'array' or jsonb_typeof(p_consumables) is distinct from 'array'
    or jsonb_array_length(p_groups) not between 1 and 20 or exists(select 1 from jsonb_object_keys(p_data) k where k not in ('slug','name','description','base_price_cents','active','archived_at','sort_order')) then raise exception 'Invalid combo configuration'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into c from churru_private.combos where id=v_id;
  if not found then c:=jsonb_populate_record(null::churru_private.combos,'{"description":"","active":false,"sort_order":0}'); end if;
  c:=jsonb_populate_record(c,p_data);
  insert into churru_private.combos(id,slug,name,description,base_price_cents,active,archived_at,sort_order)
    values(v_id,c.slug,c.name,c.description,c.base_price_cents,c.active,c.archived_at,c.sort_order)
    on conflict(id) do update set slug=excluded.slug,name=excluded.name,description=excluded.description,base_price_cents=excluded.base_price_cents,
    active=excluded.active,archived_at=excluded.archived_at,sort_order=excluded.sort_order,updated_at=now();
  delete from churru_private.combo_options where group_id in (select id from churru_private.combo_groups where combo_id=v_id);
  delete from churru_private.combo_groups where combo_id=v_id;
  delete from churru_private.combo_consumables where combo_id=v_id;
  for g in select value from jsonb_array_elements(p_groups) loop
    v_group:=coalesce((g->>'id')::uuid,gen_random_uuid());
    insert into churru_private.combo_groups(id,combo_id,name,quantity,allow_repeats,selection_mode,sort_order)
      values(v_group,v_id,g->>'name',(g->>'quantity')::integer,coalesce((g->>'allow_repeats')::boolean,true),coalesce(g->>'selection_mode','customer'),coalesce((g->>'sort_order')::integer,0));
    if jsonb_typeof(g->'options') is distinct from 'array' or jsonb_array_length(g->'options')=0 then raise exception 'Every group needs options'; end if;
    if g->>'selection_mode'='fixed' and jsonb_array_length(g->'options')<>1 then raise exception 'Fixed groups need one option'; end if;
    for op in select value from jsonb_array_elements(g->'options') loop
      insert into churru_private.combo_options(group_id,product_id,supplement_cents) values(v_group,(op->>'product_id')::uuid,(op->>'supplement_cents')::integer);
    end loop;
  end loop;
  for op in select value from jsonb_array_elements(p_consumables) loop
    insert into churru_private.combo_consumables(combo_id,product_id,quantity) values(v_id,(op->>'product_id')::uuid,(op->>'quantity')::integer);
  end loop;
  -- Disjoint component pools make availability exact, rather than a misleading sum
  -- that offers the same last unit to two groups of a single combo.
  if exists(select o.product_id from churru_private.combo_options o join churru_private.combo_groups cg on cg.id=o.group_id where cg.combo_id=v_id group by o.product_id having count(*)>1)
    or exists(select 1 from churru_private.combo_consumables cc join churru_private.combo_options o on o.product_id=cc.product_id join churru_private.combo_groups cg on cg.id=o.group_id where cc.combo_id=v_id and cg.combo_id=v_id) then raise exception 'A product cannot be shared across groups or consumables in the same combo'; end if;
  return jsonb_build_object('id',v_id);
end $$;

create or replace function api.admin_save_combo(p_key text,p_id uuid,p_data jsonb,p_groups jsonb,p_consumables jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'data',p_data,'groups',p_groups,'consumables',p_consumables); prev jsonb; result jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'save_combo',req); if prev is not null then return prev; end if;
  result:=churru_private.save_combo(p_id,p_data,p_groups,p_consumables);
  perform churru_private.audit('save_combo',result->>'id',req);
  return churru_private.end_command(p_key,'save_combo',req,result);
end $$;

create function churru_private.set_message_template(p_event_type text,p_body text,p_enabled boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_event_type is null or p_event_type not in ('received','confirmed','payment_declared','payment_verified','payment_method_changed','payer_corrected','preparing','packing','ready','customer_arrived','delivered','eta_updated','issue_reported','issue_resolved','cancelled','expired','no_show','refund_recorded') then raise exception 'Unsupported transactional event'; end if;
  insert into churru_private.message_templates(event_type,body,enabled) values(p_event_type,p_body,p_enabled)
    on conflict(event_type) do update set body=excluded.body,enabled=excluded.enabled,updated_at=now();
  return jsonb_build_object('updated',true);
end $$;

create or replace function api.admin_set_message_template(p_key text,p_event_type text,p_body text,p_enabled boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('event',p_event_type,'body',p_body,'enabled',p_enabled); prev jsonb; result jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'set_template',req); if prev is not null then return prev; end if;
  result:=churru_private.set_message_template(p_event_type,p_body,p_enabled);
  perform churru_private.audit('set_template',p_event_type,req);
  return churru_private.end_command(p_key,'set_template',req,result);
end $$;

grant create on schema churru_private to churru_api_owner;
do $$ declare f record; begin
  for f in select p.oid::regprocedure signature from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace where n.nspname='churru_private'
    and p.proname in ('configure_business','configure_payment','save_category','save_product','save_combo','set_message_template')
  loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
    execute format('alter function %s owner to churru_api_owner',f.signature);
    execute format('grant execute on function %s to postgres',f.signature);
  end loop;
end $$;
revoke create on schema churru_private from churru_api_owner;
