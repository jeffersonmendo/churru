-- One owner/admin workspace, without exposing order history or private bearer links.
-- Active work is not restricted to a date window or a silently truncated batch.
create function api.admin_get_service()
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
      'arrived_at',o.arrived_at,'vehicle_description',o.vehicle_description,
      'reservation_expires_at',o.reservation_expires_at,'review_due_at',o.review_due_at,
      'customer',jsonb_build_object('name',c.name,'whatsapp_phone',c.whatsapp_phone),
      'components',coalesce((select jsonb_agg(jsonb_build_object(
        'id',cp.id,'name',cp.product_name,'category',cp.category_slug,'quantity',cp.quantity,
        'assigned_quantity',(select coalesce(sum(bi.quantity),0) from churru_private.kitchen_batch_items bi where bi.order_component_id=cp.id),
        'completed_quantity',(select coalesce(sum(bi.quantity),0) from churru_private.kitchen_batch_items bi join churru_private.kitchen_batches b on b.id=bi.batch_id where bi.order_component_id=cp.id and b.completed_at is not null)
      ) order by cp.id) from churru_private.order_components cp where cp.order_id=o.id),'[]'::jsonb),
      'declarations',coalesce((select jsonb_agg(jsonb_build_object(
        'id',d.id,'payer_name',d.payer_name,'amount_cents',d.amount_cents,
        'late',d.late,'declared_at',d.declared_at
      ) order by d.declared_at,d.id) from churru_private.payment_declarations d where d.order_id=o.id and d.status='pending'),'[]'::jsonb),
      'issues',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'public_message',i.public_message) order by i.created_at,i.id)
        from churru_private.order_issues i where i.order_id=o.id and i.resolved_at is null),'[]'::jsonb)
    ) || churru_private.balance(o.id)
    order by case when v_policy='created_at' then o.created_at else coalesce(o.accepted_at,o.created_at) end,o.order_number
  ),'[]'::jsonb) into v_orders
  from churru_private.orders o join churru_private.customers c on c.id=o.customer_id
  where o.status in ('awaiting_payment','payment_review','confirmed');
  return jsonb_build_object('orders',v_orders,'kitchen',api.admin_get_kitchen()-'queue','refreshed_at',now());
end $$;

grant create on schema api to churru_api_owner;
alter function api.admin_get_service() owner to churru_api_owner;
revoke all on function api.admin_get_service() from public,anon,authenticated,service_role;
grant execute on function api.admin_get_service() to authenticated;
revoke create on schema api from churru_api_owner;
notify pgrst,'reload schema';
