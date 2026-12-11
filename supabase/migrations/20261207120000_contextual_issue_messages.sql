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
  perform churru_private.order_event(v_order,'issue_resolved','Issue resolved',jsonb_build_object('issue_id',i.id,'kind',i.kind));
  perform churru_private.audit('resolve_issue',p_issue::text,req);
  return churru_private.end_command(p_key,'resolve_issue',req,jsonb_build_object('issue_id',p_issue));
end $$;

-- Keep the customer request and its validator aligned: name; amount; approximate time.
create function churru_private.valid_payment_search_response(p_response text)
returns boolean language plpgsql immutable set search_path='' as $$
declare parts text[]; amount text; begin
  parts:=regexp_split_to_array(trim(p_response),E'[;\n]');
  if cardinality(parts) is distinct from 3 then return false; end if;
  amount:=trim(parts[2]);
  if length(trim(parts[1])) not between 3 and 120 or parts[1] !~ '[[:alpha:]]'
    or amount !~ '^\$?\s*[0-9]+([.,][0-9]{1,2})?$'
    or trim(parts[3]) !~* '^([01]?[0-9]|2[0-3])(:[0-5][0-9])?(\s*[ap]\.?\s*m\.?)?$' then return false; end if;
  return replace(regexp_replace(amount,'[$\s]','','g'),',','.')::numeric>0;
end $$;
grant create on schema churru_private to churru_api_owner;
alter function churru_private.valid_payment_search_response(text) owner to churru_api_owner;
revoke all on function churru_private.valid_payment_search_response(text) from public,anon,authenticated,service_role;
revoke create on schema churru_private from churru_api_owner;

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
  elsif i.kind='payment_missing' then
    if not churru_private.valid_payment_search_response(p_response) then raise exception 'Invalid payment search response'; end if;
  else raise exception 'Issue does not accept a response'; end if;
  update churru_private.order_issues set customer_response=trim(p_response),responded_at=now() where id=p_issue;
  perform churru_private.broadcast_change(o.id);
  return churru_private.end_command(p_key,'respond_issue',req,jsonb_build_object('order_id',o.id,'kind',i.kind));
end $$;

-- Change only the standard missing-payment request, preserving all other copy.
create or replace function churru_private.issue_message(p_kind text,p_number bigint,p_total integer,p_received integer default null,p_custom text default null)
returns text language plpgsql immutable set search_path='' as $$
declare prefix text:='⚠️ *Pedido #'||p_number||'*'||E'\n\n'; begin
  return prefix||case p_kind
    when 'payer_request' then 'Escribe nuevamente el nombre completo del titular de la cuenta desde la que hiciste la transferencia. No vuelvas a transferir.'
    when 'payer_mismatch' then 'El titular indicado no coincide con la transferencia. Revisa y escribe el nombre completo correcto del titular. No vuelvas a transferir.'
    when 'payment_missing' then 'No hemos localizado tu transferencia. Envía el titular, el importe y la hora aproximada en un solo mensaje, separados por punto y coma. Ejemplo: Alex Smith; $18.00; 9:30 p. m. No vuelvas a transferir.'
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
update churru_private.order_issues i set public_message=churru_private.issue_message(i.kind,o.order_number,o.total_cents)
  from churru_private.orders o where o.id=i.order_id and i.kind='payment_missing' and i.resolved_at is null;
notify pgrst,'reload schema';
