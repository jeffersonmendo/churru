-- Reasons are optional metadata. Quantity, payment and authorization guards remain unchanged.

create or replace function api.admin_configure_business(p_key text,p_patch jsonb,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; req jsonb:=jsonb_build_object('patch',p_patch,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'configure_business',req); if prev is not null then return prev; end if;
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
  perform churru_private.audit('configure_business','singleton',req);
  return churru_private.end_command(p_key,'configure_business',req,jsonb_build_object('updated',true));
end $$;

create or replace function api.admin_set_hours(p_key text,p_hours jsonb,p_exceptions jsonb,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare x jsonb; req jsonb:=jsonb_build_object('hours',p_hours,'exceptions',p_exceptions,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'set_hours',req); if prev is not null then return prev; end if;
  if jsonb_typeof(p_hours) is distinct from 'array' or jsonb_typeof(p_exceptions) is distinct from 'array' then raise exception 'Invalid schedule'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  delete from churru_private.business_hours;
  for x in select value from jsonb_array_elements(p_hours) loop
    insert into churru_private.business_hours(weekday,opens_at,closes_at) values((x->>'weekday')::integer,(x->>'opens_at')::time,(x->>'closes_at')::time);
  end loop;
  if exists(select 1 from churru_private.business_hours a join churru_private.business_hours b on a.weekday=b.weekday and a.id<>b.id and a.opens_at<b.closes_at and b.opens_at<a.closes_at) then raise exception 'Business hours overlap'; end if;
  delete from churru_private.schedule_exceptions;
  for x in select value from jsonb_array_elements(p_exceptions) loop
    insert into churru_private.schedule_exceptions(local_date,closed,opens_at,closes_at,reason)
    values((x->>'local_date')::date,(x->>'closed')::boolean,(x->>'opens_at')::time,(x->>'closes_at')::time,coalesce(x->>'reason',''));
  end loop;
  perform churru_private.audit('set_hours','schedule',req);
  return churru_private.end_command(p_key,'set_hours',req,jsonb_build_object('updated',true));
end $$;

create or replace function api.admin_configure_payment(p_key text,p_method text,p_enabled boolean,p_recipient text,p_identifier text,p_instructions text,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('method',p_method,'enabled',p_enabled,'recipient',p_recipient,'identifier',p_identifier,'instructions',p_instructions,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'configure_payment',req); if prev is not null then return prev; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  update churru_private.payment_methods set enabled=p_enabled,recipient=p_recipient,identifier=p_identifier,instructions=p_instructions,updated_at=now() where code=p_method;
  if not found then raise exception 'Unknown payment method'; end if;
  perform churru_private.audit('configure_payment',p_method,req);
  return churru_private.end_command(p_key,'configure_payment',req,jsonb_build_object('updated',true));
end $$;

create or replace function api.admin_adjust_inventory(p_key text,p_product uuid,p_delta integer,p_kind text,p_reason text default '',p_unit_cost_cents integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('product',p_product,'delta',p_delta,'kind',p_kind,'reason',p_reason,'cost',p_unit_cost_cents); prev jsonb; p churru_private.products; v_previous integer; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'adjust_inventory',req); if prev is not null then return prev; end if;
  if p_delta is null or p_delta=0 or p_kind not in ('restock','adjustment','waste','internal_use') or p_kind is null
    or (p_kind='restock' and p_delta<0) or (p_kind in ('waste','internal_use') and p_delta>0) then raise exception 'Invalid inventory adjustment'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into strict p from churru_private.products where id=p_product for update;
  if not p.track_inventory then raise exception 'Product does not track inventory'; end if;
  select coalesce(on_hand,0) into v_previous from churru_private.stock where product_id=p_product for update;
  perform churru_private.move_stock(p_product,p_kind,abs(p_delta),p_delta,0,0,p_reason,null,p_unit_cost_cents);
  if p_unit_cost_cents is not null and p_delta>0 then
    update churru_private.products set unit_cost_cents=round((coalesce(v_previous,0)::numeric*p.unit_cost_cents+p_delta::numeric*p_unit_cost_cents)/(coalesce(v_previous,0)+p_delta))::integer,updated_at=now() where id=p_product;
  end if;
  perform churru_private.audit('adjust_inventory',p_product::text,req);
  return churru_private.end_command(p_key,'adjust_inventory',req,jsonb_build_object('product_id',p_product,'available',(select available from churru_private.stock where product_id=p_product)));
end $$;

create or replace function api.admin_resolve_payment_review(p_key text,p_order uuid,p_action text,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; a record; v_available integer; b jsonb; req jsonb:=jsonb_build_object('order',p_order,'action',p_action,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'resolve_review',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'payment_review' then raise exception 'Order must be in payment review'; end if;
  if p_action='accept' then
    b:=churru_private.balance(p_order);
    if (b->>'net_received_cents')::integer<o.total_cents then raise exception 'Insufficient verified funds'; end if;
    if exists(select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'Resolve pending transfer declarations first'; end if;
    -- Late paid orders re-acquire ALL components or fail without accepting the order.
    for a in select * from churru_private.allocations where order_id=p_order and state='released' order by product_id loop
      select available into v_available from churru_private.stock where product_id=a.product_id for update;
      if v_available<a.quantity then raise exception 'Inventory unavailable; arrange refund or substitution'; end if;
      perform churru_private.move_stock(a.product_id,'reserve',a.quantity,0,a.quantity,0,p_reason,p_order);
    end loop;
    update churru_private.allocations set state='reserved' where order_id=p_order and state='released';
    perform churru_private.accept_order(p_order);
  elsif p_action='cancel' then
    update churru_private.payment_declarations set status='rejected',note=p_reason where order_id=p_order and status='pending';
    perform churru_private.close_order(p_order,'cancelled',p_reason);
  else raise exception 'Unsupported review resolution'; end if;
  update churru_private.order_issues set resolved_at=now(),resolution=p_reason where order_id=p_order and resolved_at is null;
  perform churru_private.audit('resolve_review',p_order::text,req);
  return churru_private.end_command(p_key,'resolve_review',req,jsonb_build_object('order_id',p_order,'action',p_action));
end $$;

create or replace function api.admin_record_refund(p_key text,p_order uuid,p_amount_cents integer,p_reason text default '',p_reference text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b jsonb; v_id uuid; v_uid uuid; o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'amount',p_amount_cents,'reason',p_reason,'reference',p_reference); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  v_uid:=churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'record_refund',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  b:=churru_private.balance(p_order);
  if p_amount_cents is null or p_amount_cents<=0 or p_amount_cents>(b->>'net_received_cents')::integer then raise exception 'Refund exceeds received funds'; end if;
  if o.status in ('awaiting_payment','payment_review','confirmed') and (b->>'net_received_cents')::integer-p_amount_cents<o.total_cents then raise exception 'Cancel the active order before refunding required payment'; end if;
  insert into churru_private.refunds(order_id,amount_cents,reason,reference,recorded_by) values(p_order,p_amount_cents,p_reason,p_reference,v_uid) returning id into v_id;
  perform churru_private.refresh_payment(p_order);
  perform churru_private.order_event(p_order,'refund_recorded','Refund recorded');
  perform churru_private.audit('record_refund',v_id::text,req);
  return churru_private.end_command(p_key,'record_refund',req,jsonb_build_object('refund_id',v_id));
end $$;

create or replace function api.admin_cancel_order(p_key text,p_order uuid,p_reason text default '',p_no_show boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason,'no_show',p_no_show); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'cancel_order',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status='payment_review' then raise exception 'Resolve declared payment through payment review before cancellation'; end if;
  if p_no_show and o.status<>'confirmed' then raise exception 'Only accepted orders can be marked not collected'; end if;
  perform churru_private.close_order(p_order,case when p_no_show then 'no_show' else 'cancelled' end,p_reason);
  perform churru_private.audit('cancel_order',p_order::text,req);
  return churru_private.end_command(p_key,'cancel_order',req,jsonb_build_object('order_id',p_order));
end $$;

create or replace function api.admin_extend_reservation(p_key text,p_order uuid,p_minutes integer,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'minutes',p_minutes,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'extend_reservation',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if p_minutes is null or p_minutes not between 1 and 1440 or o.status not in ('awaiting_payment','payment_review') then raise exception 'Invalid reservation extension'; end if;
  if o.status='awaiting_payment' and o.reservation_expires_at<=now() then raise exception 'Reservation already expired'; end if;
  update churru_private.orders set reservation_expires_at=case when status='awaiting_payment' then now()+make_interval(mins=>p_minutes) else reservation_expires_at end,
    review_due_at=case when status='payment_review' then now()+make_interval(mins=>p_minutes) else review_due_at end where id=p_order;
  perform churru_private.audit('extend_reservation',p_order::text,req);
  return churru_private.end_command(p_key,'extend_reservation',req,jsonb_build_object('order_id',p_order));
end $$;

create or replace function api.admin_revoke_tracking(p_key text,p_order uuid,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'revoke_tracking',req); if prev is not null then return prev; end if;
  update churru_private.tracking_tokens set revoked_at=coalesce(revoked_at,now()) where order_id=p_order;
  if not found then raise exception 'Tracking unavailable'; end if;
  perform churru_private.audit('revoke_tracking',p_order::text,req);
  return churru_private.end_command(p_key,'revoke_tracking',req,jsonb_build_object('revoked',true));
end $$;

create or replace function api.admin_accept_manual_cash(p_key text,p_order uuid,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'accept_manual_cash',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.source<>'manual' or o.payment_method<>'cash' or o.status<>'awaiting_payment' or o.reservation_expires_at<=now() then raise exception 'Manual cash acceptance is not allowed'; end if;
  perform churru_private.accept_order(p_order);
  update churru_private.customers set last_payment_method='cash' where id=o.customer_id;
  perform churru_private.audit('accept_manual_cash',p_order::text,req);
  return churru_private.end_command(p_key,'accept_manual_cash',req,jsonb_build_object('order_id',p_order));
end $$;

create or replace function api.admin_set_eta(p_key text,p_order uuid,p_ready_at timestamptz,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'ready_at',p_ready_at,'reason',p_reason); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(array['owner','admin','kitchen']); prev:=churru_private.begin_command(p_key,'set_eta',req); if prev is not null then return prev; end if;
  if p_ready_at is null or p_ready_at<now() then raise exception 'Future estimate required'; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'confirmed' or o.kitchen_status='ready' then raise exception 'Order is not in preparation queue'; end if;
  update churru_private.orders set estimated_ready_at=p_ready_at,version=version+1 where id=p_order;
  if o.estimated_ready_at is null or abs(extract(epoch from (p_ready_at-o.estimated_ready_at)))>=300 then
    perform churru_private.order_event(p_order,'eta_updated','Preparation estimate updated');
  end if;
  perform churru_private.audit('set_eta',p_order::text,req);
  return churru_private.end_command(p_key,'set_eta',req,jsonb_build_object('order_id',p_order,'estimated_ready_at',p_ready_at));
end $$;

create or replace function api.admin_resolve_notification(p_key text,p_notification uuid,p_action text,p_reason text default '',p_provider_message_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('notification',p_notification,'action',p_action,'reason',p_reason,'provider_id',p_provider_message_id); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'resolve_notification',req); if prev is not null then return prev; end if;
  if p_action is null or p_action not in ('retry','sent','skip') or (p_action='sent' and p_provider_message_id is null) then raise exception 'Verified delivery resolution required'; end if;
  update churru_private.notification_outbox set status=case p_action when 'retry' then 'pending' when 'sent' then 'sent' else 'skipped' end,
    attempts=case when p_action='retry' then 0 else attempts end,available_at=now(),last_error=p_reason,
    provider_message_id=case when p_action='sent' then p_provider_message_id else provider_message_id end,
    sent_at=case when p_action='sent' then now() else sent_at end,lease_token=null,lease_until=null
    where id=p_notification and status in ('uncertain','failed');
  if not found then raise exception 'Notification is not awaiting resolution'; end if;
  perform churru_private.audit('resolve_notification',p_notification::text,req);
  return churru_private.end_command(p_key,'resolve_notification',req,jsonb_build_object('resolved',true));
end $$;

create or replace function api.admin_record_zelle_declaration(p_key text,p_order uuid,p_payer_name text,p_amount_cents integer,p_reason text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_phone text; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff();
  select c.whatsapp_phone into strict v_phone from churru_private.orders o join churru_private.customers c on c.id=o.customer_id where o.id=p_order;
  return churru_private.declare_zelle(p_key,v_phone,p_order,p_payer_name,p_amount_cents,p_reason);
end $$;

-- Refund reason is metadata too; retain amount and order integrity constraints.
alter table churru_private.refunds drop constraint refunds_reason_check;
alter table churru_private.refunds alter column reason set default '';
