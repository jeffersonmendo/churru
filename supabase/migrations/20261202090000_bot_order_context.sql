-- Recover the same private tracking link and pending payer correction after a
-- restarted/expired conversation. Existing backend-only grants are preserved.
create or replace function api.bot_customer_context(p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.customers; begin
  perform churru_private.require_backend();
  select * into strict c from churru_private.customers where whatsapp_phone=p_phone;
  return jsonb_build_object('customer',to_jsonb(c),
    'session',(select to_jsonb(s) from churru_private.bot_sessions s where customer_id=c.id),
    'orders',coalesce((select jsonb_agg(to_jsonb(o)||churru_private.balance(o.id)||jsonb_build_object(
      'tracking_token',(select t.token_value from churru_private.tracking_tokens t where t.order_id=o.id and t.revoked_at is null
        and (o.tracking_expires_at is null or o.tracking_expires_at>now())),
      'pending_declaration_id',(select d.id from churru_private.payment_declarations d where d.order_id=o.id and d.status='pending' order by d.declared_at desc limit 1)
    ) order by o.created_at desc) from
      (select * from churru_private.orders where customer_id=c.id order by created_at desc limit 20) o),'[]'),
    'last_order_items',coalesce((select jsonb_agg(jsonb_build_object('combo_id',i.combo_id,'quantity',i.quantity,
      'selections',coalesce((select jsonb_agg(x-'name'-'group_name'-'supplement_cents'-'selection_mode')
        from jsonb_array_elements(i.selections) x where x->>'selection_mode'='customer'),'[]'::jsonb)))
      from churru_private.order_items i where order_id=(select id from churru_private.orders
        where customer_id=c.id and status='completed' order by completed_at desc limit 1)),'[]'));
end $$;
notify pgrst,'reload schema';
