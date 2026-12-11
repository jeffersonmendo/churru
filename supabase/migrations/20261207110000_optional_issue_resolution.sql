-- Resolution notes are optional metadata; staff authorization and audit remain required.
create or replace function api.admin_resolve_issue(p_key text,p_issue uuid,p_resolution text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_order uuid; req jsonb:=jsonb_build_object('issue',p_issue,'resolution',p_resolution); prev jsonb; begin
  perform churru_private.require_staff(); prev:=churru_private.begin_command(p_key,'resolve_issue',req); if prev is not null then return prev; end if;
  update churru_private.order_issues set resolved_at=now(),resolution=nullif(trim(p_resolution),'') where id=p_issue and resolved_at is null returning order_id into v_order;
  if not found then raise exception 'Open issue unavailable'; end if;
  perform churru_private.order_event(v_order,'issue_resolved','Issue resolved');
  perform churru_private.audit('resolve_issue',p_issue::text,req);
  return churru_private.end_command(p_key,'resolve_issue',req,jsonb_build_object('issue_id',p_issue));
end $$;

notify pgrst,'reload schema';
