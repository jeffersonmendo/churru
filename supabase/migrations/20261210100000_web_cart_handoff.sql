-- A temporary web reference can produce at most one order. Its bearer is never
-- an order number; only its hash is stored. Existing cart expiration stays 1h.
alter table churru_private.carts add column order_id uuid references churru_private.orders(id);
create unique index carts_order_id_unique on churru_private.carts(order_id) where order_id is not null;

create or replace function api.bot_claim_cart(p_phone text,p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.carts; v_customer uuid; q jsonb; v_revision boolean:=false; begin
  perform churru_private.require_backend();
  select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone;
  select * into c from churru_private.carts where token_hash=churru_private.validate_token(p_token) for update;
  if not found then raise exception 'Cart unavailable'; end if;
  if c.claimed_customer_id is not null and c.claimed_customer_id<>v_customer then raise exception 'Cart unavailable'; end if;
  if c.order_id is not null then
    return jsonb_build_object('order_id',c.order_id,'order_number',(select order_number from churru_private.orders where id=c.order_id));
  end if;
  if c.expires_at<=now() and c.claimed_customer_id is null then raise exception 'Cart expired'; end if;
  update churru_private.carts set claimed_customer_id=v_customer where id=c.id;
  begin q:=api.quote_cart(c.items);
  exception when raise_exception or no_data_found then v_revision:=true; end;
  return jsonb_build_object('items',c.items,'quote',q,'needs_revision',v_revision);
end $$;

create function api.bot_checkout_cart(p_key text,p_phone text,p_cart_token text,p_items jsonb,p_quote_fingerprint text,p_payment_method text,p_tracking_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.carts; v_customer uuid; r jsonb; begin
  perform churru_private.require_backend();
  select id into strict v_customer from churru_private.customers where whatsapp_phone=p_phone;
  -- The row lock covers order creation AND consumption, including concurrent
  -- inbound messages with different command keys or a lost HTTP response.
  select * into c from churru_private.carts where token_hash=churru_private.validate_token(p_cart_token) for update;
  if not found or c.claimed_customer_id is distinct from v_customer then raise exception 'Cart unavailable'; end if;
  if c.order_id is not null then return jsonb_build_object('order_id',c.order_id); end if;
  -- Claiming before expiry transfers the bag to the customer's bot session.
  -- That ongoing checkout is not constrained by the web reference's TTL.
  r:=churru_private.place_order(p_key,p_phone,p_items,p_quote_fingerprint,p_payment_method,p_tracking_token,'web');
  update churru_private.carts set order_id=(r->>'order_id')::uuid where id=c.id;
  return r;
end $$;
revoke all on function api.bot_checkout_cart(text,text,text,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function api.bot_checkout_cart(text,text,text,jsonb,text,text,text) to service_role;
