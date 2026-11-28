-- Minimal staff identity for the admin shell. No table access or editable JWT
-- metadata is used for authorization; every operation still checks its own role.
create function api.admin_get_session()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_role text; begin
  v_uid:=churru_private.require_staff(array['owner','admin','kitchen','pickup']);
  select role into strict v_role from churru_private.admin_members where user_id=v_uid and active;
  return jsonb_build_object('user_id',v_uid,'role',v_role);
end $$;
grant create on schema api to churru_api_owner;
alter function api.admin_get_session() owner to churru_api_owner;
revoke create on schema api from churru_api_owner;
revoke all on function api.admin_get_session() from public,anon,service_role;
grant execute on function api.admin_get_session() to authenticated;
