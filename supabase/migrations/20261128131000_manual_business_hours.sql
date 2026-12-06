-- Published hours are informational. The owner controls open/paused/closed/sold_out.
-- Keep launch, payment, capacity and inventory protections; never close from the clock.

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
    'pickup_instructions',s.pickup_instructions,'content',s.public_content,'tax_rate_bps',s.tax_rate_bps,'tax_inclusive',s.tax_inclusive,
    'estimated_ready_at',churru_private.estimate_ready()),
    'hours',coalesce((select jsonb_agg(to_jsonb(h) order by weekday,opens_at) from churru_private.business_hours h),'[]'),
    'exceptions',coalesce((select jsonb_agg(to_jsonb(e) order by local_date) from churru_private.schedule_exceptions e where local_date >= (now() at time zone s.timezone)::date),'[]'),
    'payment_methods',coalesce((select jsonb_agg(code order by code) from churru_private.payment_methods where enabled),'[]'),
    'categories',coalesce((select jsonb_agg(to_jsonb(c) order by sort_order) from churru_private.categories c),'[]'),
    'products',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'category_id',p.category_id,'name',p.name,'description',p.description,
      'image_url',p.image_url,'ingredients',p.ingredients,'allergens',p.allergens,'supplement_cents',p.supplement_cents,'sort_order',p.sort_order,
      'available',not p.track_inventory or coalesce(st.available,0)>0) order by p.sort_order,p.id)
      from churru_private.products p left join churru_private.stock st on st.product_id=p.id where p.active and p.archived_at is null),'[]'),
    'combos',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'description',c.description,
      'base_price_cents',c.base_price_cents,'available',churru_private.combo_available(c.id),
      'groups',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'quantity',g.quantity,'allow_repeats',g.allow_repeats,'selection_mode',g.selection_mode,
        'options',coalesce((select jsonb_agg(jsonb_build_object('product_id',o.product_id,'supplement_cents',coalesce(o.supplement_cents,p.supplement_cents)))
          from churru_private.combo_options o join churru_private.products p on p.id=o.product_id where o.group_id=g.id and p.active and p.archived_at is null),'[]')) order by g.sort_order,g.id)
        from churru_private.combo_groups g where g.combo_id=c.id),'[]')) order by c.sort_order,c.id)
      from churru_private.combos c where c.active and c.archived_at is null),'[]'));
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
  if not s.launch_ready or s.tax_rate_bps is null or s.operating_mode<>'open' then raise exception 'Business is not accepting orders'; end if;
  select * into m from churru_private.payment_methods where code=p_payment_method and enabled;
  if not found then raise exception 'Payment method unavailable'; end if;
  select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone;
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
  insert into churru_private.orders(customer_id,source,payment_method,payment_instructions,subtotal_cents,tax_cents,total_cents,tax_rate_bps,tax_inclusive,cost_cents,
    reservation_expires_at,tracking_starts_at,tracking_hours,tracking_expires_at,estimated_ready_at)
  values(v_customer,p_source,p_payment_method,jsonb_build_object('recipient',m.recipient,'identifier',m.identifier,'instructions',m.instructions,
      'declaration_warning',case when m.code='zelle' then 'Pulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.' else null end),
    (q->>'subtotal_cents')::integer,(q->>'tax_cents')::integer,(q->>'total_cents')::integer,s.tax_rate_bps,s.tax_inclusive,
    (select sum((x->>'cost_cents')::integer)::integer from jsonb_array_elements(q->'items') x),
    now()+make_interval(mins=>s.reservation_minutes),s.tracking_starts_at,s.tracking_hours,
    case when s.tracking_starts_at='created_at' then now()+make_interval(hours=>s.tracking_hours) end,churru_private.estimate_ready(v_churros)) returning id into v_order;
  for it in select value from jsonb_array_elements(q->'items') loop
    insert into churru_private.order_items(order_id,combo_id,combo_name,quantity,unit_price_cents,cost_cents,selections)
      values(v_order,(it->>'combo_id')::uuid,it->>'name',(it->>'quantity')::integer,(it->>'unit_price_cents')::integer,(it->>'cost_cents')::integer,it->'selections') returning id into v_item;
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
  perform churru_private.order_event(v_order,'received','Order received');
  -- Cash is explicitly accepted by a second customer action, just like the chat flow.
  v_result := jsonb_build_object('order_id',v_order,'order_number',(select order_number from churru_private.orders where id=v_order),
    'total_cents',q->'total_cents','payment_instructions',(select payment_instructions from churru_private.orders where id=v_order),
    'reservation_expires_at',now()+make_interval(mins=>s.reservation_minutes));
  return churru_private.end_command(p_key,'create_order',v_request,v_result);
end $$;
