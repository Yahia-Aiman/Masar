-- Auto-Owner Bootstrap for Masar Supabase Migration
-- Allows the verified owner Google account to safely initialize public.admin_config (id = 1)
-- on first sign-in without exposing the email or allowing any other user to claim ownership.

create table if not exists masar_private.owner_bootstrap (
  email text primary key check (email = lower(email) and length(email) <= 180)
);
revoke all on table masar_private.owner_bootstrap from public, anon, authenticated;

insert into masar_private.owner_bootstrap (email)
values ('yahiaayman720@gmail.com')
on conflict (email) do nothing;

create or replace function public.ensure_owner_bootstrap()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'isOwner', false, 'isAdmin', false);
  end if;

  select lower(u.email) into v_email
  from auth.users u
  where u.id = v_uid
    and u.email_confirmed_at is not null;

  if v_email is not null and exists (
    select 1 from masar_private.owner_bootstrap ob where ob.email = v_email
  ) then
    insert into public.admin_config (id, owner_uid, admin_uids, updated_at)
    values (1, v_uid, '{}'::uuid[], now())
    on conflict (id) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'isOwner', coalesce(masar_private.is_owner(), false),
    'isAdmin', coalesce(masar_private.is_admin(), false)
  );
end;
$$;

revoke all on function public.ensure_owner_bootstrap() from public, anon;
grant execute on function public.ensure_owner_bootstrap() to authenticated;
