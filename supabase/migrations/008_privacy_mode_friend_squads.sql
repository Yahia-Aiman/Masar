-- Migration 008: Admin-Enforced Rank-Only Privacy Governance & Private Friend Squads
-- Dual Invite System: Shareable Code/Link (`?joinSquad=CODE`) + Blind Anti-Enumeration ID Invite.
--
-- Security invariants:
-- 1) Every new table has RLS enabled with strict `TO authenticated` policies using `(select ...)`.
-- 2) Inviters CANNOT raw-SELECT `friend_squad_invites` (prevents enumeration outside the blind RPC).
-- 3) Every `SECURITY DEFINER` RPC uses `SET search_path = ''`, fully-qualified references,
--    verifies `auth.uid() IS NOT NULL`, and has `REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated;`.
-- 4) `get_squad_leaderboard` verifies squad membership (or `is_super_admin()`), computes TRUE cohort
--    ranks across the entire published non-absent cohort FIRST, and returns ONLY squad members.
-- 5) `send_squad_invite_by_id` ALWAYS returns the exact same generic JSON response regardless of
--    whether the target ID exists, is unbound, is already a member, is in 24h cooldown, or is blocked.

-- ---------------------------------------------------------------------------
-- 1. Extend `public.app_settings` with Squad Governance Controls
-- ---------------------------------------------------------------------------
alter table public.app_settings
  add column if not exists squads_enabled boolean not null default true,
  add column if not exists max_squad_members int not null default 15
    check (max_squad_members between 2 and 100),
  add column if not exists max_squads_per_student int not null default 5
    check (max_squads_per_student between 1 and 50),
  add column if not exists max_pending_invites_per_squad int not null default 20
    check (max_pending_invites_per_squad between 1 and 100);

-- ---------------------------------------------------------------------------
-- 2. Private Friend Squads Tables
-- ---------------------------------------------------------------------------
create table if not exists public.friend_squads (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  term_id uuid not null references public.terms(id) on delete cascade,
  cohort_id uuid not null references public.cohorts(id) on delete cascade,
  owner_identity_id uuid not null references public.student_identities(id) on delete cascade,
  invite_code text not null unique check (invite_code ~ '^[A-Z0-9]{8,12}$'),
  invite_enabled boolean not null default true,
  max_members int not null default 15 check (max_members between 2 and 100),
  created_at timestamptz not null default now()
);

create index if not exists idx_friend_squads_term_cohort
  on public.friend_squads (term_id, cohort_id);
create index if not exists idx_friend_squads_owner
  on public.friend_squads (owner_identity_id);

create table if not exists public.friend_squad_members (
  squad_id uuid not null references public.friend_squads(id) on delete cascade,
  student_identity_id uuid not null references public.student_identities(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  consent_accepted_at timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (squad_id, student_identity_id)
);

create index if not exists idx_friend_squad_members_student
  on public.friend_squad_members (student_identity_id, squad_id);

create table if not exists public.friend_squad_invites (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references public.friend_squads(id) on delete cascade,
  inviter_identity_id uuid not null references public.student_identities(id) on delete cascade,
  target_identity_id uuid not null references public.student_identities(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'blocked', 'expired')),
  expires_at timestamptz not null default (now() + interval '7 days'),
  responded_at timestamptz null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_friend_squad_invites_pending
  on public.friend_squad_invites (squad_id, target_identity_id)
  where status = 'pending';

create index if not exists idx_friend_squad_invites_target
  on public.friend_squad_invites (target_identity_id, status, expires_at);
create index if not exists idx_friend_squad_invites_squad
  on public.friend_squad_invites (squad_id, status, created_at);
create index if not exists idx_friend_squad_invites_inviter
  on public.friend_squad_invites (inviter_identity_id);

-- ---------------------------------------------------------------------------
-- 3. Helpers & Strict RLS
-- ---------------------------------------------------------------------------
create or replace function masar_private.gen_squad_invite_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes text := pg_catalog.md5(pg_catalog.gen_random_uuid()::text || pg_catalog.clock_timestamp()::text);
  v_out text := '';
  v_idx int;
  i int;
begin
  for i in 1..8 loop
    v_idx := (('x' || substr(v_bytes, (i - 1) * 2 + 1, 2))::bit(8)::int % length(v_alpha)) + 1;
    v_out := v_out || substr(v_alpha, v_idx, 1);
  end loop;
  return v_out;
end;
$$;

revoke all on function masar_private.gen_squad_invite_code() from public, anon, authenticated;

create or replace function public.is_squad_member(p_squad_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.friend_squad_members fsm
    where fsm.squad_id = p_squad_id
      and fsm.student_identity_id = public.current_student_identity_id()
  );
$$;

revoke all on function public.is_squad_member(uuid) from public, anon;
grant execute on function public.is_squad_member(uuid) to authenticated;

alter table public.friend_squads enable row level security;
alter table public.friend_squad_members enable row level security;
alter table public.friend_squad_invites enable row level security;

revoke insert, update, delete on public.friend_squads from anon, authenticated;
revoke insert, update, delete on public.friend_squad_members from anon, authenticated;
revoke insert, update, delete on public.friend_squad_invites from anon, authenticated;
revoke select on public.friend_squads from anon;
revoke select on public.friend_squad_members from anon;
revoke select on public.friend_squad_invites from anon;

drop policy if exists friend_squads_select_member on public.friend_squads;
create policy friend_squads_select_member on public.friend_squads
  for select to authenticated
  using (public.is_squad_member(id) or (select public.is_super_admin()));

drop policy if exists friend_squads_delete_admin on public.friend_squads;
create policy friend_squads_delete_admin on public.friend_squads
  for delete to authenticated
  using ((select public.is_super_admin()));

drop policy if exists friend_squad_members_select_member on public.friend_squad_members;
create policy friend_squad_members_select_member on public.friend_squad_members
  for select to authenticated
  using (public.is_squad_member(squad_id) or (select public.is_super_admin()));

drop policy if exists friend_squad_invites_select_target on public.friend_squad_invites;
create policy friend_squad_invites_select_target on public.friend_squad_invites
  for select to authenticated
  using (
    target_identity_id = (select public.current_student_identity_id())
    or (select public.is_super_admin())
  );

-- ---------------------------------------------------------------------------
-- 4. Update `get_my_phase1_context()` with Squad Governance & Pending Count
-- ---------------------------------------------------------------------------
create or replace function public.get_my_phase1_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_term record;
  v_settings jsonb;
  v_offerings jsonb;
  v_is_super boolean := false;
  v_is_batch_admin boolean := false;
  v_si record;
  v_pending_invites int := 0;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select t.id, t.code, t.name, t.status, t.cohort_id, c.program_id, c.label as cohort_label
    into v_term
  from public.terms t
  join public.cohorts c on c.id = t.cohort_id
  order by (t.status = 'active') desc, t.created_at desc
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NO_ACTIVE_TERM', 'error', 'No active term found.');
  end if;

  v_is_super := public.is_super_admin();
  v_is_batch_admin := public.has_batch_admin_scope(v_term.cohort_id);

  select jsonb_build_object(
    'id', s.id,
    'cohort_id', s.cohort_id,
    'default_leaderboard_mode', s.default_leaderboard_mode,
    'min_courses_for_official_rank', s.min_courses_for_official_rank,
    'squads_enabled', s.squads_enabled,
    'max_squad_members', s.max_squad_members,
    'max_squads_per_student', s.max_squads_per_student,
    'max_pending_invites_per_squad', s.max_pending_invites_per_squad,
    'updated_at', s.updated_at
  )
  into v_settings
  from public.app_settings s
  where s.cohort_id = v_term.cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', co.id,
    'course_catalog_id', cc.id,
    'course_code', cc.course_code,
    'title', cc.title,
    'credits', cc.credits,
    'section_scope', co.section_scope,
    'legacy_catalog_course_id', co.legacy_catalog_course_id,
    'canonical_id', coalesce(
      (
        select ca.normalized_alias
        from public.course_aliases ca
        where ca.course_catalog_id = cc.id
          and ca.normalized_alias ~ '^[a-z0-9]+(-[a-z0-9]+)+$'
        order by length(ca.normalized_alias) asc
        limit 1
      ),
      lower(cc.course_code)
    ),
    'has_config', (cgc.course_offering_id is not null),
    'official_coursework_max', coalesce(cgc.official_coursework_max, 60),
    'official_final_max', coalesce(cgc.official_final_max, 40),
    'bonus_input_mode', coalesce(cgc.bonus_input_mode, 'merged'),
    'course_rank_metric', coalesce(cgc.course_rank_metric, 'raw'),
    'leaderboard_mode_override', cgc.leaderboard_mode_override,
    'is_default_fallback', coalesce(cgc.is_default_fallback, true),
    'coursework_components_json', coalesce(cgc.coursework_components_json, '[]'::jsonb),
    'graded_count', (
      select count(*)::int
      from public.grade_entries ge
      where ge.course_offering_id = co.id
        and ge.publish_status = 'published'
        and ge.is_absent = false
        and ge.raw_score is not null
    )
  ) order by cc.course_code), '[]'::jsonb)
  into v_offerings
  from public.course_offerings co
  join public.course_catalog cc on cc.id = co.course_catalog_id
  left join public.course_grade_configs cgc on cgc.course_offering_id = co.id
  where co.term_id = v_term.id
    and cc.deprecated_at is null;

  select si.id, si.university_id, si.is_anonymous, si.bound_at, si.section_group
    into v_si
  from public.student_identities si
  where si.bound_user_id = v_uid
  limit 1;

  if v_si.id is not null then
    select count(*)::int into v_pending_invites
    from public.friend_squad_invites fsi
    where fsi.target_identity_id = v_si.id
      and fsi.status = 'pending'
      and fsi.expires_at > now();
  end if;

  return jsonb_build_object(
    'ok', true,
    'active_term', jsonb_build_object(
      'id', v_term.id,
      'code', v_term.code,
      'name', v_term.name,
      'status', v_term.status,
      'cohort_id', v_term.cohort_id,
      'cohort_label', v_term.cohort_label,
      'program_id', v_term.program_id
    ),
    'app_settings', coalesce(v_settings, jsonb_build_object(
      'default_leaderboard_mode', 'rank_only',
      'min_courses_for_official_rank', null,
      'squads_enabled', true,
      'max_squad_members', 15,
      'max_squads_per_student', 5,
      'max_pending_invites_per_squad', 20
    )),
    'offerings', v_offerings,
    'viewer', jsonb_build_object(
      'user_id', v_uid,
      'is_super_admin', v_is_super,
      'has_batch_admin_scope', v_is_batch_admin,
      'student_identity_id', v_si.id,
      'university_id', v_si.university_id,
      'is_anonymous', coalesce(v_si.is_anonymous, false),
      'bound_at', v_si.bound_at,
      'section_group', coalesce(v_si.section_group, ''),
      'pending_squad_invites_count', v_pending_invites
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Friend Squads RPCs (13 SECURITY DEFINER functions)
-- ---------------------------------------------------------------------------

-- 5.1 create_friend_squad
create or replace function public.create_friend_squad(
  p_name text,
  p_term_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_name text := btrim(coalesce(p_name, ''));
  v_si record;
  v_term record;
  v_squads_enabled boolean := true;
  v_max_members int := 15;
  v_max_squads int := 5;
  v_my_count int := 0;
  v_code text;
  v_squad_id uuid;
  v_attempt int;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if char_length(v_clean_name) < 2 or char_length(v_clean_name) > 40 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_NAME', 'error', 'اسم الجروب لازم يكون بين 2 و 40 حرف.');
  end if;

  select si.id, si.cohort_id into v_si
  from public.student_identities si
  where si.bound_user_id = v_uid
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_BOUND', 'error', 'اربط رقمك الجامعي أولاً لإنشاء جروب صحاب.');
  end if;

  select t.id, t.cohort_id into v_term
  from public.terms t
  where t.id = p_term_id;

  if not found or v_term.cohort_id <> v_si.cohort_id then
    return jsonb_build_object('ok', false, 'code', 'INVALID_TERM', 'error', 'الترم المحدد غير مطابق لدفعتك.');
  end if;

  select s.squads_enabled, s.max_squad_members, s.max_squads_per_student
    into v_squads_enabled, v_max_members, v_max_squads
  from public.app_settings s
  where s.cohort_id = v_term.cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_squads_enabled := coalesce(v_squads_enabled, true);
  v_max_members := coalesce(v_max_members, 15);
  v_max_squads := coalesce(v_max_squads, 5);

  if not v_squads_enabled then
    return jsonb_build_object('ok', false, 'code', 'SQUADS_DISABLED', 'error', 'ميزة جروبات الصحاب متوقفة مؤقتاً من الأدمن.');
  end if;

  select count(*)::int into v_my_count
  from public.friend_squad_members fsm
  join public.friend_squads fs on fs.id = fsm.squad_id
  where fsm.student_identity_id = v_si.id
    and fs.term_id = p_term_id;

  if v_my_count >= v_max_squads then
    return jsonb_build_object('ok', false, 'code', 'MAX_SQUADS_REACHED', 'error', 'وصلت للحد الأقصى لعدد الجروبات المسموح بها.');
  end if;

  for v_attempt in 1..8 loop
    v_code := masar_private.gen_squad_invite_code();
    begin
      insert into public.friend_squads (name, term_id, cohort_id, owner_identity_id, invite_code, invite_enabled, max_members)
      values (v_clean_name, v_term.id, v_term.cohort_id, v_si.id, v_code, true, v_max_members)
      returning id into v_squad_id;
      exit;
    exception when unique_violation then
      v_squad_id := null;
    end;
  end loop;

  if v_squad_id is null then
    return jsonb_build_object('ok', false, 'code', 'CODE_GEN_FAILED', 'error', 'تعذر توليد كود دعوة فريد — حاول مرة أخرى.');
  end if;

  insert into public.friend_squad_members (squad_id, student_identity_id, role, consent_accepted_at, joined_at)
  values (v_squad_id, v_si.id, 'owner', now(), now());

  return jsonb_build_object(
    'ok', true,
    'squad', jsonb_build_object(
      'id', v_squad_id,
      'name', v_clean_name,
      'term_id', v_term.id,
      'cohort_id', v_term.cohort_id,
      'role', 'owner',
      'invite_code', v_code,
      'invite_enabled', true,
      'member_count', 1,
      'max_members', v_max_members
    )
  );
end;
$$;

-- 5.2 preview_friend_squad_by_code (ZERO member names/scores/IDs)
create or replace function public.preview_friend_squad_by_code(p_invite_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_invite_code, '')));
  v_row record;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if v_code !~ '^[A-Z0-9]{6,16}$' then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'كود الدعوة غير صالح.');
  end if;

  select
    fs.id,
    fs.name,
    fs.invite_enabled,
    fs.max_members,
    t.name as term_name,
    coalesce(s.max_squad_members, fs.max_members) as cfg_max_members,
    coalesce(s.squads_enabled, true) as squads_enabled,
    (select count(*)::int from public.friend_squad_members fsm where fsm.squad_id = fs.id) as member_count
  into v_row
  from public.friend_squads fs
  join public.terms t on t.id = fs.term_id
  left join lateral (
    select a.max_squad_members, a.squads_enabled
    from public.app_settings a
    where a.cohort_id = fs.cohort_id or a.cohort_id is null
    order by (a.cohort_id is not null) desc
    limit 1
  ) s on true
  where fs.invite_code = v_code
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'لا يوجد جروب بهذا الكود.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'squad_id', v_row.id,
    'name', v_row.name,
    'member_count', v_row.member_count,
    'max_members', least(v_row.max_members, v_row.cfg_max_members),
    'term_name', v_row.term_name,
    'invite_enabled', v_row.invite_enabled,
    'squads_enabled', v_row.squads_enabled
  );
end;
$$;

-- 5.3 join_friend_squad
create or replace function public.join_friend_squad(p_invite_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_invite_code, '')));
  v_si record;
  v_squad public.friend_squads%rowtype;
  v_squads_enabled boolean := true;
  v_cfg_max_members int := 15;
  v_max_squads int := 5;
  v_member_count int := 0;
  v_my_count int := 0;
  v_already boolean := false;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if v_code !~ '^[A-Z0-9]{6,16}$' then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'كود الدعوة غير صالح.');
  end if;

  select si.id, si.cohort_id into v_si
  from public.student_identities si
  where si.bound_user_id = v_uid
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_BOUND', 'error', 'اربط رقمك الجامعي أولاً للانضمام للجروب.');
  end if;

  select * into v_squad
  from public.friend_squads fs
  where fs.invite_code = v_code
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'لا يوجد جروب بهذا الكود.');
  end if;

  select s.squads_enabled, s.max_squad_members, s.max_squads_per_student
    into v_squads_enabled, v_cfg_max_members, v_max_squads
  from public.app_settings s
  where s.cohort_id = v_squad.cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_squads_enabled := coalesce(v_squads_enabled, true);
  v_cfg_max_members := coalesce(v_cfg_max_members, 15);
  v_max_squads := coalesce(v_max_squads, 5);

  if not v_squads_enabled then
    return jsonb_build_object('ok', false, 'code', 'SQUADS_DISABLED', 'error', 'ميزة جروبات الصحاب متوقفة مؤقتاً من الأدمن.');
  end if;

  if v_squad.cohort_id <> v_si.cohort_id then
    return jsonb_build_object('ok', false, 'code', 'COHORT_MISMATCH', 'error', 'هذا الجروب تابع لدفعة أخرى.');
  end if;

  if not v_squad.invite_enabled then
    return jsonb_build_object('ok', false, 'code', 'INVITES_PAUSED', 'error', 'صاحب الجروب أوقف الانضمام عبر الكود مؤقتاً.');
  end if;

  select exists (
    select 1 from public.friend_squad_members fsm
    where fsm.squad_id = v_squad.id and fsm.student_identity_id = v_si.id
  ) into v_already;

  if v_already then
    return jsonb_build_object('ok', true, 'already_member', true, 'squad_id', v_squad.id, 'name', v_squad.name);
  end if;

  if exists (
    select 1 from public.friend_squad_invites fsi
    where fsi.squad_id = v_squad.id
      and fsi.target_identity_id = v_si.id
      and fsi.status = 'blocked'
  ) then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_BLOCKED', 'error', 'أنت قمت بتجاهل/حظر هذا الجروب سابقاً.');
  end if;

  select count(*)::int into v_my_count
  from public.friend_squad_members fsm
  join public.friend_squads fs on fs.id = fsm.squad_id
  where fsm.student_identity_id = v_si.id
    and fs.term_id = v_squad.term_id;

  if v_my_count >= v_max_squads then
    return jsonb_build_object('ok', false, 'code', 'MAX_SQUADS_REACHED', 'error', 'وصلت للحد الأقصى لعدد الجروبات المسموح بها.');
  end if;

  select count(*)::int into v_member_count
  from public.friend_squad_members fsm
  where fsm.squad_id = v_squad.id;

  if v_member_count >= least(v_squad.max_members, v_cfg_max_members) then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_FULL', 'error', 'الجروب مكتمل العدد.');
  end if;

  insert into public.friend_squad_members (squad_id, student_identity_id, role, consent_accepted_at, joined_at)
  values (v_squad.id, v_si.id, 'member', now(), now())
  on conflict (squad_id, student_identity_id) do nothing;

  update public.friend_squad_invites
  set status = 'accepted', responded_at = now()
  where squad_id = v_squad.id
    and target_identity_id = v_si.id
    and status = 'pending';

  return jsonb_build_object('ok', true, 'already_member', false, 'squad_id', v_squad.id, 'name', v_squad.name);
end;
$$;

-- 5.4 send_squad_invite_by_id (BLIND ANTI-ENUMERATION)
create or replace function public.send_squad_invite_by_id(
  p_squad_id uuid,
  p_target_university_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_uniform_msg constant text := 'تم إرسال الدعوة إذا كان الحساب مفعّلاً ومطابقاً للدفعة';
  v_si record;
  v_squad public.friend_squads%rowtype;
  v_squads_enabled boolean := true;
  v_max_pending int := 20;
  v_pending_cnt int := 0;
  v_norm_id text := lower(btrim(coalesce(p_target_university_id, '')));
  v_target_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select si.id, si.cohort_id into v_si
  from public.student_identities si
  where si.bound_user_id = v_uid
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_BOUND', 'error', 'اربط رقمك الجامعي أولاً.');
  end if;

  select * into v_squad
  from public.friend_squads fs
  where fs.id = p_squad_id
  for update;

  if not found then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.friend_squad_members fsm
    where fsm.squad_id = v_squad.id and fsm.student_identity_id = v_si.id
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  select s.squads_enabled, s.max_pending_invites_per_squad
    into v_squads_enabled, v_max_pending
  from public.app_settings s
  where s.cohort_id = v_squad.cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_squads_enabled := coalesce(v_squads_enabled, true);
  v_max_pending := coalesce(v_max_pending, 20);

  if not v_squads_enabled then
    return jsonb_build_object('ok', false, 'code', 'SQUADS_DISABLED', 'error', 'ميزة جروبات الصحاب متوقفة مؤقتاً من الأدمن.');
  end if;

  -- Expire stale pending invites first
  update public.friend_squad_invites
  set status = 'expired'
  where squad_id = v_squad.id
    and status = 'pending'
    and expires_at <= now();

  select count(*)::int into v_pending_cnt
  from public.friend_squad_invites fsi
  where fsi.squad_id = v_squad.id
    and fsi.status = 'pending'
    and fsi.expires_at > now();

  if v_pending_cnt >= v_max_pending then
    return jsonb_build_object('ok', false, 'code', 'PENDING_LIMIT_REACHED', 'error', 'تم الوصول للحد الأقصى للدعوات المعلقة في هذا الجروب.');
  end if;

  -- Blind lookup: same cohort + bound account only. Never reveal outcome!
  if length(v_norm_id) between 4 and 32 then
    select si.id into v_target_id
    from public.student_identities si
    where si.cohort_id = v_squad.cohort_id
      and lower(btrim(si.university_id)) = v_norm_id
      and si.bound_user_id is not null
    limit 1;

    if v_target_id is not null
       and v_target_id <> v_si.id
       and not exists (
         select 1 from public.friend_squad_members fsm
         where fsm.squad_id = v_squad.id and fsm.student_identity_id = v_target_id
       )
       and not exists (
         select 1 from public.friend_squad_invites fsi
         where fsi.squad_id = v_squad.id
           and fsi.target_identity_id = v_target_id
           and (
             fsi.status = 'blocked'
             or (fsi.status = 'pending' and fsi.expires_at > now())
             or (fsi.status = 'declined' and fsi.responded_at > now() - interval '24 hours')
           )
       ) then
      insert into public.friend_squad_invites (squad_id, inviter_identity_id, target_identity_id, status, expires_at)
      values (v_squad.id, v_si.id, v_target_id, 'pending', now() + interval '7 days')
      on conflict (squad_id, target_identity_id) where status = 'pending' do nothing;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'message', v_uniform_msg);
end;
$$;

-- 5.5 get_my_squad_invites (ZERO grades/scores exposed)
create or replace function public.get_my_squad_invites()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_invites jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();
  if v_si_id is null then
    return jsonb_build_object('ok', true, 'invites', '[]'::jsonb);
  end if;

  update public.friend_squad_invites
  set status = 'expired'
  where target_identity_id = v_si_id
    and status = 'pending'
    and expires_at <= now();

  select coalesce(jsonb_agg(jsonb_build_object(
    'invite_id', fsi.id,
    'squad_id', fs.id,
    'squad_name', fs.name,
    'inviter_display_name', case when inv.is_anonymous then 'زميل في الدفعة' else inv.full_name end,
    'member_count', (select count(*)::int from public.friend_squad_members fsm where fsm.squad_id = fs.id),
    'max_members', least(fs.max_members, coalesce(s.max_squad_members, fs.max_members)),
    'term_name', t.name,
    'expires_at', fsi.expires_at,
    'created_at', fsi.created_at
  ) order by fsi.created_at desc), '[]'::jsonb)
  into v_invites
  from public.friend_squad_invites fsi
  join public.friend_squads fs on fs.id = fsi.squad_id
  join public.terms t on t.id = fs.term_id
  join public.student_identities inv on inv.id = fsi.inviter_identity_id
  left join lateral (
    select a.max_squad_members
    from public.app_settings a
    where a.cohort_id = fs.cohort_id or a.cohort_id is null
    order by (a.cohort_id is not null) desc
    limit 1
  ) s on true
  where fsi.target_identity_id = v_si_id
    and fsi.status = 'pending'
    and fsi.expires_at > now();

  return jsonb_build_object('ok', true, 'invites', v_invites);
end;
$$;

-- 5.6 respond_squad_invite
create or replace function public.respond_squad_invite(
  p_invite_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_si record;
  v_inv public.friend_squad_invites%rowtype;
  v_squad public.friend_squads%rowtype;
  v_squads_enabled boolean := true;
  v_cfg_max_members int := 15;
  v_max_squads int := 5;
  v_member_count int := 0;
  v_my_count int := 0;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if v_action not in ('accept', 'decline', 'block') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ACTION', 'error', 'إجراء غير صالح.');
  end if;

  select si.id, si.cohort_id into v_si
  from public.student_identities si
  where si.bound_user_id = v_uid
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_BOUND', 'error', 'اربط رقمك الجامعي أولاً.');
  end if;

  select * into v_inv
  from public.friend_squad_invites fsi
  where fsi.id = p_invite_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'INVITE_NOT_FOUND', 'error', 'الدعوة غير موجودة.');
  end if;

  if v_inv.target_identity_id <> v_si.id then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if v_inv.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'INVITE_NOT_PENDING', 'error', 'تم الرد على هذه الدعوة مسبقاً.');
  end if;

  if v_inv.expires_at <= now() then
    update public.friend_squad_invites set status = 'expired' where id = v_inv.id;
    return jsonb_build_object('ok', false, 'code', 'INVITE_EXPIRED', 'error', 'انتهت صلاحية الدعوة (أكثر من 7 أيام).');
  end if;

  if v_action in ('decline', 'block') then
    update public.friend_squad_invites
    set status = case when v_action = 'decline' then 'declined' else 'blocked' end,
        responded_at = now()
    where id = v_inv.id;
    return jsonb_build_object(
      'ok', true,
      'status', case when v_action = 'decline' then 'declined' else 'blocked' end,
      'squad_id', v_inv.squad_id
    );
  end if;

  -- Accept path
  select * into v_squad
  from public.friend_squads fs
  where fs.id = v_inv.squad_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'لم يعد هذا الجروب موجوداً.');
  end if;

  select s.squads_enabled, s.max_squad_members, s.max_squads_per_student
    into v_squads_enabled, v_cfg_max_members, v_max_squads
  from public.app_settings s
  where s.cohort_id = v_squad.cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_squads_enabled := coalesce(v_squads_enabled, true);
  v_cfg_max_members := coalesce(v_cfg_max_members, 15);
  v_max_squads := coalesce(v_max_squads, 5);

  if not v_squads_enabled then
    return jsonb_build_object('ok', false, 'code', 'SQUADS_DISABLED', 'error', 'ميزة جروبات الصحاب متوقفة مؤقتاً من الأدمن.');
  end if;

  if not exists (
    select 1 from public.friend_squad_members fsm
    where fsm.squad_id = v_squad.id and fsm.student_identity_id = v_si.id
  ) then
    select count(*)::int into v_my_count
    from public.friend_squad_members fsm
    join public.friend_squads fs on fs.id = fsm.squad_id
    where fsm.student_identity_id = v_si.id
      and fs.term_id = v_squad.term_id;

    if v_my_count >= v_max_squads then
      return jsonb_build_object('ok', false, 'code', 'MAX_SQUADS_REACHED', 'error', 'وصلت للحد الأقصى لعدد الجروبات المسموح بها.');
    end if;

    select count(*)::int into v_member_count
    from public.friend_squad_members fsm
    where fsm.squad_id = v_squad.id;

    if v_member_count >= least(v_squad.max_members, v_cfg_max_members) then
      return jsonb_build_object('ok', false, 'code', 'SQUAD_FULL', 'error', 'الجروب مكتمل العدد.');
    end if;

    insert into public.friend_squad_members (squad_id, student_identity_id, role, consent_accepted_at, joined_at)
    values (v_squad.id, v_si.id, 'member', now(), now())
    on conflict (squad_id, student_identity_id) do nothing;
  end if;

  update public.friend_squad_invites
  set status = 'accepted', responded_at = now()
  where id = v_inv.id;

  return jsonb_build_object('ok', true, 'status', 'accepted', 'squad_id', v_squad.id, 'squad_name', v_squad.name);
end;
$$;

-- 5.7 leave_friend_squad
create or replace function public.leave_friend_squad(p_squad_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_my_role text;
  v_next_owner uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();
  if v_si_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_BOUND', 'error', 'اربط رقمك الجامعي أولاً.');
  end if;

  select fsm.role into v_my_role
  from public.friend_squad_members fsm
  where fsm.squad_id = p_squad_id
    and fsm.student_identity_id = v_si_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_MEMBER', 'error', 'أنت لست عضواً في هذا الجروب.');
  end if;

  delete from public.friend_squad_members
  where squad_id = p_squad_id
    and student_identity_id = v_si_id;

  if v_my_role = 'owner' then
    select fsm.student_identity_id into v_next_owner
    from public.friend_squad_members fsm
    where fsm.squad_id = p_squad_id
    order by fsm.joined_at asc
    limit 1;

    if v_next_owner is not null then
      update public.friend_squad_members
      set role = 'owner'
      where squad_id = p_squad_id and student_identity_id = v_next_owner;

      update public.friend_squads
      set owner_identity_id = v_next_owner
      where id = p_squad_id;
    else
      delete from public.friend_squads where id = p_squad_id;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'squad_id', p_squad_id);
end;
$$;

-- 5.8 remove_squad_member
create or replace function public.remove_squad_member(
  p_squad_id uuid,
  p_target_identity_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_squad public.friend_squads%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();

  select * into v_squad from public.friend_squads fs where fs.id = p_squad_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'الجروب غير موجود.');
  end if;

  if not ((v_si_id is not null and v_squad.owner_identity_id = v_si_id) or public.is_super_admin()) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if p_target_identity_id = v_squad.owner_identity_id then
    return jsonb_build_object('ok', false, 'code', 'CANNOT_REMOVE_OWNER', 'error', 'لا يمكن إزالة صاحب الجروب.');
  end if;

  delete from public.friend_squad_members
  where squad_id = p_squad_id
    and student_identity_id = p_target_identity_id;

  return jsonb_build_object('ok', true, 'squad_id', p_squad_id, 'removed_identity_id', p_target_identity_id);
end;
$$;

-- 5.9 regenerate_squad_invite_code
create or replace function public.regenerate_squad_invite_code(p_squad_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_squad public.friend_squads%rowtype;
  v_code text;
  v_attempt int;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();
  select * into v_squad from public.friend_squads fs where fs.id = p_squad_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'الجروب غير موجود.');
  end if;

  if not ((v_si_id is not null and v_squad.owner_identity_id = v_si_id) or public.is_super_admin()) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  for v_attempt in 1..8 loop
    v_code := masar_private.gen_squad_invite_code();
    begin
      update public.friend_squads set invite_code = v_code where id = p_squad_id;
      return jsonb_build_object('ok', true, 'squad_id', p_squad_id, 'invite_code', v_code);
    exception when unique_violation then
      v_code := null;
    end;
  end loop;

  return jsonb_build_object('ok', false, 'code', 'CODE_GEN_FAILED', 'error', 'تعذر تجديد الكود — حاول مرة أخرى.');
end;
$$;

-- 5.10 toggle_squad_invites
create or replace function public.toggle_squad_invites(
  p_squad_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_squad public.friend_squads%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();
  select * into v_squad from public.friend_squads fs where fs.id = p_squad_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'الجروب غير موجود.');
  end if;

  if not ((v_si_id is not null and v_squad.owner_identity_id = v_si_id) or public.is_super_admin()) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  update public.friend_squads set invite_enabled = coalesce(p_enabled, false) where id = p_squad_id;
  return jsonb_build_object('ok', true, 'squad_id', p_squad_id, 'invite_enabled', coalesce(p_enabled, false));
end;
$$;

-- 5.11 delete_friend_squad
create or replace function public.delete_friend_squad(p_squad_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_squad public.friend_squads%rowtype;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();
  select * into v_squad from public.friend_squads fs where fs.id = p_squad_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'SQUAD_NOT_FOUND', 'error', 'الجروب غير موجود.');
  end if;

  if not ((v_si_id is not null and v_squad.owner_identity_id = v_si_id) or public.is_super_admin()) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  delete from public.friend_squads where id = p_squad_id;
  return jsonb_build_object('ok', true, 'squad_id', p_squad_id);
end;
$$;

-- 5.12 get_my_friend_squads
create or replace function public.get_my_friend_squads(p_term_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_squads jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_si_id := public.current_student_identity_id();
  if v_si_id is null then
    return jsonb_build_object('ok', true, 'squads', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', fs.id,
    'name', fs.name,
    'term_id', fs.term_id,
    'cohort_id', fs.cohort_id,
    'role', fsm.role,
    'invite_code', fs.invite_code,
    'invite_enabled', fs.invite_enabled,
    'member_count', (select count(*)::int from public.friend_squad_members m2 where m2.squad_id = fs.id),
    'max_members', least(fs.max_members, coalesce(s.max_squad_members, fs.max_members)),
    'created_at', fs.created_at
  ) order by fs.created_at desc), '[]'::jsonb)
  into v_squads
  from public.friend_squad_members fsm
  join public.friend_squads fs on fs.id = fsm.squad_id
  left join lateral (
    select a.max_squad_members
    from public.app_settings a
    where a.cohort_id = fs.cohort_id or a.cohort_id is null
    order by (a.cohort_id is not null) desc
    limit 1
  ) s on true
  where fsm.student_identity_id = v_si_id
    and fs.term_id = p_term_id;

  return jsonb_build_object('ok', true, 'squads', v_squads);
end;
$$;

-- 5.13 get_squad_leaderboard (TRUE cohort rank FIRST, strictly squad-members-only output)
create or replace function public.get_squad_leaderboard(
  p_squad_id uuid,
  p_term_id uuid,
  p_offering_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si_id uuid;
  v_is_super boolean := false;
  v_squad public.friend_squads%rowtype;
  v_squads_enabled boolean := true;
  v_cfg_max_members int := 15;
  v_min_courses_cfg int;
  v_max_courses int := 0;
  v_effective_min_courses int := 1;
  v_course record;
  v_squad_meta jsonb;
  v_cohort_stats jsonb;
  v_rows jsonb;
  v_squad_ranked_count int := 0;
  v_member_count int := 0;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_is_super := public.is_super_admin();
  v_si_id := public.current_student_identity_id();

  select * into v_squad
  from public.friend_squads fs
  where fs.id = p_squad_id
    and fs.term_id = p_term_id;

  if not found then
    raise exception 'FORBIDDEN: squad not found or unauthorized' using errcode = '42501';
  end if;

  if not v_is_super and (
    v_si_id is null
    or not exists (
      select 1 from public.friend_squad_members fsm
      where fsm.squad_id = v_squad.id
        and fsm.student_identity_id = v_si_id
    )
  ) then
    raise exception 'FORBIDDEN: not a member of this squad' using errcode = '42501';
  end if;

  select s.squads_enabled, s.max_squad_members, s.min_courses_for_official_rank
    into v_squads_enabled, v_cfg_max_members, v_min_courses_cfg
  from public.app_settings s
  where s.cohort_id = v_squad.cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_squads_enabled := coalesce(v_squads_enabled, true);
  v_cfg_max_members := coalesce(v_cfg_max_members, 15);

  if not v_squads_enabled and not v_is_super then
    return jsonb_build_object('ok', false, 'code', 'SQUADS_DISABLED', 'error', 'ميزة جروبات الصحاب متوقفة مؤقتاً من الأدمن.');
  end if;

  select count(*)::int into v_member_count
  from public.friend_squad_members fsm
  where fsm.squad_id = v_squad.id;

  v_squad_meta := jsonb_build_object(
    'id', v_squad.id,
    'name', v_squad.name,
    'term_id', v_squad.term_id,
    'cohort_id', v_squad.cohort_id,
    'owner_identity_id', v_squad.owner_identity_id,
    'is_owner', (v_si_id is not null and v_squad.owner_identity_id = v_si_id),
    'invite_code', v_squad.invite_code,
    'invite_enabled', v_squad.invite_enabled,
    'member_count', v_member_count,
    'max_members', least(v_squad.max_members, v_cfg_max_members)
  );

  -- Branch A: Per-Course Squad Leaderboard
  if p_offering_id is not null then
    select
      co.id,
      cc.course_code,
      cc.title as course_title,
      cgc.official_coursework_max,
      cgc.official_final_max,
      cgc.course_rank_metric
    into v_course
    from public.course_offerings co
    join public.course_catalog cc on cc.id = co.course_catalog_id
    join public.course_grade_configs cgc on cgc.course_offering_id = co.id
    where co.id = p_offering_id
      and co.term_id = p_term_id;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'OFFERING_NOT_FOUND', 'error', 'Course offering not found.');
    end if;

    with full_cohort as (
      select
        ge.student_identity_id,
        ge.raw_score,
        ge.effective_score,
        ge.overflow_bonus,
        ge.final_score,
        ge.official_total_score,
        case when v_course.course_rank_metric = 'effective' then ge.effective_score else ge.raw_score end as metric_score
      from public.grade_entries ge
      where ge.course_offering_id = p_offering_id
        and ge.publish_status = 'published'
        and ge.is_absent = false
        and ge.raw_score is not null
    ),
    cohort_ranked as (
      select
        fc.*,
        rank() over (order by fc.metric_score desc) as cohort_rank,
        count(*) over ()::int as cohort_total,
        round(avg(fc.effective_score) over (), 2) as cohort_eff_avg
      from full_cohort fc
    ),
    stats_cte as (
      select
        count(*)::int as n_course,
        max(raw_score) as raw_max,
        min(raw_score) as raw_min,
        round(avg(effective_score), 2) as effective_avg,
        round((percentile_cont(0.5) within group (order by effective_score))::numeric, 2) as effective_median
      from full_cohort
    ),
    squad_joined as (
      select
        fsm.student_identity_id,
        fsm.role,
        si.university_id,
        si.full_name,
        cr.raw_score,
        cr.effective_score,
        cr.overflow_bonus,
        cr.final_score,
        cr.official_total_score,
        cr.metric_score,
        cr.cohort_rank,
        cr.cohort_total,
        cr.cohort_eff_avg,
        (cr.student_identity_id is null) as is_unranked
      from public.friend_squad_members fsm
      join public.student_identities si on si.id = fsm.student_identity_id
      left join cohort_ranked cr on cr.student_identity_id = fsm.student_identity_id
      where fsm.squad_id = p_squad_id
    ),
    squad_ranked as (
      select
        sj.*,
        case when not sj.is_unranked then rank() over (partition by sj.is_unranked order by sj.metric_score desc) else null::bigint end as squad_rank,
        count(*) filter (where not sj.is_unranked) over ()::int as squad_ranked_count
      from squad_joined sj
    )
    select
      jsonb_build_object(
        'n_course', st.n_course,
        'cohort_total', st.n_course,
        'effective_avg', st.effective_avg,
        'effective_median', st.effective_median,
        'raw_max', st.raw_max,
        'raw_min', st.raw_min
      ),
      coalesce((select max(sr.squad_ranked_count) from squad_ranked sr), 0),
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'student_identity_id', sr.student_identity_id,
          'role', sr.role,
          'is_self', (v_si_id is not null and sr.student_identity_id = v_si_id),
          'display_name', sr.full_name,
          'university_id', sr.university_id,
          'is_unranked', sr.is_unranked,
          'squad_rank', sr.squad_rank,
          'squad_ranked_count', sr.squad_ranked_count,
          'cohort_rank', sr.cohort_rank,
          'cohort_total', sr.cohort_total,
          'cohort_percentile', case
            when sr.is_unranked or coalesce(sr.cohort_total, 0) = 0 then null
            else round(((sr.cohort_total - sr.cohort_rank + 1)::numeric / sr.cohort_total) * 100, 1)
          end,
          'raw_score', sr.raw_score,
          'effective_score', sr.effective_score,
          'overflow_bonus', coalesce(sr.overflow_bonus, 0),
          'final_score', sr.final_score,
          'official_coursework_max', v_course.official_coursework_max,
          'official_final_max', v_course.official_final_max,
          'diff_from_cohort_avg', case
            when sr.is_unranked or sr.cohort_eff_avg is null then null
            else round(sr.effective_score - sr.cohort_eff_avg, 2)
          end
        ) order by sr.is_unranked asc, sr.squad_rank asc nulls last, sr.full_name asc)
        from squad_ranked sr
      ), '[]'::jsonb)
    into v_cohort_stats, v_squad_ranked_count, v_rows
    from stats_cte st;

    return jsonb_build_object(
      'ok', true,
      'mode', 'course',
      'squad_meta', v_squad_meta,
      'course_meta', jsonb_build_object(
        'course_offering_id', v_course.id,
        'course_code', v_course.course_code,
        'course_title', v_course.course_title,
        'official_coursework_max', v_course.official_coursework_max,
        'official_final_max', v_course.official_final_max
      ),
      'cohort_stats', v_cohort_stats,
      'squad_ranked_count', v_squad_ranked_count,
      'rows', v_rows
    );
  end if;

  -- Branch B: Overall Squad Leaderboard
  select coalesce(max(cnt), 0)::int into v_max_courses
  from (
    select count(*) as cnt
    from public.grade_entries ge
    join public.course_offerings co on co.id = ge.course_offering_id
    where co.term_id = p_term_id
      and ge.publish_status = 'published'
      and ge.is_absent = false
      and ge.effective_score is not null
    group by ge.student_identity_id
  ) mc;

  v_effective_min_courses := coalesce(v_min_courses_cfg, greatest(1, v_max_courses - 1));

  with course_entries as (
    select
      ge.student_identity_id,
      cgc.official_coursework_max,
      cgc.official_final_max,
      ge.effective_score,
      ge.official_total_score
    from public.grade_entries ge
    join public.course_offerings co on co.id = ge.course_offering_id
    join public.course_grade_configs cgc on cgc.course_offering_id = co.id
    where co.term_id = p_term_id
      and ge.publish_status = 'published'
      and ge.is_absent = false
      and ge.effective_score is not null
  ),
  agg as (
    select
      ce.student_identity_id,
      count(*)::int as graded_course_count,
      sum(ce.effective_score) as sum_effective,
      sum(ce.official_coursework_max) as sum_effective_max,
      (sum(ce.effective_score) / nullif(sum(ce.official_coursework_max), 0)) * 100.0 as exact_pct,
      sum(ce.official_total_score) filter (where ce.official_total_score is not null) as sum_official_total,
      sum(ce.official_coursework_max + ce.official_final_max) filter (where ce.official_total_score is not null) as sum_total_max
    from course_entries ce
    group by ce.student_identity_id
  ),
  labeled as (
    select
      a.*,
      case when a.graded_course_count >= v_effective_min_courses then 'official' else 'provisional' end as load_status
    from agg a
  ),
  cohort_ranked as (
    select
      l.*,
      rank() over (partition by l.load_status order by l.exact_pct desc) as cohort_rank,
      count(*) over (partition by l.load_status)::int as cohort_tier_total,
      round(avg(l.exact_pct) over (partition by l.load_status), 2) as cohort_avg_pct
    from labeled l
  ),
  stats_cte as (
    select
      count(*)::int as total_students,
      count(*) filter (where load_status = 'official')::int as official_count,
      count(*) filter (where load_status = 'provisional')::int as provisional_count,
      round(avg(exact_pct) filter (where load_status = 'official'), 2) as official_avg_pct,
      round(avg(exact_pct), 2) as cohort_avg_pct
    from labeled
  ),
  squad_joined as (
    select
      fsm.student_identity_id,
      fsm.role,
      si.university_id,
      si.full_name,
      cr.load_status,
      coalesce(cr.graded_course_count, 0) as graded_course_count,
      cr.sum_effective,
      cr.sum_effective_max,
      cr.exact_pct,
      case
        when cr.sum_total_max is not null and cr.sum_total_max > 0
          then round((cr.sum_official_total / cr.sum_total_max) * 100.0, 2)
        else null
      end as with_finals_pct,
      cr.cohort_rank,
      cr.cohort_tier_total,
      cr.cohort_avg_pct,
      (cr.student_identity_id is null) as is_unranked
    from public.friend_squad_members fsm
    join public.student_identities si on si.id = fsm.student_identity_id
    left join cohort_ranked cr on cr.student_identity_id = fsm.student_identity_id
    where fsm.squad_id = p_squad_id
  ),
  squad_ranked as (
    select
      sj.*,
      case when not sj.is_unranked then rank() over (partition by sj.is_unranked order by sj.exact_pct desc) else null::bigint end as squad_rank,
      count(*) filter (where not sj.is_unranked) over ()::int as squad_ranked_count
    from squad_joined sj
  )
  select
    jsonb_build_object(
      'total_students', st.total_students,
      'official_count', st.official_count,
      'provisional_count', st.provisional_count,
      'official_avg_pct', st.official_avg_pct,
      'cohort_avg_pct', st.cohort_avg_pct,
      'max_courses_in_cohort', v_max_courses,
      'min_courses_for_official_rank', v_effective_min_courses
    ),
    coalesce((select max(sr.squad_ranked_count) from squad_ranked sr), 0),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'student_identity_id', sr.student_identity_id,
        'role', sr.role,
        'is_self', (v_si_id is not null and sr.student_identity_id = v_si_id),
        'display_name', sr.full_name,
        'university_id', sr.university_id,
        'is_unranked', sr.is_unranked,
        'load_status', sr.load_status,
        'graded_course_count', sr.graded_course_count,
        'squad_rank', sr.squad_rank,
        'squad_ranked_count', sr.squad_ranked_count,
        'cohort_rank', sr.cohort_rank,
        'cohort_total', sr.cohort_tier_total,
        'cohort_percentile', case
          when sr.is_unranked or coalesce(sr.cohort_tier_total, 0) = 0 then null
          else round(((sr.cohort_tier_total - sr.cohort_rank + 1)::numeric / sr.cohort_tier_total) * 100, 1)
        end,
        'weighted_pct', case when sr.exact_pct is null then null else round(sr.exact_pct, 2) end,
        'sum_effective', sr.sum_effective,
        'sum_effective_max', sr.sum_effective_max,
        'with_finals_pct', sr.with_finals_pct,
        'diff_from_cohort_avg', case
          when sr.is_unranked or sr.cohort_avg_pct is null then null
          else round(sr.exact_pct - sr.cohort_avg_pct, 2)
        end
      ) order by sr.is_unranked asc, sr.squad_rank asc nulls last, sr.full_name asc)
      from squad_ranked sr
    ), '[]'::jsonb)
  into v_cohort_stats, v_squad_ranked_count, v_rows
  from stats_cte st;

  return jsonb_build_object(
    'ok', true,
    'mode', 'overall',
    'squad_meta', v_squad_meta,
    'cohort_stats', v_cohort_stats,
    'squad_ranked_count', v_squad_ranked_count,
    'rows', v_rows
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Explicit Execute Grants (Authenticated Only)
-- ---------------------------------------------------------------------------
revoke all on function public.get_my_phase1_context() from public, anon;
revoke all on function public.create_friend_squad(text, uuid) from public, anon;
revoke all on function public.preview_friend_squad_by_code(text) from public, anon;
revoke all on function public.join_friend_squad(text) from public, anon;
revoke all on function public.send_squad_invite_by_id(uuid, text) from public, anon;
revoke all on function public.get_my_squad_invites() from public, anon;
revoke all on function public.respond_squad_invite(uuid, text) from public, anon;
revoke all on function public.leave_friend_squad(uuid) from public, anon;
revoke all on function public.remove_squad_member(uuid, uuid) from public, anon;
revoke all on function public.regenerate_squad_invite_code(uuid) from public, anon;
revoke all on function public.toggle_squad_invites(uuid, boolean) from public, anon;
revoke all on function public.delete_friend_squad(uuid) from public, anon;
revoke all on function public.get_my_friend_squads(uuid) from public, anon;
revoke all on function public.get_squad_leaderboard(uuid, uuid, uuid) from public, anon;

grant execute on function public.get_my_phase1_context() to authenticated;
grant execute on function public.create_friend_squad(text, uuid) to authenticated;
grant execute on function public.preview_friend_squad_by_code(text) to authenticated;
grant execute on function public.join_friend_squad(text) to authenticated;
grant execute on function public.send_squad_invite_by_id(uuid, text) to authenticated;
grant execute on function public.get_my_squad_invites() to authenticated;
grant execute on function public.respond_squad_invite(uuid, text) to authenticated;
grant execute on function public.leave_friend_squad(uuid) to authenticated;
grant execute on function public.remove_squad_member(uuid, uuid) to authenticated;
grant execute on function public.regenerate_squad_invite_code(uuid) to authenticated;
grant execute on function public.toggle_squad_invites(uuid, boolean) to authenticated;
grant execute on function public.delete_friend_squad(uuid) to authenticated;
grant execute on function public.get_my_friend_squads(uuid) to authenticated;
grant execute on function public.get_squad_leaderboard(uuid, uuid, uuid) to authenticated;
