begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
\ir fixtures/backend.inc
select set_config('test.image_audits',
  (select count(*)::text from churru_private.audit_log where operation='configure_business'), true);

-- Supabase's restricted postgres role cannot LOAD safeupdate in SQL tests.
-- Inspect the targeted write here; browser tests exercise the real HTTP guard.
select matches(pg_get_functiondef('churru_private.configure_business(jsonb)'::regprocedure),
  'where id = s.id', 'Configuration updates explicitly target the singleton key');
set local role authenticated;
select pg_temp.owner_claims();
select lives_ok($$select api.admin_configure_business('logo-safe-save',
  '{"public_content":{"headline":"Brand test","logo_url":"https://example.com/logo.png"}}')$$,
  'Brand content saves through the shared configuration command');
select lives_ok($$select api.admin_configure_business('logo-safe-save',
  '{"public_content":{"headline":"Brand test","logo_url":"https://example.com/logo.png"}}')$$,
  'Retrying the same logo save remains idempotent');
select lives_ok($$select api.admin_configure_business('logo-safe-remove',
  '{"public_content":{"headline":"Brand test","logo_url":null}}')$$,
  'A removed logo persists as null');
select lives_ok($$select api.admin_configure_business('settings-safe-save',
  '{"name":"Settings test","basket_count":3,"reservation_minutes":12}')$$,
  'Other settings use the same corrected singleton command');
reset role;
select is((select public_content->'logo_url' from churru_private.business_settings),
  'null'::jsonb, 'Removal clears the saved logo');
select is((select public_content->>'headline' from churru_private.business_settings),
  'Brand test', 'Logo removal preserves other submitted content');
select is((select count(*)::integer from churru_private.audit_log where operation='configure_business'),
  current_setting('test.image_audits')::integer + 3,
  'Successful commands keep audit attribution without duplicate retry records');
select ok(not has_function_privilege('authenticated', 'churru_private.configure_business(jsonb)', 'execute'),
  'The private command remains inaccessible to browser clients');
select * from finish();
rollback;
