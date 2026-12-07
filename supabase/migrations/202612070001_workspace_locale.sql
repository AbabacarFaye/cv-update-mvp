create function public.read_workspace_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); profile public.profiles%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  select * into profile from public.profiles where user_id = actor;
  if not found then return jsonb_build_object('status', 'missing'); end if;
  if profile.state <> 'active' then return jsonb_build_object('status', 'unavailable'); end if;
  return jsonb_build_object('status', 'active', 'locale', profile.locale);
end;
$$;

create function public.set_workspace_locale(p_locale text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); profile public.profiles%rowtype;
begin
  if actor is null then raise exception 'authentication_required'; end if;
  if p_locale is null or p_locale not in ('fr', 'en') then raise exception 'invalid_locale'; end if;
  select * into profile from public.profiles where user_id = actor for update;
  if not found then return jsonb_build_object('status', 'missing'); end if;
  if profile.state <> 'active' then return jsonb_build_object('status', 'unavailable'); end if;
  if profile.locale <> p_locale then
    update public.profiles set locale = p_locale, updated_at = now() where user_id = actor;
  end if;
  return jsonb_build_object('status', 'active', 'locale', p_locale);
end;
$$;

revoke all on function public.read_workspace_profile() from public, anon;
revoke all on function public.set_workspace_locale(text) from public, anon;
grant execute on function public.read_workspace_profile() to authenticated;
grant execute on function public.set_workspace_locale(text) to authenticated;
