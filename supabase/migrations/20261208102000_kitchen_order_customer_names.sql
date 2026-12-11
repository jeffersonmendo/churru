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
    'components',(select jsonb_agg(jsonb_build_object('id',c.id,'product_id',c.product_id,'name',c.product_name,
      'category',c.category_slug,'quantity',c.quantity,'image_url',p.image_url) order by c.id)
      from churru_private.order_components c join churru_private.products p on p.id=c.product_id where c.order_id=o.id))
    order by case when (select queue_policy from churru_private.business_settings)='created_at' then o.created_at else o.accepted_at end,o.order_number)
    from churru_private.orders o where o.status='confirmed'),'[]'),
    'capacity',(select jsonb_build_object('basket_count',basket_count,'basket_capacity',basket_capacity,
      'cook_seconds',cook_seconds,'recovery_seconds',recovery_seconds,'pack_seconds',pack_seconds) from churru_private.business_settings));
end $$;

