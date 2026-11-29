-- PostgREST loads pg-safeupdate: even singleton writes must target their key.
-- Fix the shared command for business, brand, kitchen and policy settings without
-- disabling that protection or changing authorization, audit or idempotency.
create or replace function churru_private.configure_business(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s churru_private.business_settings;
begin
  if jsonb_typeof(p_patch) is distinct from 'object' then raise exception 'Invalid configuration patch'; end if;
  if exists(select 1 from jsonb_object_keys(p_patch) k where k not in ('name','operating_mode','launch_ready','tax_rate_bps','tax_inclusive','reservation_minutes','review_minutes',
    'tracking_hours','tracking_starts_at','queue_policy','basket_count','basket_capacity','cook_seconds','recovery_seconds','pack_seconds','max_wait_minutes','pickup_instructions','public_content')) then raise exception 'Unknown configuration field'; end if;
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  select * into strict s from churru_private.business_settings where id = true for update;
  s:=jsonb_populate_record(s,p_patch);
  if s.launch_ready and s.tax_rate_bps is null then raise exception 'Tax configuration must be confirmed before launch'; end if;
  update churru_private.business_settings set name=s.name,operating_mode=s.operating_mode,launch_ready=s.launch_ready,tax_rate_bps=s.tax_rate_bps,tax_inclusive=s.tax_inclusive,
    reservation_minutes=s.reservation_minutes,review_minutes=s.review_minutes,tracking_hours=s.tracking_hours,tracking_starts_at=s.tracking_starts_at,queue_policy=s.queue_policy,
    basket_count=s.basket_count,basket_capacity=s.basket_capacity,cook_seconds=s.cook_seconds,recovery_seconds=s.recovery_seconds,pack_seconds=s.pack_seconds,
    max_wait_minutes=s.max_wait_minutes,pickup_instructions=s.pickup_instructions,public_content=s.public_content,updated_at=now()
    where id = s.id;
  return jsonb_build_object('updated',true);
end $$;
