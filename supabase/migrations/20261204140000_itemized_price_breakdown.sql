-- Save displayed option increases with accepted prices; never reprice historical orders.
create or replace function churru_private.build_quote(p_items jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  item jsonb; sel jsonb; c churru_private.combos;
  g churru_private.combo_groups; p record; v_components jsonb; v_selections jsonb;
  v_items jsonb := '[]'::jsonb; v_all jsonb := '[]'::jsonb; v_qty integer; v_selected integer;
  v_price integer; v_cost integer; v_subtotal integer := 0; v_tax integer := 0; v_unit_tax integer; v_charged_price integer; v_group_min integer; v_line_tax integer; v_count integer := 0;
  v_result jsonb;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('churru.catalog',0));
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Items must contain between 1 and 50 combo lines';
  end if;
  for item in select value from jsonb_array_elements(p_items) loop
    v_qty := (item->>'quantity')::integer;
    if v_qty is null or v_qty not between 1 and 50 then raise exception 'Invalid combo quantity'; end if;
    v_count := v_count + v_qty;
    if v_count > 50 then raise exception 'A purchase is limited to 50 combos'; end if;
    select * into c from churru_private.combos where id = (item->>'combo_id')::uuid and active and archived_at is null;
    if not found then raise exception 'Combo unavailable'; end if;
    if jsonb_typeof(item->'selections') is distinct from 'array' or jsonb_array_length(item->'selections') > 300 then
      raise exception 'Invalid selections';
    end if;
    if exists(select 1 from jsonb_array_elements(item->'selections') x
      where not exists(select 1 from churru_private.combo_groups cg where cg.id = (x->>'group_id')::uuid and cg.combo_id = c.id and cg.selection_mode = 'customer')) then
      raise exception 'Selection does not belong to this combo';
    end if;
    if not exists(select 1 from churru_private.combo_groups where combo_id = c.id) then raise exception 'Combo has no selection groups'; end if;
    v_components := '[]'; v_selections := '[]'; v_price := 0; v_line_tax := 0;
    for g in select * from churru_private.combo_groups where combo_id = c.id order by sort_order,id loop
      select min(churru_private.product_total(churru_private.adjusted_price(pr.sale_price_cents,c.price_adjustment_bps),pr.tax_rate_bps,pr.tax_inclusive))
        into v_group_min from churru_private.combo_options opt join churru_private.products pr on pr.id=opt.product_id
        where opt.group_id=g.id and pr.active and pr.archived_at is null and pr.sale_price_cents is not null;
      if g.selection_mode = 'fixed' then
        if (select count(*) from churru_private.combo_options where group_id = g.id) <> 1 then raise exception 'Fixed group must have exactly one option'; end if;
        select jsonb_build_object('group_id',g.id,'product_id',product_id,'quantity',g.quantity) into sel
        from churru_private.combo_options where group_id = g.id;
      else sel := null; end if;
      v_selected := 0;
      for p in
        select x.value as selection from jsonb_array_elements(
          case when sel is not null then jsonb_build_array(sel) else item->'selections' end) x
        where (x.value->>'group_id')::uuid = g.id
      loop
        if (p.selection->>'quantity')::integer is null or (p.selection->>'quantity')::integer not between 1 and 100 then raise exception 'Invalid selection quantity'; end if;
        v_selected := v_selected + (p.selection->>'quantity')::integer;
        select pr.*,cat.slug as category_slug into strict p
        from churru_private.combo_options o join churru_private.products pr on pr.id = o.product_id
        join churru_private.categories cat on cat.id = pr.category_id
        where o.group_id = g.id and o.product_id = (p.selection->>'product_id')::uuid and pr.active and pr.archived_at is null;
        -- Fetch quantity again after replacing the record with the product row.
        select sum((x->>'quantity')::integer)::integer into v_cost from jsonb_array_elements(
          case when sel is not null then jsonb_build_array(sel) else item->'selections' end) x
          where (x->>'group_id')::uuid = g.id and (x->>'product_id')::uuid = p.id;
        if exists(select 1 from jsonb_array_elements(v_selections) x where (x->>'group_id')::uuid = g.id and (x->>'product_id')::uuid = p.id) then
          raise exception 'Duplicate selection lines; use quantity instead';
        end if;
        if g.selection_mode='customer' and not g.allow_repeats and v_cost > 1 then raise exception 'Repeated selections are not allowed'; end if;
        if p.sale_price_cents is null then raise exception 'Product selling price is not configured'; end if;
        v_charged_price:=churru_private.adjusted_price(p.sale_price_cents,c.price_adjustment_bps);
        v_unit_tax:=churru_private.product_tax(v_charged_price,p.tax_rate_bps,p.tax_inclusive);
        v_price := v_price + churru_private.product_total(v_charged_price,p.tax_rate_bps,p.tax_inclusive)*v_cost;
        v_line_tax := v_line_tax + v_unit_tax*v_cost;
        v_selections := v_selections || jsonb_build_array(jsonb_build_object('group_id',g.id,'group_name',g.name,'selection_mode',g.selection_mode,'product_id',p.id,'name',p.name,'quantity',v_cost,'sale_price_cents',p.sale_price_cents,'charged_price_cents',v_charged_price,'price_difference_cents',churru_private.product_total(v_charged_price,p.tax_rate_bps,p.tax_inclusive)-v_group_min,'tax_rate_bps',p.tax_rate_bps,'tax_inclusive',p.tax_inclusive,'unit_tax_cents',v_unit_tax,'unit_total_cents',churru_private.product_total(v_charged_price,p.tax_rate_bps,p.tax_inclusive)));
        v_components := v_components || jsonb_build_array(jsonb_build_object('product_id',p.id,'name',p.name,'category_slug',p.category_slug,'quantity',v_cost*v_qty,'unit_cost_cents',p.unit_cost_cents,'tracked',p.track_inventory));
      end loop;
      if v_selected <> g.quantity then raise exception 'Selection quantity does not match combo group'; end if;
    end loop;
    for p in select pr.*,cat.slug as category_slug,cc.quantity from churru_private.combo_consumables cc
      join churru_private.products pr on pr.id = cc.product_id join churru_private.categories cat on cat.id = pr.category_id where cc.combo_id = c.id loop
      if not p.active or p.archived_at is not null then raise exception 'Required consumable unavailable'; end if;
      v_components := v_components || jsonb_build_array(jsonb_build_object('product_id',p.id,'name',p.name,'category_slug',p.category_slug,'quantity',p.quantity*v_qty,'unit_cost_cents',p.unit_cost_cents,'tracked',p.track_inventory));
    end loop;
    select coalesce(jsonb_agg(jsonb_build_object('product_id',product_id,'name',name,'category_slug',category_slug,'quantity',quantity,'unit_cost_cents',unit_cost_cents,'tracked',tracked) order by product_id),'[]')
    into v_components from (
      select x->>'product_id' product_id,x->>'name' name,x->>'category_slug' category_slug,sum((x->>'quantity')::integer)::integer quantity,
        (x->>'unit_cost_cents')::integer unit_cost_cents,(x->>'tracked')::boolean tracked
      from jsonb_array_elements(v_components) x group by 1,2,3,5,6) a;
    select coalesce(sum((x->>'quantity')::integer*(x->>'unit_cost_cents')::integer),0)::integer into v_cost from jsonb_array_elements(v_components) x;
    v_subtotal := v_subtotal + (v_price-v_line_tax)*v_qty;
    v_tax := v_tax + v_line_tax*v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object('combo_id',c.id,'name',c.name,'quantity',v_qty,'price_adjustment_bps',c.price_adjustment_bps,'unit_price_cents',v_price,'subtotal_cents',(v_price-v_line_tax)*v_qty,'tax_cents',v_line_tax*v_qty,'cost_cents',v_cost,'selections',v_selections,'components',v_components));
    v_all := v_all || v_components;
  end loop;
  if v_subtotal+v_tax<=0 then raise exception 'Order total must be positive'; end if;
  v_result := jsonb_build_object('items',v_items,'components',v_all,'subtotal_cents',v_subtotal,
    'tax_cents',v_tax,'total_cents',v_subtotal+v_tax);
  -- Approval fingerprints cover the customer-visible contract, not private costs
  -- (which must neither leak through a guessable hash nor force invisible repricing).
  return v_result || jsonb_build_object('fingerprint',encode(extensions.digest(
    ((v_result-'components'-'items') || jsonb_build_object('items',(
      select jsonb_agg(x-'components'-'cost_cents') from jsonb_array_elements(v_items) x)))::text,'sha256'),'hex'));
exception when no_data_found then raise exception 'Selected product unavailable';
end $$;

create or replace function api.bot_customer_context(p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.customers; begin
  perform churru_private.require_backend();
  select * into strict c from churru_private.customers where whatsapp_phone=p_phone;
  return jsonb_build_object('customer',to_jsonb(c),
    'session',(select to_jsonb(s) from churru_private.bot_sessions s where customer_id=c.id),
    'orders',coalesce((select jsonb_agg(to_jsonb(o)||churru_private.balance(o.id)||jsonb_build_object(
      'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.combo_name,'quantity',i.quantity,
        'unit_price_cents',i.unit_price_cents,'selections',i.selections) order by i.id),'[]')
        from churru_private.order_items i where i.order_id=o.id),
      'tracking_token',(select t.token_value from churru_private.tracking_tokens t where t.order_id=o.id and t.revoked_at is null
        and (o.tracking_expires_at is null or o.tracking_expires_at>now())),
      'pending_declaration_id',(select d.id from churru_private.payment_declarations d where d.order_id=o.id and d.status='pending' order by d.declared_at desc limit 1)
    ) order by o.created_at desc) from
      (select * from churru_private.orders where customer_id=c.id and (status in ('awaiting_payment','payment_review','confirmed')
        or id in (select id from churru_private.orders where customer_id=c.id order by created_at desc limit 20))) o),'[]'),
    'last_order_items',coalesce((select jsonb_agg(jsonb_build_object('combo_id',i.combo_id,'quantity',i.quantity,
      'selections',coalesce((select jsonb_agg(jsonb_build_object('group_id',x->'group_id','product_id',x->'product_id','quantity',x->'quantity'))
        from jsonb_array_elements(i.selections) x where x->>'selection_mode'='customer'),'[]'::jsonb)))
      from churru_private.order_items i where order_id=(select id from churru_private.orders
        where customer_id=c.id and status='completed' order by completed_at desc limit 1)),'[]'));
end $$;
notify pgrst,'reload schema';
