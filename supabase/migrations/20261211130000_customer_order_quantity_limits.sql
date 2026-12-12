-- Enforce customer checkout limits before orders, receipts or stock reservations.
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
  -- Customer limits count units across all lines, never distinct configurations.
  -- Existing command replays return above; staff/manual orders keep their limits.
  if p_source in ('web','whatsapp') then
    if (select sum((item->>'quantity')::integer) from jsonb_array_elements(p_items) item)>5 then
      raise exception 'Customer order exceeds 5 combos';
    end if;
  end if;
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
  insert into churru_private.orders(customer_id,source,payment_method,payment_instructions,subtotal_cents,tax_cents,total_cents,price_adjustment_cents,cost_cents,
    reservation_expires_at,tracking_starts_at,tracking_hours,tracking_expires_at,estimated_ready_at)
  values(v_customer,p_source,p_payment_method,jsonb_build_object('recipient',m.recipient,'identifier',m.identifier,'instructions',m.instructions,
      'declaration_warning',case when m.code='zelle' then 'Pulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.' else null end),
    (q->>'subtotal_cents')::integer,(q->>'tax_cents')::integer,(q->>'total_cents')::integer,(q->>'price_adjustment_cents')::integer,
    (select sum((x->>'cost_cents')::integer)::integer from jsonb_array_elements(q->'items') x),
    now()+make_interval(mins=>s.reservation_minutes),s.tracking_starts_at,s.tracking_hours,
    case when s.tracking_starts_at='created_at' then now()+make_interval(hours=>s.tracking_hours) end,churru_private.estimate_ready(v_churros)) returning id into v_order;
  for it in select value from jsonb_array_elements(q->'items') loop
    insert into churru_private.order_items(order_id,combo_id,combo_name,quantity,unit_price_cents,cost_cents,selections,price_adjustment_bps,price_adjustment_cents)
      values(v_order,(it->>'combo_id')::uuid,it->>'name',(it->>'quantity')::integer,(it->>'unit_price_cents')::integer,(it->>'cost_cents')::integer,it->'selections',(it->>'price_adjustment_bps')::integer,(it->>'price_adjustment_cents')::integer) returning id into v_item;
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
