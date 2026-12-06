-- Apply the Spanish source defaults to an existing test database without reset.
-- This is a data update, not runtime compatibility. Preserve customized message templates
-- by their audit trail, along with disabled flags, prices, bank details and stock.
-- Canonical catalog names are assigned directly by SKU/slug, not translated at runtime.
with defaults(event_type,body) as (values
  ('received',$message$🛍️ *Recibimos tu pedido #{order_number}*
💰 Total: *{total}*
Completa las instrucciones de pago del chat para continuar. Tu pedido todavía no está en la cola de cocina.$message$),
  ('confirmed',$message$✅ *Tu pedido #{order_number} está confirmado*
Cocina: *{kitchen_status}*
💰 Total: *{total}*
💳 {payment_summary}
🕒 Recogida estimada: *{ready_time}*
Te avisaremos cuando esté listo 🧡$message$),
  ('payment_declared',$message$🔎 *Estamos revisando el pago de tu pedido #{order_number}*
El equipo debe verificar el ingreso en el banco antes de aceptar el pedido.
*No vuelvas a transferir.*$message$),
  ('payment_verified',$message$✅ *Verificamos el pago de tu pedido #{order_number}*
💰 Total del pedido: *{total}*
La aceptación por cocina y cualquier incidencia se revisan por separado.$message$),
  ('payment_method_changed',$message$💳 *Actualizamos el método de pago de tu pedido #{order_number}*
Revisa las nuevas instrucciones del chat antes de pagar.
*No hagas otra transferencia si ya pagaste.*$message$),
  ('payer_corrected',$message$👤 *Actualizamos el titular del pago de tu pedido #{order_number}*
El equipo revisará la información.
*No vuelvas a transferir.*$message$),
  ('preparing',$message$🍳 *Estamos preparando tu pedido #{order_number}*
🕒 Recogida estimada: *{ready_time}*
Desde el inicio de preparación, las cancelaciones solicitadas por el cliente no tienen reembolso estándar.$message$),
  ('packing',$message$📦 *Estamos empacando tu pedido #{order_number}*
Te avisaremos cuando esté listo para recoger 🧡$message$),
  ('ready',$message$🛍️ *¡Tu pedido #{order_number} está listo para recoger!*
📍 {pickup_instructions}
Cuando estés en el lugar de recogida, pulsa «Ya llegué» e indica el color y modelo de tu vehículo.$message$),
  ('customer_arrived',$message$🚗 *Registramos tu llegada para el pedido #{order_number}*
Espera en tu vehículo mientras el equipo realiza la entrega 🧡$message$),
  ('delivered',$message$🧡 *Entregamos tu pedido #{order_number}*
¡Gracias por elegir Churru! Esperamos que lo disfrutes.$message$),
  ('eta_updated',$message$🕒 *Actualizamos la hora de tu pedido #{order_number}*
Nueva recogida estimada: *{ready_time}*
Gracias por tu paciencia 🧡$message$),
  ('issue_reported',$message$⚠️ *Tu pedido #{order_number} necesita revisión*
El equipo revisará la incidencia.
*No vuelvas a transferir mientras se revisa un pago.*$message$),
  ('issue_resolved',$message$✅ *Resolvimos la incidencia del pedido #{order_number}*
Puedes consultar el estado actualizado de tu pedido.$message$),
  ('cancelled',$message$📋 *Tu pedido #{order_number} fue cancelado*
Cualquier reembolso se revisa por separado según la política de cancelación.
Cancelar no significa que ya se haya enviado un reembolso.$message$),
  ('expired',$message$⏳ *La reserva del pedido #{order_number} venció*
*No transfieras ahora.*
Si ya pagaste, escribe PEDIDOS y registra el pago para que el equipo revise el ingreso y la disponibilidad.$message$),
  ('no_show',$message$📋 *Tu pedido #{order_number} figura como no retirado*
Contacta al equipo desde Información para revisar la situación y cualquier reembolso que corresponda.$message$),
  ('refund_recorded',$message$💰 *Registramos un reembolso realizado para el pedido #{order_number}*
El equipo puede confirmar el importe y la referencia.$message$)
), changed as (
  update churru_private.message_templates t set body=d.body,updated_at=now() from defaults d
  where t.event_type=d.event_type and t.body<>d.body and not exists (
    select 1 from churru_private.audit_log a where a.operation='set_template'
      and a.entity_id=t.event_type and a.actor_id is not null)
  returning t.event_type
)
insert into churru_private.audit_log(actor_role,operation,entity_id,details)
select 'migration','set_template',event_type,'{"migration":"20261204090000","language":"es"}'::jsonb from changed;

with names(sku,name) as (values
  ('CH-CHEESE','Churro de queso'),
  ('CH-HAM-CHEESE','Churro de jamón con queso'),
  ('CH-GUAVA-CHEESE','Churro de bocadillo con queso'),
  ('DR-COKE','Coca-Cola'),
  ('DR-SPRITE','Sprite'),
  ('DR-FANTA','Fanta naranja'),
  ('DR-MALTIN','Maltín Polar'),
  ('PK-THERMAL','Funda térmica de aluminio'),
  ('PK-KRAFT','Bolsa de papel kraft con asas'),
  ('PK-CUP','Vaso para salsa de 2 oz con tapa'),
  ('PK-NAPKIN','Servilleta de papel marrón'),
  ('SA-GUASACACA','Guasacaca'),
  ('SA-ROSADA','Salsa rosada'),
  ('SA-CORN','Salsa de maíz')
)
update churru_private.products p set name=n.name,updated_at=now() from names n
where p.sku=n.sku and p.name<>n.name;
with names(slug,name) as (values
  ('churros','Churros'),
  ('drinks','Bebidas'),
  ('sauces','Salsas'),
  ('packaging','Empaques')
)
update churru_private.categories c set name=n.name from names n where c.slug=n.slug and c.name<>n.name;
update churru_private.combos c set name='Combo Churru',description='Dos churros, dos salsas y una bebida.',updated_at=now()
where slug='churru-combo' and (name<>'Combo Churru' or description<>'Dos churros, dos salsas y una bebida.');
update churru_private.combo_groups g set name=case c.slug||':'||cat.slug when 'churru-combo:drinks' then 'Bebida' when 'churru-combo:sauces' then 'Salsas' else g.name end
from churru_private.combos c, (values ('drinks'),('sauces')) cat(slug)
where c.id=g.combo_id and c.slug='churru-combo' and exists (
  select 1 from churru_private.combo_options co join churru_private.products p on p.id=co.product_id join churru_private.categories category on category.id=p.category_id
  where co.group_id=g.id and category.slug=cat.slug);
update churru_private.business_settings set public_content=jsonb_set(public_content,'{headline}',to_jsonb('Dos churros rellenos. Dos salsas. Tu bebida.'::text)),updated_at=now() where public_content->>'headline'='Two stuffed churros. Two sauces. Your drink.';
update churru_private.business_settings set public_content=jsonb_set(public_content,'{description}',to_jsonb('Arma tu Combo Churru con churros de queso, jamón con queso o bocadillo con queso. Elige guasacaca, salsa rosada o salsa de maíz y una bebida regular por $15, o Maltín Polar por $18. Los precios incluyen el impuesto configurado. Recogida en Daly City.'::text)),updated_at=now() where public_content->>'description'='Build your Churru Combo with cheese, ham and cheese, or guava and cheese churros. Choose Guasacaca, pink sauce or corn sauce and a regular drink for $15, or Maltín Polar for $18. Prices include the configured tax. Pickup in Daly City.';
update churru_private.business_settings set public_content=jsonb_set(public_content,'{contact}',to_jsonb('Recogida: 836 King Dr, Daly City, CA 94015.'::text)),updated_at=now() where public_content->>'contact'='Pickup: 836 King Dr, Daly City, CA 94015.';
update churru_private.business_settings set public_content=jsonb_set(public_content,'{allergen_notice}',to_jsonb('Informa al equipo sobre cualquier alergia alimentaria antes de pedir. Es necesario confirmar los ingredientes y alérgenos antes de indicar si un producto es adecuado para ti.'::text)),updated_at=now() where public_content->>'allergen_notice'='Tell staff about any food allergies before ordering. Ingredient and allergen information must be confirmed before we can advise whether an item is suitable for you.';
update churru_private.business_settings set public_content=jsonb_set(public_content,'{cancellation_policy}',to_jsonb('Cancelación solicitada por el cliente: se puede reembolsar el 50% del pago destinado al pedido antes de comenzar la preparación; no hay reembolso estándar una vez iniciada. Si Churru cancela por un problema del negocio, corresponde el reembolso completo. Los pagos de más siguen siendo reembolsables. Las excepciones requieren revisión del propietario. Cancelar no emite un reembolso automáticamente; los reembolsos se gestionan manualmente.'::text)),updated_at=now() where public_content->>'cancellation_policy'='Customer-requested cancellation: 50% of the payment toward the order is refundable before preparation begins; no standard refund once preparation has begun. If Churru cancels because of a business problem, the payment is fully refundable. Overpayments remain refundable. Exceptions require owner review. Cancellation does not automatically issue a refund; refunds are handled manually.';
update churru_private.products p set description='Funda de aluminio de 6.3 × 10.2 pulgadas. Paquete cotizado: 200 por USD 21.14. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.',updated_at=now() where sku='PK-THERMAL' and description<>'Funda de aluminio de 6.3 × 10.2 pulgadas. Paquete cotizado: 200 por USD 21.14. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.';
update churru_private.products p set description='Bolsa de papel marrón de 8 × 4.76 × 10 pulgadas. Paquete cotizado: 100 por USD 22.09. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.',updated_at=now() where sku='PK-KRAFT' and description<>'Bolsa de papel marrón de 8 × 4.76 × 10 pulgadas. Paquete cotizado: 100 por USD 22.09. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.';
update churru_private.products p set description='Vaso SIUQ de 2 oz con tapa. Paquete cotizado: 500 juegos por USD 19.93. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.',updated_at=now() where sku='PK-CUP' and description<>'Vaso SIUQ de 2 oz con tapa. Paquete cotizado: 500 juegos por USD 19.93. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.';
update churru_private.products p set description='Servilleta desechable de papel marrón. Paquete cotizado: 1000 por USD 21.99. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.',updated_at=now() where sku='PK-NAPKIN' and description<>'Servilleta desechable de papel marrón. Paquete cotizado: 1000 por USD 21.99. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.';
update churru_private.payment_methods p set instructions='Envía el total exacto del pedido e incluye su número. No vuelvas a transferir mientras revisamos el pago.',updated_at=now() where code='zelle' and instructions='Send the exact order total and include the order number. Do not transfer again while payment is under review.';
update churru_private.payment_methods p set instructions='Paga en efectivo al recoger.',updated_at=now() where code='cash' and instructions='Pay at pickup.';
update churru_private.orders set payment_instructions=jsonb_set(payment_instructions,'{instructions}',to_jsonb('Envía el total exacto del pedido e incluye su número. No vuelvas a transferir mientras revisamos el pago.'::text)) where payment_instructions->>'instructions'='Send the exact order total and include the order number. Do not transfer again while payment is under review.';
update churru_private.orders set payment_instructions=jsonb_set(payment_instructions,'{instructions}',to_jsonb('Paga en efectivo al recoger.'::text)) where payment_instructions->>'instructions'='Pay at pickup.';
update churru_private.orders set payment_instructions=jsonb_set(payment_instructions,'{declaration_warning}',to_jsonb('Pulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.'::text)) where payment_instructions->>'declaration_warning'='Press “I have paid” only after completing the transfer in your banking app.';
