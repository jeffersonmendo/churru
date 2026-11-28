-- Run ONLY through a trusted database connection after creating the owner in
-- Supabase Auth. There is deliberately no public administrator signup RPC.
-- Example: psql "$DATABASE_URL" -v user_id="<auth-user-uuid>" -f scripts/provision_admin.sql
\set ON_ERROR_STOP on
\if :{?user_id}
  insert into churru_private.admin_members(user_id,role,active)
  select id,'owner',true from auth.users where id=:'user_id'::uuid
  on conflict(user_id) do update set role='owner',active=true;
  select user_id,role,active from churru_private.admin_members where user_id=:'user_id'::uuid;
\else
  \echo 'Pass -v user_id=<existing Supabase Auth user UUID>'
  \quit 1
\endif
