begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
grant usage on schema extensions to anon,authenticated,service_role;
select no_plan();
\ir fixtures/backend.inc

set local role service_role;
set local request.jwt.claims = '{"role":"service_role"}';
select api.bot_receive_message('resolution-inbound','+15550000001',now());
select set_config('test.resolution_order',(pg_temp.checkout('resolution-order',repeat('r',43),'zelle')->>'order_id'),true);
reset role;
create temp table resolution_cases(label text,note text,issue uuid default gen_random_uuid());
insert into resolution_cases(label,note) values
  ('omitted',null),('null',null),('empty',''),('whitespace','   '),('note','  Checked at pickup  ');
grant select on resolution_cases to authenticated;
insert into churru_private.order_issues(id,order_id,kind,public_message)
  select issue,current_setting('test.resolution_order')::uuid,'other','Test issue' from resolution_cases;

set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"a0000000-0000-0000-0000-000000000004"}';
select throws_ok(format('select api.admin_resolve_issue(%L,%L)','unauthorized-resolution',
  (select issue from resolution_cases where label='omitted')),'42501','Staff permission required','Optional notes do not bypass staff authorization');
select pg_temp.owner_claims();
select lives_ok(format('select api.admin_resolve_issue(%L,%L%s)','resolve-'||label,issue,
  case when label='omitted' then '' else ','||quote_nullable(note) end),'Resolve with '||label||' note') from resolution_cases;
select lives_ok(format('select api.admin_resolve_issue(%L,%L)','resolve-omitted',
  (select issue from resolution_cases where label='omitted')),'Retry without a note remains idempotent');
select throws_ok(format('select api.admin_resolve_issue(%L,%L)','close-again',
  (select issue from resolution_cases where label='omitted')),'P0001','Open issue unavailable','A new command cannot close the same issue twice');
reset role;

select is((select count(*) from churru_private.order_issues where id in(select issue from resolution_cases) and resolved_at is not null),5::bigint,'All cases record a resolution timestamp');
select is((select count(*) from churru_private.order_issues where id in(select issue from resolution_cases where label<>'note') and resolution is null),4::bigint,'Blank notes remain absent, never fabricated');
select is((select resolution from churru_private.order_issues where id=(select issue from resolution_cases where label='note')),'Checked at pickup','Supplied notes are retained and trimmed');
select is((select count(*) from churru_private.order_events where order_id=current_setting('test.resolution_order')::uuid and event_type='issue_resolved'),5::bigint,'Each resolution emits one event, not another on retry');
select is((select count(*) from churru_private.audit_log where operation='resolve_issue' and entity_id in(select issue::text from resolution_cases)),5::bigint,'Each resolution retains an audit record');
select is((select status from churru_private.orders where id=current_setting('test.resolution_order')::uuid),'awaiting_payment','Resolving an issue does not verify payment or accept the order');
select * from finish();
rollback;
