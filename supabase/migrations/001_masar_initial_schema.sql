-- Masar Initial Hardened PostgreSQL Schema, RLS Policies, Atomic RPCs & Storage
-- Security invariants:
-- 1) RLS enabled on every table in public schema.
-- 2) Private SECURITY DEFINER helpers live in non-exposed `masar_private` schema with `SET search_path = ''`.
-- 3) No `auth.role()`, no `user_metadata` auth checks; every policy uses `TO authenticated` + `(select auth.uid())`.
-- 4) UPDATE policies always define both `USING` and `WITH CHECK`.
-- 5) Claim secrets & legacy migration emails are completely inaccessible to clients (RPC-only).

create schema if not exists masar_private;
revoke all on schema masar_private from public, anon, authenticated;
grant usage on schema masar_private to service_role;

-- ---------------------------------------------------------------------------
-- 1. Core Tables
-- ---------------------------------------------------------------------------

create table if not exists public.admin_config (
  id smallint primary key check (id = 1),
  owner_uid uuid not null,
  admin_uids uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.app_config (
  key text primary key check (key ~ '^[a-z0-9_]{2,64}$'),
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.app_config (key, value)
values
  ('claim_policy', '{"requireClaimCode": false}'::jsonb),
  ('leaderboard_privacy', '{"peersHidden": false}'::jsonb)
on conflict (key) do nothing;

create table if not exists public.public_catalog (
  id smallint primary key check (id = 1),
  payload jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.public_leaderboard (
  id smallint primary key check (id = 1),
  payload jsonb not null,
  peers_hidden boolean not null default false,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_leaderboard (
  id smallint primary key check (id = 1),
  payload jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.student_grades (
  university_id text primary key check (university_id ~ '^[A-Z0-9]{4,15}$'),
  owner_uid uuid,
  claimed_uid uuid unique,
  claimed_at timestamptz,
  payload jsonb not null,
  synced_at timestamptz not null default now()
);
create index if not exists student_grades_claimed_uid_idx on public.student_grades (claimed_uid);

create table if not exists public.student_grade_links (
  user_id uuid primary key,
  university_id text not null unique check (university_id ~ '^[A-Z0-9]{4,15}$'),
  claimed_at timestamptz not null default now()
);

create table if not exists public.student_claim_secrets (
  university_id text primary key check (university_id ~ '^[A-Z0-9]{4,15}$'),
  claim_code text not null check (length(claim_code) between 4 and 64),
  claimed_by_uid uuid,
  claimed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_states (
  user_id uuid primary key,
  payload jsonb not null,
  device_name text not null default '' check (length(device_name) <= 120),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_drive_manifests (
  user_id uuid primary key,
  payload jsonb not null,
  manifest_version integer not null default 1,
  file_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_files (
  user_id uuid not null,
  file_id text not null check (file_id ~ '^f_[a-f0-9]{12,24}$'),
  storage_path text not null check (length(storage_path) <= 240),
  name text not null check (length(name) <= 240),
  mime_type text not null check (length(mime_type) <= 120),
  byte_size integer not null default 0 check (byte_size >= 0 and byte_size <= 10485760),
  updated_at timestamptz not null default now(),
  primary key (user_id, file_id)
);

create table if not exists public.user_presence (
  user_id uuid primary key,
  display_name text not null default '' check (length(display_name) <= 120),
  email text not null default '' check (length(email) <= 160),
  app_build text not null default '' check (length(app_build) <= 40),
  device_type text not null default '' check (length(device_type) <= 40),
  catalog_version integer not null default 0,
  enrolled_count integer not null default 0,
  enrolled_course_ids text[] not null default '{}' check (coalesce(array_length(enrolled_course_ids, 1), 0) <= 60),
  enrolled_course_names text[] not null default '{}' check (coalesce(array_length(enrolled_course_names, 1), 0) <= 60),
  has_university_id boolean not null default false,
  last_force_update_token text not null default '' check (length(last_force_update_token) <= 80),
  last_force_update_at text not null default '' check (length(last_force_update_at) <= 40),
  last_seen_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_sync_error text not null default '' check (length(last_sync_error) <= 240),
  diag_note text not null default '' check (length(diag_note) <= 600)
);

create table if not exists public.legacy_user_migration (
  email text primary key check (email = lower(email) and length(email) <= 180),
  university_id text check (university_id is null or university_id = '' or university_id ~ '^[A-Z0-9]{4,15}$'),
  firebase_uid text not null default '' check (length(firebase_uid) <= 160),
  migrated_uid uuid,
  migrated_at timestamptz,
  created_at timestamptz not null default now()
);

-- Enable RLS on ALL tables in public
alter table public.admin_config enable row level security;
alter table public.app_config enable row level security;
alter table public.public_catalog enable row level security;
alter table public.public_leaderboard enable row level security;
alter table public.admin_leaderboard enable row level security;
alter table public.student_grades enable row level security;
alter table public.student_grade_links enable row level security;
alter table public.student_claim_secrets enable row level security;
alter table public.user_states enable row level security;
alter table public.user_drive_manifests enable row level security;
alter table public.user_files enable row level security;
alter table public.user_presence enable row level security;
alter table public.legacy_user_migration enable row level security;

-- Lock down direct API grants on internal/secret tables
revoke all on public.student_claim_secrets from public, anon, authenticated;
revoke all on public.legacy_user_migration from public, anon, authenticated;
revoke all on public.admin_leaderboard from public, anon;
revoke all on public.admin_config from public, anon;
revoke all on public.app_config from public, anon;
revoke all on public.public_catalog from public, anon;
revoke all on public.public_leaderboard from public, anon;
revoke all on public.student_grades from public, anon;
revoke all on public.student_grade_links from public, anon;
revoke all on public.user_states from public, anon;
revoke all on public.user_drive_manifests from public, anon;
revoke all on public.user_files from public, anon;
revoke all on public.user_presence from public, anon;

grant select, insert, update, delete on public.admin_config to authenticated;
grant select, insert, update, delete on public.app_config to authenticated;
grant select, insert, update, delete on public.public_catalog to authenticated;
grant select, insert, update, delete on public.public_leaderboard to authenticated;
grant select, insert, update, delete on public.admin_leaderboard to authenticated;
grant select, insert, update, delete on public.student_grades to authenticated;
grant select, delete on public.student_grade_links to authenticated;
grant select, insert, update, delete on public.user_states to authenticated;
grant select, insert, update, delete on public.user_drive_manifests to authenticated;
grant select, insert, update, delete on public.user_files to authenticated;
grant select, insert, update, delete on public.user_presence to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Private Security Helper Functions (non-exposed schema)
-- ---------------------------------------------------------------------------

create or replace function masar_private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.admin_config ac
      where ac.id = 1
        and ac.owner_uid = (select auth.uid())
    );
$$;

create or replace function masar_private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.admin_config ac
      where ac.id = 1
        and (
          ac.owner_uid = (select auth.uid())
          or (select auth.uid()) = any(ac.admin_uids)
        )
    );
$$;

create or replace function masar_private.is_verified_student()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
        and (
          coalesce(u.raw_app_meta_data->>'provider', '') = 'google'
          or (u.raw_app_meta_data->'providers') ? 'google'
        )
    );
$$;

revoke execute on function masar_private.is_owner() from public, anon, authenticated;
revoke execute on function masar_private.is_admin() from public, anon, authenticated;
revoke execute on function masar_private.is_verified_student() from public, anon, authenticated;
grant usage on schema masar_private to authenticated;
grant execute on function masar_private.is_owner() to authenticated;
grant execute on function masar_private.is_admin() to authenticated;
grant execute on function masar_private.is_verified_student() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Row-Level Security Policies
-- ---------------------------------------------------------------------------

create policy admin_config_select_admin on public.admin_config
  for select to authenticated
  using ((select masar_private.is_admin()));

create policy admin_config_update_owner on public.admin_config
  for update to authenticated
  using ((select masar_private.is_owner()))
  with check ((select masar_private.is_owner()) and id = 1 and coalesce(array_length(admin_uids, 1), 0) <= 5);

create policy admin_config_bootstrap_first_owner on public.admin_config
  for insert to authenticated
  with check (id = 1 and owner_uid = (select auth.uid()));

create policy app_config_select_auth on public.app_config
  for select to authenticated
  using ((select auth.uid()) is not null);

create policy app_config_insert_admin on public.app_config
  for insert to authenticated
  with check ((select masar_private.is_admin()));

create policy app_config_update_admin on public.app_config
  for update to authenticated
  using ((select masar_private.is_admin()))
  with check ((select masar_private.is_admin()));

create policy app_config_delete_admin on public.app_config
  for delete to authenticated
  using ((select masar_private.is_admin()));

create policy public_catalog_select_auth on public.public_catalog
  for select to authenticated
  using ((select auth.uid()) is not null);

create policy public_catalog_write_admin on public.public_catalog
  for insert to authenticated
  with check ((select masar_private.is_admin()) and id = 1);

create policy public_catalog_update_admin on public.public_catalog
  for update to authenticated
  using ((select masar_private.is_admin()))
  with check ((select masar_private.is_admin()) and id = 1);

create policy public_catalog_delete_admin on public.public_catalog
  for delete to authenticated
  using ((select masar_private.is_admin()));

create policy public_leaderboard_select_auth on public.public_leaderboard
  for select to authenticated
  using ((select auth.uid()) is not null);

create policy public_leaderboard_write_admin on public.public_leaderboard
  for insert to authenticated
  with check ((select masar_private.is_admin()) and id = 1);

create policy public_leaderboard_update_admin on public.public_leaderboard
  for update to authenticated
  using ((select masar_private.is_admin()))
  with check ((select masar_private.is_admin()) and id = 1);

create policy public_leaderboard_delete_admin on public.public_leaderboard
  for delete to authenticated
  using ((select masar_private.is_admin()));

create policy admin_leaderboard_select_admin on public.admin_leaderboard
  for select to authenticated
  using ((select masar_private.is_admin()));

create policy admin_leaderboard_insert_admin on public.admin_leaderboard
  for insert to authenticated
  with check ((select masar_private.is_admin()) and id = 1);

create policy admin_leaderboard_update_admin on public.admin_leaderboard
  for update to authenticated
  using ((select masar_private.is_admin()))
  with check ((select masar_private.is_admin()) and id = 1);

create policy admin_leaderboard_delete_admin on public.admin_leaderboard
  for delete to authenticated
  using ((select masar_private.is_admin()));

create policy student_grades_select_self_or_admin on public.student_grades
  for select to authenticated
  using (
    (select masar_private.is_admin())
    or (
      claimed_uid = (select auth.uid())
      and exists (
        select 1 from public.student_grade_links l
        where l.user_id = (select auth.uid())
          and l.university_id = student_grades.university_id
      )
    )
  );

create policy student_grades_insert_admin on public.student_grades
  for insert to authenticated
  with check ((select masar_private.is_admin()));

create policy student_grades_update_admin on public.student_grades
  for update to authenticated
  using ((select masar_private.is_admin()))
  with check ((select masar_private.is_admin()));

create policy student_grades_delete_admin on public.student_grades
  for delete to authenticated
  using ((select masar_private.is_admin()));

create policy student_grade_links_select_self_or_admin on public.student_grade_links
  for select to authenticated
  using (user_id = (select auth.uid()) or (select masar_private.is_admin()));

create policy student_grade_links_delete_admin on public.student_grade_links
  for delete to authenticated
  using ((select masar_private.is_admin()));

create policy user_states_select_self on public.user_states
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy user_states_insert_self on public.user_states
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy user_states_update_self on public.user_states
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy user_states_delete_self on public.user_states
  for delete to authenticated
  using (user_id = (select auth.uid()));

create policy user_drive_manifests_select_self on public.user_drive_manifests
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy user_drive_manifests_insert_self on public.user_drive_manifests
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy user_drive_manifests_update_self on public.user_drive_manifests
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy user_drive_manifests_delete_self on public.user_drive_manifests
  for delete to authenticated
  using (user_id = (select auth.uid()));

create policy user_files_select_self on public.user_files
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy user_files_insert_self on public.user_files
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy user_files_update_self on public.user_files
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy user_files_delete_self on public.user_files
  for delete to authenticated
  using (user_id = (select auth.uid()));

create policy user_presence_select_self_or_admin on public.user_presence
  for select to authenticated
  using (user_id = (select auth.uid()) or (select masar_private.is_admin()));

create policy user_presence_insert_self on public.user_presence
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy user_presence_update_self on public.user_presence
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy user_presence_delete_self_or_admin on public.user_presence
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select masar_private.is_admin()));

-- ---------------------------------------------------------------------------
-- 4. Atomic Server-Side RPCs
-- ---------------------------------------------------------------------------

create or replace function public.get_my_admin_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_is_owner boolean := false;
  v_is_admin boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('isAdmin', false, 'isOwner', false);
  end if;
  select
    (ac.owner_uid = v_uid),
    (ac.owner_uid = v_uid or v_uid = any(ac.admin_uids))
  into v_is_owner, v_is_admin
  from public.admin_config ac
  where ac.id = 1;

  return jsonb_build_object(
    'isAdmin', coalesce(v_is_admin, false),
    'isOwner', coalesce(v_is_owner, false)
  );
end;
$$;

create or replace function public.claim_student_grade(
  p_university_id text,
  p_claim_code text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sid text := upper(regexp_replace(coalesce(p_university_id, ''), '[^A-Za-z0-9]', '', 'g'));
  v_code text := upper(trim(coalesce(p_claim_code, '')));
  v_is_admin boolean := false;
  v_existing_link text;
  v_grade record;
  v_require_code boolean := false;
  v_secret record;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED', 'error', 'سجّل الدخول أولاً.');
  end if;

  if v_sid !~ '^[A-Z0-9]{4,15}$' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ID', 'error', 'الرقم الجامعي غير صالح.');
  end if;

  v_is_admin := masar_private.is_admin();

  if v_is_admin then
    select * into v_grade from public.student_grades where university_id = v_sid;
    if not found then
      return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'لا توجد درجات لهذا الرقم الجامعي بعد.');
    end if;
    return jsonb_build_object('ok', true, 'universityId', v_sid, 'adminPreview', true, 'payload', v_grade.payload);
  end if;

  if not masar_private.is_verified_student() then
    return jsonb_build_object('ok', false, 'code', 'GOOGLE_REQUIRED', 'error', 'يرجى تسجيل الدخول بحساب Google موثّق لربط الرقم الجامعي.');
  end if;

  select l.university_id into v_existing_link
  from public.student_grade_links l
  where l.user_id = v_uid
  for update;

  if found then
    if v_existing_link <> v_sid then
      return jsonb_build_object(
        'ok', false,
        'code', 'ALREADY_LINKED_OTHER',
        'linkedUniversityId', v_existing_link,
        'error', 'حسابك مرتبط بالفعل بالرقم الجامعي ' || v_existing_link || ' ولا يمكن تغييره.'
      );
    end if;
    select * into v_grade from public.student_grades where university_id = v_sid;
    return jsonb_build_object('ok', true, 'universityId', v_sid, 'alreadyLinked', true, 'payload', coalesce(v_grade.payload, '{}'::jsonb));
  end if;

  select * into v_grade
  from public.student_grades
  where university_id = v_sid
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'لا توجد درجات منشورة لهذا الرقم الجامعي بعد.');
  end if;

  if v_grade.claimed_uid is not null and v_grade.claimed_uid <> v_uid then
    return jsonb_build_object(
      'ok', false,
      'code', 'ID_ALREADY_CLAIMED',
      'error', 'هذا الرقم الجامعي مرتبط بحساب جوجل آخر — تواصل مع الأدمن إذا كان هناك خطأ.'
    );
  end if;

  select coalesce((c.value->>'requireClaimCode')::boolean, false) into v_require_code
  from public.app_config c
  where c.key = 'claim_policy';

  if coalesce(v_require_code, false) then
    if v_code = '' then
      return jsonb_build_object('ok', false, 'code', 'CLAIM_CODE_REQUIRED', 'error', 'أدخل كود التفعيل السري المسلّم لك من الأدمن.');
    end if;
    select * into v_secret
    from public.student_claim_secrets
    where university_id = v_sid
    for update;

    if not found or upper(trim(v_secret.claim_code)) <> v_code then
      return jsonb_build_object('ok', false, 'code', 'INVALID_CLAIM_CODE', 'error', 'كود التفعيل السري غير صحيح.');
    end if;
    if v_secret.claimed_by_uid is not null and v_secret.claimed_by_uid <> v_uid then
      return jsonb_build_object('ok', false, 'code', 'CLAIM_CODE_USED', 'error', 'تم استخدام كود التفعيل من قبل.');
    end if;

    update public.student_claim_secrets
    set claimed_by_uid = v_uid, claimed_at = now(), updated_at = now()
    where university_id = v_sid;
  end if;

  update public.student_grades
  set claimed_uid = v_uid, claimed_at = now()
  where university_id = v_sid;

  insert into public.student_grade_links (user_id, university_id, claimed_at)
  values (v_uid, v_sid, now());

  return jsonb_build_object('ok', true, 'universityId', v_sid, 'payload', v_grade.payload);
end;
$$;

create or replace function public.admin_unlink_student_grade(p_university_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sid text := upper(regexp_replace(coalesce(p_university_id, ''), '[^A-Za-z0-9]', '', 'g'));
  v_old_uid uuid;
begin
  if not masar_private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرح — للأدمن فقط.');
  end if;
  if v_sid !~ '^[A-Z0-9]{4,15}$' then
    return jsonb_build_object('ok', false, 'error', 'الرقم الجامعي غير صالح.');
  end if;

  select claimed_uid into v_old_uid
  from public.student_grades
  where university_id = v_sid
  for update;

  update public.student_grades
  set claimed_uid = null, claimed_at = null
  where university_id = v_sid;

  delete from public.student_grade_links
  where university_id = v_sid or (v_old_uid is not null and user_id = v_old_uid);

  update public.student_claim_secrets
  set claimed_by_uid = null, claimed_at = null, updated_at = now()
  where university_id = v_sid;

  return jsonb_build_object('ok', true, 'universityId', v_sid, 'unlinkedUid', v_old_uid);
end;
$$;

create or replace function public.claim_legacy_migration()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_mig record;
  v_sid text;
  v_grade record;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'migrated', false);
  end if;

  select lower(u.email) into v_email
  from auth.users u
  where u.id = v_uid
    and u.email_confirmed_at is not null;

  if v_email is null or v_email = '' then
    return jsonb_build_object('ok', true, 'migrated', false);
  end if;

  select * into v_mig
  from public.legacy_user_migration
  where email = v_email
  for update;

  if not found or v_mig.migrated_uid is not null then
    return jsonb_build_object('ok', true, 'migrated', false);
  end if;

  v_sid := upper(trim(coalesce(v_mig.university_id, '')));
  if v_sid ~ '^[A-Z0-9]{4,15}$'
     and not exists (select 1 from public.student_grade_links where user_id = v_uid)
     and not masar_private.is_admin() then
    select * into v_grade from public.student_grades where university_id = v_sid for update;
    if found and (v_grade.claimed_uid is null or v_grade.claimed_uid = v_uid) then
      update public.student_grades
      set claimed_uid = v_uid, claimed_at = now()
      where university_id = v_sid;
      insert into public.student_grade_links (user_id, university_id, claimed_at)
      values (v_uid, v_sid, now())
      on conflict do nothing;
    end if;
  end if;

  update public.legacy_user_migration
  set migrated_uid = v_uid, migrated_at = now()
  where email = v_email;

  return jsonb_build_object('ok', true, 'migrated', true, 'universityId', nullif(v_sid, ''));
end;
$$;

create or replace function public.admin_upsert_claim_secrets(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_sid text;
  v_code text;
  v_cnt integer := 0;
begin
  if not masar_private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرح — للأدمن فقط.');
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_sid := upper(regexp_replace(coalesce(v_item->>'universityId', ''), '[^A-Za-z0-9]', '', 'g'));
    v_code := upper(trim(coalesce(v_item->>'claimCode', '')));
    if v_sid ~ '^[A-Z0-9]{4,15}$' and length(v_code) between 4 and 64 then
      insert into public.student_claim_secrets (university_id, claim_code, updated_at)
      values (v_sid, v_code, now())
      on conflict (university_id) do update
      set claim_code = excluded.claim_code, updated_at = now();
      v_cnt := v_cnt + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'upserted', v_cnt);
end;
$$;

create or replace function public.admin_upsert_legacy_migrations(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_email text;
  v_sid text;
  v_fb text;
  v_cnt integer := 0;
begin
  if not masar_private.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'غير مصرح — للأدمن فقط.');
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_email := lower(trim(coalesce(v_item->>'email', '')));
    v_sid := upper(regexp_replace(coalesce(v_item->>'universityId', ''), '[^A-Za-z0-9]', '', 'g'));
    v_fb := trim(coalesce(v_item->>'firebaseUid', ''));
    if v_email <> '' and v_email like '%@%' and length(v_email) <= 180 then
      insert into public.legacy_user_migration (email, university_id, firebase_uid)
      values (v_email, nullif(v_sid, ''), left(v_fb, 160))
      on conflict (email) do update
      set university_id = coalesce(excluded.university_id, legacy_user_migration.university_id),
          firebase_uid = coalesce(nullif(excluded.firebase_uid, ''), legacy_user_migration.firebase_uid);
      v_cnt := v_cnt + 1;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'upserted', v_cnt);
end;
$$;

revoke all on function public.get_my_admin_status() from public, anon;
revoke all on function public.claim_student_grade(text, text) from public, anon;
revoke all on function public.admin_unlink_student_grade(text) from public, anon;
revoke all on function public.claim_legacy_migration() from public, anon;
revoke all on function public.admin_upsert_claim_secrets(jsonb) from public, anon;
revoke all on function public.admin_upsert_legacy_migrations(jsonb) from public, anon;

grant execute on function public.get_my_admin_status() to authenticated;
grant execute on function public.claim_student_grade(text, text) to authenticated;
grant execute on function public.admin_unlink_student_grade(text) to authenticated;
grant execute on function public.claim_legacy_migration() to authenticated;
grant execute on function public.admin_upsert_claim_secrets(jsonb) to authenticated;
grant execute on function public.admin_upsert_legacy_migrations(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Storage Bucket & Strict Per-User Policies
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit)
values ('user-files', 'user-files', false, 10485760)
on conflict (id) do nothing;

create policy user_files_storage_select on storage.objects
  for select to authenticated
  using (bucket_id = 'user-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy user_files_storage_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'user-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy user_files_storage_update on storage.objects
  for update to authenticated
  using (bucket_id = 'user-files' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'user-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy user_files_storage_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'user-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
