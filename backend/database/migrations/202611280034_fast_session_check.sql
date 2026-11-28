-- Combine profile lookup, admitted session verification, and 5-minute activity touch into one RPC.
create function public.auth_admitted_context(p_user uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  prof jsonb;
  admitted boolean;
  dev record;
begin
  select to_jsonb(p) into prof
  from (
    select id, full_name, phone, role, blocked
    from public.profiles
    where id = p_user
  ) p;

  admitted := public.auth_has_session(p_user, p_session);
  if admitted then
    update public.device_sessions
      set last_active_at = now()
    where user_id = p_user
      and auth_session_id = p_session
      and last_active_at < now() - interval '5 minutes';
    return jsonb_build_object('profile', prof, 'admitted', true);
  end if;

  select revoked_at, expires_at, admitted_at into dev
  from public.device_sessions
  where user_id = p_user and auth_session_id = p_session;

  return jsonb_build_object(
    'profile', prof,
    'admitted', false,
    'device', case when dev is null then null else to_jsonb(dev) end
  );
end;
$$;

revoke all on function public.auth_admitted_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.auth_admitted_context(uuid, uuid) to service_role;
