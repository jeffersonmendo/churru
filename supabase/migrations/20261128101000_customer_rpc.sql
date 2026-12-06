create function churru_private.combo_available(p_combo uuid,p_include_held boolean default false)
returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from churru_private.combo_groups where combo_id=p_combo)
    and not exists(
      select 1 from churru_private.combo_groups g where g.combo_id=p_combo and g.quantity > (
        select coalesce(sum(case when not p.track_inventory then case when g.allow_repeats then g.quantity else 1 end
          when g.allow_repeats then greatest(coalesce(case when p_include_held then s.on_hand-s.committed else s.available end,0),0)
          else least(greatest(coalesce(case when p_include_held then s.on_hand-s.committed else s.available end,0),0),1) end),0)
        from churru_private.combo_options o join churru_private.products p on p.id=o.product_id
        left join churru_private.stock s on s.product_id=p.id where o.group_id=g.id and p.active and p.archived_at is null))
    and not exists(select 1 from churru_private.combo_consumables c join churru_private.products p on p.id=c.product_id
      left join churru_private.stock s on s.product_id=p.id where c.combo_id=p_combo
      and (not p.active or p.archived_at is not null or (p.track_inventory and coalesce(case when p_include_held then s.on_hand-s.committed else s.available end,0)<c.quantity)))
$$;
create function api.get_menu()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; v_available boolean; v_recoverable boolean; v_status text; begin
  select * into strict s from churru_private.business_settings;
  select exists(select 1 from churru_private.combos c where c.active and c.archived_at is null and churru_private.combo_available(c.id)) into v_available;
  select exists(select 1 from churru_private.combos c where c.active and c.archived_at is null and churru_private.combo_available(c.id,true)) into v_recoverable;
  v_status := case when not s.launch_ready or s.operating_mode='closed' or not churru_private.schedule_open() then 'closed'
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

create function api.quote_cart(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare q jsonb; begin
  q := churru_private.build_quote(p_items);
  return (q-'components'-'items') || jsonb_build_object('items',(select jsonb_agg(x-'components'-'cost_cents') from jsonb_array_elements(q->'items') x));
end $$;
create function api.create_cart(p_token text,p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_hash bytea := churru_private.validate_token(p_token); c churru_private.carts; v_created uuid; begin
  perform churru_private.build_quote(p_items);
  insert into churru_private.carts(token_hash,items) values(v_hash,p_items) on conflict do nothing returning id into v_created;
  select * into strict c from churru_private.carts where token_hash=v_hash;
  if c.items <> p_items then raise exception 'Cart token already used'; end if;
  if c.expires_at <= now() then raise exception 'Cart expired'; end if;
  if v_created is not null then insert into churru_private.analytics_events(kind,source) values('cart_created','web'); end if;
  return jsonb_build_object('id',c.id,'expires_at',c.expires_at);
end $$;
create function api.bot_claim_cart(p_phone text,p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.carts; v_customer uuid; q jsonb; v_revision boolean:=false; begin
  perform churru_private.require_backend();
  select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone;
  select * into c from churru_private.carts where token_hash=churru_private.validate_token(p_token) and expires_at>now() for update;
  if not found then raise exception 'Cart unavailable'; end if;
  if c.claimed_customer_id is not null and c.claimed_customer_id<>v_customer then raise exception 'Cart unavailable'; end if;
  update churru_private.carts set claimed_customer_id=v_customer where id=c.id;
  begin
    q:=api.quote_cart(c.items);
  exception when raise_exception or no_data_found then
    -- Return the original bag even when an option was deactivated after export.
    -- The bot must help replace it, not lose the customer's selections.
    v_revision:=true;
  end;
  return jsonb_build_object('items',c.items,'quote',q,'needs_revision',v_revision);
end $$;

create function api.bot_receive_message(p_provider_id text,p_phone text,p_received_at timestamptz,p_payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_customer uuid; v_inserted text; v_existing uuid; begin
  perform churru_private.require_backend();
  if p_provider_id is null or length(p_provider_id) not between 1 and 250 or p_received_at is null or p_received_at>now()+interval '1 minute' then raise exception 'Invalid inbound message'; end if;
  perform pg_advisory_xact_lock(hashtextextended('inbound:'||p_provider_id,0));
  select m.customer_id into v_existing from churru_private.inbound_messages m where provider_message_id=p_provider_id;
  if found then
    if not exists(select 1 from churru_private.customers where id=v_existing and whatsapp_phone=p_phone) then raise exception 'Provider message belongs to another customer'; end if;
    return jsonb_build_object('customer_id',v_existing,'duplicate',true,'processed',(select processed_at is not null from churru_private.inbound_messages where provider_message_id=p_provider_id));
  end if;
  insert into churru_private.customers(whatsapp_phone,last_inbound_at) values(p_phone,p_received_at)
    on conflict(whatsapp_phone) do update set last_inbound_at=greatest(churru_private.customers.last_inbound_at,excluded.last_inbound_at) returning id into v_customer;
  insert into churru_private.inbound_messages(provider_message_id,customer_id,received_at,payload)
    values(p_provider_id,v_customer,p_received_at,p_payload) on conflict do nothing returning provider_message_id into v_inserted;
  select customer_id into v_existing from churru_private.inbound_messages where provider_message_id=p_provider_id;
  if v_existing<>v_customer then raise exception 'Provider message belongs to another customer'; end if;
  insert into churru_private.bot_sessions(customer_id) values(v_customer) on conflict do nothing;
  return jsonb_build_object('customer_id',v_customer,'duplicate',v_inserted is null,'processed',false);
end $$;
create function api.bot_save_session(p_phone text,p_expected_version integer,p_state text,p_context jsonb,p_human_requested boolean default false,p_processed_message text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_customer uuid; v_version integer; begin
  perform churru_private.require_backend();
  if length(p_state) not between 1 and 100 or jsonb_typeof(p_context) is distinct from 'object' or octet_length(p_context::text)>65536 then raise exception 'Invalid session'; end if;
  select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone;
  update churru_private.bot_sessions set state=p_state,context=p_context,human_requested=p_human_requested,version=version+1,updated_at=now(),expires_at=now()+interval '24 hours'
    where customer_id=v_customer and version=p_expected_version returning version into v_version;
  if not found then raise exception using errcode='40001',message='Session version conflict'; end if;
  if p_processed_message is not null then
    update churru_private.inbound_messages set processed_at=now() where provider_message_id=p_processed_message and customer_id=v_customer;
    if not found then raise exception 'Inbound message unavailable'; end if;
  end if;
  return jsonb_build_object('version',v_version);
end $$;
create function api.bot_customer_context(p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.customers; begin
  perform churru_private.require_backend();
  select * into strict c from churru_private.customers where whatsapp_phone=p_phone;
  return jsonb_build_object('customer',to_jsonb(c),'session',(select to_jsonb(s) from churru_private.bot_sessions s where customer_id=c.id),
    'orders',coalesce((select jsonb_agg(to_jsonb(o) || churru_private.balance(o.id) order by o.created_at desc) from
      (select * from churru_private.orders where customer_id=c.id order by created_at desc limit 20) o),'[]'),
    'last_order_items',coalesce((select jsonb_agg(jsonb_build_object('combo_id',i.combo_id,'quantity',i.quantity,
      'selections',coalesce((select jsonb_agg(x-'name'-'group_name'-'supplement_cents'-'selection_mode') from jsonb_array_elements(i.selections) x where x->>'selection_mode'='customer'),'[]'::jsonb)))
      from churru_private.order_items i where order_id=(select id from churru_private.orders where customer_id=c.id and status='completed' order by completed_at desc limit 1)),'[]'));
end $$;

create function churru_private.place_order(p_key text,p_phone text,p_items jsonb,p_quote_fingerprint text,p_payment_method text,p_tracking_token text,p_source text default 'whatsapp')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; q jsonb; v_request jsonb; v_old jsonb; v_order uuid; v_customer uuid;
  m churru_private.payment_methods; it jsonb; cp jsonb; a record; v_item uuid; v_available integer; v_churros integer; v_result jsonb;
begin
  v_request := jsonb_build_object('phone',p_phone,'items',p_items,'fingerprint',p_quote_fingerprint,'method',p_payment_method,'token_hash',encode(churru_private.validate_token(p_tracking_token),'hex'),'source',p_source);
  v_old := churru_private.begin_command(p_key,'create_order',v_request); if v_old is not null then return v_old; end if;
  if p_source is null or p_source not in ('web','whatsapp','manual') then raise exception 'Invalid order source'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings;
  if not s.launch_ready or s.tax_rate_bps is null or s.operating_mode<>'open' or not churru_private.schedule_open() then raise exception 'Business is not accepting orders'; end if;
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

create function api.bot_create_order(p_key text,p_phone text,p_items jsonb,p_quote_fingerprint text,p_payment_method text,p_tracking_token text,p_source text default 'whatsapp')
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_backend();
  if p_source is null or p_source not in ('web','whatsapp') then raise exception 'Invalid bot order source'; end if;
  return churru_private.place_order(p_key,p_phone,p_items,p_quote_fingerprint,p_payment_method,p_tracking_token,p_source);
end $$;
create function api.admin_create_manual_order(p_key text,p_phone text,p_items jsonb,p_quote_fingerprint text,p_payment_method text,p_tracking_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; begin
  perform churru_private.require_staff();
  insert into churru_private.customers(whatsapp_phone) values(p_phone) on conflict do nothing;
  r:=churru_private.place_order(p_key,p_phone,p_items,p_quote_fingerprint,p_payment_method,p_tracking_token,'manual');
  perform churru_private.audit('create_manual_order',r->>'order_id',jsonb_build_object('source','manual'));
  return r;
end $$;

create function api.bot_confirm_cash(p_key text,p_phone text,p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb := jsonb_build_object('phone',p_phone,'order',p_order); prev jsonb; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'confirm_cash',req); if prev is not null then return prev; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found then raise exception 'Order unavailable'; end if;
  if o.payment_method<>'cash' or o.status<>'awaiting_payment' or o.reservation_expires_at<=now() then raise exception 'Cash order cannot be accepted'; end if;
  perform churru_private.accept_order(p_order);
  update churru_private.customers set last_payment_method='cash' where id=o.customer_id;
  return churru_private.end_command(p_key,'confirm_cash',req,jsonb_build_object('order_id',p_order,'status','confirmed'));
end $$;
create function api.bot_change_payment_method(p_key text,p_phone text,p_order uuid,p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; m churru_private.payment_methods; req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'method',p_method); prev jsonb; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'change_method',req); if prev is not null then return prev; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found then raise exception 'Order unavailable'; end if;
  if o.status<>'awaiting_payment' or o.reservation_expires_at<=now() or exists(select 1 from churru_private.payment_declarations where order_id=p_order)
    then raise exception 'Payment method requires administrative review'; end if;
  select * into m from churru_private.payment_methods where code=p_method and enabled;
  if not found then raise exception 'Payment method unavailable'; end if;
  update churru_private.orders set payment_method=p_method,payment_instructions=jsonb_build_object('recipient',m.recipient,'identifier',m.identifier,'instructions',m.instructions,
    'declaration_warning',case when m.code='zelle' then 'Pulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.' else null end) where id=p_order;
  perform churru_private.order_event(p_order,'payment_method_changed','Payment method updated');
  return churru_private.end_command(p_key,'change_method',req,jsonb_build_object('order_id',p_order,'method',p_method));
end $$;
create function api.bot_declare_zelle(p_key text,p_phone text,p_order uuid,p_payer_name text,p_amount_cents integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'payer',p_payer_name,'amount',p_amount_cents); prev jsonb; v_id uuid; v_late boolean; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'declare_zelle',req); if prev is not null then return prev; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found then raise exception 'Order unavailable'; end if;
  if o.payment_method<>'zelle' or o.status not in ('awaiting_payment','expired','payment_review') then raise exception 'Zelle declaration is not allowed'; end if;
  if exists(select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'A declaration is already pending'; end if;
  v_late := o.status='expired' or (o.status='awaiting_payment' and o.reservation_expires_at<=now())
    or exists(select 1 from churru_private.allocations where order_id=p_order and state='released');
  if v_late and o.status<>'expired' then perform churru_private.close_order(p_order,'expired','Payment deadline elapsed before declaration'); end if;
  insert into churru_private.payment_declarations(order_id,payer_name,amount_cents,late) values(p_order,trim(p_payer_name),p_amount_cents,v_late) returning id into v_id;
  update churru_private.orders set status='payment_review',payment_status='review',review_due_at=now()+make_interval(mins=>(select review_minutes from churru_private.business_settings)) where id=p_order;
  if v_late then insert into churru_private.order_issues(order_id,kind,public_message) values(p_order,'late_payment','Late payment requires manual review; do not transfer again'); end if;
  perform churru_private.order_event(p_order,'payment_declared','Payment declaration received; awaiting bank verification');
  return churru_private.end_command(p_key,'declare_zelle',req,jsonb_build_object('declaration_id',v_id,'late',v_late));
end $$;
create function api.bot_correct_payer(p_key text,p_phone text,p_declaration uuid,p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order uuid; req jsonb:=jsonb_build_object('phone',p_phone,'declaration',p_declaration,'name',p_name); prev jsonb; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'correct_payer',req); if prev is not null then return prev; end if;
  select o.id into v_order from churru_private.payment_declarations d join churru_private.orders o on o.id=d.order_id
    join churru_private.customers c on c.id=o.customer_id where d.id=p_declaration and c.whatsapp_phone=p_phone and d.status='pending' for update of o;
  if not found then raise exception 'Declaration unavailable'; end if;
  update churru_private.payment_declarations set payer_name=trim(p_name) where id=p_declaration;
  perform churru_private.order_event(v_order,'payer_corrected','Payer details updated for review');
  return churru_private.end_command(p_key,'correct_payer',req,jsonb_build_object('declaration_id',p_declaration));
end $$;
create function api.bot_arrive(p_key text,p_phone text,p_order uuid,p_vehicle text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'vehicle',p_vehicle); prev jsonb; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'arrive',req); if prev is not null then return prev; end if;
  if p_vehicle is null or length(trim(p_vehicle)) not between 3 and 200 then raise exception 'Vehicle description required'; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found or o.status<>'confirmed' then raise exception 'Order is not awaiting pickup'; end if;
  update churru_private.orders set arrived_at=coalesce(arrived_at,now()),vehicle_description=trim(p_vehicle) where id=p_order;
  perform churru_private.order_event(p_order,'customer_arrived','Customer arrival recorded');
  return churru_private.end_command(p_key,'arrive',req,jsonb_build_object('order_id',p_order));
end $$;
create function api.get_order_tracking(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  select o1.* into o from churru_private.tracking_tokens t join churru_private.orders o1 on o1.id=t.order_id
    where t.token_hash=churru_private.validate_token(p_token) and t.revoked_at is null and (o1.tracking_expires_at is null or o1.tracking_expires_at>now());
  if not found then raise exception using errcode='P0002',message='Tracking link unavailable'; end if;
  return jsonb_build_object('order_number',o.order_number,'status',o.status,'kitchen_status',o.kitchen_status,'payment_status',o.payment_status,
    'payment_method',o.payment_method,'subtotal_cents',o.subtotal_cents,'tax_cents',o.tax_cents,'total_cents',o.total_cents,
    'estimated_ready_at',o.estimated_ready_at,'arrived_at',o.arrived_at,'delivered_at',o.delivered_at,'expires_at',o.tracking_expires_at,'version',o.version,
    'realtime_topic','churru:tracking:'||encode(churru_private.validate_token(p_token),'hex'),
    'pickup_instructions',(select pickup_instructions from churru_private.business_settings),
    'items',coalesce((select jsonb_agg(jsonb_build_object('name',combo_name,'quantity',quantity,'unit_price_cents',unit_price_cents,'selections',selections)) from churru_private.order_items where order_id=o.id),'[]'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('type',event_type,'message',public_message,'created_at',created_at) order by id) from churru_private.order_events where order_id=o.id and public_message is not null),'[]'),
    'issues',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'message',public_message,'resolved_at',resolved_at)) from churru_private.order_issues where order_id=o.id),'[]')) || churru_private.balance(o.id);
end $$;

create function api.bot_set_customer_name(p_key text,p_phone text,p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('phone',p_phone,'name',p_name); prev jsonb; v_id uuid; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'customer_name',req); if prev is not null then return prev; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 180 then raise exception 'Invalid customer name'; end if;
  update churru_private.customers set name=trim(p_name) where whatsapp_phone=p_phone returning id into v_id;
  if not found then raise exception 'Customer unavailable'; end if;
  return churru_private.end_command(p_key,'customer_name',req,jsonb_build_object('customer_id',v_id));
end $$;
