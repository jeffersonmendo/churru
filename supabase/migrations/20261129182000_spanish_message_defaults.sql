-- Spanish transactional defaults for fresh installs and existing databases.
-- Keep applied bootstrap history intact. Only replace exact original English
-- bodies; preserve custom text, disabled flags and intentionally missing templates.
-- A conditional UPDATE locks/rechecks each row, so concurrent owner edits survive.
with defaults(event_type,english_body,spanish_body) as (
  values
    ('received','We received order {order_number}. Total: {total}. Follow its progress: {tracking_url}','Recibimos tu pedido {order_number}. Total: {total}. Sigue su estado aquí: {tracking_url}'),
    ('confirmed','Order {order_number} is confirmed. We will update you when preparation begins. {tracking_url}','Tu pedido {order_number} está confirmado. Te avisaremos cuando comencemos a prepararlo. {tracking_url}'),
    ('payment_declared','Your payment for order {order_number} is under review. Do not transfer again while we verify it. {tracking_url}','El pago de tu pedido {order_number} está en revisión. No vuelvas a transferir mientras lo verificamos. {tracking_url}'),
    ('payment_verified','Payment for order {order_number} has been verified. Order total: {total}. {tracking_url}','Verificamos el pago de tu pedido {order_number}. Total del pedido: {total}. {tracking_url}'),
    ('payment_method_changed','The payment method for order {order_number} has changed. Check the updated instructions before paying. {tracking_url}','El método de pago de tu pedido {order_number} cambió. Revisa las instrucciones actualizadas antes de pagar. {tracking_url}'),
    ('payer_corrected','The payer information for order {order_number} has been updated for verification. Do not transfer again. {tracking_url}','Actualizamos los datos de la persona que pagó tu pedido {order_number} para su verificación. No vuelvas a transferir. {tracking_url}'),
    ('preparing','We have started preparing order {order_number}. Customer-requested cancellations are no longer eligible for a standard refund. {tracking_url}','Comenzamos a preparar tu pedido {order_number}. A partir de este momento, las cancelaciones solicitadas por el cliente no tienen reembolso estándar. {tracking_url}'),
    ('packing','Order {order_number} is being packed for pickup. {tracking_url}','Estamos empacando tu pedido {order_number} para que lo retires. {tracking_url}'),
    ('ready','Order {order_number} is ready. Follow your pickup instructions and let us know when you arrive. {tracking_url}','Tu pedido {order_number} está listo. Sigue las instrucciones para retirarlo y avísanos cuando llegues. {tracking_url}'),
    ('customer_arrived','We have noted your arrival for order {order_number}. Please wait for the pickup handoff. {tracking_url}','Registramos tu llegada para retirar el pedido {order_number}. Por favor, espera la entrega. {tracking_url}'),
    ('delivered','Order {order_number} has been delivered. Thank you for choosing Churru! {tracking_url}','Entregamos tu pedido {order_number}. ¡Gracias por elegir Churru! {tracking_url}'),
    ('eta_updated','The ready-time estimate for order {order_number} has changed. Check the latest update: {tracking_url}','Cambió la hora estimada en que estará listo tu pedido {order_number}. Consulta la última actualización: {tracking_url}'),
    ('issue_reported','Order {order_number} needs attention. A staff member will review it; check the latest update: {tracking_url}','Tu pedido {order_number} necesita atención. Un miembro del equipo lo revisará. Consulta la última actualización: {tracking_url}'),
    ('issue_resolved','The reported issue with order {order_number} has been resolved. Check the latest update: {tracking_url}','Resolvimos el problema reportado con tu pedido {order_number}. Consulta la última actualización: {tracking_url}'),
    ('cancelled','Order {order_number} has been cancelled. Any refund is reviewed separately under the cancellation policy; cancellation does not mean a refund was sent. {tracking_url}','Tu pedido {order_number} fue cancelado. Cualquier reembolso se revisa por separado según la política de cancelación; cancelar no significa que ya se haya enviado un reembolso. {tracking_url}'),
    ('expired','The unpaid reservation for order {order_number} expired. Do not send a late payment without checking with staff. {tracking_url}','La reserva de tu pedido {order_number} venció por falta de pago. No envíes un pago fuera de plazo sin consultar antes con el equipo. {tracking_url}'),
    ('no_show','Order {order_number} was marked as not collected. Contact staff to review the situation and any applicable refund. {tracking_url}','Tu pedido {order_number} fue marcado como no retirado. Contacta al equipo para revisar la situación y cualquier reembolso que corresponda. {tracking_url}'),
    ('refund_recorded','A completed refund has been recorded for order {order_number}. Staff can confirm the amount and payment reference. {tracking_url}','Registramos un reembolso realizado para tu pedido {order_number}. El equipo puede confirmar el monto y la referencia del pago. {tracking_url}')
), updated as (
  update churru_private.message_templates t
    set body=d.spanish_body,updated_at=now()
    from defaults d
    where t.event_type=d.event_type and t.body=d.english_body
    returning t.event_type
)
insert into churru_private.audit_log(actor_role,operation,entity_id,details)
  select 'migration','set_template',event_type,
    jsonb_build_object('migration','20261129182000','language','es')
  from updated;
