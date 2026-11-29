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
      "headline": "Two stuffed churros. Two sauces. Your drink.",
      "description": "Build your Churru Combo with cheese, ham and cheese, or guava and cheese churros. Choose Guasacaca, pink sauce or corn sauce and a regular drink for $15, or Maltín Polar for $18. Prices include the configured tax. Pickup in Daly City.",
      "logo_url": null,
      "contact": "Pickup: 836 King Dr, Daly City, CA 94015.",
      "instagram_url": null,
      "allergen_notice": "Tell staff about any food allergies before ordering. Ingredient and allergen information must be confirmed before we can advise whether an item is suitable for you.",
      "cancellation_policy": "Customer-requested cancellation: 50% of the payment toward the order is refundable before preparation begins; no standard refund once preparation has begun. If Churru cancels because of a business problem, the payment is fully refundable. Overpayments remain refundable. Exceptions require owner review. Cancellation does not automatically issue a refund; refunds are handled manually."
    }
  },
  "payments": [
    {
      "code": "zelle",
      "enabled": true,
      "recipient": "Jefferson Lopez",
      "identifier": "+14157145953",
      "instructions": "Send the exact order total and include the order number. Do not transfer again while payment is under review."
    },
    {
      "code": "cash",
      "enabled": true,
      "recipient": null,
      "identifier": null,
      "instructions": "Pay at pickup."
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
      "body": "We received order {order_number}. Total: {total}. Follow its progress: {tracking_url}"
    },
    {
      "event": "confirmed",
      "body": "Order {order_number} is confirmed. We will update you when preparation begins. {tracking_url}"
    },
    {
      "event": "payment_declared",
      "body": "Your payment for order {order_number} is under review. Do not transfer again while we verify it. {tracking_url}"
    },
    {
      "event": "payment_verified",
      "body": "Payment for order {order_number} has been verified. Order total: {total}. {tracking_url}"
    },
    {
      "event": "payment_method_changed",
      "body": "The payment method for order {order_number} has changed. Check the updated instructions before paying. {tracking_url}"
    },
    {
      "event": "payer_corrected",
      "body": "The payer information for order {order_number} has been updated for verification. Do not transfer again. {tracking_url}"
    },
    {
      "event": "preparing",
      "body": "We have started preparing order {order_number}. Customer-requested cancellations are no longer eligible for a standard refund. {tracking_url}"
    },
    {
      "event": "packing",
      "body": "Order {order_number} is being packed for pickup. {tracking_url}"
    },
    {
      "event": "ready",
      "body": "Order {order_number} is ready. Follow your pickup instructions and let us know when you arrive. {tracking_url}"
    },
    {
      "event": "customer_arrived",
      "body": "We have noted your arrival for order {order_number}. Please wait for the pickup handoff. {tracking_url}"
    },
    {
      "event": "delivered",
      "body": "Order {order_number} has been delivered. Thank you for choosing Churru! {tracking_url}"
    },
    {
      "event": "eta_updated",
      "body": "The ready-time estimate for order {order_number} has changed. Check the latest update: {tracking_url}"
    },
    {
      "event": "issue_reported",
      "body": "Order {order_number} needs attention. A staff member will review it; check the latest update: {tracking_url}"
    },
    {
      "event": "issue_resolved",
      "body": "The reported issue with order {order_number} has been resolved. Check the latest update: {tracking_url}"
    },
    {
      "event": "cancelled",
      "body": "Order {order_number} has been cancelled. Any refund is reviewed separately under the cancellation policy; cancellation does not mean a refund was sent. {tracking_url}"
    },
    {
      "event": "expired",
      "body": "The unpaid reservation for order {order_number} expired. Do not send a late payment without checking with staff. {tracking_url}"
    },
    {
      "event": "no_show",
      "body": "Order {order_number} was marked as not collected. Contact staff to review the situation and any applicable refund. {tracking_url}"
    },
    {
      "event": "refund_recorded",
      "body": "A completed refund has been recorded for order {order_number}. Staff can confirm the amount and payment reference. {tracking_url}"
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
    "name": "Drinks",
    "sort_order": 2
  },
  {
    "slug": "sauces",
    "name": "Sauces",
    "sort_order": 3
  },
  {
    "slug": "packaging",
    "name": "Packaging",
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
    "name": "Cheese churro",
    "sort_order": 1
  },
  {
    "category": "churros",
    "sku": "CH-HAM-CHEESE",
    "name": "Ham and cheese churro",
    "sort_order": 2
  },
  {
    "category": "churros",
    "sku": "CH-GUAVA-CHEESE",
    "name": "Guava and cheese churro",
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
    "name": "Fanta Orange",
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
    "name": "Insulated foil sleeve",
    "description": "6.3 x 10.2 inch foil sleeve. Quoted pack: 200 for USD 21.14. Estimated unit cost rounded to cents; checkout charges and discounts are unconfirmed.",
    "unit_cost_cents": 11,
    "sort_order": 8
  },
  {
    "category": "packaging",
    "sku": "PK-KRAFT",
    "name": "Kraft bag with handles",
    "description": "Brown paper bag, 8 x 4.76 x 10 inches. Quoted pack: 100 for USD 22.09. Estimated unit cost rounded to cents; checkout charges and discounts are unconfirmed.",
    "unit_cost_cents": 22,
    "sort_order": 9
  },
  {
    "category": "packaging",
    "sku": "PK-CUP",
    "name": "2 oz sauce cup with lid",
    "description": "SIUQ 2 oz portion cup and lid set. Quoted pack: 500 sets for USD 19.93. Estimated unit cost rounded to cents; checkout charges and discounts are unconfirmed.",
    "unit_cost_cents": 4,
    "sort_order": 10
  },
  {
    "category": "packaging",
    "sku": "PK-NAPKIN",
    "name": "Brown paper napkin",
    "description": "Brown disposable paper napkin. Quoted pack: 1000 for USD 21.99. Estimated unit cost rounded to cents; checkout charges and discounts are unconfirmed.",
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
    "name": "Pink sauce",
    "sort_order": 13
  },
  {
    "category": "sauces",
    "sku": "SA-CORN",
    "name": "Corn sauce",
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
    {"name":"Drink","category":"drinks","quantity":1,"sort_order":2},
    {"name":"Sauces","category":"sauces","quantity":2,"sort_order":3}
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
    '{"slug":"churru-combo","name":"Churru Combo","description":"Two churros, two sauces and one drink.","base_price_cents":1500,"active":false}',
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
