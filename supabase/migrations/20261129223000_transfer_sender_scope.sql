-- A transfer's reported sender belongs to its declaration, not to future orders.
-- Keep legacy data and immutable payment records; do not rewrite customer names.
drop trigger remember_reported_payer on churru_private.payment_declarations;
drop function churru_private.remember_reported_payer();
comment on column churru_private.customers.last_reported_payer is
  'Legacy reference only. Never used to prefill new transfer declarations.';

-- Manual checkout only needs the exact customer's profile, not transfer history.
create or replace function api.admin_find_customer(p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff();
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'Invalid phone'; end if;
  return (select jsonb_build_object('id',id,'name',name,'blocked',blocked)
    from churru_private.customers where whatsapp_phone=p_phone);
end $$;
notify pgrst,'reload schema';
