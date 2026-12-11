-- Reuse the existing order stage; reports do not create parallel workflow states.
alter table churru_private.order_issues drop constraint order_issues_kind_check;
alter table churru_private.order_issues add constraint order_issues_kind_check check
  (kind in ('payment_missing','payer_request','payer_mismatch','underpayment','overpayment',
    'possible_duplicate','late_payment','review_overdue','vehicle_color','vehicle_model','vehicle_details','order_delay','preparation_issue','packing_issue','pickup_issue','other'));

-- Available reports follow the current order stage; payment reports stop at acceptance.
create function churru_private.reportable_issue_kinds(p_order uuid)
returns text[] language plpgsql stable set search_path='' as $$
declare o churru_private.orders; kinds text[]:=array['other']; begin
  select * into strict o from churru_private.orders where id=p_order;
  if o.payment_method='zelle' and o.status in ('awaiting_payment','payment_review','expired') then
    kinds:=array['payment_missing','underpayment','overpayment','possible_duplicate','late_payment','review_overdue']||kinds;
    if exists(select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then
      kinds:=array['payer_request','payer_mismatch']||kinds;
    end if;
  end if;
  if o.status='confirmed' then
    if o.kitchen_status in ('queued','preparing') then kinds:=array['order_delay','preparation_issue']||kinds;
    elsif o.kitchen_status='packing' then kinds:=array['order_delay','packing_issue']||kinds;
    elsif o.kitchen_status='ready' then kinds:=array['vehicle_color','vehicle_model','vehicle_details','order_delay','pickup_issue']||kinds;
    end if;
  end if;
  return kinds;
end $$;
grant create on schema churru_private to churru_api_owner;
alter function churru_private.reportable_issue_kinds(uuid) owner to churru_api_owner;
revoke all on function churru_private.reportable_issue_kinds(uuid) from public,anon,authenticated,service_role;
revoke create on schema churru_private from churru_api_owner;

-- A verified receipt resolves only data requests whose response actually matches it.
-- The existing payment/confirmation notification covers this automatic closure.
create function churru_private.resolve_receipt_issues()
returns trigger language plpgsql set search_path='' as $$ begin
  if new.method<>'zelle' or new.declaration_id is null then return new; end if;
  update churru_private.order_issues i set resolved_at=now(),resolution='Matched to verified bank receipt',
    details=i.details||jsonb_build_object('resolved_receipt_id',new.id)
  where i.order_id=new.order_id and i.resolved_at is null and i.responded_at is not null and (
    (i.kind in ('payer_request','payer_mismatch') and
      regexp_replace(lower(trim(i.customer_response)),'\s+',' ','g')=regexp_replace(lower(trim(new.payer_name)),'\s+',' ','g'))
    or case when i.kind='payment_missing' and churru_private.valid_payment_search_response(i.customer_response) then
      regexp_replace(lower(trim((regexp_split_to_array(i.customer_response,E'[;\n]'))[1])),'\s+',' ','g')=regexp_replace(lower(trim(new.payer_name)),'\s+',' ','g') and
      replace(regexp_replace(trim((regexp_split_to_array(i.customer_response,E'[;\n]'))[2]),'[$\s]','','g'),',','.')::numeric*100=new.amount_cents
      else false end
  );
  return new;
end $$;
grant create on schema churru_private to churru_api_owner;
alter function churru_private.resolve_receipt_issues() owner to churru_api_owner;
revoke all on function churru_private.resolve_receipt_issues() from public,anon,authenticated,service_role;
revoke create on schema churru_private from churru_api_owner;
create trigger resolve_receipt_issues after insert on churru_private.payment_receipts
  for each row execute function churru_private.resolve_receipt_issues();

create function churru_private.operational_issue_message(p_kind text,p_number bigint,p_stage text)
returns text language sql immutable set search_path='' as $$
  select '⚠️ *Pedido #'||p_number||'*'||E'\n\n'||case p_kind
    when 'order_delay' then case p_stage
      when 'queued' then 'Tu pedido está tardando más de lo previsto antes de entrar en preparación. Te avisaremos cuando avance. Gracias por tu paciencia 🧡'
      when 'preparing' then 'La preparación de tu pedido está tardando más de lo previsto. Te avisaremos cuando avance. Gracias por tu paciencia 🧡'
      when 'packing' then 'El empaque de tu pedido está tardando más de lo previsto. Te avisaremos cuando esté listo para recoger. Gracias por tu paciencia 🧡'
      when 'ready' then 'La entrega de tu pedido está tardando más de lo previsto. Estamos revisando la recogida. Gracias por esperar 🧡'
      end
    when 'preparation_issue' then 'Estamos revisando un inconveniente con la preparación de tu pedido. Te avisaremos al resolverlo. Gracias por tu paciencia 🧡'
    when 'packing_issue' then 'Detectamos un inconveniente al revisar el contenido o el empaque de tu pedido. Lo estamos revisando antes de entregártelo. Gracias por tu paciencia 🧡'
    when 'pickup_issue' then 'Estamos revisando un inconveniente con la recogida de tu pedido. Te avisaremos al resolverlo. Gracias por esperar 🧡'
    end;
$$;
grant create on schema churru_private to churru_api_owner;
alter function churru_private.operational_issue_message(text,bigint,text) owner to churru_api_owner;
revoke all on function churru_private.operational_issue_message(text,bigint,text) from public,anon,authenticated,service_role;
revoke create on schema churru_private from churru_api_owner;

create or replace function api.admin_report_issue(p_key text,p_order uuid,p_kind text,p_public_message text default null,
  p_internal_note text default null,p_received_cents integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o churru_private.orders; d churru_private.payment_declarations; b jsonb; payment jsonb;
  v_id uuid; v_message text; v_received integer; req jsonb:=jsonb_build_object('order',p_order,'kind',p_kind,
    'message',p_public_message,'note',p_internal_note,'received',p_received_cents); prev jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'report_issue',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if p_kind is null or p_kind not in ('payment_missing','payer_request','payer_mismatch','underpayment','overpayment',
    'possible_duplicate','late_payment','review_overdue','vehicle_color','vehicle_model','vehicle_details','order_delay','preparation_issue','packing_issue','pickup_issue','other') then
    raise exception 'Unsupported issue type'; end if;
  if p_kind<>'other' and o.status not in ('awaiting_payment','payment_review','confirmed','expired') then raise exception 'Order is no longer active'; end if;
  if p_kind in ('payment_missing','payer_request','payer_mismatch','underpayment','overpayment','possible_duplicate','late_payment','review_overdue') and o.payment_method<>'zelle' then raise exception 'Zelle issue requires a Zelle order'; end if;
  if p_kind in ('payer_request','payer_mismatch') and not exists
    (select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'Pending declaration required'; end if;
  if p_kind='other' and coalesce(length(trim(p_public_message)),0) not between 1 and 4000 then raise exception 'Customer message required'; end if;
  if not (p_kind=any(churru_private.reportable_issue_kinds(p_order))) then raise exception 'Issue type is not available for this order'; end if;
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
  v_message:=coalesce(churru_private.operational_issue_message(p_kind,o.order_number,o.kitchen_status),
    churru_private.issue_message(p_kind,o.order_number,o.total_cents,p_received_cents,p_public_message));
  if v_id is null then
    insert into churru_private.order_issues(order_id,kind,public_message,internal_note,details)
      values(p_order,p_kind,v_message,nullif(trim(p_internal_note),''),jsonb_strip_nulls(jsonb_build_object('received_cents',p_received_cents,'stage',o.kitchen_status))) returning id into v_id;
  else
    update churru_private.order_issues set public_message=v_message,internal_note=nullif(trim(p_internal_note),''),
      details=jsonb_build_object('received_cents',p_received_cents,'stage',o.kitchen_status) where id=v_id;
  end if;
  perform churru_private.order_event(p_order,'issue_reported',v_message,jsonb_build_object('issue_id',v_id,'kind',p_kind));
  perform churru_private.audit('report_issue',v_id::text,req);
  return churru_private.end_command(p_key,'report_issue',req,jsonb_build_object('issue_id',v_id,'message',v_message));
end $$;


-- Read customer responses in the service workspace without exposing staff-only notes.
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
      'issues',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'public_message',i.public_message,'customer_response',i.customer_response,'responded_at',i.responded_at,'created_at',i.created_at,'details',i.details) order by i.created_at,i.id)
        from churru_private.order_issues i where i.order_id=o.id and i.resolved_at is null),'[]'::jsonb)
    ) || churru_private.balance(o.id)
    order by case when v_policy='created_at' then o.created_at else coalesce(o.accepted_at,o.created_at) end,o.order_number
  ),'[]'::jsonb) into v_orders
  from churru_private.orders o join churru_private.customers c on c.id=o.customer_id
  where o.status in ('awaiting_payment','payment_review','confirmed');
  return jsonb_build_object('orders',v_orders,'kitchen',api.admin_get_kitchen()-'queue','refreshed_at',now());
end $$;


-- A manual closure retains the original reporting stage even if staff later move the order.
-- Manual closure retains the issue identity without exposing staff-only notes.
create or replace function api.admin_resolve_issue(p_key text,p_issue uuid,p_resolution text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order uuid; i churru_private.order_issues;
  req jsonb:=jsonb_build_object('issue',p_issue,'resolution',p_resolution); prev jsonb; begin
  perform churru_private.require_staff();
  prev:=churru_private.begin_command(p_key,'resolve_issue',req); if prev is not null then return prev; end if;
  -- Match the order-before-issue lock order used by customer replies and payments.
  select o.id into v_order from churru_private.orders o join churru_private.order_issues i1 on i1.order_id=o.id
    where i1.id=p_issue for update of o;
  if not found then raise exception 'Open issue unavailable'; end if;
  update churru_private.order_issues set resolved_at=now(),resolution=nullif(trim(p_resolution),'')
    where id=p_issue and resolved_at is null returning * into i;
  if not found then raise exception 'Open issue unavailable'; end if;
  perform churru_private.order_event(v_order,'issue_resolved','Issue resolved',jsonb_build_object('issue_id',i.id,'kind',i.kind,'stage',i.details->>'stage'));
  perform churru_private.audit('resolve_issue',p_issue::text,req);
  return churru_private.end_command(p_key,'resolve_issue',req,jsonb_build_object('issue_id',p_issue));
end $$;


create or replace function api.bot_respond_issue(p_key text,p_phone text,p_issue uuid,p_response text)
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
    if o.status<>'confirmed' or o.kitchen_status<>'ready' or length(trim(p_response))>200 then raise exception 'Order is not awaiting pickup'; end if;
    v_vehicle:=case i.kind when 'vehicle_color' then coalesce(nullif(o.vehicle_description,''),'Vehículo')||' · Color corregido: '||trim(p_response)
      when 'vehicle_model' then coalesce(nullif(o.vehicle_description,''),'Vehículo')||' · Modelo corregido: '||trim(p_response)
      else trim(p_response) end;
    update churru_private.orders set vehicle_description=v_vehicle where id=o.id;
    -- Correcting a vehicle is not a physical arrival. The shared broadcast below refreshes staff.
  elsif i.kind='underpayment' and p_response='payment_sent' then
    b:=churru_private.balance(o.id);
    if (b->>'balance_due_cents')::integer<=0 then raise exception 'Issue unavailable'; end if;
    perform churru_private.declare_zelle(p_key||':supplement',p_phone,o.id,
      (select payer_name from churru_private.payment_declarations where order_id=o.id order by declared_at desc limit 1),
      (b->>'balance_due_cents')::integer);
  elsif i.kind='payment_missing' then
    if not churru_private.valid_payment_search_response(p_response) then raise exception 'Invalid payment search response'; end if;
  else raise exception 'Issue does not accept a response'; end if;
  update churru_private.order_issues set customer_response=trim(p_response),responded_at=now() where id=p_issue;
  perform churru_private.broadcast_change(o.id);
  return churru_private.end_command(p_key,'respond_issue',req,jsonb_build_object('order_id',o.id,'kind',i.kind));
end $$;


create or replace function api.admin_advance_order(p_key text,p_order uuid,p_target text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'target',p_target); prev jsonb; b jsonb; begin
  if p_target='delivered' then perform churru_private.require_staff(array['owner','admin','pickup']);
  else perform churru_private.require_staff(array['owner','admin','kitchen']); end if;
  prev:=churru_private.begin_command(p_key,'advance_order',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'confirmed' then raise exception 'Order is not confirmed'; end if;
  if exists(select 1 from churru_private.order_issues where order_id=p_order and resolved_at is null
    and kind in ('vehicle_color','vehicle_model','vehicle_details','order_delay','preparation_issue','packing_issue','pickup_issue','other')) then
    raise exception 'Resolve open order issues before advancing'; end if;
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

notify pgrst,'reload schema';
