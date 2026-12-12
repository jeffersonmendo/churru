-- Keep combo identity and component links in operational views; never expose prices to kitchen.
-- Expose actual stage start times without changing workflow or staff visibility.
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
      'preparation_started_at',o.preparation_started_at,'packing_at',o.packing_at,
      'arrived_at',o.arrived_at,'vehicle_description',o.vehicle_description,
      'reservation_expires_at',o.reservation_expires_at,'review_due_at',o.review_due_at,
      'customer',jsonb_build_object('name',c.name,'whatsapp_phone',c.whatsapp_phone,'last_reported_payer',c.last_reported_payer,'last_verified_payer',c.last_verified_payer),
      'items',coalesce((select jsonb_agg(jsonb_build_object(
        'id',i.id,'combo_id',i.combo_id,'combo_name',i.combo_name,'quantity',i.quantity,
        'selections',coalesce((select jsonb_agg(jsonb_build_object(
          'product_id',s->'product_id','name',s->'name','quantity',s->'quantity'
        )) from jsonb_array_elements(i.selections) s),'[]'::jsonb)
      ) order by i.id) from churru_private.order_items i where i.order_id=o.id),'[]'::jsonb),
      'components',coalesce((select jsonb_agg(jsonb_build_object(
        'id',cp.id,'order_item_id',cp.order_item_id,'product_id',cp.product_id,'name',cp.product_name,'category',cp.category_slug,'quantity',cp.quantity,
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


-- Operational identity is shared with kitchen; phones, payments and tracking remain private.
create or replace function api.admin_get_kitchen()
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff(array['owner','admin','kitchen']);
  -- Kitchen staff receive no customer phone, payer, balance or tracking token.
  return jsonb_build_object('queue',coalesce((select jsonb_agg(jsonb_build_object(
    'id',o.id,'order_id',o.id,'order_number',o.order_number,'status',o.status,'kitchen_status',o.kitchen_status,
    'accepted_at',o.accepted_at,'created_at',o.created_at,'estimated_ready_at',o.estimated_ready_at,
    'ready_at',o.ready_at,'arrived_at',o.arrived_at,
    'preparation_started_at',o.preparation_started_at,'packing_at',o.packing_at,
    'customer',jsonb_build_object('name',(select c.name from churru_private.customers c where c.id=o.customer_id)),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
        'id',i.id,'combo_id',i.combo_id,'combo_name',i.combo_name,'quantity',i.quantity,
        'selections',coalesce((select jsonb_agg(jsonb_build_object(
          'product_id',s->'product_id','name',s->'name','quantity',s->'quantity'
        )) from jsonb_array_elements(i.selections) s),'[]'::jsonb)
      ) order by i.id) from churru_private.order_items i where i.order_id=o.id),'[]'::jsonb),
      'components',(select jsonb_agg(jsonb_build_object('id',c.id,'order_item_id',c.order_item_id,'product_id',c.product_id,'name',c.product_name,
      'category',c.category_slug,'quantity',c.quantity,'image_url',p.image_url) order by c.id)
      from churru_private.order_components c join churru_private.products p on p.id=c.product_id where c.order_id=o.id))
    order by case when (select queue_policy from churru_private.business_settings)='created_at' then o.created_at else o.accepted_at end,o.order_number)
    from churru_private.orders o where o.status='confirmed'),'[]'),
    'capacity',(select jsonb_build_object('basket_count',basket_count,'basket_capacity',basket_capacity,
      'cook_seconds',cook_seconds,'recovery_seconds',recovery_seconds,'pack_seconds',pack_seconds) from churru_private.business_settings));
end $$;

