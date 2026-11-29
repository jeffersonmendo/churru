-- Cancellation policy snapshots live in immutable order-event details, not mutable
-- customer-facing copy. No extra order states, automatic transfers or synthetic receipts.
-- Preparation/payment/refund mutations serialize on the same order row lock.
drop function churru_private.close_order(uuid,text,text);
create function churru_private.close_order(p_order uuid,p_status text,p_reason text,p_details jsonb default '{}')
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
  perform churru_private.order_event(p_order,p_status,case p_status when 'expired' then 'Payment reservation expired' when 'no_show' then 'Order not collected' else 'Order cancelled' end,p_details);
end $$;

create function churru_private.cancellation_terms(p_order uuid,p_cause text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare o churru_private.orders; begin
  if p_cause is null or p_cause not in ('customer_request','business_issue','manual_review') then raise exception 'Choose a cancellation cause'; end if;
  select * into strict o from churru_private.orders where id=p_order;
  return jsonb_build_object('version','churru-refund-v1','cause',p_cause,
    'preparation_started_at',o.preparation_started_at,
    'rate_bps',case when p_cause='business_issue' then 10000
      when p_cause='customer_request' and o.preparation_started_at is null then 5000
      when p_cause='customer_request' then 0 else null end);
end $$;

create function churru_private.refund_allowance(p_order uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare o churru_private.orders; b jsonb; policy jsonb; received integer; refunded integer; budget integer; rate integer; begin
  select * into strict o from churru_private.orders where id=p_order;
  b:=churru_private.balance(p_order);
  received:=(b->>'received_cents')::integer; refunded:=(b->>'refunded_cents')::integer;
  select e.details->'refund_policy' into policy from churru_private.order_events e
    where e.order_id=p_order and e.event_type in ('cancelled','no_show') and e.details ? 'refund_policy'
    order by e.id desc limit 1;
  if o.status in ('awaiting_payment','payment_review','confirmed') then
    -- While active only excess funds can be refunded; required payment is protected.
    budget:=greatest(received-o.total_cents,0);
  elsif policy->>'rate_bps' is not null then
    rate:=(policy->>'rate_bps')::integer;
    -- An overpayment is never a cancellation fee, even after preparation.
    budget:=greatest(received-o.total_cents,0)+round(least(received,o.total_cents)::numeric*rate/10000)::integer;
  else
    -- Historical orders and abuse/other cases need an explicit owner decision,
    -- never a retroactive, guessed percentage or an automatic punitive retention.
    budget:=null;
  end if;
  return jsonb_build_object('cause',policy->>'cause','rate_bps',policy->'rate_bps',
    'preparation_started_at',policy->'preparation_started_at','version',policy->>'version',
    'eligible_cents',budget,'remaining_cents',case when budget is null then null else greatest(budget-refunded,0) end,
    'manual_review',budget is null,'refunded_cents',refunded,'received_cents',received,
    'overpaid_cents',greatest(received-o.total_cents,0));
end $$;

drop function api.admin_cancel_order(text,uuid,text,boolean);
create function api.admin_cancel_order(p_key text,p_order uuid,p_reason text default '',p_no_show boolean default false,p_cause text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; policy jsonb; req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason,'no_show',p_no_show,'cause',p_cause); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'cancel_order',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status='payment_review' then raise exception 'Resolve declared payment through payment review before cancellation'; end if;
  if p_cause is null or p_cause not in ('customer_request','business_issue','manual_review') then raise exception 'Choose a cancellation cause'; end if;
  if p_cause='manual_review' and p_reason='' then raise exception 'A specific reason is required for abuse or other manual review'; end if;
  if p_no_show and o.status<>'confirmed' then raise exception 'Only accepted orders can be marked not collected'; end if;
  if p_no_show and p_cause='business_issue' then raise exception 'Business cancellations cannot be marked not collected'; end if;
  policy:=churru_private.cancellation_terms(p_order,p_cause);
  perform churru_private.close_order(p_order,case when p_no_show then 'no_show' else 'cancelled' end,p_reason,
    jsonb_build_object('refund_policy',policy));
  perform churru_private.audit('cancel_order',p_order::text,req||jsonb_build_object('refund_policy',policy));
  return churru_private.end_command(p_key,'cancel_order',req,jsonb_build_object('order_id',p_order,'refund_policy',churru_private.refund_allowance(p_order)));
end $$;

drop function api.admin_resolve_payment_review(text,uuid,text,text);
create function api.admin_resolve_payment_review(p_key text,p_order uuid,p_action text,p_reason text default '',p_cause text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; a record; v_available integer; b jsonb; req jsonb:=jsonb_build_object('order',p_order,'action',p_action,'reason',p_reason,'cause',p_cause); prev jsonb; begin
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
    if p_cause='manual_review' and p_reason='' then raise exception 'A specific reason is required for abuse or other manual review'; end if;
    update churru_private.payment_declarations set status='rejected',note=p_reason where order_id=p_order and status='pending';
    perform churru_private.close_order(p_order,'cancelled',p_reason,
      jsonb_build_object('refund_policy',churru_private.cancellation_terms(p_order,p_cause)));
  else raise exception 'Unsupported review resolution'; end if;
  update churru_private.order_issues set resolved_at=now(),resolution=p_reason where order_id=p_order and resolved_at is null;
  perform churru_private.audit('resolve_review',p_order::text,req);
  return churru_private.end_command(p_key,'resolve_review',req,jsonb_build_object('order_id',p_order,'action',p_action));
end $$;

drop function api.admin_record_refund(text,uuid,integer,text,text);
create function api.admin_record_refund(p_key text,p_order uuid,p_amount_cents integer,p_reason text default '',p_reference text default null,p_policy_exception boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b jsonb; v_id uuid; v_uid uuid; o churru_private.orders; allowance jsonb;
  req jsonb:=jsonb_build_object('order',p_order,'amount',p_amount_cents,'reason',p_reason,'reference',p_reference,'policy_exception',p_policy_exception); prev jsonb; begin
  p_reason:=coalesce(trim(p_reason),'');
  v_uid:=churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'record_refund',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  b:=churru_private.balance(p_order);
  if p_amount_cents is null or p_amount_cents<=0 or p_amount_cents>(b->>'net_received_cents')::integer then raise exception 'Refund exceeds received funds'; end if;
  if o.status in ('awaiting_payment','payment_review','confirmed') and (b->>'net_received_cents')::integer-p_amount_cents<o.total_cents then raise exception 'Cancel the active order before refunding required payment'; end if;
  allowance:=churru_private.refund_allowance(p_order);
  if coalesce(p_policy_exception,false) then
    perform churru_private.require_staff(array['owner']);
    if p_reason='' then raise exception 'A specific reason is required for an owner-approved refund exception'; end if;
  elsif (allowance->>'remaining_cents') is null or p_amount_cents>(allowance->>'remaining_cents')::integer then
    raise exception 'Refund exceeds cancellation policy; an owner must explicitly approve and explain an exception';
  end if;
  -- Record only an externally completed refund; this function never moves money.
  insert into churru_private.refunds(order_id,amount_cents,reason,reference,recorded_by)
    values(p_order,p_amount_cents,p_reason,p_reference,v_uid) returning id into v_id;
  perform churru_private.refresh_payment(p_order);
  perform churru_private.order_event(p_order,'refund_recorded','Refund recorded');
  perform churru_private.audit('record_refund',v_id::text,req||jsonb_build_object('policy_at_recording',allowance));
  return churru_private.end_command(p_key,'record_refund',req,jsonb_build_object('refund_id',v_id));
end $$;

create or replace function api.admin_get_order(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  perform churru_private.require_staff(); select * into strict o from churru_private.orders where id=p_order;
  return to_jsonb(o)||churru_private.balance(p_order)||jsonb_build_object(
    'refund_policy',churru_private.refund_allowance(p_order),
    'customer',(select to_jsonb(c) from churru_private.customers c where id=o.customer_id),
    'items',coalesce((select jsonb_agg(to_jsonb(i)) from churru_private.order_items i where order_id=p_order),'[]'),
    'components',coalesce((select jsonb_agg(to_jsonb(c)) from churru_private.order_components c where order_id=p_order),'[]'),
    'declarations',coalesce((select jsonb_agg(to_jsonb(d)) from churru_private.payment_declarations d where order_id=p_order),'[]'),
    'receipts',coalesce((select jsonb_agg(to_jsonb(r)) from churru_private.payment_receipts r where order_id=p_order),'[]'),
    'refunds',coalesce((select jsonb_agg(to_jsonb(r)) from churru_private.refunds r where order_id=p_order),'[]'),
    'issues',coalesce((select jsonb_agg(to_jsonb(i)) from churru_private.order_issues i where order_id=p_order),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e) order by id) from churru_private.order_events e where order_id=p_order),'[]'),
    'tracking',(select jsonb_build_object('token',token_value,'revoked_at',revoked_at,'expires_at',o.tracking_expires_at) from churru_private.tracking_tokens where order_id=p_order));
end $$;

grant create on schema api,churru_private to churru_api_owner;
alter function churru_private.close_order(uuid,text,text,jsonb) owner to churru_api_owner;
alter function churru_private.refund_allowance(uuid) owner to churru_api_owner;
alter function churru_private.cancellation_terms(uuid,text) owner to churru_api_owner;
alter function api.admin_resolve_payment_review(text,uuid,text,text,text) owner to churru_api_owner;
alter function api.admin_cancel_order(text,uuid,text,boolean,text) owner to churru_api_owner;
alter function api.admin_record_refund(text,uuid,integer,text,text,boolean) owner to churru_api_owner;
revoke all on function churru_private.close_order(uuid,text,text,jsonb),churru_private.refund_allowance(uuid),churru_private.cancellation_terms(uuid,text) from public,anon,authenticated,service_role;
revoke all on function api.admin_cancel_order(text,uuid,text,boolean,text),api.admin_record_refund(text,uuid,integer,text,text,boolean),api.admin_resolve_payment_review(text,uuid,text,text,text) from public,anon,service_role;
grant execute on function api.admin_cancel_order(text,uuid,text,boolean,text),api.admin_record_refund(text,uuid,integer,text,text,boolean),api.admin_resolve_payment_review(text,uuid,text,text,text) to authenticated;
revoke create on schema api,churru_private from churru_api_owner;
notify pgrst,'reload schema';
