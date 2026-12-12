-- Keep payment receipts and domain events; suppress only the standalone notice.
insert into churru_private.message_templates(event_type,body,enabled)
values('payment_verified',$message$✅ *Verificamos el pago de tu pedido #{order_number}*
💰 Total del pedido: *{total}*
La aceptación por cocina y cualquier incidencia se revisan por separado.$message$,false)
on conflict(event_type) do update set enabled=false,updated_at=now();

-- Do not replay notices already queued before this preference changed.
-- Sent, uncertain and in-flight deliveries retain their original evidence.
update churru_private.notification_outbox ob
set status='skipped',last_error='Payment verification notice disabled',
    lease_token=null,lease_until=null
from churru_private.order_events e
where e.id=ob.event_id and e.event_type='payment_verified'
  and ob.status in ('pending','failed');
