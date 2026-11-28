-- Supabase preloads pg_cron. No HTTP secret or service key is stored in SQL.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('churru-expire-reservations','* * * * *',
  $job$select churru_private.expire_reservations(100);$job$);
