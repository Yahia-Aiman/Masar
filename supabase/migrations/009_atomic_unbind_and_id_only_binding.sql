-- Migration 009: Atomic Admin Unbind, Server-Enforced Grade Revocation,
-- State-Based Re-Bind Unlock & ID-Only Official Roster Binding.
--
-- Security invariants:
-- 1) All SECURITY DEFINER RPCs use `SET search_path = ''`, fully-qualified references,
--    verify `auth.uid() IS NOT NULL`, and grant EXECUTE to `authenticated` only.
-- 2) `admin_unbind_student` clears ALL binding links (`student_identities`,
--    `student_grade_links`, `student_grades`, `student_claim_secrets`, `user_states`,
--    `user_presence`, `user_profiles`, `auth.users.raw_user_meta_data`, `friend_squad_members`,
--    `friend_squad_invites`) atomically in ONE transaction and resets `is_anonymous = false`.
-- 3) `get_my_bound_grades()` takes ZERO client ID parameter — resolves strictly by `auth.uid()`.
-- 4) `bind_university_id(p_university_id, p_claim_code)` is ID-only, normalizes Arabic-Indic /
--    Eastern digits & invisible directional marks, validates roster existence without leaking
--    names pre-bind, and enforces strict 1:1 locking while currently bound.
-- 5) One-time backfill replaces dirty/manual names with canonical official sheet names and
--    strips stale `studentProfile` / `myGradesCache` from `user_states` for unbound accounts.

-- ---------------------------------------------------------------------------
-- 1. Additive columns on `public.student_identities`
-- ---------------------------------------------------------------------------
alter table public.student_identities
  add column if not exists admin_override_name text null,
  add column if not exists binding_verified boolean not null default false;

update public.student_identities
set binding_verified = (bound_user_id is not null)
where binding_verified is distinct from (bound_user_id is not null);

-- ---------------------------------------------------------------------------
-- 2. Input Normalization & Smart Official Name Helpers
-- ---------------------------------------------------------------------------
create or replace function public.normalize_university_id_input(p_raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.regexp_replace(
    pg_catalog.translate(
      pg_catalog.regexp_replace(
        coalesce(p_raw, ''),
        E'[\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF\\s]',
        '',
        'g'
      ),
      '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
      '01234567890123456789'
    ),
    '[^0-9]',
    '',
    'g'
  );
$$;

create or replace function public.resolve_student_official_name(
  p_full_name text,
  p_admin_override text,
  p_univ_id text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when nullif(pg_catalog.btrim(coalesce(p_admin_override, '')), '') is not null
         and pg_catalog.btrim(p_admin_override) !~ '^[0-9]+$'
      then pg_catalog.btrim(p_admin_override)
    when nullif(pg_catalog.btrim(coalesce(p_full_name, '')), '') is not null
         and pg_catalog.btrim(p_full_name) !~ '^[0-9]+$'
         and pg_catalog.btrim(p_full_name) !~* '^طالب\s*#'
      then pg_catalog.btrim(p_full_name)
    else 'طالب #' || coalesce(nullif(pg_catalog.btrim(coalesce(p_univ_id, '')), ''), '0')
  end;
$$;

create or replace function public.is_better_official_name(p_old text, p_candidate text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with vals as (
    select
      pg_catalog.btrim(coalesce(p_old, '')) as o,
      pg_catalog.btrim(coalesce(p_candidate, '')) as n
  )
  select
    (n <> '')
    and (n !~ '^[0-9]+$')
    and (n !~* '^طالب\s*#')
    and pg_catalog.char_length(n) >= 3
    and (
      o = ''
      or o ~ '^[0-9]+$'
      or o ~* '^طالب\s*#'
      or pg_catalog.char_length(n) > pg_catalog.char_length(o)
    )
  from vals;
$$;

-- ---------------------------------------------------------------------------
-- 3. Atomic Admin Unbind (+ Squad/Anonymity/Metadata/Cache Cleanup)
-- ---------------------------------------------------------------------------
create or replace function public.admin_unbind_student(
  p_target_user_id uuid default null,
  p_university_id text default null,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_norm_id text := public.normalize_university_id_input(p_university_id);
  v_is_global_admin boolean := false;
  v_si_ids uuid[] := '{}'::uuid[];
  v_user_ids uuid[] := '{}'::uuid[];
  v_univ_ids text[] := '{}'::text[];
  v_si_id uuid;
  v_sq_id uuid;
  v_next_owner uuid;
  v_u uuid;
  v_squads_removed int := 0;
  v_invites_removed int := 0;
  v_del_cnt int := 0;
  v_primary_id text := '';
  v_primary_uid uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  v_is_global_admin := public.is_super_admin() or masar_private.is_admin();

  if p_target_user_id is null and v_norm_id = '' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'error', 'حدد المستخدم أو الرقم الجامعي المطلوب فك ربطه.');
  end if;

  select
    coalesce(array_agg(distinct si.id), '{}'::uuid[]),
    coalesce(array_agg(distinct si.bound_user_id) filter (where si.bound_user_id is not null), '{}'::uuid[]),
    coalesce(array_agg(distinct si.university_id), '{}'::text[])
  into v_si_ids, v_user_ids, v_univ_ids
  from public.student_identities si
  where (p_target_user_id is not null and si.bound_user_id = p_target_user_id)
     or (v_norm_id <> '' and public.normalize_university_id_input(si.university_id) = v_norm_id);

  if not v_is_global_admin then
    if coalesce(array_length(v_si_ids, 1), 0) = 0 then
      raise exception 'FORBIDDEN' using errcode = '42501';
    end if;
    if exists (
      select 1 from public.student_identities si
      where si.id = any(v_si_ids)
        and not public.has_batch_admin_scope(si.cohort_id)
    ) then
      raise exception 'FORBIDDEN: insufficient scope to unbind this student' using errcode = '42501';
    end if;
  end if;

  if p_target_user_id is not null and not (p_target_user_id = any(v_user_ids)) then
    v_user_ids := array_append(v_user_ids, p_target_user_id);
  end if;
  if v_norm_id <> '' and not (v_norm_id = any(v_univ_ids)) then
    v_univ_ids := array_append(v_univ_ids, v_norm_id);
  end if;

  select coalesce(array_agg(distinct u), '{}'::uuid[]) into v_user_ids
  from (
    select unnest(v_user_ids) as u
    union
    select l.user_id from public.student_grade_links l where l.university_id = any(v_univ_ids)
    union
    select sg.claimed_uid from public.student_grades sg where sg.university_id = any(v_univ_ids) and sg.claimed_uid is not null
  ) uu;

  select coalesce(array_agg(distinct sid), '{}'::text[]) into v_univ_ids
  from (
    select unnest(v_univ_ids) as sid
    union
    select l.university_id from public.student_grade_links l where l.user_id = any(v_user_ids)
    union
    select sg.university_id from public.student_grades sg where sg.claimed_uid = any(v_user_ids)
  ) ss;

  if coalesce(array_length(v_univ_ids, 1), 0) > 0 then v_primary_id := v_univ_ids[1]; end if;
  if coalesce(array_length(v_user_ids, 1), 0) > 0 then v_primary_uid := v_user_ids[1]; end if;

  foreach v_si_id in array v_si_ids loop
    select count(*)::int into v_del_cnt
    from public.friend_squad_members where student_identity_id = v_si_id;
    v_squads_removed := v_squads_removed + v_del_cnt;

    for v_sq_id in
      select fsm.squad_id from public.friend_squad_members fsm
      where fsm.student_identity_id = v_si_id and fsm.role = 'owner'
    loop
      select fsm2.student_identity_id into v_next_owner
      from public.friend_squad_members fsm2
      where fsm2.squad_id = v_sq_id and fsm2.student_identity_id <> v_si_id
      order by fsm2.joined_at asc limit 1;
      if v_next_owner is not null then
        update public.friend_squad_members set role = 'owner'
        where squad_id = v_sq_id and student_identity_id = v_next_owner;
        update public.friend_squads set owner_identity_id = v_next_owner where id = v_sq_id;
      else
        delete from public.friend_squads where id = v_sq_id;
      end if;
    end loop;

    delete from public.friend_squad_members where student_identity_id = v_si_id;

    delete from public.friend_squad_invites
    where inviter_identity_id = v_si_id or target_identity_id = v_si_id;
    get diagnostics v_del_cnt = row_count;
    v_invites_removed := v_invites_removed + v_del_cnt;
  end loop;

  if coalesce(array_length(v_si_ids, 1), 0) > 0 then
    update public.student_identities
    set bound_user_id = null,
        bound_at = null,
        binding_verified = false,
        verification_status = 'unbound',
        is_anonymous = false,
        updated_at = now()
    where id = any(v_si_ids);
  end if;

  delete from public.student_grade_links
  where university_id = any(v_univ_ids) or user_id = any(v_user_ids);

  update public.student_grades
  set claimed_uid = null, claimed_at = null
  where university_id = any(v_univ_ids) or claimed_uid = any(v_user_ids);

  update public.student_claim_secrets
  set claimed_by_uid = null, claimed_at = null
  where university_id = any(v_univ_ids) or claimed_by_uid = any(v_user_ids);

  foreach v_u in array v_user_ids loop
    update public.user_states
    set payload = (
      (coalesce(payload, '{}'::jsonb) - 'myGradesCache')
      || case
           when jsonb_typeof(payload->'settings') = 'object'
             then jsonb_build_object('settings', (payload->'settings') - 'studentProfile')
           else '{}'::jsonb
         end
    ),
    updated_at = now()
    where user_id = v_u;

    update public.user_profiles set display_name = '', last_seen_at = now() where user_id = v_u;
    update public.user_presence set has_university_id = false, display_name = '' where user_id = v_u;

    update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) - 'university_id' - 'student_id' - 'bound_student_id',
        updated_at = now()
    where id = v_u;
  end loop;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid, 'admin_unbind_student', 'student_identities',
    coalesce(nullif(v_primary_id, ''), coalesce(v_primary_uid::text, 'unknown')),
    jsonb_build_object('student_identity_ids', to_jsonb(v_si_ids), 'unbound_user_ids', to_jsonb(v_user_ids), 'unbound_university_ids', to_jsonb(v_univ_ids)),
    jsonb_build_object('bound_user_id', null, 'binding_verified', false, 'is_anonymous', false, 'squad_memberships_removed', v_squads_removed, 'squad_invites_removed', v_invites_removed, 'reason', left(btrim(coalesce(p_reason, '')), 500))
  );

  return jsonb_build_object(
    'ok', true,
    'university_id', nullif(v_primary_id, ''),
    'studentId', nullif(v_primary_id, ''),
    'unbound_user_ids', to_jsonb(v_user_ids),
    'unbound_university_ids', to_jsonb(v_univ_ids),
    'squad_memberships_removed', v_squads_removed,
    'squad_invites_removed', v_invites_removed
  );
end;
$$;

create or replace function public.admin_unbind_student_identity(
  p_student_identity_id uuid,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_univ_id text;
  v_res jsonb;
begin
  select si.university_id into v_univ_id from public.student_identities si where si.id = p_student_identity_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Student identity not found.');
  end if;
  v_res := public.admin_unbind_student(null, v_univ_id, p_reason);
  return v_res || jsonb_build_object('student_identity_id', p_student_identity_id);
end;
$$;

create or replace function public.admin_unlink_student_grade(p_university_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.admin_unbind_student(null, p_university_id, 'Legacy admin_unlink_student_grade');
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. ID-Only Binding RPC (`bind_university_id`) with Roster Validation
-- ---------------------------------------------------------------------------
create or replace function public.bind_university_id(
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
  v_clean_id text := public.normalize_university_id_input(p_university_id);
  v_code text := upper(btrim(coalesce(p_claim_code, '')));
  v_existing public.student_identities%rowtype;
  v_target public.student_identities%rowtype;
  v_term record;
  v_roster_count int := 0;
  v_require_code boolean := false;
  v_secret record;
  v_email text := '';
  v_official_name text := '';
  v_is_admin boolean := false;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED' using errcode = '42501'; end if;
  if v_clean_id !~ '^[0-9]{5,10}$' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ID', 'error', 'أدخل رقم جامعي صحيح (أرقام فقط، 5 إلى 10 خانات).');
  end if;

  v_is_admin := public.is_super_admin() or masar_private.is_admin();

  select * into v_existing from public.student_identities si where si.bound_user_id = v_uid for update;
  if found then
    if public.normalize_university_id_input(v_existing.university_id) = v_clean_id then
      v_official_name := public.resolve_student_official_name(v_existing.full_name, v_existing.admin_override_name, v_existing.university_id);
      return jsonb_build_object(
        'ok', true, 'bound', true, 'already_bound', true,
        'student_identity_id', v_existing.id, 'university_id', v_existing.university_id,
        'official_name', v_official_name, 'cohort_id', v_existing.cohort_id, 'is_anonymous', v_existing.is_anonymous
      );
    end if;
    return jsonb_build_object(
      'ok', false, 'code', 'USER_ALREADY_BOUND', 'linkedUniversityId', v_existing.university_id,
      'error', 'حسابك مرتبط بالفعل بالرقم الجامعي ' || v_existing.university_id || ' — تواصل مع الأدمن إذا أردت تغييره.'
    );
  end if;

  select t.id, t.cohort_id, c.program_id into v_term
  from public.terms t join public.cohorts c on c.id = t.cohort_id
  order by (t.status = 'active') desc, t.created_at desc limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NO_ACTIVE_TERM', 'error', 'لا يوجد ترم دراسي نشط حالياً.');
  end if;

  select count(*)::int into v_roster_count from public.student_identities si where si.cohort_id = v_term.cohort_id;
  select * into v_target from public.student_identities si
  where si.cohort_id = v_term.cohort_id and public.normalize_university_id_input(si.university_id) = v_clean_id
  for update;

  if not found then
    if v_roster_count > 0 then
      return jsonb_build_object('ok', false, 'code', 'ROSTER_NOT_FOUND', 'error', 'الرقم الجامعي غير موجود في كشوف الدرجات الحالية — تأكد من الرقم أو تواصل مع الأدمن.');
    end if;
    insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, bound_at, binding_verified, verification_status, is_anonymous)
    values (v_term.program_id, v_term.cohort_id, v_clean_id, 'طالب #' || v_clean_id, null, null, false, 'unbound', false)
    returning * into v_target;
  end if;

  if v_target.bound_user_id is not null and v_target.bound_user_id <> v_uid then
    return jsonb_build_object('ok', false, 'code', 'ID_ALREADY_BOUND', 'error', 'هذا الرقم الجامعي مرتبط بحساب آخر بالفعل — تواصل مع الأدمن إذا كان هناك خطأ.');
  end if;

  select coalesce((c.value->>'requireClaimCode')::boolean, false) into v_require_code
  from public.app_config c where c.key = 'claim_policy';

  if coalesce(v_require_code, false) and not v_is_admin then
    if v_code = '' then
      return jsonb_build_object('ok', false, 'code', 'CLAIM_CODE_REQUIRED', 'error', 'أدخل كود التفعيل السري المسلّم لك من الأدمن.');
    end if;
    select * into v_secret from public.student_claim_secrets where university_id = v_target.university_id for update;
    if not found or upper(btrim(v_secret.claim_code)) <> v_code then
      return jsonb_build_object('ok', false, 'code', 'INVALID_CLAIM_CODE', 'error', 'كود التفعيل السري غير صحيح.');
    end if;
    if v_secret.claimed_by_uid is not null and v_secret.claimed_by_uid <> v_uid then
      return jsonb_build_object('ok', false, 'code', 'CLAIM_CODE_USED', 'error', 'تم استخدام كود التفعيل من قبل.');
    end if;
    update public.student_claim_secrets set claimed_by_uid = v_uid, claimed_at = now() where university_id = v_target.university_id;
  end if;

  v_official_name := public.resolve_student_official_name(v_target.full_name, v_target.admin_override_name, v_target.university_id);

  update public.student_identities
  set bound_user_id = v_uid, bound_at = now(), binding_verified = true,
      verification_status = 'self_bound', is_anonymous = false, updated_at = now()
  where id = v_target.id;

  select lower(coalesce(u.email, '')) into v_email from auth.users u where u.id = v_uid;

  insert into public.user_profiles (user_id, email, display_name, program_id, cohort_id, section_group, last_seen_at)
  values (v_uid, coalesce(v_email, ''), v_official_name, v_target.program_id, v_target.cohort_id, v_target.section_group, now())
  on conflict (user_id) do update
    set email = coalesce(nullif(excluded.email, ''), public.user_profiles.email),
        display_name = v_official_name,
        program_id = excluded.program_id,
        cohort_id = excluded.cohort_id,
        section_group = coalesce(nullif(excluded.section_group, ''), public.user_profiles.section_group),
        last_seen_at = now();

  update public.user_presence set has_university_id = true, display_name = v_official_name where user_id = v_uid;

  if not v_is_admin then
    update public.student_grades set claimed_uid = v_uid, claimed_at = now()
    where university_id = v_target.university_id and (claimed_uid is null or claimed_uid = v_uid);
    insert into public.student_grade_links (user_id, university_id, claimed_at)
    values (v_uid, v_target.university_id, now())
    on conflict (user_id) do update set university_id = excluded.university_id, claimed_at = excluded.claimed_at;
  end if;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid, 'bind_university_id', 'student_identities', v_target.id::text,
    jsonb_build_object('bound_user_id', null, 'binding_verified', false),
    jsonb_build_object('bound_user_id', v_uid, 'university_id', v_target.university_id, 'binding_verified', true)
  );

  return jsonb_build_object(
    'ok', true, 'bound', true, 'already_bound', false,
    'student_identity_id', v_target.id, 'university_id', v_target.university_id,
    'official_name', v_official_name, 'cohort_id', v_target.cohort_id, 'is_anonymous', false
  );
end;
$$;

create or replace function public.bind_my_student_id(p_program_id uuid, p_university_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.bind_university_id(p_university_id, '');
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Server-Enforced Grade Fetching by Active `auth.uid()` ONLY
-- ---------------------------------------------------------------------------
create or replace function public.get_my_bound_grades()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_si record;
  v_official_name text;
  v_payload jsonb;
  v_courses jsonb := '[]'::jsonb;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED' using errcode = '42501'; end if;

  select si.id, si.university_id, si.full_name, si.admin_override_name, si.cohort_id, si.is_anonymous, si.bound_at
    into v_si
  from public.student_identities si
  where si.bound_user_id = v_uid
  limit 1;

  if not found then
    return jsonb_build_object('ok', true, 'bound', false, 'university_id', null, 'official_name', null, 'grades', '[]'::jsonb, 'payload', null);
  end if;

  v_official_name := public.resolve_student_official_name(v_si.full_name, v_si.admin_override_name, v_si.university_id);
  select sg.payload into v_payload from public.student_grades sg where sg.university_id = v_si.university_id limit 1;
  if v_payload is null then
    v_payload := jsonb_build_object(
      'ok', true, 'needsOnboarding', false, 'courses', '[]'::jsonb,
      'summary', jsonb_build_object('totalEarned', 0, 'totalGradedMax', 0, 'percentage', 0, 'assessmentCount', 0, 'courseCount', 0)
    );
  end if;
  v_courses := coalesce(v_payload->'courses', '[]'::jsonb);
  v_payload := jsonb_set(
    v_payload, '{profile}',
    jsonb_build_object('fullName', v_official_name, 'universityId', v_si.university_id, 'locked', true, 'officialName', true, 'updatedAt', coalesce(v_si.bound_at, now())),
    true
  );
  return jsonb_build_object(
    'ok', true, 'bound', true, 'student_identity_id', v_si.id,
    'university_id', v_si.university_id, 'official_name', v_official_name,
    'is_anonymous', v_si.is_anonymous, 'grades', v_courses, 'payload', v_payload
  );
end;
$$;

create or replace function public.claim_student_grade(p_university_id text, p_claim_code text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sid text := public.normalize_university_id_input(p_university_id);
  v_is_admin boolean := false;
  v_grade record;
  v_bind jsonb;
  v_bound jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'code', 'UNAUTHENTICATED', 'error', 'سجّل الدخول أولاً.'); end if;
  v_is_admin := public.is_super_admin() or masar_private.is_admin();
  if v_is_admin then
    if v_sid = '' then return jsonb_build_object('ok', false, 'code', 'INVALID_ID', 'error', 'الرقم الجامعي غير صالح.'); end if;
    select * into v_grade from public.student_grades where university_id = v_sid;
    if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'لا توجد درجات لهذا الرقم الجامعي بعد.'); end if;
    return jsonb_build_object('ok', true, 'universityId', v_sid, 'adminPreview', true, 'payload', v_grade.payload);
  end if;
  v_bind := public.bind_university_id(p_university_id, p_claim_code);
  if coalesce((v_bind->>'ok')::boolean, false) = false then return v_bind; end if;
  v_bound := public.get_my_bound_grades();
  return jsonb_build_object(
    'ok', true, 'bound', true,
    'universityId', v_bound->>'university_id',
    'officialName', v_bound->>'official_name',
    'alreadyLinked', coalesce((v_bind->>'already_bound')::boolean, false),
    'payload', coalesce(v_bound->'payload', '{}'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Smart Official Name Guard in `admin_publish_grade_batch`
-- ---------------------------------------------------------------------------
create or replace function public.admin_publish_grade_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.grade_upload_batches%rowtype;
  v_cohort_id uuid;
  v_snapshot jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_si_id uuid;
  v_prev public.grade_entries%rowtype;
  v_published_count integer := 0;
  v_cand_name text;
begin
  if v_uid is null then raise exception 'UNAUTHENTICATED' using errcode = '42501'; end if;
  select * into v_batch from public.grade_upload_batches b where b.id = p_batch_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'BATCH_NOT_FOUND', 'error', 'Upload batch not found.'); end if;
  v_cohort_id := masar_private.offering_cohort_id(v_batch.course_offering_id);
  if not public.has_batch_admin_scope(v_cohort_id) then
    raise exception 'FORBIDDEN: insufficient scope to publish this batch' using errcode = '42501';
  end if;
  if v_batch.status <> 'draft' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'error', 'Only draft batches can be published.');
  end if;

  for v_elem in select * from jsonb_array_elements(coalesce(v_batch.staged_rows_json, '[]'::jsonb)) loop
    v_si_id := (v_elem->>'student_identity_id')::uuid;
    v_cand_name := nullif(pg_catalog.btrim(coalesce(v_elem->>'full_name', '')), '');
    if v_cand_name is not null then
      update public.student_identities si
      set full_name = v_cand_name, updated_at = now()
      where si.id = v_si_id and si.admin_override_name is null and public.is_better_official_name(si.full_name, v_cand_name);
    end if;

    select * into v_prev from public.grade_entries ge
    where ge.course_offering_id = v_batch.course_offering_id and ge.student_identity_id = v_si_id for update;

    if found and v_prev.publish_status = 'published' then
      v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
        'student_identity_id', v_si_id, 'existed', true, 'publish_status', v_prev.publish_status,
        'upload_batch_id', v_prev.upload_batch_id, 'is_absent', v_prev.is_absent,
        'is_final_absent', v_prev.is_final_absent, 'raw_score', v_prev.raw_score,
        'base_score', v_prev.base_score, 'bonus_score', v_prev.bonus_score,
        'final_score', v_prev.final_score, 'component_scores_json', v_prev.component_scores_json
      ));
    else
      v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object('student_identity_id', v_si_id, 'existed', false));
    end if;

    insert into public.enrollments (student_identity_id, course_offering_id, status)
    values (v_si_id, v_batch.course_offering_id, 'active')
    on conflict (student_identity_id, course_offering_id) do nothing;

    insert into public.grade_entries (
      course_offering_id, student_identity_id, upload_batch_id, publish_status,
      is_absent, is_final_absent, raw_score, base_score, bonus_score, final_score, component_scores_json
    )
    values (
      v_batch.course_offering_id, v_si_id, v_batch.id, 'published',
      coalesce((v_elem->>'is_absent')::boolean, false),
      coalesce((v_elem->>'is_final_absent')::boolean, false),
      case when jsonb_typeof(v_elem->'raw_score') = 'number' then (v_elem->>'raw_score')::numeric else null end,
      case when jsonb_typeof(v_elem->'base_score') = 'number' then (v_elem->>'base_score')::numeric else null end,
      case when jsonb_typeof(v_elem->'bonus_score') = 'number' then (v_elem->>'bonus_score')::numeric else null end,
      case when jsonb_typeof(v_elem->'final_score') = 'number' then (v_elem->>'final_score')::numeric else null end,
      coalesce(v_elem->'component_scores_json', '{}'::jsonb)
    )
    on conflict (course_offering_id, student_identity_id) do update
      set upload_batch_id = excluded.upload_batch_id, publish_status = 'published',
          is_absent = excluded.is_absent, is_final_absent = excluded.is_final_absent,
          raw_score = excluded.raw_score, base_score = excluded.base_score,
          bonus_score = excluded.bonus_score, final_score = excluded.final_score,
          component_scores_json = excluded.component_scores_json;
    v_published_count := v_published_count + 1;
  end loop;

  update public.grade_upload_batches
  set status = 'published', published_by = v_uid, published_at = now(), previous_snapshot_json = v_snapshot
  where id = v_batch.id;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid, 'publish_grade_batch', 'grade_upload_batches', v_batch.id::text,
    jsonb_build_object('status', 'draft'),
    jsonb_build_object('status', 'published', 'published_count', v_published_count, 'course_offering_id', v_batch.course_offering_id)
  );
  return jsonb_build_object('ok', true, 'batch_id', v_batch.id, 'status', 'published', 'published_count', v_published_count);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. One-Time Backfill: Replace Dirty/Manual Names & Strip Unbound Caches
-- ---------------------------------------------------------------------------
update public.user_profiles up
set display_name = public.resolve_student_official_name(si.full_name, si.admin_override_name, si.university_id)
from public.student_identities si
where si.bound_user_id = up.user_id
  and up.display_name is distinct from public.resolve_student_official_name(si.full_name, si.admin_override_name, si.university_id);

update public.user_presence pr
set display_name = public.resolve_student_official_name(si.full_name, si.admin_override_name, si.university_id),
    has_university_id = true
from public.student_identities si
where si.bound_user_id = pr.user_id
  and (
    pr.display_name is distinct from public.resolve_student_official_name(si.full_name, si.admin_override_name, si.university_id)
    or pr.has_university_id is distinct from true
  );

update public.user_states us
set payload = jsonb_set(
  us.payload, '{settings,studentProfile,fullName}',
  to_jsonb(public.resolve_student_official_name(si.full_name, si.admin_override_name, si.university_id)), true
)
from public.student_identities si
where si.bound_user_id = us.user_id
  and jsonb_typeof(us.payload->'settings'->'studentProfile') = 'object';

update public.user_states us
set payload = (
  (coalesce(us.payload, '{}'::jsonb) - 'myGradesCache')
  || case when jsonb_typeof(us.payload->'settings') = 'object'
       then jsonb_build_object('settings', (us.payload->'settings') - 'studentProfile')
       else '{}'::jsonb end
)
where not exists (select 1 from public.student_identities si where si.bound_user_id = us.user_id)
  and not exists (select 1 from public.user_roles ur where ur.user_id = us.user_id and ur.role = 'super_admin')
  and (us.payload ? 'myGradesCache' or coalesce(us.payload->'settings', '{}'::jsonb) ? 'studentProfile');

update public.user_presence pr
set has_university_id = false
where pr.has_university_id = true
  and not exists (select 1 from public.student_identities si where si.bound_user_id = pr.user_id)
  and not exists (select 1 from public.user_roles ur where ur.user_id = pr.user_id and ur.role = 'super_admin');

-- ---------------------------------------------------------------------------
-- 8. Explicit Execute Grants (Authenticated Only)
-- ---------------------------------------------------------------------------
revoke all on function public.admin_unbind_student(uuid, text, text) from public, anon;
revoke all on function public.admin_unbind_student_identity(uuid, text) from public, anon;
revoke all on function public.admin_unlink_student_grade(text) from public, anon;
revoke all on function public.bind_university_id(text, text) from public, anon;
revoke all on function public.bind_my_student_id(uuid, text) from public, anon;
revoke all on function public.get_my_bound_grades() from public, anon;
revoke all on function public.claim_student_grade(text, text) from public, anon;
revoke all on function public.admin_publish_grade_batch(uuid) from public, anon;

grant execute on function public.normalize_university_id_input(text) to authenticated;
grant execute on function public.resolve_student_official_name(text, text, text) to authenticated;
grant execute on function public.is_better_official_name(text, text) to authenticated;
grant execute on function public.admin_unbind_student(uuid, text, text) to authenticated;
grant execute on function public.admin_unbind_student_identity(uuid, text) to authenticated;
grant execute on function public.admin_unlink_student_grade(text) to authenticated;
grant execute on function public.bind_university_id(text, text) to authenticated;
grant execute on function public.bind_my_student_id(uuid, text) to authenticated;
grant execute on function public.get_my_bound_grades() to authenticated;
grant execute on function public.claim_student_grade(text, text) to authenticated;
grant execute on function public.admin_publish_grade_batch(uuid) to authenticated;
