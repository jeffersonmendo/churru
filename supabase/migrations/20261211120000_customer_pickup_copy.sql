-- Update only pickup and delivery copy; preserve each template's enabled flag.
insert into churru_private.message_templates(event_type,body) values
  ('customer_arrived',$message$¡Gracias por avisarnos que llegaste! 🧡

Espera dentro de tu carro. No hace falta que te bajes.

Si no encontraste estacionamiento y estás esperando afuera, asegúrate de estar en un lugar permitido, sin bloquear el paso, y enciende las luces intermitentes.

Pronto saldremos a llevarte tu pedido.$message$),
  ('delivered',$message$¡Que disfrutes tus churros! 🧡
Gracias por elegir Churru. Nos encantó prepararlos para ti.

Pedido #{order_number}$message$)
on conflict(event_type) do update set body=excluded.body,updated_at=now();
