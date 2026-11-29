-- Confirmed published hours in America/Los_Angeles; Tuesday has no service window.
-- Informational only: the owner still opens/closes manually. Do not rewrite an
-- applied bootstrap or replace any operator schedule, including an intentional clear.
do $initialize_hours$
begin
  perform pg_advisory_xact_lock(hashtextextended('churru.catalog',0));
  if exists(select 1 from churru_private.business_hours)
    or exists(select 1 from churru_private.schedule_exceptions)
    or exists(select 1 from churru_private.audit_log where operation in ('set_hours','initialize_business_hours')) then
    return;
  end if;

  insert into churru_private.business_hours(weekday,opens_at,closes_at)
    select d.weekday,w.opens_at,w.closes_at
    from (values (0),(1),(3),(4),(5),(6)) as d(weekday)
    cross join (values (time '07:00',time '10:00'),(time '15:00',time '18:00')) as w(opens_at,closes_at);

  insert into churru_private.audit_log(actor_role,operation,entity_id,details)
    values('migration','initialize_business_hours','schedule',jsonb_build_object(
      'migration','20261128160000','windows',12,'timezone','America/Los_Angeles'));
end
$initialize_hours$;
