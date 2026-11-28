-- Shared declaration logic: human-assisted orders obey exactly the bot rules.
create function churru_private.declare_zelle(p_key text,p_phone text,p_order uuid,p_payer_name text,p_amount_cents integer,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('phone',p_phone,'order',p_order,'payer',p_payer_name,'amount',p_amount_cents); prev jsonb; v_id uuid; v_late boolean; begin
  if p_reason is not null then req:=req||jsonb_build_object('reason',p_reason); end if; prev:=churru_private.begin_command(p_key,'declare_zelle',req); if prev is not null then return prev; end if;
  select o1.* into o from churru_private.orders o1 join churru_private.customers c on c.id=o1.customer_id where o1.id=p_order and c.whatsapp_phone=p_phone for update of o1;
  if not found then raise exception 'Order unavailable'; end if;
  if o.payment_method<>'zelle' or o.status not in ('awaiting_payment','expired','payment_review') then raise exception 'Zelle declaration is not allowed'; end if;
  if exists(select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'A declaration is already pending'; end if;
  v_late := o.status='expired' or (o.status='awaiting_payment' and o.reservation_expires_at<=now())
    or exists(select 1 from churru_private.allocations where order_id=p_order and state='released');
  if v_late and o.status<>'expired' then perform churru_private.close_order(p_order,'expired','Payment deadline elapsed before declaration'); end if;
  insert into churru_private.payment_declarations(order_id,payer_name,amount_cents,late,note) values(p_order,trim(p_payer_name),p_amount_cents,v_late,p_reason) returning id into v_id;
  update churru_private.orders set status='payment_review',payment_status='review',review_due_at=now()+make_interval(mins=>(select review_minutes from churru_private.business_settings)) where id=p_order;
  if v_late then insert into churru_private.order_issues(order_id,kind,public_message) values(p_order,'late_payment','Late payment requires manual review; do not transfer again'); end if;
  perform churru_private.order_event(p_order,'payment_declared','Payment declaration received; awaiting bank verification');
  if p_reason is not null then perform churru_private.audit('record_customer_payment_declaration',p_order::text,jsonb_build_object('reason',p_reason)); end if;
  return churru_private.end_command(p_key,'declare_zelle',req,jsonb_build_object('declaration_id',v_id,'late',v_late));
end $$;

create or replace function api.bot_declare_zelle(p_key text,p_phone text,p_order uuid,p_payer_name text,p_amount_cents integer)
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_backend();
  return churru_private.declare_zelle(p_key,p_phone,p_order,p_payer_name,p_amount_cents);
end $$;
create function api.admin_record_zelle_declaration(p_key text,p_order uuid,p_payer_name text,p_amount_cents integer,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_phone text; begin
  perform churru_private.require_staff();
  if coalesce(length(trim(p_reason)),0)=0 then raise exception 'Customer declaration context required'; end if;
  select c.whatsapp_phone into strict v_phone from churru_private.orders o join churru_private.customers c on c.id=o.customer_id where o.id=p_order;
  return churru_private.declare_zelle(p_key,v_phone,p_order,p_payer_name,p_amount_cents,p_reason);
end $$;
grant create on schema api,churru_private to churru_api_owner;
alter function churru_private.declare_zelle(text,text,uuid,text,integer,text) owner to churru_api_owner;
alter function api.admin_record_zelle_declaration(text,uuid,text,integer,text) owner to churru_api_owner;
revoke create on schema api,churru_private from churru_api_owner;
revoke all on function churru_private.declare_zelle(text,text,uuid,text,integer,text) from public,anon,authenticated,service_role;
revoke all on function api.admin_record_zelle_declaration(text,uuid,text,integer,text) from public,anon,service_role;
grant execute on function api.admin_record_zelle_declaration(text,uuid,text,integer,text) to authenticated;
