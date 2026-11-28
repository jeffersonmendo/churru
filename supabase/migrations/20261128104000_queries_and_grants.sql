-- A privately stored bearer value lets every notification use the same link.
-- It is never included in public snapshots, events, audit payloads or command logs.

create function api.admin_list_orders(p_from timestamptz default now()-interval '7 days',p_until timestamptz default now(),p_status text default null,p_search text default null,p_limit integer default 50,p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform churru_private.require_staff();
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset<0 or p_until<p_from then raise exception 'Invalid pagination or date range'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x)||churru_private.balance(x.id) order by x.created_at desc) from (
    select o.* from churru_private.orders o join churru_private.customers c on c.id=o.customer_id
    where o.created_at>=p_from and o.created_at<=p_until and (p_status is null or o.status=p_status)
    and (p_search is null or o.order_number::text=p_search or c.whatsapp_phone ilike '%'||p_search||'%' or c.name ilike '%'||p_search||'%')
    order by o.created_at desc,o.id limit p_limit offset p_offset) x),'[]');
end $$;
create function api.admin_get_order(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o churru_private.orders; begin
  perform churru_private.require_staff(); select * into strict o from churru_private.orders where id=p_order;
  return to_jsonb(o)||churru_private.balance(p_order)||jsonb_build_object(
    'customer',(select to_jsonb(c) from churru_private.customers c where id=o.customer_id),
    'items',coalesce((select jsonb_agg(to_jsonb(i)) from churru_private.order_items i where order_id=p_order),'[]'),
    'components',coalesce((select jsonb_agg(to_jsonb(c)) from churru_private.order_components c where order_id=p_order),'[]'),
    'declarations',coalesce((select jsonb_agg(to_jsonb(d)) from churru_private.payment_declarations d where order_id=p_order),'[]'),
    'receipts',coalesce((select jsonb_agg(to_jsonb(r)) from churru_private.payment_receipts r where order_id=p_order),'[]'),
    'refunds',coalesce((select jsonb_agg(to_jsonb(r)) from churru_private.refunds r where order_id=p_order),'[]'),
    'issues',coalesce((select jsonb_agg(to_jsonb(i)) from churru_private.order_issues i where order_id=p_order),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e) order by id) from churru_private.order_events e where order_id=p_order),'[]'),
    'tracking',(select jsonb_build_object('token',token_value,'revoked_at',revoked_at,'expires_at',o.tracking_expires_at) from churru_private.tracking_tokens where order_id=p_order));
end $$;
create function api.admin_get_configuration()
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff();
  return jsonb_build_object('business',(select to_jsonb(s) from churru_private.business_settings s),
    'hours',coalesce((select jsonb_agg(to_jsonb(h)) from churru_private.business_hours h),'[]'),
    'exceptions',coalesce((select jsonb_agg(to_jsonb(e)) from churru_private.schedule_exceptions e),'[]'),
    'payment_methods',coalesce((select jsonb_agg(to_jsonb(p)) from churru_private.payment_methods p),'[]'),
    'templates',coalesce((select jsonb_agg(to_jsonb(t)) from churru_private.message_templates t),'[]'),
    'categories',coalesce((select jsonb_agg(to_jsonb(c)) from churru_private.categories c),'[]'),
    'products',coalesce((select jsonb_agg(to_jsonb(p) order by sort_order,id) from churru_private.products p),'[]'),
    'combos',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('groups',coalesce((select jsonb_agg(to_jsonb(g)||jsonb_build_object('options',coalesce((select jsonb_agg(to_jsonb(op)) from churru_private.combo_options op where group_id=g.id),'[]'))) from churru_private.combo_groups g where combo_id=c.id),'[]'),
      'consumables',coalesce((select jsonb_agg(to_jsonb(cc)) from churru_private.combo_consumables cc where combo_id=c.id),'[]'))) from churru_private.combos c),'[]'));
end $$;
create function api.admin_get_inventory(p_product uuid default null,p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff();
  if p_limit is null or p_limit not between 1 and 500 then raise exception 'Invalid inventory history limit'; end if;
  return jsonb_build_object('balances',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('name',p.name,'sku',p.sku)) from churru_private.stock s join churru_private.products p on p.id=s.product_id where p_product is null or s.product_id=p_product),'[]'),
    'allocations',coalesce((select jsonb_agg(to_jsonb(a)||jsonb_build_object('expires_at',o.reservation_expires_at,'review_due_at',o.review_due_at,'order_number',o.order_number,'status',o.status)) from churru_private.allocations a join churru_private.orders o on o.id=a.order_id
      where a.state in ('reserved','committed') and (p_product is null or a.product_id=p_product)),'[]'),
    'movements',coalesce((select jsonb_agg(to_jsonb(m) order by m.id desc) from (select * from churru_private.inventory_movements where p_product is null or product_id=p_product order by id desc limit p_limit) m),'[]'));
end $$;
create function api.admin_get_kitchen()
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff(array['owner','admin','kitchen']);
  return jsonb_build_object('queue',coalesce((select jsonb_agg(jsonb_build_object('order_id',o.id,'order_number',o.order_number,'kitchen_status',o.kitchen_status,
    'accepted_at',o.accepted_at,'estimated_ready_at',o.estimated_ready_at,'arrived',o.arrived_at is not null,
    'components',(select jsonb_agg(jsonb_build_object('id',id,'name',product_name,'category',category_slug,'quantity',quantity)) from churru_private.order_components where order_id=o.id))
    order by case when (select queue_policy from churru_private.business_settings)='created_at' then o.created_at else o.accepted_at end,o.order_number)
    from churru_private.orders o where o.status='confirmed'),'[]'),
    'batches',coalesce((select jsonb_agg(to_jsonb(b)||jsonb_build_object('items',(select jsonb_agg(to_jsonb(i)) from churru_private.kitchen_batch_items i where batch_id=b.id))) from churru_private.kitchen_batches b where b.completed_at is null),'[]'),
    'capacity',(select jsonb_build_object('basket_count',basket_count,'basket_capacity',basket_capacity,'cook_seconds',cook_seconds,'recovery_seconds',recovery_seconds,'pack_seconds',pack_seconds) from churru_private.business_settings));
end $$;
create function api.admin_get_pickups()
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff(array['owner','admin','pickup']);
  return coalesce((select jsonb_agg(jsonb_build_object('order_id',o.id,'order_number',o.order_number,'kitchen_status',o.kitchen_status,
    'arrived_at',o.arrived_at,'vehicle_description',o.vehicle_description,'ready_at',o.ready_at,'payment_method',o.payment_method,
    'balance_due_cents',churru_private.balance(o.id)->'balance_due_cents') order by o.arrived_at nulls last,o.ready_at nulls last)
    from churru_private.orders o where o.status='confirmed' and (o.kitchen_status='ready' or o.arrived_at is not null)),'[]');
end $$;
create function api.admin_list_customers(p_search text default null,p_limit integer default 50,p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$ begin
  perform churru_private.require_staff();
  if p_limit is null or p_limit not between 1 and 200 or p_offset is null or p_offset<0 then raise exception 'Invalid pagination'; end if;
  return coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('completed_orders',(select count(*) from churru_private.orders where customer_id=c.id and status='completed'),
    'total_spend_cents',(select coalesce(sum(total_cents),0) from churru_private.orders where customer_id=c.id and status='completed')) order by c.created_at desc)
    from (select * from churru_private.customers where p_search is null or whatsapp_phone ilike '%'||p_search||'%' or name ilike '%'||p_search||'%' order by created_at desc,id limit p_limit offset p_offset) c),'[]');
end $$;
-- Bounded read-only administrative modules; no SQL identifiers come from callers.
create function api.admin_list_records(p_module text,p_limit integer default 100,p_offset integer default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_table text; v_sort text; v_result jsonb; begin
  perform churru_private.require_staff();
  if p_limit is null or p_limit not between 1 and 500 or p_offset is null or p_offset<0 then raise exception 'Invalid pagination'; end if;
  select x.tbl,x.sort into v_table,v_sort from (values
    ('payments','payment_receipts','verified_at'),('declarations','payment_declarations','declared_at'),('issues','order_issues','created_at'),
    ('refunds','refunds','created_at'),('plans','production_plans','local_date'),('production','production_runs','produced_at'),
    ('suppliers','suppliers','name'),('purchases','purchases','purchased_on'),('purchase_items','purchase_items','id'),
    ('expenses','expenses','spent_on'),('notifications','notification_outbox','created_at'),('audit','audit_log','created_at')) x(module,tbl,sort) where x.module=p_module;
  if v_table is null then raise exception 'Unknown administrative module'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from churru_private.%I order by %I desc, id limit $1 offset $2) t',v_table,v_sort)
    into v_result using p_limit,p_offset;
  return v_result;
end $$;
create function api.admin_get_reports(p_from date,p_until date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz; v_end timestamptz; v_sales bigint; v_tax bigint; v_cogs bigint; v_waste bigint; v_expenses bigint; v_receipts bigint; v_refunds bigint;
  v_sale_refunds bigint; v_total integer; v_new integer; v_repeat integer; begin
  perform churru_private.require_staff();
  if p_from is null or p_until is null or p_until<p_from or p_until-p_from>366 then raise exception 'Reports require a date range of at most 367 days'; end if;
  v_start:=p_from::timestamp at time zone 'America/Los_Angeles'; v_end:=(p_until+1)::timestamp at time zone 'America/Los_Angeles';
  select coalesce(sum(subtotal_cents),0),coalesce(sum(tax_cents),0),coalesce(sum(cost_cents),0),count(*) into v_sales,v_tax,v_cogs,v_total
    from churru_private.orders where status='completed' and completed_at>=v_start and completed_at<v_end;
  select coalesce(sum(amount_cents),0) into v_receipts from churru_private.payment_receipts where verified_at>=v_start and verified_at<v_end;
  select coalesce(sum(amount_cents),0) into v_refunds from churru_private.refunds where created_at>=v_start and created_at<v_end;
  -- Refund excess funds first. Only the remaining amount reduces earned revenue;
  -- cancelled orders never generated sales. Exclude the tax share of a sale refund.
  with r as (select f.*,coalesce(sum(f.amount_cents) over(partition by f.order_id order by f.created_at,f.id rows between unbounded preceding and 1 preceding),0) before_refund
    from churru_private.refunds f), totals as (select order_id,sum(amount_cents) received from churru_private.payment_receipts group by order_id)
  select coalesce(sum(round((greatest(r.before_refund+r.amount_cents-greatest(t.received-o.total_cents,0),0)-greatest(r.before_refund-greatest(t.received-o.total_cents,0),0))*o.subtotal_cents::numeric/o.total_cents)),0)
    into v_sale_refunds from r join totals t on t.order_id=r.order_id join churru_private.orders o on o.id=r.order_id
    where o.status='completed' and r.created_at>=v_start and r.created_at<v_end;
  select coalesce(sum(cost_cents),0) into v_waste from churru_private.orders where status in ('cancelled','no_show') and preparation_started_at is not null and completed_at>=v_start and completed_at<v_end;
  select v_waste+coalesce(sum(quantity::bigint*unit_cost_cents),0) into v_waste from churru_private.inventory_movements
    where order_id is null and kind in ('waste','internal_use') and created_at>=v_start and created_at<v_end;
  select coalesce(sum(amount_cents),0) into v_expenses from churru_private.expenses where spent_on between p_from and p_until;
  select count(*) into v_new from (select customer_id,min(completed_at) first_order from churru_private.orders where status='completed' group by customer_id) x where first_order>=v_start and first_order<v_end;
  select count(distinct customer_id) into v_repeat from churru_private.orders o where status='completed' and completed_at>=v_start and completed_at<v_end
    and exists(select 1 from churru_private.orders old where old.customer_id=o.customer_id and old.status='completed' and old.completed_at<o.completed_at);
  return jsonb_build_object('from',p_from,'until',p_until,'currency','USD','sales_ex_tax_cents',v_sales,'sale_refunds_ex_tax_cents',v_sale_refunds,'tax_on_sales_cents',v_tax,
    'cost_of_sales_cents',v_cogs,'waste_and_internal_use_cents',v_waste,'operating_expenses_cents',v_expenses,
    'net_profit_estimate_cents',v_sales-v_sale_refunds-v_cogs-v_waste-v_expenses,'cash_received_cents',v_receipts,'refunds_paid_cents',v_refunds,
    'completed_orders',v_total,'average_ticket_ex_tax_cents',case when v_total>0 then round(v_sales::numeric/v_total) else 0 end,
    'new_buyers',v_new,'repeat_buyers',v_repeat,
    'sales_by_channel',coalesce((select jsonb_agg(to_jsonb(x)) from (select source,count(*) orders,sum(subtotal_cents) sales_ex_tax_cents from churru_private.orders where status='completed' and completed_at>=v_start and completed_at<v_end group by source) x),'[]'),
    'products',coalesce((select jsonb_agg(to_jsonb(x)) from (select c.product_id,c.product_name,sum(c.quantity) units,sum(c.quantity::bigint*c.unit_cost_cents) cost_cents
      from churru_private.order_components c join churru_private.orders o on o.id=c.order_id where o.status='completed' and o.completed_at>=v_start and o.completed_at<v_end group by c.product_id,c.product_name order by units desc) x),'[]'),
    'hourly_demand',coalesce((select jsonb_agg(to_jsonb(x)) from (select extract(hour from created_at at time zone 'America/Los_Angeles')::integer local_hour,count(*) orders
      from churru_private.orders where created_at>=v_start and created_at<v_end group by 1 order by 1) x),'[]'),
    'funnel',coalesce((select jsonb_agg(to_jsonb(x)) from (select kind,count(*) events from churru_private.analytics_events where created_at>=v_start and created_at<v_end group by kind) x),'[]'),
    'timings', (select jsonb_build_object('average_confirmation_seconds',avg(extract(epoch from accepted_at-created_at)),
      'average_preparation_seconds',avg(extract(epoch from packing_at-preparation_started_at)),
      'average_pickup_seconds',avg(extract(epoch from delivered_at-ready_at))) from churru_private.orders where status='completed' and completed_at>=v_start and completed_at<v_end));
end $$;

create function api.admin_get_customer(p_customer uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c churru_private.customers; begin
  perform churru_private.require_staff(); select * into strict c from churru_private.customers where id=p_customer;
  return to_jsonb(c)||jsonb_build_object('metrics',(select jsonb_build_object('completed_orders',count(*),'total_spend_cents',coalesce(sum(total_cents),0),
    'average_ticket_cents',coalesce(round(avg(total_cents)),0),'first_purchase_at',min(completed_at),'last_purchase_at',max(completed_at)) from churru_private.orders where customer_id=c.id and status='completed'),
    'no_shows',(select count(*) from churru_private.orders where customer_id=c.id and status='no_show'),
    'cancellations',(select count(*) from churru_private.orders where customer_id=c.id and status='cancelled'),
    'usual_products',coalesce((select jsonb_agg(to_jsonb(x)) from (select cp.product_id,cp.product_name,sum(cp.quantity) units from churru_private.order_components cp join churru_private.orders o on o.id=cp.order_id
      where o.customer_id=c.id and o.status='completed' group by cp.product_id,cp.product_name order by units desc limit 10) x),'[]'),
    'recent_orders',coalesce((select jsonb_agg(to_jsonb(o) order by created_at desc) from (select * from churru_private.orders where customer_id=c.id order by created_at desc limit 50) o),'[]'));
end $$;
create function api.admin_get_dashboard()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_date date:=(now() at time zone 'America/Los_Angeles')::date; begin
  perform churru_private.require_staff();
  return jsonb_build_object('business',api.get_menu()->'business','today',api.admin_get_reports(v_date,v_date),
    'active_orders',(select count(*) from churru_private.orders where status in ('awaiting_payment','payment_review','confirmed')),
    'payments_to_verify',(select count(*) from churru_private.payment_declarations where status='pending'),
    'ready_for_pickup',(select count(*) from churru_private.orders where status='confirmed' and kitchen_status='ready'),
    'customers_waiting',(select count(*) from churru_private.orders where status='confirmed' and arrived_at is not null),
    'open_issues',(select count(*) from churru_private.order_issues where resolved_at is null),
    'notifications_needing_review',(select count(*) from churru_private.notification_outbox where status='uncertain' or (status='failed' and attempts>=5)));
end $$;

-- Finalize every function explicitly; no API role may SET ROLE to the executor.
grant create on schema api, churru_private to churru_api_owner;
grant execute on all functions in schema churru_private to churru_api_owner;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature,n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('api','churru_private') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role',f.signature);
    execute format('alter function %s owner to churru_api_owner',f.signature);
    if f.nspname='api' then
      if f.proname in ('get_menu','quote_cart','create_cart','get_order_tracking') then
        execute format('grant execute on function %s to anon, authenticated, service_role',f.signature);
      elsif f.proname like 'bot\_%' escape '\' or f.proname like 'worker\_%' escape '\' then
        execute format('grant execute on function %s to service_role',f.signature);
      elsif f.proname like 'admin\_%' escape '\' then
        execute format('grant execute on function %s to authenticated',f.signature);
      else raise exception 'Unclassified API function: %',f.signature; end if;
    end if;
  end loop;
end $$;
revoke create on schema api,churru_private from churru_api_owner;
revoke all on all tables in schema churru_private from public,anon,authenticated,service_role;
revoke all on all sequences in schema churru_private from public,anon,authenticated,service_role;
