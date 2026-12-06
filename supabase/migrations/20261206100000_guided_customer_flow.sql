-- One canonical issue record, verified-payment ledger and delayed notification outbox.
grant create on schema api,churru_private to churru_api_owner;
alter table churru_private.customers add column blocked_notified_at timestamptz;
alter table churru_private.order_issues drop constraint order_issues_kind_check;
alter table churru_private.order_issues add constraint order_issues_kind_check check
  (kind in ('payment_missing','payer_request','payer_mismatch','underpayment','overpayment',
    'possible_duplicate','late_payment','review_overdue','vehicle_color','vehicle_model','vehicle_details','other'));
alter table churru_private.order_issues add column customer_response text;
alter table churru_private.order_issues add column responded_at timestamptz;
alter table churru_private.order_issues add column details jsonb not null default '{}';

create table churru_private.order_feedback (
  order_id uuid primary key references churru_private.orders(id),
  experience smallint check (experience between 1 and 5),
  taste smallint check (taste between 1 and 5),
  updated_at timestamptz not null default now()
);
alter table churru_private.order_feedback owner to churru_api_owner;
alter table churru_private.order_feedback enable row level security;
alter table churru_private.order_feedback force row level security;
create policy executor_only on churru_private.order_feedback to churru_api_owner using (true) with check (true);
revoke all on churru_private.order_feedback from public,anon,authenticated,service_role;

create function churru_private.reset_block_notice() returns trigger language plpgsql set search_path='' as $$ begin
  if new.blocked is distinct from old.blocked then new.blocked_notified_at:=null; end if;
  return new;
end $$;
create trigger reset_block_notice before update of blocked on churru_private.customers
  for each row execute function churru_private.reset_block_notice();

-- The receipt is checkpointed before HTTP delivery, matching existing at-most-once replies.
create function api.bot_block_notice(p_key text,p_phone text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare req jsonb:=jsonb_build_object('phone',p_phone); prev jsonb; v_id uuid; begin
  perform churru_private.require_backend();
  prev:=churru_private.begin_command(p_key,'block_notice',req); if prev is not null then return prev; end if;
  update churru_private.customers set blocked_notified_at=now()
    where whatsapp_phone=p_phone and blocked and blocked_notified_at is null returning id into v_id;
  return churru_private.end_command(p_key,'block_notice',req,jsonb_build_object('notify',v_id is not null));
end $$;

create function churru_private.issue_message(p_kind text,p_number bigint,p_total integer,p_received integer default null,p_custom text default null)
returns text language plpgsql immutable set search_path='' as $$
declare prefix text:='⚠️ *Pedido #'||p_number||'*'||E'\n\n'; begin
  return prefix||case p_kind
    when 'payer_request' then 'Escribe nuevamente el nombre completo del titular de la cuenta desde la que hiciste la transferencia. No vuelvas a transferir.'
    when 'payer_mismatch' then 'El titular indicado no coincide con la transferencia. Revisa y escribe el nombre completo correcto del titular. No vuelvas a transferir.'
    when 'payment_missing' then 'No hemos localizado tu transferencia. Confirma el nombre completo del titular, el importe y la hora aproximada del pago. No vuelvas a transferir.'
    when 'underpayment' then 'Recibimos $'||to_char(p_received::numeric/100,'FM999999990.00')||' de los $'||to_char(p_total::numeric/100,'FM999999990.00')||' de tu pedido. Quedan $'||to_char((p_total-p_received)::numeric/100,'FM999999990.00')||' pendientes. Transfiere únicamente ese saldo al mismo destinatario y pulsa «Ya pagué el saldo» después de completar la transferencia. El pedido se confirmará después de verificar el pago completo.'
    when 'overpayment' then 'Recibimos $'||to_char(p_received::numeric/100,'FM999999990.00')||' para tu pedido de $'||to_char(p_total::numeric/100,'FM999999990.00')||'. El excedente es $'||to_char((p_received-p_total)::numeric/100,'FM999999990.00')||'. El equipo revisará cómo devolverlo. No vuelvas a transferir; este aviso no confirma un reembolso.'
    when 'possible_duplicate' then 'Detectamos un posible pago duplicado. El equipo comprobará las transferencias y cualquier devolución que corresponda. No vuelvas a transferir; este aviso no confirma un reembolso.'
    when 'late_payment' then 'Tu pago fue reportado después del vencimiento de la reserva. El equipo revisará el ingreso y la disponibilidad antes de confirmar el pedido. No vuelvas a transferir.'
    when 'review_overdue' then 'La verificación de tu pago está tardando más de lo previsto. El equipo debe comprobar el ingreso antes de confirmar el pedido. No vuelvas a transferir.'
    when 'vehicle_color' then 'Escribe nuevamente el color de tu vehículo para que podamos identificarte al entregar el pedido.'
    when 'vehicle_model' then 'Escribe nuevamente la marca y el modelo de tu vehículo para que podamos identificarte al entregar el pedido.'
    when 'vehicle_details' then 'Escribe nuevamente el color, la marca y el modelo de tu vehículo para que podamos identificarte al entregar el pedido.'
    when 'other' then trim(p_custom)
    else null end;
end $$;

-- Replace, rather than overload, the RPC so old named calls remain unambiguous.
drop function api.admin_report_issue(text,uuid,text,text,text);
create function api.admin_report_issue(p_key text,p_order uuid,p_kind text,p_public_message text default null,
  p_internal_note text default null,p_received_cents integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o churru_private.orders; d churru_private.payment_declarations; b jsonb; payment jsonb;
  v_id uuid; v_message text; v_received integer; req jsonb:=jsonb_build_object('order',p_order,'kind',p_kind,
    'message',p_public_message,'note',p_internal_note,'received',p_received_cents); prev jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'report_issue',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if p_kind is null or p_kind not in ('payment_missing','payer_request','payer_mismatch','underpayment','overpayment',
    'possible_duplicate','late_payment','review_overdue','vehicle_color','vehicle_model','vehicle_details','other') then
    raise exception 'Unsupported issue type'; end if;
  if p_kind<>'other' and o.status not in ('awaiting_payment','payment_review','confirmed','expired') then raise exception 'Order is no longer active'; end if;
  if p_kind in ('vehicle_color','vehicle_model','vehicle_details') and
    (o.status<>'confirmed' or o.kitchen_status<>'ready' or o.arrived_at is null) then raise exception 'Customer has not arrived for pickup'; end if;
  if p_kind not in ('vehicle_color','vehicle_model','vehicle_details','other') and o.payment_method<>'zelle' then raise exception 'Zelle issue requires a Zelle order'; end if;
  if p_kind in ('payer_request','payer_mismatch') and not exists
    (select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'Pending declaration required'; end if;
  if p_kind='other' and coalesce(length(trim(p_public_message)),0) not between 1 and 4000 then raise exception 'Customer message required'; end if;
  if length(p_internal_note)>4000 then raise exception 'Internal note is too long'; end if;
  if p_kind in ('underpayment','overpayment') then
    if p_received_cents is null or p_received_cents<=0 or
      (p_kind='underpayment' and p_received_cents>=o.total_cents) or
      (p_kind='overpayment' and p_received_cents<=o.total_cents) then raise exception 'Received amount does not match issue type'; end if;
    b:=churru_private.balance(p_order); v_received:=(b->>'received_cents')::integer;
    if p_received_cents<v_received then raise exception 'Received amount is less than recorded payments'; end if;
    if p_received_cents>v_received then
      select * into d from churru_private.payment_declarations where order_id=p_order and status='pending' order by declared_at desc limit 1;
      if not found then raise exception 'Pending declaration required'; end if;
      -- Selecting this report explicitly records the bank amount checked by staff.
      payment:=api.admin_record_payment(p_key||':receipt',p_order,p_received_cents-v_received,d.id,d.payer_name,
        (now() at time zone 'America/Los_Angeles')::date,null,false);
      if coalesce((payment->>'requires_duplicate_review')::boolean,false) then
        raise exception 'Matching bank transfer requires payment review'; end if;
      update churru_private.notification_outbox ob set status='skipped',last_error='Covered by guided payment issue'
        from churru_private.order_events e where ob.event_id=e.id and ob.order_id=p_order and ob.status='pending'
        and e.event_type='payment_verified' and e.xmin=pg_current_xact_id()::xid;
      -- admin_record_payment creates a canonical partial/excess issue; enrich it.
      select id into v_id from churru_private.order_issues where order_id=p_order and kind=p_kind and resolved_at is null order by created_at desc,id desc limit 1;
    end if;
  elsif p_received_cents is not null then raise exception 'Received amount is not applicable'; end if;
  v_message:=churru_private.issue_message(p_kind,o.order_number,o.total_cents,p_received_cents,p_public_message);
  if v_id is null then
    insert into churru_private.order_issues(order_id,kind,public_message,internal_note,details)
      values(p_order,p_kind,v_message,nullif(trim(p_internal_note),''),jsonb_strip_nulls(jsonb_build_object('received_cents',p_received_cents))) returning id into v_id;
  else
    update churru_private.order_issues set public_message=v_message,internal_note=nullif(trim(p_internal_note),''),
      details=jsonb_build_object('received_cents',p_received_cents) where id=v_id;
  end if;
  perform churru_private.order_event(p_order,'issue_reported',v_message,jsonb_build_object('issue_id',v_id,'kind',p_kind));
  perform churru_private.audit('report_issue',v_id::text,req);
  return churru_private.end_command(p_key,'report_issue',req,jsonb_build_object('issue_id',v_id,'message',v_message));
end $$;

create function api.bot_respond_issue(p_key text,p_phone text,p_issue uuid,p_response text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i churru_private.order_issues; o churru_private.orders; b jsonb; d uuid; v_vehicle text;
  req jsonb:=jsonb_build_object('phone',p_phone,'issue',p_issue,'response',p_response); prev jsonb; begin
  perform churru_private.require_backend();
  prev:=churru_private.begin_command(p_key,'respond_issue',req); if prev is not null then return prev; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.order_issues i1 on i1.order_id=o1.id
    join churru_private.customers c on c.id=o1.customer_id where i1.id=p_issue and c.whatsapp_phone=p_phone and not c.blocked for update of o1;
  if not found then raise exception 'Issue unavailable'; end if;
  select * into strict i from churru_private.order_issues where id=p_issue for update;
  if i.resolved_at is not null or i.responded_at is not null or o.status not in ('awaiting_payment','payment_review','confirmed','expired') then raise exception 'Issue unavailable'; end if;
  if p_response is null or length(trim(p_response)) not between 3 and 500 then raise exception 'Invalid issue response'; end if;
  if i.kind in ('payer_request','payer_mismatch') then
    if length(trim(p_response))>120 then raise exception 'Invalid payer name'; end if;
    select id into d from churru_private.payment_declarations where order_id=o.id and status='pending' order by declared_at desc limit 1;
    if d is null then raise exception 'Declaration unavailable'; end if;
    perform api.bot_correct_payer(p_key||':payer',p_phone,d,p_response);
  elsif i.kind in ('vehicle_color','vehicle_model','vehicle_details') then
    if o.status<>'confirmed' or o.kitchen_status<>'ready' or o.arrived_at is null or length(trim(p_response))>200 then raise exception 'Order is not awaiting pickup'; end if;
    v_vehicle:=case i.kind when 'vehicle_color' then coalesce(nullif(o.vehicle_description,''),'Vehículo')||' · Color corregido: '||trim(p_response)
      when 'vehicle_model' then coalesce(nullif(o.vehicle_description,''),'Vehículo')||' · Modelo corregido: '||trim(p_response)
      else trim(p_response) end;
    update churru_private.orders set vehicle_description=v_vehicle where id=o.id;
    perform churru_private.order_event(o.id,'customer_arrived','Datos del vehículo actualizados','{"chat_reply":true}');
  elsif i.kind='underpayment' and p_response='payment_sent' then
    b:=churru_private.balance(o.id);
    if (b->>'balance_due_cents')::integer<=0 then raise exception 'Issue unavailable'; end if;
    perform churru_private.declare_zelle(p_key||':supplement',p_phone,o.id,
      (select payer_name from churru_private.payment_declarations where order_id=o.id order by declared_at desc limit 1),
      (b->>'balance_due_cents')::integer);
  elsif i.kind<>'payment_missing' then raise exception 'Issue does not accept a response'; end if;
  update churru_private.order_issues set customer_response=trim(p_response),responded_at=now() where id=p_issue;
  perform churru_private.broadcast_change(o.id);
  return churru_private.end_command(p_key,'respond_issue',req,jsonb_build_object('order_id',o.id,'kind',i.kind));
end $$;

create function api.bot_rate_order(p_key text,p_phone text,p_order uuid,p_dimension text,p_rating integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o churru_private.orders; f churru_private.order_feedback;
  req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'dimension',p_dimension,'rating',p_rating); prev jsonb; begin
  perform churru_private.require_backend();
  prev:=churru_private.begin_command(p_key,'rate_order',req); if prev is not null then return prev; end if;
  if p_rating is null or p_rating not between 1 and 5 or p_dimension is null or p_dimension not in ('experience','taste') then raise exception 'Invalid rating'; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id
    where o1.id=p_order and c.whatsapp_phone=p_phone and not c.blocked for update of o1;
  if not found or o.status<>'completed' or o.delivered_at is null or o.delivered_at+interval '30 minutes'>now()
    or not exists(select 1 from churru_private.order_events where order_id=p_order and event_type='feedback_requested') then raise exception 'Feedback unavailable'; end if;
  insert into churru_private.order_feedback(order_id) values(p_order) on conflict do nothing;
  select * into strict f from churru_private.order_feedback where order_id=p_order for update;
  if p_dimension='taste' and f.experience is null then raise exception 'Experience rating required'; end if;
  if p_dimension='experience' then update churru_private.order_feedback set experience=coalesce(experience,p_rating),updated_at=now() where order_id=p_order;
  else update churru_private.order_feedback set taste=coalesce(taste,p_rating),updated_at=now() where order_id=p_order; end if;
  perform churru_private.broadcast_change(p_order);
  return churru_private.end_command(p_key,'rate_order',req,(select to_jsonb(x) from churru_private.order_feedback x where order_id=p_order));
end $$;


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
  if p_type='delivered' then
    perform churru_private.order_event(p_order,'feedback_requested','¿Cómo fue tu experiencia con tu pedido?');
    update churru_private.notification_outbox ob set available_at=(select delivered_at+interval '30 minutes' from churru_private.orders where id=p_order)
      from churru_private.order_events e where ob.event_id=e.id and e.order_id=p_order and e.event_type='feedback_requested';
  end if;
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
      'issues',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'public_message',i.public_message,
        'responded_at',i.responded_at,'resolved_at',i.resolved_at,'details',i.details,
        'notified_at',(select max(ob.sent_at) from churru_private.notification_outbox ob join churru_private.order_events e on e.id=ob.event_id
          where ob.order_id=o.id and e.details->>'issue_id'=i.id::text and ob.status='sent')) order by i.created_at),'[]')
        from churru_private.order_issues i where i.order_id=o.id and i.resolved_at is null),
      'feedback',(select to_jsonb(f) from churru_private.order_feedback f where f.order_id=o.id),
      'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.combo_name,'quantity',i.quantity,
        'unit_price_cents',i.unit_price_cents,'price_adjustment_cents',i.price_adjustment_cents,'selections',i.selections) order by i.id),'[]')
        from churru_private.order_items i where i.order_id=o.id),
      'tracking_token',(select t.token_value from churru_private.tracking_tokens t where t.order_id=o.id and t.revoked_at is null
        and (o.tracking_expires_at is null or o.tracking_expires_at>now())),
      'pending_declaration_id',(select d.id from churru_private.payment_declarations d where d.order_id=o.id and d.status='pending' order by d.declared_at desc limit 1)
    ) order by o.created_at desc) from
      (select * from churru_private.orders where customer_id=c.id and (status in ('awaiting_payment','payment_review','confirmed')
        or id in (select id from churru_private.orders where customer_id=c.id order by created_at desc limit 20))) o),'[]'),
    'last_order_items',coalesce((select jsonb_agg(jsonb_build_object('combo_id',i.combo_id,'quantity',i.quantity,
      'selections',coalesce((select jsonb_agg(jsonb_build_object('group_id',x->'group_id','product_id',x->'product_id','quantity',x->'quantity'))
        from jsonb_array_elements(i.selections) x where x->>'selection_mode'='customer'),'[]'::jsonb)))
      from churru_private.order_items i where order_id=(select id from churru_private.orders
        where customer_id=c.id and status='completed' order by completed_at desc limit 1)),'[]'));
end $$;

create or replace function api.admin_get_order(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  perform churru_private.require_staff(); select * into strict o from churru_private.orders where id=p_order;
  return to_jsonb(o)||churru_private.balance(p_order)||jsonb_build_object(
    'feedback',(select to_jsonb(f) from churru_private.order_feedback f where f.order_id=p_order),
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

create or replace function api.worker_claim_notifications(p_limit integer default 20)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n record; v_claim uuid; v_result jsonb:='[]'::jsonb; begin
  perform churru_private.require_backend();
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid worker limit'; end if;
  -- A crashed sender may have already delivered the message. Do not resend an
  -- unknown outcome automatically: exactly-once HTTP delivery is not possible.
  update churru_private.notification_outbox set status='uncertain',last_error='Delivery outcome unknown; reconcile before retry',lease_token=null,lease_until=null
    where status='processing' and lease_until<=now();
  for n in select ob.id,ob.order_id,ob.customer_id,c.whatsapp_phone,c.last_inbound_at,e.event_type,e.public_message,e.details,c.blocked,mt.body,mt.enabled,o.order_number,o.status,o.kitchen_status,o.arrived_at
    from churru_private.notification_outbox ob join churru_private.customers c on c.id=ob.customer_id
    join churru_private.order_events e on e.id=ob.event_id join churru_private.orders o on o.id=ob.order_id
    left join churru_private.message_templates mt on mt.event_type=e.event_type
    where ob.status in ('pending','failed') and ob.available_at<=now() and ob.attempts<5
    order by ob.created_at,ob.id for update of ob skip locked limit p_limit*20 loop
    if n.blocked
      or (n.event_type='feedback_requested' and (n.status<>'completed' or exists(select 1 from churru_private.order_feedback f where f.order_id=n.order_id and f.taste is not null)))
      or (n.event_type='issue_reported' and n.details ? 'issue_id' and not exists
        (select 1 from churru_private.order_issues i where i.id=(n.details->>'issue_id')::uuid and i.resolved_at is null and i.responded_at is null))
      or (n.event_type='received' and n.status<>'awaiting_payment')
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
        'phone',n.whatsapp_phone,'event_type',n.event_type,'message',n.public_message,'details',n.details,'template',n.body,'messaging_deadline',n.last_inbound_at+interval '24 hours',
        'tracking_token',(select token_value from churru_private.tracking_tokens where order_id=n.order_id and revoked_at is null)));
    end if;
    exit when jsonb_array_length(v_result)>=p_limit;
  end loop;
  return v_result;
end $$;

create or replace function churru_private.expire_reservations(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_issue uuid; v_message text; o record; v_count integer:=0; v_reviews integer:=0; begin
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'Invalid worker limit'; end if;
  for o in select id from churru_private.orders where status='awaiting_payment' and reservation_expires_at<=now() order by reservation_expires_at for update skip locked limit p_limit loop
    perform churru_private.close_order(o.id,'expired','Unpaid reservation expired'); v_count:=v_count+1;
  end loop;
  for o in select id from churru_private.orders where status='payment_review' and review_due_at<=now()
    and not exists(select 1 from churru_private.order_issues i where i.order_id=orders.id and i.kind='review_overdue' and i.resolved_at is null)
    order by review_due_at for update skip locked limit p_limit loop
    v_message:=churru_private.issue_message('review_overdue',(select order_number from churru_private.orders where id=o.id),0);
    insert into churru_private.order_issues(order_id,kind,public_message) values(o.id,'review_overdue',v_message) returning id into v_issue;
    perform churru_private.order_event(o.id,'issue_reported',v_message,jsonb_build_object('issue_id',v_issue,'kind','review_overdue')); v_reviews:=v_reviews+1;
  end loop;
  return jsonb_build_object('expired',v_count,'reviews_escalated',v_reviews);
end $$;

-- Release obsolete unstaffed handoffs without discarding bags or order identifiers.
update churru_private.bot_sessions set human_requested=false,context=case when state='human' then context-'human'-'prompt' else context-'human' end,
  state=case when state='human' then 'welcome' else state end,
  version=version+1 where human_requested or context ? 'human' or state='human';

-- Existing completed orders are not retrospectively surveyed. New delivery events
-- create one delayed request in the same domain transaction.
create unique index order_feedback_request_once on churru_private.order_events(order_id) where event_type='feedback_requested';

-- Finalize only new/replaced functions; never expose tables or backend RPCs.
grant create on schema api,churru_private to churru_api_owner;
do $$ declare f record; begin
  for f in select p.oid::regprocedure signature,n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='api' and p.proname in ('admin_report_issue','bot_block_notice','bot_respond_issue','bot_rate_order'))
       or (n.nspname='churru_private' and p.proname in ('reset_block_notice','issue_message')) loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
    execute format('alter function %s owner to churru_api_owner',f.signature);
    if f.nspname='api' then
      if f.proname='admin_report_issue' then execute format('grant execute on function %s to authenticated',f.signature);
      else execute format('grant execute on function %s to service_role',f.signature); end if;
    end if;
  end loop;
end $$;
revoke create on schema api,churru_private from churru_api_owner;
notify pgrst,'reload schema';
