-- Read the JWT claims verified by PostgREST, without granting the custom
-- executor access to Supabase-managed schemas. These mirror auth.uid/auth.jwt.
create function churru_private.jwt()
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claim',true),''),nullif(current_setting('request.jwt.claims',true),''))::jsonb
$$;
create function churru_private.uid()
returns uuid language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),churru_private.jwt()->>'sub')::uuid
$$;

create function churru_private.require_staff(p_roles text[] default array['owner','admin'])
returns uuid language plpgsql set search_path = '' as $$
declare v_uid uuid := churru_private.uid(); begin
  if v_uid is null or not exists (
    select 1 from churru_private.admin_members where user_id = v_uid and active and role = any(p_roles)
  ) then raise exception using errcode = '42501', message = 'Staff permission required'; end if;
  return v_uid;
end $$;
create function churru_private.require_backend()
returns void language plpgsql set search_path = '' as $$ begin
  if coalesce(churru_private.jwt()->>'role','') <> 'service_role' then
    raise exception using errcode = '42501', message = 'Backend permission required';
  end if;
end $$;
create function churru_private.actor()
returns text language sql stable set search_path = '' as $$
  select coalesce(churru_private.uid()::text, churru_private.jwt()->>'role', 'unknown')
$$;
create function churru_private.audit(p_operation text, p_id text, p_details jsonb default '{}')
returns void language sql set search_path = '' as $$
  insert into churru_private.audit_log(actor_id,actor_role,operation,entity_id,details)
  values(churru_private.uid(),coalesce(churru_private.jwt()->>'role','unknown'),p_operation,p_id,p_details)
$$;
create function churru_private.begin_command(p_key text, p_operation text, p_request jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare v_row churru_private.commands; v_actor text := churru_private.actor(); begin
  if p_key is null or length(p_key) not between 8 and 200 then raise exception 'Invalid idempotency key'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor || ':' || p_key, 0));
  select * into v_row from churru_private.commands where actor = v_actor and key = p_key;
  if found then
    if v_row.operation <> p_operation or v_row.request_hash <> extensions.digest(p_request::text,'sha256') then
      raise exception using errcode = '22023', message = 'Idempotency key reused with different request';
    end if;
    return v_row.result;
  end if;
  return null;
end $$;
create function churru_private.end_command(p_key text, p_operation text, p_request jsonb, p_result jsonb)
returns jsonb language plpgsql set search_path = '' as $$ begin
  insert into churru_private.commands(actor,key,operation,request_hash,result)
  values(churru_private.actor(),p_key,p_operation,extensions.digest(p_request::text,'sha256'),p_result);
  return p_result;
end $$;
create function churru_private.validate_token(p_token text)
returns bytea language plpgsql immutable set search_path = '' as $$ begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43,128}$' then raise exception 'Invalid bearer token'; end if;
  return extensions.digest(p_token,'sha256');
end $$;

create function churru_private.schedule_open(p_at timestamptz default now())
returns boolean language sql stable set search_path = '' as $$
  with local_time as (select p_at at time zone 'America/Los_Angeles' as t)
  select coalesce(
    (select not e.closed and l.t::time >= e.opens_at and l.t::time < e.closes_at
       from churru_private.schedule_exceptions e, local_time l where e.local_date = l.t::date),
    (select exists(select 1 from churru_private.business_hours h, local_time l
       where h.weekday = extract(dow from l.t)::integer and l.t::time >= h.opens_at and l.t::time < h.closes_at)), false)
$$;

-- Build a server-priced immutable snapshot. No client-supplied price or cost is trusted.
create function churru_private.build_quote(p_items jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  s churru_private.business_settings; item jsonb; sel jsonb; c churru_private.combos;
  g churru_private.combo_groups; p record; v_components jsonb; v_selections jsonb;
  v_items jsonb := '[]'::jsonb; v_all jsonb := '[]'::jsonb; v_qty integer; v_selected integer;
  v_price integer; v_cost integer; v_subtotal integer := 0; v_tax integer; v_count integer := 0;
  v_result jsonb;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings;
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
    v_components := '[]'; v_selections := '[]'; v_price := c.base_price_cents;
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
        select pr.*,cat.slug as category_slug, coalesce(o.supplement_cents,pr.supplement_cents) as surcharge into strict p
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
        if not g.allow_repeats and v_cost > 1 then raise exception 'Repeated selections are not allowed'; end if;
        v_price := v_price + p.surcharge * v_cost;
        v_selections := v_selections || jsonb_build_array(jsonb_build_object('group_id',g.id,'group_name',g.name,'selection_mode',g.selection_mode,'product_id',p.id,'name',p.name,'quantity',v_cost,'supplement_cents',p.surcharge));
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
    v_subtotal := v_subtotal + v_price*v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object('combo_id',c.id,'name',c.name,'quantity',v_qty,'unit_price_cents',v_price,'cost_cents',v_cost,'selections',v_selections,'components',v_components));
    v_all := v_all || v_components;
  end loop;
  v_tax := case when s.tax_inclusive then round(v_subtotal::numeric*coalesce(s.tax_rate_bps,0)/(10000+coalesce(s.tax_rate_bps,0)))::integer
    else round(v_subtotal::numeric*coalesce(s.tax_rate_bps,0)/10000)::integer end;
  v_result := jsonb_build_object('items',v_items,'components',v_all,'subtotal_cents',case when s.tax_inclusive then v_subtotal-v_tax else v_subtotal end,
    'tax_cents',v_tax,'total_cents',case when s.tax_inclusive then v_subtotal else v_subtotal+v_tax end,
    'tax_rate_bps',s.tax_rate_bps,'tax_inclusive',s.tax_inclusive);
  -- Approval fingerprints cover the customer-visible contract, not private costs
  -- (which must neither leak through a guessable hash nor force invisible repricing).
  return v_result || jsonb_build_object('fingerprint',encode(extensions.digest(
    ((v_result-'components'-'items') || jsonb_build_object('items',(
      select jsonb_agg(x-'components'-'cost_cents') from jsonb_array_elements(v_items) x)))::text,'sha256'),'hex'));
exception when no_data_found then raise exception 'Selected product unavailable';
end $$;

create function churru_private.move_stock(p_product uuid,p_kind text,p_quantity integer,p_on_hand integer,p_reserved integer,p_committed integer,p_reason text,p_order uuid default null,p_cost integer default null)
returns void language plpgsql set search_path = '' as $$
declare v_cost integer; begin
  select unit_cost_cents into strict v_cost from churru_private.products where id = p_product;
  insert into churru_private.stock(product_id) values(p_product) on conflict do nothing;
  update churru_private.stock set on_hand = on_hand+p_on_hand,reserved = reserved+p_reserved,
    committed = committed+p_committed,updated_at = now() where product_id = p_product;
  insert into churru_private.inventory_movements(product_id,order_id,kind,on_hand_delta,reserved_delta,committed_delta,quantity,unit_cost_cents,reason,actor_id)
  values(p_product,p_order,p_kind,p_on_hand,p_reserved,p_committed,p_quantity,coalesce(p_cost,v_cost),p_reason,churru_private.uid());
end $$;

create function churru_private.order_event(p_order uuid,p_type text,p_message text default null,p_details jsonb default '{}')
returns void language plpgsql set search_path = '' as $$
declare v_event bigint; begin
  insert into churru_private.order_events(order_id,event_type,public_message,details,actor_id)
  values(p_order,p_type,p_message,p_details,churru_private.uid()) returning id into v_event;
  update churru_private.orders set version = version+1 where id = p_order;
  insert into churru_private.notification_outbox(event_id,order_id,customer_id)
  select v_event,id,customer_id from churru_private.orders where id = p_order;
  -- Wake-up only, not a public payload. Clients refresh through authorized RPCs.
  perform pg_notify('churru_order_changed',p_order::text);
  perform churru_private.broadcast_change(p_order);
end $$;

create function churru_private.balance(p_order uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('received_cents',r.received,'refunded_cents',f.refunded,
    'net_received_cents',r.received-f.refunded,'balance_due_cents',greatest(o.total_cents-r.received,0),
    'overpaid_cents',greatest(r.received-o.total_cents,0))
  from churru_private.orders o
  cross join lateral (select coalesce(sum(amount_cents),0)::integer received from churru_private.payment_receipts where order_id=o.id) r
  cross join lateral (select coalesce(sum(amount_cents),0)::integer refunded from churru_private.refunds where order_id=o.id) f where o.id=p_order
$$;
create function churru_private.refresh_payment(p_order uuid)
returns void language plpgsql set search_path = '' as $$
declare b jsonb; v_total integer; begin
  b := churru_private.balance(p_order);
  select total_cents into strict v_total from churru_private.orders where id=p_order;
  update churru_private.orders set payment_status = case
    when (b->>'refunded_cents')::integer > 0 then case when (b->>'net_received_cents')::integer = 0 then 'refunded' else 'partially_refunded' end
    when (b->>'received_cents')::integer > v_total then 'overpaid'
    when (b->>'received_cents')::integer = v_total then 'paid'
    when (b->>'received_cents')::integer > 0 then 'partial'
    else 'unpaid' end where id=p_order;
end $$;

create function churru_private.estimate_ready(p_extra_churros integer default 0)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare s churru_private.business_settings; v_units integer; v_remaining numeric; begin
  select * into strict s from churru_private.business_settings;
  select coalesce(sum(c.quantity),0)::integer into v_units from churru_private.order_components c
    join churru_private.orders o on o.id=c.order_id
    where o.status='confirmed' and o.kitchen_status in ('queued','preparing') and c.category_slug='churros';
  -- Remove units already cooking, then account for the slowest active basket.
  select greatest(coalesce(max(extract(epoch from (b.expected_done_at-now()))),0),0) into v_remaining
    from churru_private.kitchen_batches b where completed_at is null;
  select greatest(v_units-coalesce(sum(i.quantity),0),0)::integer into v_units from churru_private.kitchen_batch_items i
    join churru_private.kitchen_batches b on b.id=i.batch_id where b.completed_at is null;
  return now()+make_interval(secs => (v_remaining + ceil((v_units+p_extra_churros)::numeric/(s.basket_count*s.basket_capacity))*(s.cook_seconds+s.recovery_seconds)+s.pack_seconds)::double precision);
end $$;

create function churru_private.accept_order(p_order uuid)
returns void language plpgsql set search_path = '' as $$
declare a record; begin
  if not exists(select 1 from churru_private.orders where id=p_order and status in ('awaiting_payment','payment_review')) then raise exception 'Order cannot be accepted'; end if;
  if exists(select 1 from churru_private.allocations where order_id=p_order and state<>'reserved') then raise exception 'Order inventory must be reserved before acceptance'; end if;
  for a in select * from churru_private.allocations where order_id=p_order and state='reserved' order by product_id loop
    perform churru_private.move_stock(a.product_id,'commit',a.quantity,0,-a.quantity,a.quantity,'Order accepted',p_order);
  end loop;
  update churru_private.allocations set state='committed' where order_id=p_order and state='reserved';
  update churru_private.orders set status='confirmed',kitchen_status='queued',accepted_at=now(),review_due_at=null,
    completed_at=null,cancellation_reason=null,
    tracking_expires_at=case when tracking_starts_at='completed_at' then null else tracking_expires_at end where id=p_order;
  update churru_private.orders set estimated_ready_at=churru_private.estimate_ready() where id=p_order;
  perform churru_private.order_event(p_order,'confirmed','Order confirmed');
end $$;

create function churru_private.close_order(p_order uuid,p_status text,p_reason text)
returns void language plpgsql set search_path = '' as $$
declare a record; o churru_private.orders; v_cost integer; begin
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status in ('completed','cancelled','no_show') then raise exception 'Order is already final'; end if;
  for a in select * from churru_private.allocations where order_id=p_order order by product_id loop
    if a.state='reserved' then
      perform churru_private.move_stock(a.product_id,'release',a.quantity,0,-a.quantity,0,p_reason,p_order);
    elsif a.state='committed' then
      perform churru_private.move_stock(a.product_id,'release',a.quantity,0,0,-a.quantity,p_reason,p_order);
    elsif a.state='consumed' then
      select round(sum(quantity*unit_cost_cents)::numeric/sum(quantity))::integer into v_cost
        from churru_private.order_components where order_id=p_order and product_id=a.product_id;
      perform churru_private.move_stock(a.product_id,'waste',a.quantity,0,0,0,p_reason,p_order,v_cost);
    end if;
  end loop;
  update churru_private.allocations set state=case when state='consumed' then 'wasted' else 'released' end
    where order_id=p_order and state in ('reserved','committed','consumed');
  update churru_private.orders set status=p_status,kitchen_status='cancelled',cancellation_reason=p_reason,
    completed_at=now(),review_due_at=null,
    tracking_expires_at=case when tracking_starts_at='completed_at' then now()+make_interval(hours=>tracking_hours) else tracking_expires_at end
    where id=p_order;
  perform churru_private.order_event(p_order,p_status,case p_status when 'expired' then 'Payment reservation expired' when 'no_show' then 'Order not collected' else 'Order cancelled' end);
end $$;
