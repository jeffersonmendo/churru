-- A prospective pickup time must include the actual cart, not only the work
-- already in the kitchen. Keep prices/fingerprints unchanged and costs private.
create or replace function api.quote_cart(p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare q jsonb; v_churros integer; begin
  q:=churru_private.build_quote(p_items);
  select coalesce(sum((x->>'quantity')::integer),0)::integer into v_churros
    from jsonb_array_elements(q->'components') x where x->>'category_slug'='churros';
  return (q-'components'-'items') || jsonb_build_object(
    'estimated_ready_at',churru_private.estimate_ready(v_churros),
    'items',(select jsonb_agg(x-'components'-'cost_cents') from jsonb_array_elements(q->'items') x));
end $$;
notify pgrst,'reload schema';
