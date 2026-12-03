-- Private invalidations, not table replication: no order, payment, customer,
-- inventory or tracking-link data ever travels over this channel.
create function api.admin_can_receive_updates(p_topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_topic='churru:staff:updates' and exists (
    select 1 from churru_private.admin_members
    where user_id=churru_private.uid() and active and role in ('owner','admin','kitchen','pickup')
  )
$$;
grant create on schema api to churru_api_owner;
alter function api.admin_can_receive_updates(text) owner to churru_api_owner;
revoke create on schema api from churru_api_owner;
revoke all on function api.admin_can_receive_updates(text) from public,anon,authenticated,service_role;
grant execute on function api.admin_can_receive_updates(text) to authenticated;

create policy "Active staff receive workspace invalidations"
on realtime.messages for select to authenticated
using (extension='broadcast' and (select api.admin_can_receive_updates(realtime.topic())));

-- Like the existing tracking bridge, this narrowly scoped function is owned by
-- the migration role to call Supabase-managed realtime.send. It accepts no input.
create function churru_private.broadcast_staff_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- A business command may write many tables. Emit once per transaction, after
  -- commit, and let the browser coalesce consecutive transactions as well.
  if current_setting('churru.staff_change_sent',true) is distinct from 'true' then
    perform realtime.send('{"refresh":true}'::jsonb,'changed','churru:staff:updates',true);
    perform set_config('churru.staff_change_sent','true',true);
  end if;
  return null;
exception when others then
  -- Realtime availability must never roll back a sale or received payment.
  raise warning 'Staff realtime invalidation failed: %',sqlerrm;
  return null;
end $$;
revoke all on function churru_private.broadcast_staff_change() from public,anon,authenticated,service_role;

do $$ declare v_table text; begin
  foreach v_table in array array[
    'orders','order_components','payment_declarations','payment_receipts','refunds','order_issues',
    'stock','kitchen_batches','kitchen_batch_items','production_plans','production_runs',
    'products','categories','combos','combo_groups','combo_options','combo_consumables',
    'customers','suppliers','purchases','purchase_items','expenses','notification_outbox',
    'business_settings','business_hours','schedule_exceptions','payment_methods','message_templates',
    'admin_members','audit_log'
  ] loop
    execute format('create trigger staff_workspace_changed after insert or update or delete on churru_private.%I for each statement execute function churru_private.broadcast_staff_change()',v_table);
  end loop;
end $$;
notify pgrst,'reload schema';
