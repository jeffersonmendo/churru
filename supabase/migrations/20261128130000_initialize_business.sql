-- One-time production data, tracked by Supabase migration history (not seed.sql).
-- Uses the same private domain commands as authenticated UI RPCs. No Auth user,
-- staff grant, invented JWT, public bootstrap endpoint or authorization bypass.
-- All statements live in one DO block: failure rolls back the entire bootstrap.
-- Reapplying this file is also a no-op once any operational configuration exists.
-- Prices/20% inclusive tax/payment/pickup details are operator-supplied; the tax
-- rate still requires statutory verification before launch. Quoted packs are NOT stock.
do $initialize$
declare
  migration_id constant text := '20261128130000';
  settings jsonb := $json${
  "business": {
    "name": "Churru",
    "operating_mode": "closed",
    "launch_ready": false,
    "tax_rate_bps": 2000,
    "tax_inclusive": true,
    "pickup_instructions": "836 King Dr, Daly City, CA 94015.",
    "public_content": {
      "headline": "Dos churros rellenos. Dos salsas. Tu bebida.",
      "description": "Arma tu Combo Churru con churros de queso, jamón con queso o bocadillo con queso. Elige guasacaca, salsa rosada o salsa de maíz y una bebida regular por $15, o Maltín Polar por $18. Los precios incluyen el impuesto configurado. Recogida en Daly City.",
      "logo_url": null,
      "contact": "Recogida: 836 King Dr, Daly City, CA 94015.",
      "instagram_url": null,
      "allergen_notice": "Informa al equipo sobre cualquier alergia alimentaria antes de pedir. Es necesario confirmar los ingredientes y alérgenos antes de indicar si un producto es adecuado para ti.",
      "cancellation_policy": "Cancelación solicitada por el cliente: se puede reembolsar el 50% del pago destinado al pedido antes de comenzar la preparación; no hay reembolso estándar una vez iniciada. Si Churru cancela por un problema del negocio, corresponde el reembolso completo. Los pagos de más siguen siendo reembolsables. Las excepciones requieren revisión del propietario. Cancelar no emite un reembolso automáticamente; los reembolsos se gestionan manualmente."
    }
  },
  "payments": [
    {
      "code": "zelle",
      "enabled": true,
      "recipient": "Jefferson Lopez",
      "identifier": "+14157145953",
      "instructions": "Envía el total exacto del pedido e incluye su número. No vuelvas a transferir mientras revisamos el pago."
    },
    {
      "code": "cash",
      "enabled": true,
      "recipient": null,
      "identifier": null,
      "instructions": "Paga en efectivo al recoger."
    }
  ],
  "consumables": [
    {
      "sku": "PK-THERMAL",
      "quantity": 1
    },
    {
      "sku": "PK-KRAFT",
      "quantity": 1
    },
    {
      "sku": "PK-CUP",
      "quantity": 2
    }
  ],
  "messages": [
    {
      "event": "received",
      "body": "🛍️ *Recibimos tu pedido #{order_number}*\n💰 Total: *{total}*\nCompleta las instrucciones de pago del chat para continuar. Tu pedido todavía no está en la cola de cocina."
    },
    {
      "event": "confirmed",
      "body": "✅ *Tu pedido #{order_number} está confirmado*\nCocina: *{kitchen_status}*\n💰 Total: *{total}*\n💳 {payment_summary}\n🕒 Recogida estimada: *{ready_time}*\nTe avisaremos cuando esté listo 🧡"
    },
    {
      "event": "payment_declared",
      "body": "🔎 *Estamos revisando el pago de tu pedido #{order_number}*\nEl equipo debe verificar el ingreso en el banco antes de aceptar el pedido.\n*No vuelvas a transferir.*"
    },
    {
      "event": "payment_verified",
      "body": "✅ *Verificamos el pago de tu pedido #{order_number}*\n💰 Total del pedido: *{total}*\nLa aceptación por cocina y cualquier incidencia se revisan por separado."
    },
    {
      "event": "payment_method_changed",
      "body": "💳 *Actualizamos el método de pago de tu pedido #{order_number}*\nRevisa las nuevas instrucciones del chat antes de pagar.\n*No hagas otra transferencia si ya pagaste.*"
    },
    {
      "event": "payer_corrected",
      "body": "👤 *Actualizamos el titular del pago de tu pedido #{order_number}*\nEl equipo revisará la información.\n*No vuelvas a transferir.*"
    },
    {
      "event": "preparing",
      "body": "🍳 *Estamos preparando tu pedido #{order_number}*\n🕒 Recogida estimada: *{ready_time}*\nDesde el inicio de preparación, las cancelaciones solicitadas por el cliente no tienen reembolso estándar."
    },
    {
      "event": "packing",
      "body": "📦 *Estamos empacando tu pedido #{order_number}*\nTe avisaremos cuando esté listo para recoger 🧡"
    },
    {
      "event": "ready",
      "body": "🛍️ *¡Tu pedido #{order_number} está listo para recoger!*\n📍 {pickup_instructions}\nCuando estés en el lugar de recogida, pulsa «Ya llegué» e indica el color y modelo de tu vehículo."
    },
    {
      "event": "customer_arrived",
      "body": "🚗 *Registramos tu llegada para el pedido #{order_number}*\nEspera en tu vehículo mientras el equipo realiza la entrega 🧡"
    },
    {
      "event": "delivered",
      "body": "🧡 *Entregamos tu pedido #{order_number}*\n¡Gracias por elegir Churru! Esperamos que lo disfrutes."
    },
    {
      "event": "eta_updated",
      "body": "🕒 *Actualizamos la hora de tu pedido #{order_number}*\nNueva recogida estimada: *{ready_time}*\nGracias por tu paciencia 🧡"
    },
    {
      "event": "issue_reported",
      "body": "⚠️ *Tu pedido #{order_number} necesita revisión*\nEl equipo revisará la incidencia.\n*No vuelvas a transferir mientras se revisa un pago.*"
    },
    {
      "event": "issue_resolved",
      "body": "✅ *Resolvimos la incidencia del pedido #{order_number}*\nPuedes consultar el estado actualizado de tu pedido."
    },
    {
      "event": "cancelled",
      "body": "📋 *Tu pedido #{order_number} fue cancelado*\nCualquier reembolso se revisa por separado según la política de cancelación.\nCancelar no significa que ya se haya enviado un reembolso."
    },
    {
      "event": "expired",
      "body": "⏳ *La reserva del pedido #{order_number} venció*\n*No transfieras ahora.*\nSi ya pagaste, escribe PEDIDOS y registra el pago para que el equipo revise el ingreso y la disponibilidad."
    },
    {
      "event": "no_show",
      "body": "📋 *Tu pedido #{order_number} figura como no retirado*\nContacta al equipo desde Información para revisar la situación y cualquier reembolso que corresponda."
    },
    {
      "event": "refund_recorded",
      "body": "💰 *Registramos un reembolso realizado para el pedido #{order_number}*\nEl equipo puede confirmar el importe y la referencia."
    }
  ]
}$json$;
  category_ids jsonb := '{}';
  product_ids jsonb := '{}';
  groups jsonb := '[]';
  consumables jsonb := '[]';
  item jsonb;
  result jsonb;
  options jsonb;
  combo_id uuid;
begin
  -- Share the catalog lock with UI mutations. Check freshness AFTER taking it.
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  if exists(select 1 from churru_private.categories)
    or exists(select 1 from churru_private.products)
    or exists(select 1 from churru_private.combos)
    or exists(select 1 from churru_private.orders)
    or exists(select 1 from churru_private.inventory_movements)
    or exists(select 1 from churru_private.audit_log)
    or exists(select 1 from churru_private.message_templates)
    or exists(select 1 from churru_private.business_hours)
    or exists(select 1 from churru_private.schedule_exceptions)
    or exists(select 1 from churru_private.payment_methods where enabled or recipient is not null or identifier is not null or instructions<>'')
    or exists(select 1 from churru_private.business_settings where
      name<>'Churru' or operating_mode<>'closed' or launch_ready or tax_rate_bps is not null
      or tax_inclusive or pickup_instructions<>'' or public_content<>'{}'::jsonb
      or reservation_minutes<>10 or review_minutes<>30 or tracking_hours<>24
      or tracking_starts_at<>'created_at' or queue_policy<>'accepted_at'
      or basket_count<>2 or basket_capacity<>4 or cook_seconds<>300
      or recovery_seconds<>60 or pack_seconds<>60 or max_wait_minutes<>60)
  then
    raise notice 'Existing business data preserved. Initial configuration not reapplied; manage changes in /admin/settings and /admin/products.';
    return;
  end if;

  perform churru_private.configure_business(settings->'business');
  insert into churru_private.audit_log(actor_role,operation,entity_id,details)
    values('migration','configure_business','singleton',jsonb_build_object('migration',migration_id));
  for item in select value from jsonb_array_elements(settings->'payments') loop
    perform churru_private.configure_payment(item->>'code',(item->>'enabled')::boolean,
      item->>'recipient',item->>'identifier',item->>'instructions');
    insert into churru_private.audit_log(actor_role,operation,entity_id,details)
      values('migration','configure_payment',item->>'code',jsonb_build_object('migration',migration_id));
  end loop;

  for item in select value from jsonb_array_elements(settings->'messages') loop
    perform churru_private.set_message_template(item->>'event',item->>'body',true);
    insert into churru_private.audit_log(actor_role,operation,entity_id,details)
      values('migration','set_template',item->>'event',jsonb_build_object('migration',migration_id));
  end loop;

  for item in select value from jsonb_array_elements($catalog$[
  {
    "slug": "churros",
    "name": "Churros",
    "sort_order": 1
  },
  {
    "slug": "drinks",
    "name": "Bebidas",
    "sort_order": 2
  },
  {
    "slug": "sauces",
    "name": "Salsas",
    "sort_order": 3
  },
  {
    "slug": "packaging",
    "name": "Empaques",
    "sort_order": 4
  }
]$catalog$::jsonb) loop
    result:=churru_private.save_category(null,item->>'slug',item->>'name',(item->>'sort_order')::integer);
    category_ids:=category_ids||jsonb_build_object(item->>'slug',result->>'id');
    insert into churru_private.audit_log(actor_role,operation,entity_id,details)
      values('migration','save_category',result->>'id',jsonb_build_object('migration',migration_id));
  end loop;

  for item in select value from jsonb_array_elements($catalog$[
  {
    "category": "churros",
    "sku": "CH-CHEESE",
    "name": "Churro de queso",
    "sort_order": 1
  },
  {
    "category": "churros",
    "sku": "CH-HAM-CHEESE",
    "name": "Churro de jamón con queso",
    "sort_order": 2
  },
  {
    "category": "churros",
    "sku": "CH-GUAVA-CHEESE",
    "name": "Churro de bocadillo con queso",
    "sort_order": 3
  },
  {
    "category": "drinks",
    "sku": "DR-COKE",
    "name": "Coca-Cola",
    "sort_order": 4
  },
  {
    "category": "drinks",
    "sku": "DR-SPRITE",
    "name": "Sprite",
    "sort_order": 5
  },
  {
    "category": "drinks",
    "sku": "DR-FANTA",
    "name": "Fanta naranja",
    "sort_order": 6
  },
  {
    "category": "drinks",
    "sku": "DR-MALTIN",
    "name": "Maltín Polar",
    "supplement_cents": 300,
    "sort_order": 7
  },
  {
    "category": "packaging",
    "sku": "PK-THERMAL",
    "name": "Funda térmica de aluminio",
    "description": "Funda de aluminio de 6.3 × 10.2 pulgadas. Paquete cotizado: 200 por USD 21.14. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.",
    "unit_cost_cents": 11,
    "sort_order": 8
  },
  {
    "category": "packaging",
    "sku": "PK-KRAFT",
    "name": "Bolsa de papel kraft con asas",
    "description": "Bolsa de papel marrón de 8 × 4.76 × 10 pulgadas. Paquete cotizado: 100 por USD 22.09. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.",
    "unit_cost_cents": 22,
    "sort_order": 9
  },
  {
    "category": "packaging",
    "sku": "PK-CUP",
    "name": "Vaso para salsa de 2 oz con tapa",
    "description": "Vaso SIUQ de 2 oz con tapa. Paquete cotizado: 500 juegos por USD 19.93. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.",
    "unit_cost_cents": 4,
    "sort_order": 10
  },
  {
    "category": "packaging",
    "sku": "PK-NAPKIN",
    "name": "Servilleta de papel marrón",
    "description": "Servilleta desechable de papel marrón. Paquete cotizado: 1000 por USD 21.99. Costo unitario estimado redondeado a centavos; cargos y descuentos de compra por confirmar.",
    "unit_cost_cents": 2,
    "sort_order": 11
  },
  {
    "category": "sauces",
    "sku": "SA-GUASACACA",
    "name": "Guasacaca",
    "sort_order": 12
  },
  {
    "category": "sauces",
    "sku": "SA-ROSADA",
    "name": "Salsa rosada",
    "sort_order": 13
  },
  {
    "category": "sauces",
    "sku": "SA-CORN",
    "name": "Salsa de maíz",
    "sort_order": 14
  }
]$catalog$::jsonb) loop
    result:=churru_private.save_product(null,(item-'category')||jsonb_build_object(
      'category_id',category_ids->>(item->>'category'),'active',false));
    product_ids:=product_ids||jsonb_build_object(item->>'sku',result->>'id');
    insert into churru_private.audit_log(actor_role,operation,entity_id,details)
      values('migration','save_product',result->>'id',jsonb_build_object('migration',migration_id));
  end loop;

  for item in select value from jsonb_array_elements('[
    {"name":"Churros","category":"churros","quantity":2,"sort_order":1},
    {"name":"Bebida","category":"drinks","quantity":1,"sort_order":2},
    {"name":"Salsas","category":"sauces","quantity":2,"sort_order":3}
  ]'::jsonb) loop
    select jsonb_agg(jsonb_build_object('product_id',p.id) order by p.sort_order,p.sku)
      into options from churru_private.products p
      where p.category_id=(category_ids->>(item->>'category'))::uuid;
    groups:=groups||jsonb_build_array((item-'category')||jsonb_build_object(
      'allow_repeats',true,'selection_mode','customer','options',options));
  end loop;
  for item in select value from jsonb_array_elements(settings->'consumables') loop
    consumables:=consumables||jsonb_build_array(jsonb_build_object(
      'product_id',product_ids->>(item->>'sku'),'quantity',item->'quantity'));
  end loop;
  result:=churru_private.save_combo(null,
    '{"slug":"churru-combo","name":"Combo Churru","description":"Dos churros, dos salsas y una bebida.","base_price_cents":1500,"active":false}',
    groups,consumables);
  combo_id:=(result->>'id')::uuid;
  insert into churru_private.audit_log(actor_role,operation,entity_id,details)
    values('migration','save_combo',combo_id::text,jsonb_build_object('migration',migration_id));
  insert into churru_private.audit_log(actor_role,operation,entity_id,details)
    values('migration','initialize_business','churru',jsonb_build_object(
      'migration',migration_id,'products',14,'combos',1,'transactional_messages',18,
      'pending',jsonb_build_array('opening_stock','food_costs','ingredients_allergens',
        'napkins_per_combo','operating_days_and_hours','tax_rate_verification')));
  raise notice 'Churru initial configuration created. Business closed, catalog inactive, stock zero; no administrator or purchase was created.';
end
$initialize$;
