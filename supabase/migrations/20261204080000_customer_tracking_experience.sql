-- Keep the bearer-only tracking boundary. Expose stage timestamps and product
-- photos, never customer identity, internal notes, costs or bank instructions.
create or replace function api.get_order_tracking(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  select o1.* into o from churru_private.tracking_tokens t join churru_private.orders o1 on o1.id=t.order_id
    where t.token_hash=churru_private.validate_token(p_token) and t.revoked_at is null and (o1.tracking_expires_at is null or o1.tracking_expires_at>now());
  if not found then raise exception using errcode='P0002',message='Tracking link unavailable'; end if;
  return jsonb_build_object('order_number',o.order_number,'status',o.status,'kitchen_status',o.kitchen_status,'payment_status',o.payment_status,
    'payment_method',o.payment_method,'subtotal_cents',o.subtotal_cents,'tax_cents',o.tax_cents,'total_cents',o.total_cents,
    'created_at',o.created_at,'accepted_at',o.accepted_at,'preparation_started_at',o.preparation_started_at,
    'packing_at',o.packing_at,'ready_at',o.ready_at,
    'estimated_ready_at',o.estimated_ready_at,'arrived_at',o.arrived_at,'delivered_at',o.delivered_at,'expires_at',o.tracking_expires_at,'version',o.version,
    'realtime_topic','churru:tracking:'||encode(churru_private.validate_token(p_token),'hex'),
    'pickup_instructions',(select pickup_instructions from churru_private.business_settings),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'name',i.combo_name,'quantity',i.quantity,'unit_price_cents',i.unit_price_cents,
      'selections',coalesce((select jsonb_agg(s.value || jsonb_build_object('image_url',p.image_url) order by s.ordinality)
        from jsonb_array_elements(i.selections) with ordinality s(value,ordinality)
        left join churru_private.products p on p.id::text=s.value->>'product_id'),'[]'::jsonb)
    ) order by i.id) from churru_private.order_items i where i.order_id=o.id),'[]'),
    'events',coalesce((select jsonb_agg(jsonb_build_object('type',event_type,'message',public_message,'created_at',created_at) order by created_at desc,id desc) from churru_private.order_events where order_id=o.id and public_message is not null),'[]'),
    'issues',coalesce((select jsonb_agg(jsonb_build_object('kind',kind,'message',public_message,'resolved_at',resolved_at)) from churru_private.order_issues where order_id=o.id),'[]')) || churru_private.balance(o.id);
end $$;
