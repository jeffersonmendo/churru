-- A single signed percentage changes selling prices, never product costs or stock.
-- Existing configured products, service state and accepted orders are preserved.
alter table churru_private.combos add column price_adjustment_bps integer not null default 0
  check (price_adjustment_bps between -10000 and 10000);
alter table churru_private.order_items add column price_adjustment_bps integer not null default 0
  check (price_adjustment_bps between -10000 and 10000);

-- Apply the commercial adjustment per product unit, round to cents, then apply
-- that product's existing tax policy. This preserves mixed tax rates and modes.
create function churru_private.adjusted_price(p_price integer,p_adjustment integer)
returns integer language sql immutable strict set search_path = '' as $$
  select round(p_price::numeric*(10000+p_adjustment)/10000)::integer
$$;


create or replace function churru_private.save_combo(p_id uuid,p_data jsonb,p_groups jsonb,p_consumables jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid:=coalesce(p_id,gen_random_uuid()); v_group uuid; g jsonb; op jsonb; c churru_private.combos;
begin
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_groups) is distinct from 'array' or jsonb_typeof(p_consumables) is distinct from 'array'
    or jsonb_array_length(p_groups) not between 1 and 20 or exists(select 1 from jsonb_object_keys(p_data) k where k not in ('slug','name','description','price_adjustment_bps','active','archived_at','sort_order')) then raise exception 'Invalid combo configuration'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into c from churru_private.combos where id=v_id;
  if not found then c:=jsonb_populate_record(null::churru_private.combos,'{"description":"","price_adjustment_bps":0,"active":false,"sort_order":0}'); end if;
  c:=jsonb_populate_record(c,p_data);
  insert into churru_private.combos(id,slug,name,description,price_adjustment_bps,active,archived_at,sort_order)
    values(v_id,c.slug,c.name,c.description,c.price_adjustment_bps,c.active,c.archived_at,c.sort_order)
    on conflict(id) do update set slug=excluded.slug,name=excluded.name,description=excluded.description,price_adjustment_bps=excluded.price_adjustment_bps,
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
      if jsonb_typeof(op) is distinct from 'object' or exists(select 1 from jsonb_object_keys(op) k where k<>'product_id') then raise exception 'Unknown combo option field'; end if;
      insert into churru_private.combo_options(group_id,product_id) values(v_group,(op->>'product_id')::uuid);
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

create or replace function churru_private.combo_min_price(p_combo uuid)
returns integer language plpgsql stable set search_path = '' as $$
declare g churru_private.combo_groups; v_min integer; v_count integer; v_total integer:=0; v_groups integer:=0; v_adjustment integer;
begin
  select price_adjustment_bps into strict v_adjustment from churru_private.combos where id=p_combo;
  for g in select * from churru_private.combo_groups where combo_id=p_combo loop
    v_groups:=v_groups+1;
    select count(*),min(churru_private.product_total(churru_private.adjusted_price(p.sale_price_cents,v_adjustment),p.tax_rate_bps,p.tax_inclusive))
      into v_count,v_min from churru_private.combo_options o join churru_private.products p on p.id=o.product_id
      where o.group_id=g.id and p.active and p.archived_at is null and p.sale_price_cents is not null;
    if v_count=0 or (g.selection_mode='fixed' and v_count<>1)
      or (g.selection_mode<>'fixed' and not g.allow_repeats and v_count<g.quantity) then return null; end if;
    if g.allow_repeats or g.selection_mode='fixed' then v_total:=v_total+g.quantity*v_min;
    else
      select sum(price)::integer into v_min from (
        select churru_private.product_total(churru_private.adjusted_price(p.sale_price_cents,v_adjustment),p.tax_rate_bps,p.tax_inclusive) price
        from churru_private.combo_options o join churru_private.products p on p.id=o.product_id
        where o.group_id=g.id and p.active and p.archived_at is null and p.sale_price_cents is not null
        order by price,p.id limit g.quantity) prices;
      v_total:=v_total+v_min;
    end if;
  end loop;
  return case when v_groups=0 then null else v_total end;
end $$;

create or replace function churru_private.build_quote(p_items jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  item jsonb; sel jsonb; c churru_private.combos;
  g churru_private.combo_groups; p record; v_components jsonb; v_selections jsonb;
  v_items jsonb := '[]'::jsonb; v_all jsonb := '[]'::jsonb; v_qty integer; v_selected integer;
  v_price integer; v_cost integer; v_subtotal integer := 0; v_tax integer := 0; v_unit_tax integer; v_charged_price integer; v_line_tax integer; v_count integer := 0;
  v_result jsonb;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Items must contain between 1 and 50 combo lines';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    v_qty := (item->>'quantity')::integer;
    if v_qty is null or v_qty not between 1 and 50 then raise exception 'Invalid combo quantity'; end if;
    v_count := v_count + v_qty;
    if v_count > 50 then raise exception 'A purchase is limited to 50 combos'; end if;
    select * into c from churru_private.combos where id = (item->>'combo_id')::uuid and active and archived_at is null;
    if not found then raise exception 'Combo unavailable'; end if;
    if jsonb_typeof(item->'selections') is distinct from 'array' or jsonb_array_length(item->'selections') > 300 then
      raise exception 'Invalid selections';
    end if;
    if exists(select 1 from jsonb_array_elements(item->'selections') x
      where not exists(select 1 from churru_private.combo_groups cg where cg.id = (x->>'group_id')::uuid and cg.combo_id = c.id and cg.selection_mode = 'customer')) then
      raise exception 'Selection does not belong to this combo';
    end if;
    if not exists(select 1 from churru_private.combo_groups where combo_id = c.id) then raise exception 'Combo has no selection groups'; end if;
    v_components := '[]'; v_selections := '[]'; v_price := 0; v_line_tax := 0;
    for g in select * from churru_private.combo_groups where combo_id = c.id order by sort_order,id loop
      if g.selection_mode = 'fixed' then
        if (select count(*) from churru_private.combo_options where group_id = g.id) <> 1 then raise exception 'Fixed group must have exactly one option'; end if;
        select jsonb_build_object('group_id',g.id,'product_id',product_id,'quantity',g.quantity) into sel
        from churru_private.combo_options where group_id = g.id;
      else sel := null; end if;
      v_selected := 0;
      for p in
        select x.value as selection from jsonb_array_elements(
          case when sel is not null then jsonb_build_array(sel) else item->'selections' end) x
        where (x.value->>'group_id')::uuid = g.id
      loop
        if (p.selection->>'quantity')::integer is null or (p.selection->>'quantity')::integer not between 1 and 100 then raise exception 'Invalid selection quantity'; end if;
        v_selected := v_selected + (p.selection->>'quantity')::integer;
        select pr.*,cat.slug as category_slug into strict p
        from churru_private.combo_options o join churru_private.products pr on pr.id = o.product_id
        join churru_private.categories cat on cat.id = pr.category_id
        where o.group_id = g.id and o.product_id = (p.selection->>'product_id')::uuid and pr.active and pr.archived_at is null;
        -- Fetch quantity again after replacing the record with the product row.
        select sum((x->>'quantity')::integer)::integer into v_cost from jsonb_array_elements(
          case when sel is not null then jsonb_build_array(sel) else item->'selections' end) x
          where (x->>'group_id')::uuid = g.id and (x->>'product_id')::uuid = p.id;
        if exists(select 1 from jsonb_array_elements(v_selections) x where (x->>'group_id')::uuid = g.id and (x->>'product_id')::uuid = p.id) then
          raise exception 'Duplicate selection lines; use quantity instead';
        end if;
        if g.selection_mode='customer' and not g.allow_repeats and v_cost > 1 then raise exception 'Repeated selections are not allowed'; end if;
        if p.sale_price_cents is null then raise exception 'Product selling price is not configured'; end if;
        v_charged_price:=churru_private.adjusted_price(p.sale_price_cents,c.price_adjustment_bps);
        v_unit_tax:=churru_private.product_tax(v_charged_price,p.tax_rate_bps,p.tax_inclusive);
        v_price := v_price + churru_private.product_total(v_charged_price,p.tax_rate_bps,p.tax_inclusive)*v_cost;
        v_line_tax := v_line_tax + v_unit_tax*v_cost;
        v_selections := v_selections || jsonb_build_array(jsonb_build_object('group_id',g.id,'group_name',g.name,'selection_mode',g.selection_mode,'product_id',p.id,'name',p.name,'quantity',v_cost,'sale_price_cents',p.sale_price_cents,'charged_price_cents',v_charged_price,'tax_rate_bps',p.tax_rate_bps,'tax_inclusive',p.tax_inclusive,'unit_tax_cents',v_unit_tax,'unit_total_cents',churru_private.product_total(v_charged_price,p.tax_rate_bps,p.tax_inclusive)));
        v_components := v_components || jsonb_build_array(jsonb_build_object('product_id',p.id,'name',p.name,'category_slug',p.category_slug,'quantity',v_cost*v_qty,'unit_cost_cents',p.unit_cost_cents,'tracked',p.track_inventory));
      end loop;
      if v_selected <> g.quantity then raise exception 'Selection quantity does not match combo group'; end if;
    end loop;
    for p in select pr.*,cat.slug as category_slug,cc.quantity from churru_private.combo_consumables cc
      join churru_private.products pr on pr.id = cc.product_id join churru_private.categories cat on cat.id = pr.category_id where cc.combo_id = c.id loop
      if not p.active or p.archived_at is not null then raise exception 'Required consumable unavailable'; end if;
      v_components := v_components || jsonb_build_array(jsonb_build_object('product_id',p.id,'name',p.name,'category_slug',p.category_slug,'quantity',p.quantity*v_qty,'unit_cost_cents',p.unit_cost_cents,'tracked',p.track_inventory));
    end loop;
    select coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'name',name,'category_slug',category_slug,'quantity',quantity,'unit_cost_cents',unit_cost_cents,'tracked',tracked) order by product_id),'[]')
    into v_components from (
      select x->>'product_id' product_id,x->>'name' name,x->>'category_slug' category_slug,sum((x->>'quantity')::integer)::integer quantity,
        (x->>'unit_cost_cents')::integer unit_cost_cents,(x->>'tracked')::boolean tracked
      from jsonb_array_elements(v_components) x group by 1,2,3,5,6) a;
    select coalesce(sum((x->>'quantity')::integer*(x->>'unit_cost_cents')::integer),0)::integer into v_cost from jsonb_array_elements(v_components) x;
    v_subtotal := v_subtotal + (v_price-v_line_tax)*v_qty;
    v_tax := v_tax + v_line_tax*v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object('combo_id',c.id,'name',c.name,'quantity',v_qty,'price_adjustment_bps',c.price_adjustment_bps,'unit_price_cents',v_price,'subtotal_cents',(v_price-v_line_tax)*v_qty,'tax_cents',v_line_tax*v_qty,'cost_cents',v_cost,'selections',v_selections,'components',v_components));
    v_all := v_all || v_components;
  end loop;
  if v_subtotal+v_tax<=0 then raise exception 'Order total must be positive'; end if;
  v_result := jsonb_build_object('items',v_items,'components',v_all,'subtotal_cents',v_subtotal,
    'tax_cents',v_tax,'total_cents',v_subtotal+v_tax);
  -- Approval fingerprints cover the customer-visible contract, not private costs
  -- (which must neither leak through a guessable hash nor force invisible repricing).
  return v_result || jsonb_build_object('fingerprint',encode(extensions.digest(
    ((v_result-'components'-'items') || jsonb_build_object('items',(
      select jsonb_agg(x-'components'-'cost_cents') from jsonb_array_elements(v_items) x)))::text,'sha256'),'hex'));
exception when no_data_found then raise exception 'Selected product unavailable';
end $$;

create or replace function api.get_menu()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; v_available boolean; v_recoverable boolean; v_status text; begin
  select * into strict s from churru_private.business_settings;
  select exists(select 1 from churru_private.combos c where c.active and c.archived_at is null and churru_private.combo_available(c.id)) into v_available;
  select exists(select 1 from churru_private.combos c where c.active and c.archived_at is null and churru_private.combo_available(c.id,true)) into v_recoverable;
  v_status := case when not s.launch_ready or s.operating_mode='closed' then 'closed'
    when s.operating_mode='paused' then 'paused' when s.operating_mode='sold_out' then 'sold_out'
    when not exists(select 1 from churru_private.payment_methods where enabled) then 'paused'
    when churru_private.estimate_ready()>now()+make_interval(mins=>s.max_wait_minutes) then 'paused'
    when not v_available then case when v_recoverable then 'temporarily_unavailable' else 'sold_out' end else 'open' end;
  return jsonb_build_object('business',jsonb_build_object('name',s.name,'status',v_status,'timezone',s.timezone,
    'pickup_instructions',s.pickup_instructions,'content',s.public_content,
    'estimated_ready_at',churru_private.estimate_ready()),
    'hours',coalesce((select jsonb_agg(to_jsonb(h) order by weekday,opens_at) from churru_private.business_hours h),'[]'),
    'exceptions',coalesce((select jsonb_agg(to_jsonb(e) order by local_date) from churru_private.schedule_exceptions e where local_date >= (now() at time zone s.timezone)::date),'[]'),
    'payment_methods',coalesce((select jsonb_agg(code order by code) from churru_private.payment_methods where enabled),'[]'),
    'categories',coalesce((select jsonb_agg(to_jsonb(c) order by sort_order) from churru_private.categories c),'[]'),
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'category_id',p.category_id,'name',p.name,'description',p.description,
      'image_url',p.image_url,'ingredients',p.ingredients,'allergens',p.allergens,'sale_price_cents',p.sale_price_cents,'tax_rate_bps',p.tax_rate_bps,'tax_inclusive',p.tax_inclusive,'unit_total_cents',churru_private.product_total(p.sale_price_cents,p.tax_rate_bps,p.tax_inclusive),'sort_order',p.sort_order,
      'available',p.sale_price_cents is not null and (not p.track_inventory or coalesce(st.available,0)>0)) order by p.sort_order,p.id)
      from churru_private.products p left join churru_private.stock st on st.product_id=p.id where p.active and p.archived_at is null),'[]'),
    'combos',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'description',c.description,
      'price_adjustment_bps',c.price_adjustment_bps,'min_price_cents',churru_private.combo_min_price(c.id),'available',churru_private.combo_available(c.id),
      'groups',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'quantity',g.quantity,'allow_repeats',g.allow_repeats,'selection_mode',g.selection_mode,
        'options',coalesce((select jsonb_agg(jsonb_build_object('product_id',o.product_id,'unit_total_cents',churru_private.product_total(churru_private.adjusted_price(p.sale_price_cents,c.price_adjustment_bps),p.tax_rate_bps,p.tax_inclusive)))
          from churru_private.combo_options o join churru_private.products p on p.id=o.product_id where o.group_id=g.id and p.active and p.archived_at is null),'[]')) order by g.sort_order,g.id)
        from churru_private.combo_groups g where g.combo_id=c.id),'[]')) order by c.sort_order,c.id)
      from churru_private.combos c where c.active and c.archived_at is null),'[]'));
end $$;

create or replace function api.admin_get_configuration()
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff();
  return jsonb_build_object('business',(select to_jsonb(s) from churru_private.business_settings s),
    'hours',coalesce((select jsonb_agg(to_jsonb(h)) from churru_private.business_hours h),'[]'),
    'exceptions',coalesce((select jsonb_agg(to_jsonb(e)) from churru_private.schedule_exceptions e),'[]'),
    'payment_methods',coalesce((select jsonb_agg(to_jsonb(p)) from churru_private.payment_methods p),'[]'),
    'templates',coalesce((select jsonb_agg(to_jsonb(t)) from churru_private.message_templates t),'[]'),
    'categories',coalesce((select jsonb_agg(to_jsonb(c)) from churru_private.categories c),'[]'),
    'products',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('unit_total_cents',churru_private.product_total(p.sale_price_cents,p.tax_rate_bps,p.tax_inclusive)) order by sort_order,id) from churru_private.products p),'[]'),
    'combos',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('min_price_cents',churru_private.combo_min_price(c.id),'groups',coalesce((select jsonb_agg(to_jsonb(g)||jsonb_build_object('options',coalesce((select jsonb_agg(jsonb_build_object('product_id',op.product_id,'unit_total_cents',churru_private.product_total(churru_private.adjusted_price(pr.sale_price_cents,c.price_adjustment_bps),pr.tax_rate_bps,pr.tax_inclusive))) from churru_private.combo_options op join churru_private.products pr on pr.id=op.product_id where group_id=g.id),'[]'))) from churru_private.combo_groups g where combo_id=c.id),'[]'),
      'consumables',coalesce((select jsonb_agg(to_jsonb(cc)) from churru_private.combo_consumables cc where combo_id=c.id),'[]'))) from churru_private.combos c),'[]'));
end $$;

create or replace function churru_private.place_order(p_key text,p_phone text,p_items jsonb,p_quote_fingerprint text,p_payment_method text,p_tracking_token text,p_source text default 'whatsapp')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; q jsonb; v_request jsonb; v_old jsonb; v_order uuid; v_customer uuid;
  m churru_private.payment_methods; it jsonb; cp jsonb; a record; v_item uuid; v_available integer; v_churros integer; v_result jsonb;
begin
  v_request := jsonb_build_object('phone',p_phone,'items',p_items,'fingerprint',p_quote_fingerprint,'method',p_payment_method,'token_hash',encode(churru_private.validate_token(p_tracking_token),'hex'),'source',p_source);
  v_old := churru_private.begin_command(p_key,'create_order',v_request); if v_old is not null then return v_old; end if;
  if p_source is null or p_source not in ('web','whatsapp','manual') then raise exception 'Invalid order source'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings;
  if not s.launch_ready or s.operating_mode<>'open' then raise exception 'Business is not accepting orders'; end if;
  select * into m from churru_private.payment_methods where code=p_payment_method and enabled;
  if not found then raise exception 'Payment method unavailable'; end if;
  select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone for update;
  if (select blocked from churru_private.customers where id=v_customer) then raise exception 'Customer is blocked'; end if;
  q := churru_private.build_quote(p_items);
  if p_quote_fingerprint is distinct from q->>'fingerprint' then raise exception using errcode='22023',message='Quote changed; customer approval required'; end if;
  select coalesce(sum((x->>'quantity')::integer),0)::integer into v_churros from jsonb_array_elements(q->'components') x where x->>'category_slug'='churros';
  if churru_private.estimate_ready(v_churros)>now()+make_interval(mins=>s.max_wait_minutes) then raise exception 'Kitchen wait limit reached'; end if;
  -- Sorted row locks make last-unit reservations atomic and avoid cross-product deadlocks.
  for a in select (x->>'product_id')::uuid product_id,sum((x->>'quantity')::integer)::integer quantity
    from jsonb_array_elements(q->'components') x where (x->>'tracked')::boolean group by 1 order by 1 loop
    insert into churru_private.stock(product_id) values(a.product_id) on conflict do nothing;
    select available into v_available from churru_private.stock where product_id=a.product_id for update;
    if v_available<a.quantity then raise exception using errcode='P0001',message='Insufficient inventory'; end if;
  end loop;
  insert into churru_private.orders(customer_id,source,payment_method,payment_instructions,subtotal_cents,tax_cents,total_cents,cost_cents,
    reservation_expires_at,tracking_starts_at,tracking_hours,tracking_expires_at,estimated_ready_at)
  values(v_customer,p_source,p_payment_method,jsonb_build_object('recipient',m.recipient,'identifier',m.identifier,'instructions',m.instructions,
      'declaration_warning',case when m.code='zelle' then 'Pulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.' else null end),
    (q->>'subtotal_cents')::integer,(q->>'tax_cents')::integer,(q->>'total_cents')::integer,
    (select sum((x->>'cost_cents')::integer)::integer from jsonb_array_elements(q->'items') x),
    now()+make_interval(mins=>s.reservation_minutes),s.tracking_starts_at,s.tracking_hours,
    case when s.tracking_starts_at='created_at' then now()+make_interval(hours=>s.tracking_hours) end,churru_private.estimate_ready(v_churros)) returning id into v_order;
  for it in select value from jsonb_array_elements(q->'items') loop
    insert into churru_private.order_items(order_id,combo_id,combo_name,quantity,unit_price_cents,cost_cents,selections,price_adjustment_bps)
      values(v_order,(it->>'combo_id')::uuid,it->>'name',(it->>'quantity')::integer,(it->>'unit_price_cents')::integer,(it->>'cost_cents')::integer,it->'selections',(it->>'price_adjustment_bps')::integer) returning id into v_item;
    for cp in select value from jsonb_array_elements(it->'components') loop
      insert into churru_private.order_components(order_id,order_item_id,product_id,product_name,category_slug,quantity,unit_cost_cents,tracked)
      values(v_order,v_item,(cp->>'product_id')::uuid,cp->>'name',cp->>'category_slug',(cp->>'quantity')::integer,(cp->>'unit_cost_cents')::integer,(cp->>'tracked')::boolean);
    end loop;
  end loop;
  for a in select product_id,sum(quantity)::integer quantity from churru_private.order_components where order_id=v_order and tracked group by product_id order by product_id loop
    insert into churru_private.allocations(order_id,product_id,quantity) values(v_order,a.product_id,a.quantity);
    perform churru_private.move_stock(a.product_id,'reserve',a.quantity,0,a.quantity,0,'Checkout reservation',v_order);
  end loop;
  insert into churru_private.tracking_tokens(token_hash,order_id,token_value) values(churru_private.validate_token(p_tracking_token),v_order,p_tracking_token);
  insert into churru_private.analytics_events(kind,source,customer_id,order_id) values('order_created',p_source,v_customer,v_order);
  perform churru_private.order_event(v_order,'received','Order received',jsonb_build_object('chat_reply',p_source in ('web','whatsapp')));
  -- Cash is explicitly accepted by a second customer action, just like the chat flow.
  v_result := jsonb_build_object('order_id',v_order,'order_number',(select order_number from churru_private.orders where id=v_order),
    'total_cents',q->'total_cents','payment_instructions',(select payment_instructions from churru_private.orders where id=v_order),
    'reservation_expires_at',now()+make_interval(mins=>s.reservation_minutes));
  return churru_private.end_command(p_key,'create_order',v_request,v_result);
end $$;

grant create on schema churru_private to churru_api_owner;
revoke all on function churru_private.adjusted_price(integer,integer) from public,anon,authenticated,service_role;
alter function churru_private.adjusted_price(integer,integer) owner to churru_api_owner;
grant execute on function churru_private.adjusted_price(integer,integer) to postgres;
revoke create on schema churru_private from churru_api_owner;
notify pgrst,'reload schema';
