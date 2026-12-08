-- One tracking evaluation, one optional WhatsApp reminder at delivery + 20 minutes.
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
    select delivered_at+interval '20 minutes' into strict v_feedback_at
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
    or o.delivered_at+interval '5 minutes'>now()
    then raise exception 'Feedback unavailable'; end if;
  insert into churru_private.order_feedback(order_id) values(p_order) on conflict do nothing;
  select * into strict f from churru_private.order_feedback where order_id=p_order for update;
  if p_dimension='taste' and f.experience is null then raise exception 'Experience rating required'; end if;
  if p_dimension='experience' then update churru_private.order_feedback set experience=coalesce(experience,p_rating),updated_at=now() where order_id=p_order;
  else update churru_private.order_feedback set taste=coalesce(taste,p_rating),updated_at=now() where order_id=p_order; end if;
  perform churru_private.broadcast_change(p_order);
  return churru_private.end_command(p_key,'rate_order',req,(select to_jsonb(x) from churru_private.order_feedback x where order_id=p_order));
end $$;

create or replace function api.get_order_tracking(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  select o1.* into o from churru_private.tracking_tokens t join churru_private.orders o1 on o1.id=t.order_id
    where t.token_hash=churru_private.validate_token(p_token) and t.revoked_at is null and (o1.tracking_expires_at is null or o1.tracking_expires_at>now());
  if not found then raise exception using errcode='P0002',message='Tracking link unavailable'; end if;
  return jsonb_build_object('order_number',o.order_number,'status',o.status,'kitchen_status',o.kitchen_status,'payment_status',o.payment_status,
    'payment_method',o.payment_method,'subtotal_cents',o.subtotal_cents,'tax_cents',o.tax_cents,'price_adjustment_cents',o.price_adjustment_cents,'total_cents',o.total_cents,
    'created_at',o.created_at,'accepted_at',o.accepted_at,'preparation_started_at',o.preparation_started_at,
    'packing_at',o.packing_at,'ready_at',o.ready_at,
    'estimated_ready_at',o.estimated_ready_at,'arrived_at',o.arrived_at,'delivered_at',o.delivered_at,'expires_at',o.tracking_expires_at,'version',o.version,
    'feedback_available_at',case when o.status='completed' and o.delivered_at is not null
      and not exists(select 1 from churru_private.customers c where c.id=o.customer_id and c.blocked)
      then o.delivered_at+interval '5 minutes' end,
    'feedback',(select jsonb_build_object('experience',f.experience,'taste',f.taste)
      from churru_private.order_feedback f where f.order_id=o.id),
    'realtime_topic','churru:tracking:'||encode(churru_private.validate_token(p_token),'hex'),
    'pickup_instructions',(select pickup_instructions from churru_private.business_settings),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'name',i.combo_name,'quantity',i.quantity,'unit_price_cents',i.unit_price_cents,'price_adjustment_cents',i.price_adjustment_cents,
      'selections',coalesce((select jsonb_agg(s.value || jsonb_build_object('image_url',p.image_url) order by s.ordinality)
        from jsonb_array_elements(i.selections) with ordinality s(value,ordinality)
        left join churru_private.products p on p.id::text=s.value->>'product_id'),'[]'::jsonb)
    ) order by i.id) from churru_private.order_items i where i.order_id=o.id),'[]'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('type',event_type,'message',public_message,'created_at',created_at) order by created_at desc,id desc) from churru_private.order_events where order_id=o.id and public_message is not null),'[]'),
    'issues',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'message',public_message,'resolved_at',resolved_at)) from churru_private.order_issues where order_id=o.id),'[]')) || churru_private.balance(o.id);
end $$;

-- The tracking token is the only authority: never accept an order ID or phone.
-- Ratings share the chat table and order lock; retries cannot overwrite answers.
create function api.submit_order_feedback(p_token text,p_experience integer,p_taste integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o churru_private.orders; f churru_private.order_feedback; begin
  if p_experience is null or p_experience not between 1 and 5
    or p_taste is null or p_taste not between 1 and 5 then raise exception 'Invalid rating'; end if;
  select o1.* into o from churru_private.tracking_tokens t
    join churru_private.orders o1 on o1.id=t.order_id
    join churru_private.customers c on c.id=o1.customer_id
    where t.token_hash=churru_private.validate_token(p_token) and t.revoked_at is null
      and (o1.tracking_expires_at is null or o1.tracking_expires_at>now())
      and not c.blocked for update of o1;
  if not found or o.status<>'completed' or o.delivered_at is null
    or o.delivered_at+interval '5 minutes'>now() then
    raise exception using errcode='P0002',message='Feedback unavailable';
  end if;
  insert into churru_private.order_feedback(order_id,experience,taste)
    values(o.id,p_experience,p_taste)
    on conflict(order_id) do update set
      experience=coalesce(order_feedback.experience,excluded.experience),
      taste=coalesce(order_feedback.taste,excluded.taste),updated_at=now()
    returning * into f;
  -- Cancel only unclaimed work; an in-flight sender owns its database lease.
  update churru_private.notification_outbox ob set status='skipped',last_error='Feedback already completed'
    from churru_private.order_events e where e.id=ob.event_id and e.order_id=o.id
      and e.event_type='feedback_requested' and ob.status in ('pending','failed');
  perform churru_private.broadcast_change(o.id);
  return jsonb_build_object('experience',f.experience,'taste',f.taste);
end $$;

grant create on schema api to churru_api_owner;
alter function api.submit_order_feedback(text,integer,integer) owner to churru_api_owner;
revoke all on function api.submit_order_feedback(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function api.submit_order_feedback(text,integer,integer) to anon,authenticated,service_role;
revoke create on schema api from churru_api_owner;

-- Move unsent, never-attempted legacy reminders to the new fixed deadline.
-- Do not reset retries or resurrect skipped, sent or uncertain deliveries.
with changed as (
  update churru_private.order_events e
    set details=e.details||jsonb_build_object('scheduled_at',o.delivered_at+interval '20 minutes')
    from churru_private.orders o,churru_private.notification_outbox ob
    where e.order_id=o.id and ob.event_id=e.id and e.event_type='feedback_requested'
      and o.delivered_at is not null and ob.status='pending' and ob.attempts=0
    returning e.id,e.details
)
update churru_private.notification_outbox ob set available_at=(e.details->>'scheduled_at')::timestamptz
  from changed e where ob.event_id=e.id;

notify pgrst,'reload schema';
commit;
