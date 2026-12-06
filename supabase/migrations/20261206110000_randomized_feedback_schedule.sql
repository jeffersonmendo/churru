-- Persist one survey time per delivery. Outbox availability is mutable retry
-- state, so rating eligibility must use the event's original scheduled time.
begin;

create or replace function churru_private.order_event(p_order uuid,p_type text,p_message text default null,p_details jsonb default '{}')
returns void language plpgsql set search_path = '' as $$
declare v_event bigint; v_covered boolean; v_feedback_at timestamptz; begin
  v_covered:=coalesce((p_details->>'chat_reply')::boolean,false)
    and p_type in ('received','payment_declared','payment_method_changed','payer_corrected','customer_arrived');
  -- Preserve transaction-scoped suppression of duplicate payment confirmations.
  if p_type='payment_verified' and exists(select 1 from churru_private.order_events
    where order_id=p_order and event_type='confirmed' and xmin=pg_current_xact_id()::xid) then
    v_covered:=true;
  end if;
  insert into churru_private.order_events(order_id,event_type,public_message,details,actor_id)
  values(p_order,p_type,p_message,p_details,churru_private.uid()) returning id into v_event;
  update churru_private.orders set version=version+1 where id=p_order;
  insert into churru_private.notification_outbox(event_id,order_id,customer_id,status,last_error,available_at)
  select v_event,id,customer_id,case when v_covered then 'skipped' else 'pending' end,
    case when v_covered then 'Covered by bot reply or order acceptance notification' end,
    case when p_type='feedback_requested' then (p_details->>'scheduled_at')::timestamptz else now() end
  from churru_private.orders where id=p_order;
  if p_type='delivered' then
    select delivered_at+make_interval(secs=>random(1200,1800)) into strict v_feedback_at
      from churru_private.orders where id=p_order;
    perform churru_private.order_event(p_order,'feedback_requested','¿Cómo fue tu experiencia con tu pedido?',
      jsonb_build_object('scheduled_at',v_feedback_at));
  end if;
  perform pg_notify('churru_order_changed',p_order::text);
  perform churru_private.broadcast_change(p_order);
end $$;

create or replace function api.bot_rate_order(p_key text,p_phone text,p_order uuid,p_dimension text,p_rating integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o churru_private.orders; f churru_private.order_feedback;
  req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'dimension',p_dimension,'rating',p_rating); prev jsonb; begin
  perform churru_private.require_backend();
  prev:=churru_private.begin_command(p_key,'rate_order',req); if prev is not null then return prev; end if;
  if p_rating is null or p_rating not between 1 and 5 or p_dimension is null or p_dimension not in ('experience','taste') then raise exception 'Invalid rating'; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id
    where o1.id=p_order and c.whatsapp_phone=p_phone and not c.blocked for update of o1;
  if not found or o.status<>'completed' or o.delivered_at is null
    or not exists(select 1 from churru_private.order_events e where e.order_id=p_order and e.event_type='feedback_requested'
      -- Previously scheduled surveys retain their original fixed 30-minute time.
      and coalesce((e.details->>'scheduled_at')::timestamptz,o.delivered_at+interval '30 minutes')<=now())
    then raise exception 'Feedback unavailable'; end if;
  insert into churru_private.order_feedback(order_id) values(p_order) on conflict do nothing;
  select * into strict f from churru_private.order_feedback where order_id=p_order for update;
  if p_dimension='taste' and f.experience is null then raise exception 'Experience rating required'; end if;
  if p_dimension='experience' then update churru_private.order_feedback set experience=coalesce(experience,p_rating),updated_at=now() where order_id=p_order;
  else update churru_private.order_feedback set taste=coalesce(taste,p_rating),updated_at=now() where order_id=p_order; end if;
  perform churru_private.broadcast_change(p_order);
  return churru_private.end_command(p_key,'rate_order',req,(select to_jsonb(x) from churru_private.order_feedback x where order_id=p_order));
end $$;

-- CREATE OR REPLACE preserves the existing owners and restricted RPC grants.
notify pgrst,'reload schema';
commit;
