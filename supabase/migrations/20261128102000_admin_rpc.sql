create function api.admin_configure_business(p_key text,p_patch jsonb,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings; req jsonb:=jsonb_build_object('patch',p_patch,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'configure_business',req); if prev is not null then return prev; end if;
  if p_reason is null or length(trim(p_reason))=0 or jsonb_typeof(p_patch) is distinct from 'object' then raise exception 'Configuration reason required'; end if;
  if exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('name','operating_mode','launch_ready','tax_rate_bps','tax_inclusive','reservation_minutes','review_minutes',
    'tracking_hours','tracking_starts_at','queue_policy','basket_count','basket_capacity','cook_seconds','recovery_seconds','pack_seconds','max_wait_minutes','pickup_instructions','public_content')) then raise exception 'Unknown configuration field'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings for update;
  s:=jsonb_populate_record(s,p_patch);
  if s.launch_ready and s.tax_rate_bps is null then raise exception 'Tax configuration must be confirmed before launch'; end if;
  update churru_private.business_settings set name=s.name,operating_mode=s.operating_mode,launch_ready=s.launch_ready,tax_rate_bps=s.tax_rate_bps,tax_inclusive=s.tax_inclusive,
    reservation_minutes=s.reservation_minutes,review_minutes=s.review_minutes,tracking_hours=s.tracking_hours,tracking_starts_at=s.tracking_starts_at,queue_policy=s.queue_policy,
    basket_count=s.basket_count,basket_capacity=s.basket_capacity,cook_seconds=s.cook_seconds,recovery_seconds=s.recovery_seconds,pack_seconds=s.pack_seconds,
    max_wait_minutes=s.max_wait_minutes,pickup_instructions=s.pickup_instructions,public_content=s.public_content,updated_at=now();
  perform churru_private.audit('configure_business','singleton',req);
  return churru_private.end_command(p_key,'configure_business',req,jsonb_build_object('updated',true));
end $$;
create function api.admin_set_hours(p_key text,p_hours jsonb,p_exceptions jsonb,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare x jsonb; req jsonb:=jsonb_build_object('hours',p_hours,'exceptions',p_exceptions,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'set_hours',req); if prev is not null then return prev; end if;
  if jsonb_typeof(p_hours) is distinct from 'array' or jsonb_typeof(p_exceptions) is distinct from 'array' or coalesce(length(trim(p_reason)),0)=0 then raise exception 'Invalid schedule'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  delete from churru_private.business_hours;
  for x in select value from jsonb_array_elements(p_hours) loop
    insert into churru_private.business_hours(weekday,opens_at,closes_at) values((x->>'weekday')::integer,(x->>'opens_at')::time,(x->>'closes_at')::time);
  end loop;
  if exists(select 1 from churru_private.business_hours a join churru_private.business_hours b on a.weekday=b.weekday and a.id<>b.id and a.opens_at<b.closes_at and b.opens_at<a.closes_at) then raise exception 'Business hours overlap'; end if;
  delete from churru_private.schedule_exceptions;
  for x in select value from jsonb_array_elements(p_exceptions) loop
    insert into churru_private.schedule_exceptions(local_date,closed,opens_at,closes_at,reason)
    values((x->>'local_date')::date,(x->>'closed')::boolean,(x->>'opens_at')::time,(x->>'closes_at')::time,x->>'reason');
  end loop;
  perform churru_private.audit('set_hours','schedule',req);
  return churru_private.end_command(p_key,'set_hours',req,jsonb_build_object('updated',true));
end $$;
create function api.admin_configure_payment(p_key text,p_method text,p_enabled boolean,p_recipient text,p_identifier text,p_instructions text,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('method',p_method,'enabled',p_enabled,'recipient',p_recipient,'identifier',p_identifier,'instructions',p_instructions,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'configure_payment',req); if prev is not null then return prev; end if;
  if coalesce(length(trim(p_reason)),0)=0 then raise exception 'Reason required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  update churru_private.payment_methods set enabled=p_enabled,recipient=p_recipient,identifier=p_identifier,instructions=p_instructions,updated_at=now() where code=p_method;
  if not found then raise exception 'Unknown payment method'; end if;
  perform churru_private.audit('configure_payment',p_method,req);
  return churru_private.end_command(p_key,'configure_payment',req,jsonb_build_object('updated',true));
end $$;
create function api.admin_save_category(p_key text,p_id uuid,p_slug text,p_name text,p_sort_order integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'slug',p_slug,'name',p_name,'sort',p_sort_order); prev jsonb; v_id uuid; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'save_category',req); if prev is not null then return prev; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  insert into churru_private.categories(id,slug,name,sort_order) values(coalesce(p_id,gen_random_uuid()),p_slug,p_name,p_sort_order)
    on conflict(id) do update set slug=excluded.slug,name=excluded.name,sort_order=excluded.sort_order returning id into v_id;
  perform churru_private.audit('save_category',v_id::text,req);
  return churru_private.end_command(p_key,'save_category',req,jsonb_build_object('id',v_id));
end $$;
create function api.admin_save_product(p_key text,p_id uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'data',p_data); prev jsonb; p churru_private.products; v_id uuid:=coalesce(p_id,gen_random_uuid()); begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'save_product',req); if prev is not null then return prev; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_data) k where k not in
    ('category_id','sku','name','description','image_url','ingredients','allergens','active','archived_at','track_inventory','unit_cost_cents','supplement_cents','sort_order')) then raise exception 'Unknown product field'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into p from churru_private.products where id=v_id;
  if not found then p:=jsonb_populate_record(null::churru_private.products,'{"description":"","ingredients":[],"allergens":[],"active":true,"track_inventory":true,"unit_cost_cents":0,"supplement_cents":0,"sort_order":0}'); end if;
  if p.track_inventory is distinct from coalesce((p_data->>'track_inventory')::boolean,p.track_inventory)
    and exists(select 1 from churru_private.allocations where product_id=v_id and state in ('reserved','committed')) then raise exception 'Cannot change inventory tracking with active allocations'; end if;
  p:=jsonb_populate_record(p,p_data);
  insert into churru_private.products(id,category_id,sku,name,description,image_url,ingredients,allergens,active,archived_at,track_inventory,unit_cost_cents,supplement_cents,sort_order)
  values(v_id,p.category_id,p.sku,p.name,p.description,p.image_url,p.ingredients,p.allergens,p.active,p.archived_at,p.track_inventory,p.unit_cost_cents,p.supplement_cents,p.sort_order)
  on conflict(id) do update set category_id=excluded.category_id,sku=excluded.sku,name=excluded.name,description=excluded.description,image_url=excluded.image_url,
    ingredients=excluded.ingredients,allergens=excluded.allergens,active=excluded.active,archived_at=excluded.archived_at,track_inventory=excluded.track_inventory,
    unit_cost_cents=excluded.unit_cost_cents,supplement_cents=excluded.supplement_cents,sort_order=excluded.sort_order,updated_at=now();
  insert into churru_private.stock(product_id) values(v_id) on conflict do nothing;
  perform churru_private.audit('save_product',v_id::text,req);
  return churru_private.end_command(p_key,'save_product',req,jsonb_build_object('id',v_id));
end $$;
create function api.admin_save_combo(p_key text,p_id uuid,p_data jsonb,p_groups jsonb,p_consumables jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('id',p_id,'data',p_data,'groups',p_groups,'consumables',p_consumables); prev jsonb;
  v_id uuid:=coalesce(p_id,gen_random_uuid()); v_group uuid; g jsonb; op jsonb; c churru_private.combos; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'save_combo',req); if prev is not null then return prev; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_groups) is distinct from 'array' or jsonb_typeof(p_consumables) is distinct from 'array'
    or jsonb_array_length(p_groups) not between 1 and 20 or exists(select 1 from jsonb_object_keys(p_data) k where k not in ('slug','name','description','base_price_cents','active','archived_at','sort_order')) then raise exception 'Invalid combo configuration'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into c from churru_private.combos where id=v_id;
  if not found then c:=jsonb_populate_record(null::churru_private.combos,'{"description":"","active":false,"sort_order":0}'); end if;
  c:=jsonb_populate_record(c,p_data);
  insert into churru_private.combos(id,slug,name,description,base_price_cents,active,archived_at,sort_order)
    values(v_id,c.slug,c.name,c.description,c.base_price_cents,c.active,c.archived_at,c.sort_order)
    on conflict(id) do update set slug=excluded.slug,name=excluded.name,description=excluded.description,base_price_cents=excluded.base_price_cents,
    active=excluded.active,archived_at=excluded.archived_at,sort_order=excluded.sort_order,updated_at=now();
  delete from churru_private.combo_options where group_id in (select id from churru_private.combo_groups where combo_id=v_id);
  delete from churru_private.combo_groups where combo_id=v_id;
  delete from churru_private.combo_consumables where combo_id=v_id;
  for g in select value from jsonb_array_elements(p_groups) loop
    v_group:=coalesce((g->>'id')::uuid,gen_random_uuid());
    insert into churru_private.combo_groups(id,combo_id,name,quantity,allow_repeats,selection_mode,sort_order)
      values(v_group,v_id,g->>'name',(g->>'quantity')::integer,coalesce((g->>'allow_repeats')::boolean,true),coalesce(g->>'selection_mode','customer'),coalesce((g->>'sort_order')::integer,0));
    if jsonb_typeof(g->'options') is distinct from 'array' or jsonb_array_length(g->'options')=0 then raise exception 'Every group needs options'; end if;
    if g->>'selection_mode'='fixed' and jsonb_array_length(g->'options')<>1 then raise exception 'Fixed groups need one option'; end if;
    for op in select value from jsonb_array_elements(g->'options') loop
      insert into churru_private.combo_options(group_id,product_id,supplement_cents) values(v_group,(op->>'product_id')::uuid,(op->>'supplement_cents')::integer);
    end loop;
  end loop;
  for op in select value from jsonb_array_elements(p_consumables) loop
    insert into churru_private.combo_consumables(combo_id,product_id,quantity) values(v_id,(op->>'product_id')::uuid,(op->>'quantity')::integer);
  end loop;
  -- Disjoint component pools make availability exact, rather than a misleading sum
  -- that offers the same last unit to two groups of a single combo.
  if exists(select o.product_id from churru_private.combo_options o join churru_private.combo_groups cg on cg.id=o.group_id where cg.combo_id=v_id group by o.product_id having count(*)>1)
    or exists(select 1 from churru_private.combo_consumables cc join churru_private.combo_options o on o.product_id=cc.product_id join churru_private.combo_groups cg on cg.id=o.group_id where cc.combo_id=v_id and cg.combo_id=v_id) then raise exception 'A product cannot be shared across groups or consumables in the same combo'; end if;
  perform churru_private.audit('save_combo',v_id::text,req);
  return churru_private.end_command(p_key,'save_combo',req,jsonb_build_object('id',v_id));
end $$;

create function api.admin_adjust_inventory(p_key text,p_product uuid,p_delta integer,p_kind text,p_reason text,p_unit_cost_cents integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('product',p_product,'delta',p_delta,'kind',p_kind,'reason',p_reason,'cost',p_unit_cost_cents); prev jsonb; p churru_private.products; v_previous integer; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'adjust_inventory',req); if prev is not null then return prev; end if;
  if p_delta is null or p_delta=0 or p_kind not in ('restock','adjustment','waste','internal_use') or p_kind is null or coalesce(length(trim(p_reason)),0)=0
    or (p_kind='restock' and p_delta<0) or (p_kind in ('waste','internal_use') and p_delta>0) then raise exception 'Invalid inventory adjustment'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into strict p from churru_private.products where id=p_product for update;
  if not p.track_inventory then raise exception 'Product does not track inventory'; end if;
  select coalesce(on_hand,0) into v_previous from churru_private.stock where product_id=p_product for update;
  perform churru_private.move_stock(p_product,p_kind,abs(p_delta),p_delta,0,0,p_reason,null,p_unit_cost_cents);
  if p_unit_cost_cents is not null and p_delta>0 then
    update churru_private.products set unit_cost_cents=round((coalesce(v_previous,0)::numeric*p.unit_cost_cents+p_delta::numeric*p_unit_cost_cents)/(coalesce(v_previous,0)+p_delta))::integer,updated_at=now() where id=p_product;
  end if;
  perform churru_private.audit('adjust_inventory',p_product::text,req);
  return churru_private.end_command(p_key,'adjust_inventory',req,jsonb_build_object('product_id',p_product,'available',(select available from churru_private.stock where product_id=p_product)));
end $$;

create function api.admin_record_payment(p_key text,p_order uuid,p_amount_cents integer,p_declaration uuid default null,p_payer_name text default null,p_bank_date date default null,p_bank_reference text default null,p_acknowledge_duplicates boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'amount',p_amount_cents,'declaration',p_declaration,'payer',p_payer_name,'bank_date',p_bank_date,'reference',p_bank_reference,'acknowledge',p_acknowledge_duplicates);
  prev jsonb; d churru_private.payment_declarations; matches jsonb; v_id uuid; b jsonb; begin
  v_uid:=churru_private.require_staff(array['owner','admin','pickup']); prev:=churru_private.begin_command(p_key,'record_payment',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.payment_method='zelle' then
    perform churru_private.require_staff();
    select * into d from churru_private.payment_declarations where id=p_declaration and order_id=p_order and status='pending';
    if not found or coalesce(length(trim(p_payer_name)),0)<3 or p_bank_date is null then raise exception 'Pending declaration, verified payer and bank date required'; end if;
    if p_bank_date>(now() at time zone 'America/Los_Angeles')::date then raise exception 'Bank date cannot be in the future'; end if;
    perform pg_advisory_xact_lock(hashtextextended('payment:'||p_bank_date::text||':'||regexp_replace(lower(trim(p_payer_name)),'\s+',' ','g')||':'||p_amount_cents::text,0));
    select coalesce(jsonb_agg(jsonb_build_object('receipt_id',id,'order_id',order_id,'bank_reference',bank_reference)),'[]') into matches
      from churru_private.payment_receipts where method='zelle' and bank_date=p_bank_date and payer_normalized=regexp_replace(lower(trim(p_payer_name)),'\s+',' ','g') and amount_cents=p_amount_cents;
    if jsonb_array_length(matches)>0 and not coalesce(p_acknowledge_duplicates,false) then
      return churru_private.end_command(p_key,'record_payment',req,jsonb_build_object('requires_duplicate_review',true,'matches',matches));
    end if;
  else
    if o.status<>'confirmed' or p_declaration is not null then raise exception 'Cash collection requires an accepted order'; end if;
    b:=churru_private.balance(p_order);
    if p_amount_cents is distinct from (b->>'balance_due_cents')::integer then raise exception 'Collect the exact outstanding cash balance'; end if;
  end if;
  insert into churru_private.payment_receipts(order_id,declaration_id,method,amount_cents,payer_name,bank_date,bank_reference,duplicate_acknowledged,verified_by)
    values(p_order,p_declaration,o.payment_method,p_amount_cents,p_payer_name,p_bank_date,p_bank_reference,p_acknowledge_duplicates,v_uid) returning id into v_id;
  if p_declaration is not null then update churru_private.payment_declarations set status='resolved' where id=p_declaration; end if;
  perform churru_private.refresh_payment(p_order); b:=churru_private.balance(p_order);
  if o.payment_method='zelle' then
    update churru_private.customers set last_verified_payer=trim(p_payer_name),last_payment_method='zelle' where id=o.customer_id;
    if (b->>'overpaid_cents')::integer>0 then
      insert into churru_private.order_issues(order_id,kind,public_message) values(p_order,'overpayment','Extra funds received; awaiting administrative resolution');
    elsif (b->>'balance_due_cents')::integer>0 then
      insert into churru_private.order_issues(order_id,kind,public_message) values(p_order,'underpayment','Partial payment received; check your remaining balance before any further transfer');
    elsif o.status='payment_review' and not d.late then
      perform churru_private.accept_order(p_order);
    end if;
    if (b->>'balance_due_cents')::integer=0 then
      update churru_private.order_issues set resolved_at=now(),resolution='Required payment verified' where order_id=p_order and kind='underpayment' and resolved_at is null;
    end if;
  end if;
  perform churru_private.order_event(p_order,'payment_verified','Payment verified against received funds');
  perform churru_private.audit('record_payment',v_id::text,req);
  return churru_private.end_command(p_key,'record_payment',req,jsonb_build_object('receipt_id',v_id,'requires_duplicate_review',false)||b);
end $$;
create function api.admin_resolve_payment_review(p_key text,p_order uuid,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; a record; v_available integer; b jsonb; req jsonb:=jsonb_build_object('order',p_order,'action',p_action,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'resolve_review',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.status<>'payment_review' or coalesce(length(trim(p_reason)),0)=0 then raise exception 'Payment review and reason required'; end if;
  if p_action='accept' then
    b:=churru_private.balance(p_order);
    if (b->>'net_received_cents')::integer<o.total_cents then raise exception 'Insufficient verified funds'; end if;
    if exists(select 1 from churru_private.payment_declarations where order_id=p_order and status='pending') then raise exception 'Resolve pending transfer declarations first'; end if;
    -- Late paid orders re-acquire ALL components or fail without accepting the order.
    for a in select * from churru_private.allocations where order_id=p_order and state='released' order by product_id loop
      select available into v_available from churru_private.stock where product_id=a.product_id for update;
      if v_available<a.quantity then raise exception 'Inventory unavailable; arrange refund or substitution'; end if;
      perform churru_private.move_stock(a.product_id,'reserve',a.quantity,0,a.quantity,0,p_reason,p_order);
    end loop;
    update churru_private.allocations set state='reserved' where order_id=p_order and state='released';
    perform churru_private.accept_order(p_order);
  elsif p_action='cancel' then
    update churru_private.payment_declarations set status='rejected',note=p_reason where order_id=p_order and status='pending';
    perform churru_private.close_order(p_order,'cancelled',p_reason);
  else raise exception 'Unsupported review resolution'; end if;
  update churru_private.order_issues set resolved_at=now(),resolution=p_reason where order_id=p_order and resolved_at is null;
  perform churru_private.audit('resolve_review',p_order::text,req);
  return churru_private.end_command(p_key,'resolve_review',req,jsonb_build_object('order_id',p_order,'action',p_action));
end $$;
create function api.admin_record_refund(p_key text,p_order uuid,p_amount_cents integer,p_reason text,p_reference text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b jsonb; v_id uuid; v_uid uuid; o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'amount',p_amount_cents,'reason',p_reason,'reference',p_reference); prev jsonb; begin
  v_uid:=churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'record_refund',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  b:=churru_private.balance(p_order);
  if p_amount_cents is null or p_amount_cents<=0 or p_amount_cents>(b->>'net_received_cents')::integer then raise exception 'Refund exceeds received funds'; end if;
  if o.status in ('awaiting_payment','payment_review','confirmed') and (b->>'net_received_cents')::integer-p_amount_cents<o.total_cents then raise exception 'Cancel the active order before refunding required payment'; end if;
  insert into churru_private.refunds(order_id,amount_cents,reason,reference,recorded_by) values(p_order,p_amount_cents,p_reason,p_reference,v_uid) returning id into v_id;
  perform churru_private.refresh_payment(p_order);
  perform churru_private.order_event(p_order,'refund_recorded','Refund recorded');
  perform churru_private.audit('record_refund',v_id::text,req);
  return churru_private.end_command(p_key,'record_refund',req,jsonb_build_object('refund_id',v_id));
end $$;
create function api.admin_report_issue(p_key text,p_order uuid,p_kind text,p_public_message text,p_internal_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; req jsonb:=jsonb_build_object('order',p_order,'kind',p_kind,'message',p_public_message,'note',p_internal_note); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'report_issue',req); if prev is not null then return prev; end if;
  perform 1 from churru_private.orders where id=p_order for update;
  insert into churru_private.order_issues(order_id,kind,public_message,internal_note) values(p_order,p_kind,p_public_message,p_internal_note) returning id into v_id;
  perform churru_private.order_event(p_order,'issue_reported',p_public_message);
  perform churru_private.audit('report_issue',v_id::text,req);
  return churru_private.end_command(p_key,'report_issue',req,jsonb_build_object('issue_id',v_id));
end $$;
create function api.admin_resolve_issue(p_key text,p_issue uuid,p_resolution text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order uuid; req jsonb:=jsonb_build_object('issue',p_issue,'resolution',p_resolution); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'resolve_issue',req); if prev is not null then return prev; end if;
  if coalesce(length(trim(p_resolution)),0)=0 then raise exception 'Resolution required'; end if;
  update churru_private.order_issues set resolved_at=now(),resolution=p_resolution where id=p_issue and resolved_at is null returning order_id into v_order;
  if not found then raise exception 'Open issue unavailable'; end if;
  perform churru_private.order_event(v_order,'issue_resolved','Issue resolved');
  perform churru_private.audit('resolve_issue',p_issue::text,req);
  return churru_private.end_command(p_key,'resolve_issue',req,jsonb_build_object('issue_id',p_issue));
end $$;
create function api.admin_cancel_order(p_key text,p_order uuid,p_reason text,p_no_show boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason,'no_show',p_no_show); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'cancel_order',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if coalesce(length(trim(p_reason)),0)=0 then raise exception 'Cancellation reason required'; end if;
  if o.status='payment_review' then raise exception 'Resolve declared payment through payment review before cancellation'; end if;
  if p_no_show and o.status<>'confirmed' then raise exception 'Only accepted orders can be marked not collected'; end if;
  perform churru_private.close_order(p_order,case when p_no_show then 'no_show' else 'cancelled' end,p_reason);
  perform churru_private.audit('cancel_order',p_order::text,req);
  return churru_private.end_command(p_key,'cancel_order',req,jsonb_build_object('order_id',p_order));
end $$;
create function api.admin_extend_reservation(p_key text,p_order uuid,p_minutes integer,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'minutes',p_minutes,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'extend_reservation',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if p_minutes is null or p_minutes not between 1 and 1440 or coalesce(length(trim(p_reason)),0)=0 or o.status not in ('awaiting_payment','payment_review') then raise exception 'Invalid reservation extension'; end if;
  if o.status='awaiting_payment' and o.reservation_expires_at<=now() then raise exception 'Reservation already expired'; end if;
  update churru_private.orders set reservation_expires_at=case when status='awaiting_payment' then now()+make_interval(mins=>p_minutes) else reservation_expires_at end,
    review_due_at=case when status='payment_review' then now()+make_interval(mins=>p_minutes) else review_due_at end where id=p_order;
  perform churru_private.audit('extend_reservation',p_order::text,req);
  return churru_private.end_command(p_key,'extend_reservation',req,jsonb_build_object('order_id',p_order));
end $$;
create function api.admin_revoke_tracking(p_key text,p_order uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'revoke_tracking',req); if prev is not null then return prev; end if;
  if coalesce(length(trim(p_reason)),0)=0 then raise exception 'Reason required'; end if;
  update churru_private.tracking_tokens set revoked_at=coalesce(revoked_at,now()) where order_id=p_order;
  if not found then raise exception 'Tracking unavailable'; end if;
  perform churru_private.audit('revoke_tracking',p_order::text,req);
  return churru_private.end_command(p_key,'revoke_tracking',req,jsonb_build_object('revoked',true));
end $$;

create function api.admin_accept_manual_cash(p_key text,p_order uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; req jsonb:=jsonb_build_object('order',p_order,'reason',p_reason); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'accept_manual_cash',req); if prev is not null then return prev; end if;
  select * into strict o from churru_private.orders where id=p_order for update;
  if o.source<>'manual' or o.payment_method<>'cash' or o.status<>'awaiting_payment' or o.reservation_expires_at<=now() or coalesce(length(trim(p_reason)),0)=0 then raise exception 'Manual cash acceptance is not allowed'; end if;
  perform churru_private.accept_order(p_order);
  update churru_private.customers set last_payment_method='cash' where id=o.customer_id;
  perform churru_private.audit('accept_manual_cash',p_order::text,req);
  return churru_private.end_command(p_key,'accept_manual_cash',req,jsonb_build_object('order_id',p_order));
end $$;
