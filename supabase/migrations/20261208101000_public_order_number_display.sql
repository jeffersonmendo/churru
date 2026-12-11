-- Keep stored identifiers and historical events intact; format new public report headings only.
create or replace function churru_private.issue_message(p_kind text,p_number bigint,p_total integer,p_received integer default null,p_custom text default null)
returns text language plpgsql immutable set search_path='' as $$
declare prefix text:='⚠️ *Pedido #'||lpad(p_number::text,greatest(5,length(p_number::text)),'0')||'*'||E'\n\n'; begin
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

create or replace function churru_private.operational_issue_message(p_kind text,p_number bigint,p_stage text)
returns text language sql immutable set search_path='' as $$
  select '⚠️ *Pedido #'||lpad(p_number::text,greatest(5,length(p_number::text)),'0')||'*'||E'\n\n'||case p_kind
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
