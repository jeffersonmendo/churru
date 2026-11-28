create function churru_private.start_preparing(p_order uuid)
returns void language plpgsql set search_path = '' as $$
declare o churru_private.orders; a record; begin
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'confirmed' or o.kitchen_status<>'queued' then raise exception 'Order is not queued'; end if;
  for a in select al.*,round(sum(c.quantity*c.unit_cost_cents)::numeric/sum(c.quantity))::integer unit_cost
    from churru_private.allocations al join churru_private.order_components c on c.order_id=al.order_id and c.product_id=al.product_id
    where al.order_id=p_order and al.state='committed' group by al.order_id,al.product_id order by al.product_id loop
    perform churru_private.move_stock(a.product_id,'consume',a.quantity,-a.quantity,0,-a.quantity,'Preparation started',p_order,a.unit_cost);
  end loop;
  update churru_private.allocations set state='consumed' where order_id=p_order and state='committed';
  update churru_private.orders set kitchen_status='preparing',preparation_started_at=now() where id=p_order;
  perform churru_private.order_event(p_order,'preparing','Preparation started');
end $$;
create function api.admin_advance_order(p_key text,p_order uuid,p_target text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'target',p_target); prev jsonb; b jsonb; begin
  if p_target='delivered' then perform churru_private.require_staff(array['owner','admin','pickup']);
  else perform churru_private.require_staff(array['owner','admin','kitchen']); end if;
  prev:=churru_private.begin_command(p_key,'advance_order',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'confirmed' then raise exception 'Order is not confirmed'; end if;
  if p_target='preparing' then perform churru_private.start_preparing(p_order);
  elsif p_target='packing' and o.kitchen_status='preparing' then
    if exists(select 1 from churru_private.kitchen_batch_items bi join churru_private.order_components c on c.id=bi.order_component_id where c.order_id=p_order)
      and exists(select 1 from churru_private.order_components c where c.order_id=p_order and c.category_slug='churros' and c.quantity>(
        select coalesce(sum(bi.quantity),0) from churru_private.kitchen_batch_items bi join churru_private.kitchen_batches b on b.id=bi.batch_id where bi.order_component_id=c.id and b.completed_at is not null)) then
      raise exception 'Complete all churro batches before packing'; end if;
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
create function api.admin_set_eta(p_key text,p_order uuid,p_ready_at timestamptz,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'ready_at',p_ready_at,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(array['owner','admin','kitchen']); prev:=churru_private.begin_command(p_key,'set_eta',req); if prev is not null then return prev; end if;
  if p_ready_at is null or p_ready_at<now() or coalesce(length(trim(p_reason)),0)=0 then raise exception 'Future estimate and reason required'; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'confirmed' or o.kitchen_status='ready' then raise exception 'Order is not in preparation queue'; end if;
  update churru_private.orders set estimated_ready_at=p_ready_at,version=version+1 where id=p_order;
  if o.estimated_ready_at is null or abs(extract(epoch from (p_ready_at-o.estimated_ready_at)))>=300 then
    perform churru_private.order_event(p_order,'eta_updated','Preparation estimate updated');
  end if;
  perform churru_private.audit('set_eta',p_order::text,req);
  return churru_private.end_command(p_key,'set_eta',req,jsonb_build_object('order_id',p_order,'estimated_ready_at',p_ready_at));
end $$;
create function api.admin_start_batch(p_key text,p_basket integer,p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; v_uid uuid; v_id uuid; a record; v_scheduled integer; v_total integer;
  req jsonb:=jsonb_build_object('basket',p_basket,'items',p_items); prev jsonb; begin
  v_uid:=churru_private.require_staff(array['owner','admin','kitchen']); prev:=churru_private.begin_command(p_key,'start_batch',req); if prev is not null then return prev; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings;
  if p_basket is null or p_basket not between 1 and s.basket_count or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid basket or batch'; end if;
  perform pg_advisory_xact_lock(hashtextextended('basket:'||p_basket::text,0));
  if exists(select 1 from churru_private.kitchen_batches where basket_number=p_basket and (completed_at is null or completed_at+make_interval(secs=>s.recovery_seconds)>now())) then raise exception 'Basket is busy or recovering'; end if;
  if exists(select 1 from jsonb_array_elements(p_items) x where (x->>'quantity')::integer is null or (x->>'quantity')::integer<=0) then raise exception 'Invalid batch quantity'; end if;
  select sum((x->>'quantity')::integer)::integer into v_total from jsonb_array_elements(p_items) x;
  if v_total>s.basket_capacity then raise exception 'Basket capacity exceeded'; end if;
  -- Lock all affected orders in deterministic order before checking assignments.
  for a in select distinct c.order_id from jsonb_array_elements(p_items) x join churru_private.order_components c on c.id=(x->>'component_id')::uuid order by c.order_id loop
    perform 1 from churru_private.orders where id=a.order_id for update;
  end loop;
  insert into churru_private.kitchen_batches(basket_number,capacity,expected_done_at,created_by)
    values(p_basket,s.basket_capacity,now()+make_interval(secs=>s.cook_seconds),v_uid) returning id into v_id;
  for a in select c.id,c.order_id,c.quantity,c.category_slug,o.status,o.kitchen_status,(x->>'quantity')::integer requested
    from jsonb_array_elements(p_items) x left join churru_private.order_components c on c.id=(x->>'component_id')::uuid
    left join churru_private.orders o on o.id=c.order_id loop
    if a.id is null or a.category_slug<>'churros' or a.status<>'confirmed' or a.kitchen_status not in ('queued','preparing') then raise exception 'Batch component unavailable'; end if;
    select coalesce(sum(quantity),0)::integer into v_scheduled from churru_private.kitchen_batch_items where order_component_id=a.id;
    if v_scheduled+a.requested>a.quantity then raise exception 'Component already assigned to a batch'; end if;
    if (select kitchen_status from churru_private.orders where id=a.order_id)='queued' then perform churru_private.start_preparing(a.order_id); end if;
    insert into churru_private.kitchen_batch_items(batch_id,order_component_id,quantity) values(v_id,a.id,a.requested);
  end loop;
  perform churru_private.audit('start_batch',v_id::text,req);
  return churru_private.end_command(p_key,'start_batch',req,jsonb_build_object('batch_id',v_id));
end $$;
create function api.admin_complete_batch(p_key text,p_batch uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('batch',p_batch); prev jsonb; begin
  perform churru_private.require_staff(array['owner','admin','kitchen']); prev:=churru_private.begin_command(p_key,'complete_batch',req); if prev is not null then return prev; end if;
  update churru_private.kitchen_batches set completed_at=now() where id=p_batch and completed_at is null;
  if not found then raise exception 'Active batch unavailable'; end if;
  perform churru_private.audit('complete_batch',p_batch::text,req);
  return churru_private.end_command(p_key,'complete_batch',req,jsonb_build_object('batch_id',p_batch));
end $$;

create function api.admin_plan_production(p_key text,p_date date,p_product uuid,p_quantity integer,p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('date',p_date,'product',p_product,'quantity',p_quantity,'note',p_note); prev jsonb; v_id uuid; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'plan_production',req); if prev is not null then return prev; end if;
  insert into churru_private.production_plans(local_date,product_id,planned_quantity,note) values(p_date,p_product,p_quantity,p_note)
    on conflict(local_date,product_id) do update set planned_quantity=excluded.planned_quantity,note=excluded.note returning id into v_id;
  perform churru_private.audit('plan_production',v_id::text,req);
  return churru_private.end_command(p_key,'plan_production',req,jsonb_build_object('plan_id',v_id));
end $$;
create function api.admin_record_production(p_key text,p_product uuid,p_quantity integer,p_unit_cost_cents integer,p_plan uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('product',p_product,'quantity',p_quantity,'cost',p_unit_cost_cents,'plan',p_plan); prev jsonb; v_id uuid; v_uid uuid; p churru_private.products; v_old_stock integer; begin
  v_uid:=churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'record_production',req); if prev is not null then return prev; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into strict p from churru_private.products where id=p_product for update;
  if not p.track_inventory or p_quantity is null or p_quantity<=0 or p_unit_cost_cents is null or p_unit_cost_cents<0 then raise exception 'Invalid production'; end if;
  if p_plan is not null and not exists(select 1 from churru_private.production_plans where id=p_plan and product_id=p_product) then raise exception 'Plan product mismatch'; end if;
  select coalesce(on_hand,0) into v_old_stock from churru_private.stock where product_id=p_product for update;
  insert into churru_private.production_runs(plan_id,product_id,quantity,unit_cost_cents,produced_by) values(p_plan,p_product,p_quantity,p_unit_cost_cents,v_uid) returning id into v_id;
  perform churru_private.move_stock(p_product,'restock',p_quantity,p_quantity,0,0,'Production run '||v_id::text,null,p_unit_cost_cents);
  update churru_private.products set unit_cost_cents=round((coalesce(v_old_stock,0)::numeric*p.unit_cost_cents+p_quantity::numeric*p_unit_cost_cents)/(coalesce(v_old_stock,0)+p_quantity))::integer,updated_at=now() where id=p_product;
  perform churru_private.audit('record_production',v_id::text,req);
  return churru_private.end_command(p_key,'record_production',req,jsonb_build_object('run_id',v_id));
end $$;
create function api.admin_save_supplier(p_key text,p_id uuid,p_name text,p_contact jsonb,p_active boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'name',p_name,'contact',p_contact,'active',p_active); prev jsonb; v_id uuid; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'save_supplier',req); if prev is not null then return prev; end if;
  if coalesce(length(trim(p_name)),0)=0 or jsonb_typeof(p_contact) is distinct from 'object' then raise exception 'Invalid supplier'; end if;
  insert into churru_private.suppliers(id,name,contact,active) values(coalesce(p_id,gen_random_uuid()),p_name,p_contact,p_active)
    on conflict(id) do update set name=excluded.name,contact=excluded.contact,active=excluded.active returning id into v_id;
  perform churru_private.audit('save_supplier',v_id::text,req);
  return churru_private.end_command(p_key,'save_supplier',req,jsonb_build_object('supplier_id',v_id));
end $$;
create function api.admin_record_purchase(p_key text,p_supplier uuid,p_date date,p_items jsonb,p_reference text default null,p_receipt_path text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('supplier',p_supplier,'date',p_date,'items',p_items,'reference',p_reference,'receipt',p_receipt_path); prev jsonb;
  v_id uuid; v_uid uuid; x jsonb; p churru_private.products; v_stock integer; v_qty integer; v_cost integer; begin
  v_uid:=churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'record_purchase',req); if prev is not null then return prev; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Invalid purchase items'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  insert into churru_private.purchases(supplier_id,purchased_on,reference,receipt_path,created_by) values(p_supplier,p_date,p_reference,p_receipt_path,v_uid) returning id into v_id;
  for x in select value from jsonb_array_elements(p_items) order by value->>'product_id' loop
    v_qty:=(x->>'quantity')::integer; v_cost:=(x->>'unit_cost_cents')::integer;
    select * into strict p from churru_private.products where id=(x->>'product_id')::uuid for update;
    if not p.track_inventory then raise exception 'Purchases require an inventory-tracked product'; end if;
    insert into churru_private.purchase_items(purchase_id,product_id,quantity,unit_cost_cents) values(v_id,p.id,v_qty,v_cost);
    select coalesce(on_hand,0) into v_stock from churru_private.stock where product_id=p.id for update;
    perform churru_private.move_stock(p.id,'restock',v_qty,v_qty,0,0,'Purchase '||v_id::text,null,v_cost);
    update churru_private.products set unit_cost_cents=round((coalesce(v_stock,0)::numeric*p.unit_cost_cents+v_qty::numeric*v_cost)/(coalesce(v_stock,0)+v_qty))::integer,updated_at=now() where id=p.id;
  end loop;
  perform churru_private.audit('record_purchase',v_id::text,req);
  return churru_private.end_command(p_key,'record_purchase',req,jsonb_build_object('purchase_id',v_id));
end $$;
create function api.admin_record_expense(p_key text,p_category text,p_description text,p_amount_cents integer,p_date date,p_receipt_path text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('category',p_category,'description',p_description,'amount',p_amount_cents,'date',p_date,'receipt',p_receipt_path); prev jsonb; v_id uuid; v_uid uuid; begin
  v_uid:=churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'record_expense',req); if prev is not null then return prev; end if;
  insert into churru_private.expenses(category,description,amount_cents,spent_on,receipt_path,created_by) values(p_category,p_description,p_amount_cents,p_date,p_receipt_path,v_uid) returning id into v_id;
  perform churru_private.audit('record_expense',v_id::text,req);
  return churru_private.end_command(p_key,'record_expense',req,jsonb_build_object('expense_id',v_id));
end $$;
create function api.admin_set_message_template(p_key text,p_event_type text,p_body text,p_enabled boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('event',p_event_type,'body',p_body,'enabled',p_enabled); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'set_template',req); if prev is not null then return prev; end if;
  if p_event_type not in ('received','confirmed','payment_declared','payment_verified','payment_method_changed','payer_corrected','preparing','packing','ready','customer_arrived','delivered','eta_updated','issue_reported','issue_resolved','cancelled','expired','no_show','refund_recorded') then raise exception 'Unsupported transactional event'; end if;
  insert into churru_private.message_templates(event_type,body,enabled) values(p_event_type,p_body,p_enabled)
    on conflict(event_type) do update set body=excluded.body,enabled=excluded.enabled,updated_at=now();
  perform churru_private.audit('set_template',p_event_type,req);
  return churru_private.end_command(p_key,'set_template',req,jsonb_build_object('updated',true));
end $$;

-- External scheduler calls this RPC at least once per minute. Declared payments are
-- escalated, NEVER silently released: an administrator must resolve their money.
create function churru_private.expire_reservations(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o record; v_count integer:=0; v_reviews integer:=0; begin
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'Invalid worker limit'; end if;
  for o in select id from churru_private.orders where status='awaiting_payment' and reservation_expires_at<=now() order by reservation_expires_at for update skip locked limit p_limit loop
    perform churru_private.close_order(o.id,'expired','Unpaid reservation expired'); v_count:=v_count+1;
  end loop;
  for o in select id from churru_private.orders where status='payment_review' and review_due_at<=now()
    and not exists(select 1 from churru_private.order_issues i where i.order_id=orders.id and i.kind='review_overdue' and i.resolved_at is null)
    order by review_due_at for update skip locked limit p_limit loop
    insert into churru_private.order_issues(order_id,kind,public_message) values(o.id,'review_overdue','Payment review needs administrator attention; do not transfer again');
    perform churru_private.order_event(o.id,'issue_reported','Payment review needs administrator attention'); v_reviews:=v_reviews+1;
  end loop;
  return jsonb_build_object('expired',v_count,'reviews_escalated',v_reviews);
end $$;
create function api.worker_expire_reservations(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_backend();
  return churru_private.expire_reservations(p_limit);
end $$;
create function api.worker_claim_notifications(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n record; v_claim uuid; v_result jsonb:='[]'::jsonb; begin
  perform churru_private.require_backend();
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid worker limit'; end if;
  -- A crashed sender may have already delivered the message. Do not resend an
  -- unknown outcome automatically: exactly-once HTTP delivery is not possible.
  update churru_private.notification_outbox set status='uncertain',last_error='Delivery outcome unknown; reconcile before retry',lease_token=null,lease_until=null
    where status='processing' and lease_until<=now();
  for n in select ob.id,ob.order_id,ob.customer_id,c.whatsapp_phone,c.last_inbound_at,e.event_type,e.public_message,mt.body,mt.enabled,o.order_number
    from churru_private.notification_outbox ob join churru_private.customers c on c.id=ob.customer_id
    join churru_private.order_events e on e.id=ob.event_id join churru_private.orders o on o.id=ob.order_id
    left join churru_private.message_templates mt on mt.event_type=e.event_type
    where ob.status in ('pending','failed') and ob.available_at<=now() and ob.attempts<5
    order by ob.created_at,ob.id for update of ob skip locked limit p_limit loop
    if n.last_inbound_at is null or n.last_inbound_at+interval '24 hours'<=now() or n.enabled is false then
      update churru_private.notification_outbox set status='skipped',last_error='Messaging window expired or template disabled',lease_token=null,lease_until=null where id=n.id;
    else
      v_claim:=gen_random_uuid();
      update churru_private.notification_outbox set status='processing',attempts=attempts+1,lease_until=now()+interval '2 minutes',lease_token=v_claim where id=n.id;
      v_result:=v_result||jsonb_build_array(jsonb_build_object('notification_id',n.id,'lease_token',v_claim,'order_id',n.order_id,'order_number',n.order_number,
        'phone',n.whatsapp_phone,'event_type',n.event_type,'message',n.public_message,'template',n.body,'messaging_deadline',n.last_inbound_at+interval '24 hours',
        'tracking_token',(select token_value from churru_private.tracking_tokens where order_id=n.order_id and revoked_at is null)));
    end if;
  end loop;
  return v_result;
end $$;
create function api.worker_finish_notification(p_notification uuid,p_lease_token uuid,p_provider_message_id text default null,p_error text default null,p_retry_safe boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform churru_private.require_backend();
  if (p_provider_message_id is null)=(p_error is null) then raise exception 'Provide either a provider message ID or an error'; end if;
  update churru_private.notification_outbox set status=case when p_error is null then 'sent' when p_retry_safe then 'failed' else 'uncertain' end,
    provider_message_id=p_provider_message_id,last_error=p_error,sent_at=case when p_error is null then now() end,
    available_at=now()+make_interval(secs=>least(3600,power(2,attempts)::integer*15)),lease_token=null,lease_until=null
    where id=p_notification and status='processing' and lease_token=p_lease_token and lease_until>now();
  if not found then
    if exists(select 1 from churru_private.notification_outbox where id=p_notification and status='sent' and provider_message_id=p_provider_message_id) then return jsonb_build_object('sent',true); end if;
    raise exception 'Notification lease unavailable';
  end if;
  return jsonb_build_object('sent',p_error is null);
end $$;

create function api.bot_record_funnel_event(p_key text,p_kind text,p_source text,p_phone text default null,p_details jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('kind',p_kind,'source',p_source,'phone',p_phone,'details',p_details); prev jsonb; v_customer uuid; begin
  perform churru_private.require_backend(); prev:=churru_private.begin_command(p_key,'funnel_event',req); if prev is not null then return prev; end if;
  if p_kind is null or p_kind not in ('checkout_started','unavailable') or p_source is null or p_source not in ('web','whatsapp') or jsonb_typeof(p_details) is distinct from 'object' or octet_length(p_details::text)>4096 then raise exception 'Invalid funnel event'; end if;
  if p_phone is not null then select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone; end if;
  insert into churru_private.analytics_events(kind,source,customer_id,details) values(p_kind,p_source,v_customer,p_details);
  return churru_private.end_command(p_key,'funnel_event',req,jsonb_build_object('recorded',true));
end $$;

create function api.admin_resolve_notification(p_key text,p_notification uuid,p_action text,p_reason text,p_provider_message_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('notification',p_notification,'action',p_action,'reason',p_reason,'provider_id',p_provider_message_id); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'resolve_notification',req); if prev is not null then return prev; end if;
  if coalesce(length(trim(p_reason)),0)=0 or p_action is null or p_action not in ('retry','sent','skip') or (p_action='sent' and p_provider_message_id is null) then raise exception 'Verified delivery resolution required'; end if;
  update churru_private.notification_outbox set status=case p_action when 'retry' then 'pending' when 'sent' then 'sent' else 'skipped' end,
    attempts=case when p_action='retry' then 0 else attempts end,available_at=now(),last_error=p_reason,
    provider_message_id=case when p_action='sent' then p_provider_message_id else provider_message_id end,
    sent_at=case when p_action='sent' then now() else sent_at end,lease_token=null,lease_until=null
    where id=p_notification and status in ('uncertain','failed');
  if not found then raise exception 'Notification is not awaiting resolution'; end if;
  perform churru_private.audit('resolve_notification',p_notification::text,req);
  return churru_private.end_command(p_key,'resolve_notification',req,jsonb_build_object('resolved',true));
end $$;
