-- This narrowly scoped bridge remains owned by the migration role because
-- Supabase manages the realtime schema and does not let postgres grant its
-- schema privileges to a custom role. It exposes no SQL or user-provided payload.
create function churru_private.broadcast_change(p_order uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_topic text; begin
  select 'churru:tracking:'||encode(t.token_hash,'hex') into v_topic
    from churru_private.tracking_tokens t join churru_private.orders o on o.id=t.order_id
    where t.order_id=p_order and t.revoked_at is null and (o.tracking_expires_at is null or o.tracking_expires_at>now());
  if v_topic is not null then
    -- This public channel carries ONLY an invalidation, never order/customer data.
    -- Knowing a topic grants no RPC access. Clients still need the original token.
    perform realtime.send('{"refresh":true}'::jsonb,'changed',v_topic,false);
  end if;
exception when others then
  -- Notification delivery must not roll back an order or its money. RPC polling
  -- remains a fallback. The durable WhatsApp outbox is independent of Realtime.
  raise warning 'Realtime invalidation failed: %',sqlerrm;
end $$;
revoke all on function churru_private.broadcast_change(uuid) from public,anon,authenticated,service_role;
grant execute on function churru_private.broadcast_change(uuid) to churru_api_owner;
