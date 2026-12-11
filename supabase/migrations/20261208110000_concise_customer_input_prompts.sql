-- Clarify requested input without changing payment, arrival or issue workflows.
create or replace function churru_private.issue_message(p_kind text,p_number bigint,p_total integer,p_received integer default null,p_custom text default null)
returns text language plpgsql immutable set search_path='' as $$
declare prefix text:='⚠️ *Pedido #'||lpad(p_number::text,greatest(5,length(p_number::text)),'0')||'*'||E'\n\n'; begin
  return prefix||case p_kind
    when 'payer_request' then 'Escribe solo el nombre completo correcto del titular. Ejemplo: Jefferson López. No hagas otra transferencia.'
    when 'payer_mismatch' then 'El titular indicado no coincide con la transferencia. Escribe solo el nombre completo correcto. Ejemplo: Jefferson López. No hagas otra transferencia.'
    when 'payment_missing' then 'No hemos localizado tu transferencia. Envía el titular, el importe y la hora aproximada en un solo mensaje, separados por punto y coma. Ejemplo: Alex Smith; $18.00; 9:30 p. m. No vuelvas a transferir.'
    when 'underpayment' then 'Recibimos $'||to_char(p_received::numeric/100,'FM999999990.00')||' de los $'||to_char(p_total::numeric/100,'FM999999990.00')||' de tu pedido. Quedan $'||to_char((p_total-p_received)::numeric/100,'FM999999990.00')||' pendientes. Transfiere únicamente ese saldo al mismo destinatario y pulsa «Ya pagué el saldo» después de completar la transferencia. El pedido se confirmará después de verificar el pago completo.'
    when 'overpayment' then 'Recibimos $'||to_char(p_received::numeric/100,'FM999999990.00')||' para tu pedido de $'||to_char(p_total::numeric/100,'FM999999990.00')||'. El excedente es $'||to_char((p_received-p_total)::numeric/100,'FM999999990.00')||'. El equipo revisará cómo devolverlo. No vuelvas a transferir; este aviso no confirma un reembolso.'
    when 'possible_duplicate' then 'Detectamos un posible pago duplicado. El equipo comprobará las transferencias y cualquier devolución que corresponda. No vuelvas a transferir; este aviso no confirma un reembolso.'
    when 'late_payment' then 'Tu pago fue reportado después del vencimiento de la reserva. El equipo revisará el ingreso y la disponibilidad antes de confirmar el pedido. No vuelvas a transferir.'
    when 'review_overdue' then 'La verificación de tu pago está tardando más de lo previsto. El equipo debe comprobar el ingreso antes de confirmar el pedido. No vuelvas a transferir.'
    when 'vehicle_color' then 'Escribe solo el color correcto de tu vehículo. Ejemplo: Blanco.'
    when 'vehicle_model' then 'Escribe solo la marca y el modelo correctos de tu vehículo. Ejemplo: Toyota Corolla.'
    when 'vehicle_details' then 'Escribe solo la marca, el modelo y el color, en un mensaje. Ejemplo: Toyota Corolla blanco.'
    when 'other' then trim(p_custom)
    else null end;
end $$;

-- Refresh only pending requests; answered/resolved records stay historical.
update churru_private.order_issues i
set public_message=churru_private.issue_message(i.kind,o.order_number,o.total_cents)
from churru_private.orders o
where o.id=i.order_id and i.resolved_at is null and i.responded_at is null
  and i.kind in ('payer_request','payer_mismatch','vehicle_color','vehicle_model','vehicle_details');
notify pgrst,'reload schema';
