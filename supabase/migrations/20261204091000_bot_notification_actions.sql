-- Keep every domain event, but suppress notifications already covered by a bot
-- reply. Only trusted domain commands can attach the chat_reply event detail.
create or replace function churru_private.order_event(p_order uuid,p_type text,p_message text default null,p_details jsonb default '{}')
returns void language plpgsql set search_path = '' as $$
declare v_event bigint; v_covered boolean; begin
  v_covered:=coalesce((p_details->>'chat_reply')::boolean,false)
    and p_type in ('received','payment_declared','payment_method_changed','payer_corrected','customer_arrived');
  -- Exact transaction identity, not a clock heuristic: accepting a Zelle order
  -- already emits the canonical confirmed notification in this same transaction.
  if p_type='payment_verified' and exists(select 1 from churru_private.order_events
    where order_id=p_order and event_type='confirmed' and xmin=pg_current_xact_id()::xid) then
    v_covered:=true;
  end if;
  insert into churru_private.order_events(order_id,event_type,public_message,details,actor_id)
  values(p_order,p_type,p_message,p_details,churru_private.uid()) returning id into v_event;
  update churru_private.orders set version=version+1 where id=p_order;
  insert into churru_private.notification_outbox(event_id,order_id,customer_id,status,last_error)
  select v_event,id,customer_id,case when v_covered then 'skipped' else 'pending' end,
    case when v_covered then 'Covered by bot reply or order acceptance notification' end
  from churru_private.orders where id=p_order;
  perform pg_notify('churru_order_changed',p_order::text);
  perform churru_private.broadcast_change(p_order);
end $$;

create or replace function api.bot_customer_context(p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.customers; begin
  perform churru_private.require_backend();
  select * into strict c from churru_private.customers where whatsapp_phone=p_phone;
  return jsonb_build_object('customer',to_jsonb(c),
    'session',(select to_jsonb(s) from churru_private.bot_sessions s where customer_id=c.id),
    'orders',coalesce((select jsonb_agg(to_jsonb(o)||churru_private.balance(o.id)||jsonb_build_object(
      'tracking_token',(select t.token_value from churru_private.tracking_tokens t where t.order_id=o.id and t.revoked_at is null
        and (o.tracking_expires_at is null or o.tracking_expires_at>now())),
      'pending_declaration_id',(select d.id from churru_private.payment_declarations d where d.order_id=o.id and d.status='pending' order by d.declared_at desc limit 1)
    ) order by o.created_at desc) from
      (select * from churru_private.orders where customer_id=c.id and (status in ('awaiting_payment','payment_review','confirmed')
        or id in (select id from churru_private.orders where customer_id=c.id order by created_at desc limit 20))) o),'[]'),
    'last_order_items',coalesce((select jsonb_agg(jsonb_build_object('combo_id',i.combo_id,'quantity',i.quantity,
      'selections',coalesce((select jsonb_agg(x-'name'-'group_name'-'supplement_cents'-'selection_mode')
        from jsonb_array_elements(i.selections) x where x->>'selection_mode'='customer'),'[]'::jsonb)))
      from churru_private.order_items i where order_id=(select id from churru_private.orders
        where customer_id=c.id and status='completed' order by completed_at desc limit 1)),'[]'));
end $$;

create or replace function api.bot_arrive(p_key text,p_phone text,p_order uuid,p_vehicle text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'vehicle',p_vehicle); prev jsonb; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'arrive',req); if prev is not null then return prev; end if;
  if p_vehicle is null or length(trim(p_vehicle)) not between 3 and 200 then raise exception 'Vehicle description required'; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found or o.status<>'confirmed' then raise exception 'Order is not awaiting pickup'; end if;
  if o.arrived_at is not null then
    return churru_private.end_command(p_key,'arrive',req,jsonb_build_object('order_id',p_order));
  end if;
  update churru_private.orders set arrived_at=coalesce(arrived_at,now()),vehicle_description=trim(p_vehicle) where id=p_order;
  perform churru_private.order_event(p_order,'customer_arrived','Customer arrival recorded','{"chat_reply":true}');
  return churru_private.end_command(p_key,'arrive',req,jsonb_build_object('order_id',p_order));
end $$;

create or replace function api.worker_claim_notifications(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n record; v_claim uuid; v_result jsonb:='[]'::jsonb; begin
  perform churru_private.require_backend();
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid worker limit'; end if;
  -- A crashed sender may have already delivered the message. Do not resend an
  -- unknown outcome automatically: exactly-once HTTP delivery is not possible.
  update churru_private.notification_outbox set status='uncertain',last_error='Delivery outcome unknown; reconcile before retry',lease_token=null,lease_until=null
    where status='processing' and lease_until<=now();
  for n in select ob.id,ob.order_id,ob.customer_id,c.whatsapp_phone,c.last_inbound_at,e.event_type,e.public_message,mt.body,mt.enabled,o.order_number,o.status,o.kitchen_status,o.arrived_at
    from churru_private.notification_outbox ob join churru_private.customers c on c.id=ob.customer_id
    join churru_private.order_events e on e.id=ob.event_id join churru_private.orders o on o.id=ob.order_id
    left join churru_private.message_templates mt on mt.event_type=e.event_type
    where ob.status in ('pending','failed') and ob.available_at<=now() and ob.attempts<5
    order by ob.created_at,ob.id for update of ob skip locked limit p_limit*20 loop
    if (n.event_type='received' and n.status<>'awaiting_payment')
      or (n.event_type='payment_declared' and n.status<>'payment_review')
      or (n.event_type='confirmed' and n.status<>'confirmed')
      or (n.event_type='ready' and n.arrived_at is not null)
      or (n.event_type in ('preparing','packing','ready') and
        (n.status<>'confirmed' or n.kitchen_status<>n.event_type)) then
      update churru_private.notification_outbox set status='skipped',last_error='Superseded by current order state',lease_token=null,lease_until=null where id=n.id;
    elsif n.last_inbound_at is null or n.last_inbound_at+interval '24 hours'<=now() or n.enabled is false then
      update churru_private.notification_outbox set status='skipped',last_error='Messaging window expired or template disabled',lease_token=null,lease_until=null where id=n.id;
    else
      v_claim:=gen_random_uuid();
      update churru_private.notification_outbox set status='processing',attempts=attempts+1,lease_until=now()+interval '2 minutes',lease_token=v_claim where id=n.id;
      v_result:=v_result||jsonb_build_array(jsonb_build_object('notification_id',n.id,'lease_token',v_claim,'order_id',n.order_id,'order_number',n.order_number,
        'phone',n.whatsapp_phone,'event_type',n.event_type,'message',n.public_message,'template',n.body,'messaging_deadline',n.last_inbound_at+interval '24 hours',
        'tracking_token',(select token_value from churru_private.tracking_tokens where order_id=n.order_id and revoked_at is null)));
    end if;
    exit when jsonb_array_length(v_result)>=p_limit;
  end loop;
  return v_result;
end $$;
notify pgrst,'reload schema';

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
  perform churru_private.order_event(v_order,'received','Order received',jsonb_build_object('chat_reply',p_source in ('web','whatsapp')));
  -- Cash is explicitly accepted by a second customer action, just like the chat flow.
  v_result := jsonb_build_object('order_id',v_order,'order_number',(select order_number from churru_private.orders where id=v_order),
    'total_cents',q->'total_cents','payment_instructions',(select payment_instructions from churru_private.orders where id=v_order),
    'reservation_expires_at',now()+make_interval(mins=>s.reservation_minutes));
  return churru_private.end_command(p_key,'create_order',v_request,v_result);
end $$;

create or replace function churru_private.declare_zelle(p_key text,p_phone text,p_order uuid,p_payer_name text,p_amount_cents integer,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'payer',p_payer_name,'amount',p_amount_cents); prev jsonb; v_id uuid; v_late boolean; begin
  if p_reason is not null then req:=req||jsonb_build_object('reason',p_reason); end if; prev:=churru_private.begin_command(p_key,'declare_zelle',req); if prev is not null then return prev; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found then raise exception 'Order unavailable'; end if;
  if o.payment_method<>'zelle' or o.status not in ('awaiting_payment','expired','payment_review') then raise exception 'Zelle declaration is not allowed'; end if;
  if exists(select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'A declaration is already pending'; end if;
  v_late := o.status='expired' or (o.status='awaiting_payment' and o.reservation_expires_at<=now())
    or exists(select 1 from churru_private.allocations where order_id=p_order and state='released');
  if v_late and o.status<>'expired' then perform churru_private.close_order(p_order,'expired','Payment deadline elapsed before declaration'); end if;
  insert into churru_private.payment_declarations(order_id,payer_name,amount_cents,late,note) values(p_order,trim(p_payer_name),p_amount_cents,v_late,p_reason) returning id into v_id;
  update churru_private.orders set status='payment_review',payment_status='review',review_due_at=now()+make_interval(mins=>(select review_minutes from churru_private.business_settings)) where id=p_order;
  if v_late then insert into churru_private.order_issues(order_id,kind,public_message) values(p_order,'late_payment','Late payment requires manual review; do not transfer again'); end if;
  perform churru_private.order_event(p_order,'payment_declared','Payment declaration received; awaiting bank verification',jsonb_build_object('chat_reply',p_reason is null));
  if p_reason is not null then perform churru_private.audit('record_customer_payment_declaration',p_order::text,jsonb_build_object('reason',p_reason)); end if;
  return churru_private.end_command(p_key,'declare_zelle',req,jsonb_build_object('declaration_id',v_id,'late',v_late));
end $$;

create or replace function api.bot_change_payment_method(p_key text,p_phone text,p_order uuid,p_method text)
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
  perform churru_private.order_event(p_order,'payment_method_changed','Payment method updated','{"chat_reply":true}');
  return churru_private.end_command(p_key,'change_method',req,jsonb_build_object('order_id',p_order,'method',p_method));
end $$;

create or replace function api.bot_correct_payer(p_key text,p_phone text,p_declaration uuid,p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order uuid; req jsonb:=jsonb_build_object('phone',p_phone,'declaration',p_declaration,'name',p_name); prev jsonb; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'correct_payer',req); if prev is not null then return prev; end if;
  select o.id into v_order from churru_private.payment_declarations d join churru_private.orders o on o.id=d.order_id
    join churru_private.customers c on c.id=o.customer_id where d.id=p_declaration and c.whatsapp_phone=p_phone and d.status='pending' for update of o;
  if not found then raise exception 'Declaration unavailable'; end if;
  update churru_private.payment_declarations set payer_name=trim(p_name) where id=p_declaration;
  perform churru_private.order_event(v_order,'payer_corrected','Payer details updated for review','{"chat_reply":true}');
  return churru_private.end_command(p_key,'correct_payer',req,jsonb_build_object('declaration_id',p_declaration));
end $$;
notify pgrst,'reload schema';
