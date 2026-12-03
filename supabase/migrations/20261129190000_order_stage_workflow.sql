-- Order stages are the operational truth. Basket capacity informs estimates, not a second workflow.
-- Retain historical batches; do not rewrite or repair test/live orders.
alter table churru_private.customers add column blocked boolean not null default false;
alter table churru_private.customers add column last_reported_payer text;

create or replace function api.admin_advance_order(p_key text,p_order uuid,p_target text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'target',p_target); prev jsonb; b jsonb; begin
  if p_target='delivered' then perform churru_private.require_staff(array['owner','admin','pickup']);
  else perform churru_private.require_staff(array['owner','admin','kitchen']); end if;
  prev:=churru_private.begin_command(p_key,'advance_order',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'confirmed' then raise exception 'Order is not confirmed'; end if;
  if p_target='preparing' then perform churru_private.start_preparing(p_order);
  elsif p_target='packing' and o.kitchen_status='preparing' then
    update churru_private.orders set kitchen_status='packing',packing_at=now() where id=p_order;
    perform churru_private.order_event(p_order,'packing','Order is being packed');
  elsif p_target='ready' and o.kitchen_status='packing' then
    update churru_private.orders set kitchen_status='ready',ready_at=now(),estimated_ready_at=now() where id=p_order;
    perform churru_private.order_event(p_order,'ready','Order ready for pickup');
  elsif p_target='delivered' and o.kitchen_status='ready' then
    b:=churru_private.balance(p_order);
    if (b->>'net_received_cents')::integer<o.total_cents then raise exception 'Collect outstanding payment before delivery'; end if;
    update churru_private.orders set kitchen_status='delivered',status='completed',delivered_at=now(),completed_at=now(),
      tracking_expires_at=case when tracking_starts_at='completed_at' then now()+make_interval(hours=>tracking_hours) else tracking_expires_at end where id=p_order;
    insert into churru_private.analytics_events(kind,source,customer_id,order_id) values('order_completed',o.source,o.customer_id,p_order);
    perform churru_private.order_event(p_order,'delivered','Order delivered; thank you');
  else raise exception 'Invalid kitchen transition'; end if;
  perform churru_private.audit('advance_order',p_order::text,req);
  return churru_private.end_command(p_key,'advance_order',req,jsonb_build_object('order_id',p_order,'kitchen_status',p_target));
end $$;

create or replace function churru_private.estimate_ready(p_extra_churros integer default 0)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare s churru_private.business_settings; v_units integer; begin
  select * into strict s from churru_private.business_settings;
  select coalesce(sum(c.quantity),0)::integer into v_units from churru_private.order_components c
    join churru_private.orders o on o.id=c.order_id
    where o.status='confirmed' and o.kitchen_status in ('queued','preparing') and c.category_slug='churros';
  return now()+make_interval(secs => (ceil((v_units+greatest(p_extra_churros,0))::numeric /
    (s.basket_count*s.basket_capacity))*(s.cook_seconds+s.recovery_seconds)+s.pack_seconds)::double precision);
end $$;

create or replace function api.admin_get_kitchen()
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff(array['owner','admin','kitchen']);
  -- Kitchen staff receive no customer phone, payer, balance or tracking token.
  return jsonb_build_object('queue',coalesce((select jsonb_agg(jsonb_build_object(
    'id',o.id,'order_id',o.id,'order_number',o.order_number,'status',o.status,'kitchen_status',o.kitchen_status,
    'accepted_at',o.accepted_at,'created_at',o.created_at,'estimated_ready_at',o.estimated_ready_at,
    'ready_at',o.ready_at,'arrived_at',o.arrived_at,
    'components',(select jsonb_agg(jsonb_build_object('id',c.id,'product_id',c.product_id,'name',c.product_name,
      'category',c.category_slug,'quantity',c.quantity,'image_url',p.image_url) order by c.id)
      from churru_private.order_components c join churru_private.products p on p.id=c.product_id where c.order_id=o.id))
    order by case when (select queue_policy from churru_private.business_settings)='created_at' then o.created_at else o.accepted_at end,o.order_number)
    from churru_private.orders o where o.status='confirmed'),'[]'),
    'capacity',(select jsonb_build_object('basket_count',basket_count,'basket_capacity',basket_capacity,
      'cook_seconds',cook_seconds,'recovery_seconds',recovery_seconds,'pack_seconds',pack_seconds) from churru_private.business_settings));
end $$;

create or replace function api.admin_get_service()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_orders jsonb; v_policy text; begin
  perform churru_private.require_staff();
  select queue_policy into strict v_policy from churru_private.business_settings;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id',o.id,'order_number',o.order_number,'source',o.source,'status',o.status,
      'kitchen_status',o.kitchen_status,'payment_method',o.payment_method,'payment_status',o.payment_status,
      'total_cents',o.total_cents,'created_at',o.created_at,'accepted_at',o.accepted_at,
      'estimated_ready_at',o.estimated_ready_at,'ready_at',o.ready_at,
      'arrived_at',o.arrived_at,'vehicle_description',o.vehicle_description,
      'reservation_expires_at',o.reservation_expires_at,'review_due_at',o.review_due_at,
      'customer',jsonb_build_object('name',c.name,'whatsapp_phone',c.whatsapp_phone,'last_reported_payer',c.last_reported_payer,'last_verified_payer',c.last_verified_payer),
      'components',coalesce((select jsonb_agg(jsonb_build_object(
        'id',cp.id,'product_id',cp.product_id,'name',cp.product_name,'category',cp.category_slug,'quantity',cp.quantity,
        'image_url',(select p.image_url from churru_private.products p where p.id=cp.product_id)
      ) order by cp.id) from churru_private.order_components cp where cp.order_id=o.id),'[]'::jsonb),
      'declarations',coalesce((select jsonb_agg(jsonb_build_object(
        'id',d.id,'payer_name',d.payer_name,'amount_cents',d.amount_cents,
        'late',d.late,'declared_at',d.declared_at
      ) order by d.declared_at,d.id) from churru_private.payment_declarations d where d.order_id=o.id and d.status='pending'),'[]'::jsonb),
      'issues',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'public_message',i.public_message) order by i.created_at,i.id)
        from churru_private.order_issues i where i.order_id=o.id and i.resolved_at is null),'[]'::jsonb)
    ) || churru_private.balance(o.id)
    order by case when v_policy='created_at' then o.created_at else coalesce(o.accepted_at,o.created_at) end,o.order_number
  ),'[]'::jsonb) into v_orders
  from churru_private.orders o join churru_private.customers c on c.id=o.customer_id
  where o.status in ('awaiting_payment','payment_review','confirmed');
  return jsonb_build_object('orders',v_orders,'kitchen',api.admin_get_kitchen()-'queue','refreshed_at',now());
end $$;


-- Exact phone lookup only, restricted to administrators.
create function api.admin_find_customer(p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff();
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Invalid phone'; end if;
  return (select jsonb_build_object('id',id,'name',name,'blocked',blocked,
    'last_reported_payer',last_reported_payer,'last_verified_payer',last_verified_payer)
    from churru_private.customers where whatsapp_phone=p_phone);
end $$;

create function api.admin_save_customer(p_key text,p_customer uuid,p_name text,p_blocked boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('customer',p_customer,'name',p_name,'blocked',p_blocked); prev jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'save_customer',req); if prev is not null then return prev; end if;
  if p_blocked is null or length(coalesce(p_name,''))>120 then raise exception 'Invalid customer details'; end if;
  update churru_private.customers set name=nullif(trim(p_name),''),blocked=p_blocked where id=p_customer;
  if not found then raise exception 'Customer unavailable'; end if;
  perform churru_private.audit('save_customer',p_customer::text,req);
  return churru_private.end_command(p_key,'save_customer',req,jsonb_build_object('customer_id',p_customer));
end $$;

-- A reported payer is reusable input, never a verified receipt or a customer identity.
create function churru_private.remember_reported_payer()
returns trigger language plpgsql security definer set search_path = '' as $$ begin
  update churru_private.customers set last_reported_payer=new.payer_name
    where id=(select customer_id from churru_private.orders where id=new.order_id);
  return new;
end $$;
create trigger remember_reported_payer after insert on churru_private.payment_declarations
  for each row execute function churru_private.remember_reported_payer();

-- Replace the six-argument signature; the optional name preserves existing callers.
drop function api.admin_create_manual_order(text,text,jsonb,text,text,text);
create function api.admin_create_manual_order(p_key text,p_phone text,p_items jsonb,p_quote_fingerprint text,
  p_payment_method text,p_tracking_token text,p_customer_name text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; prev jsonb; req jsonb; begin
  perform churru_private.require_staff();
  if length(coalesce(p_customer_name,''))>120 then raise exception 'Invalid customer details'; end if;
  req:=jsonb_build_object('phone',p_phone,'items',p_items,'fingerprint',p_quote_fingerprint,'method',p_payment_method,
    'token_hash',encode(churru_private.validate_token(p_tracking_token),'hex'),'name',p_customer_name);
  prev:=churru_private.begin_command(p_key,'manual_order',req); if prev is not null then return prev; end if;
  insert into churru_private.customers(whatsapp_phone) values(p_phone) on conflict do nothing;
  perform 1 from churru_private.customers where whatsapp_phone=p_phone for update;
  if p_customer_name is not null then
    update churru_private.customers set name=nullif(trim(p_customer_name),'') where whatsapp_phone=p_phone;
  end if;
  r:=churru_private.place_order(p_key||':order',p_phone,p_items,p_quote_fingerprint,p_payment_method,p_tracking_token,'manual');
  perform churru_private.audit('create_manual_order',r->>'order_id',jsonb_build_object('source','manual'));
  return churru_private.end_command(p_key,'manual_order',req,r);
end $$;

-- Explicit permissions, including the replaced signature. Historical batch commands are retired.
grant create on schema api,churru_private to churru_api_owner;
alter function api.admin_find_customer(text) owner to churru_api_owner;
alter function api.admin_save_customer(text,uuid,text,boolean) owner to churru_api_owner;
alter function api.admin_create_manual_order(text,text,jsonb,text,text,text,text) owner to churru_api_owner;
alter function churru_private.remember_reported_payer() owner to churru_api_owner;
revoke create on schema api,churru_private from churru_api_owner;
revoke all on function api.admin_find_customer(text),api.admin_save_customer(text,uuid,text,boolean),
  api.admin_create_manual_order(text,text,jsonb,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function api.admin_find_customer(text),api.admin_save_customer(text,uuid,text,boolean),
  api.admin_create_manual_order(text,text,jsonb,text,text,text,text) to authenticated;
revoke all on function churru_private.remember_reported_payer() from public,anon,authenticated,service_role;
revoke execute on function api.admin_start_batch(text,integer,jsonb),api.admin_complete_batch(text,uuid) from authenticated;
notify pgrst,'reload schema';

create or replace function api.admin_get_order(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  perform churru_private.require_staff(); select * into strict o from churru_private.orders where id=p_order;
  return to_jsonb(o)||churru_private.balance(p_order)||jsonb_build_object(
    'refund_policy',churru_private.refund_allowance(p_order),
    'customer',(select to_jsonb(c) from churru_private.customers c where id=o.customer_id),
    'items',coalesce((select jsonb_agg(to_jsonb(i)) from churru_private.order_items i where order_id=p_order),'[]'),
    'components',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('image_url',(select p.image_url from churru_private.products p where p.id=c.product_id))) from churru_private.order_components c where order_id=p_order),'[]'),
    'declarations',coalesce((select jsonb_agg(to_jsonb(d)) from churru_private.payment_declarations d where order_id=p_order),'[]'),
    'receipts',coalesce((select jsonb_agg(to_jsonb(r)) from churru_private.payment_receipts r where order_id=p_order),'[]'),
    'refunds',coalesce((select jsonb_agg(to_jsonb(r)) from churru_private.refunds r where order_id=p_order),'[]'),
    'issues',coalesce((select jsonb_agg(to_jsonb(i)) from churru_private.order_issues i where order_id=p_order),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e) order by id) from churru_private.order_events e where order_id=p_order),'[]'),
    'tracking',(select jsonb_build_object('token',token_value,'revoked_at',revoked_at,'expires_at',o.tracking_expires_at) from churru_private.tracking_tokens where order_id=p_order));
end $$;

-- Shared checkout enforces blocking before quote, stock reservations, or order writes.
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
  insert into churru_private.orders(customer_id,source,payment_method,payment_instructions,subtotal_cents,tax_cents,total_cents,tax_rate_bps,tax_inclusive,cost_cents,
    reservation_expires_at,tracking_starts_at,tracking_hours,tracking_expires_at,estimated_ready_at)
  values(v_customer,p_source,p_payment_method,jsonb_build_object('recipient',m.recipient,'identifier',m.identifier,'instructions',m.instructions,
      'declaration_warning',case when m.code='zelle' then 'Press “I have paid” only after completing the transfer in your banking app.' else null end),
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
