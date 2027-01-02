-- Phase 0 Migration 005: Server-Side SECURITY DEFINER RPCs
-- (Instant 1:1 ID Binding, Admin Unbind, Anonymity Toggle, 4-Mode Course & Overall Leaderboards,
--  Admin Student Inspection, and Super-Admin JSON Backup Export)
--
-- Security invariants:
-- 1) All RPCs run with `SET search_path = ''` and fully-qualified table/function references.
-- 2) Every RPC verifies `auth.uid() IS NOT NULL` (and scope checks for admin RPCs).
-- 3) `REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated;` on every RPC.
-- 4) `rank_only` returns ZERO peer rows to non-admins; `is_anonymous = true` redacts real
--    identity server-side (`display_name = 'طالب مجهول'`, `university_id = NULL`, opaque tag).

-- ---------------------------------------------------------------------------
-- 1. bind_my_student_id — Instant 1:1 Locking
-- ---------------------------------------------------------------------------
create or replace function public.bind_my_student_id(
  p_program_id uuid,
  p_university_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_norm_id text := lower(btrim(coalesce(p_university_id, '')));
  v_existing public.student_identities%rowtype;
  v_target public.student_identities%rowtype;
  v_legacy_id text := upper(regexp_replace(coalesce(p_university_id, ''), '[^A-Za-z0-9]', '', 'g'));
  v_email text := '';
  v_display text := '';
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  if p_program_id is null or length(v_norm_id) < 4 or length(v_norm_id) > 32 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_INPUT', 'error', 'Invalid program or university ID.');
  end if;

  -- Lock caller's existing binding if any
  select * into v_existing
  from public.student_identities si
  where si.bound_user_id = v_uid
  for update;

  if found then
    if v_existing.program_id = p_program_id and lower(btrim(v_existing.university_id)) = v_norm_id then
      return jsonb_build_object(
        'ok', true,
        'already_bound', true,
        'student_identity_id', v_existing.id,
        'university_id', v_existing.university_id,
        'cohort_id', v_existing.cohort_id,
        'is_anonymous', v_existing.is_anonymous
      );
    end if;
    return jsonb_build_object(
      'ok', false,
      'code', 'USER_ALREADY_BOUND',
      'error', 'This account is already bound to another student ID — contact admin.'
    );
  end if;

  -- Lock target identity row
  select * into v_target
  from public.student_identities si
  where si.program_id = p_program_id
    and lower(btrim(si.university_id)) = v_norm_id
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'STUDENT_ID_NOT_FOUND',
      'error', 'No student record found for this university ID in the selected program.'
    );
  end if;

  if v_target.bound_user_id is not null and v_target.bound_user_id <> v_uid then
    return jsonb_build_object(
      'ok', false,
      'code', 'ID_ALREADY_BOUND',
      'error', 'ID_ALREADY_BOUND — contact admin'
    );
  end if;

  update public.student_identities
  set bound_user_id = v_uid,
      bound_at = now(),
      verification_status = 'self_bound',
      updated_at = now()
  where id = v_target.id;

  select lower(coalesce(u.email, '')),
         coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'), ''), v_target.full_name)
    into v_email, v_display
  from auth.users u
  where u.id = v_uid;

  insert into public.user_profiles (user_id, email, display_name, program_id, cohort_id, section_group, last_seen_at)
  values (v_uid, coalesce(v_email, ''), coalesce(v_display, v_target.full_name), v_target.program_id, v_target.cohort_id, v_target.section_group, now())
  on conflict (user_id) do update
    set email = coalesce(nullif(excluded.email, ''), public.user_profiles.email),
        program_id = excluded.program_id,
        cohort_id = excluded.cohort_id,
        section_group = coalesce(nullif(excluded.section_group, ''), public.user_profiles.section_group),
        last_seen_at = now();

  -- Non-destructive mirror to legacy tables if present and unbound (keeps v45 PWA compatible)
  if v_legacy_id ~ '^[A-Z0-9]{4,15}$'
     and not masar_private.is_admin()
     and not exists (select 1 from public.student_grade_links l where l.user_id = v_uid) then
    if exists (
      select 1 from public.student_grades sg
      where sg.university_id = v_legacy_id
        and sg.claimed_uid is null
    ) then
      update public.student_grades
      set claimed_uid = v_uid, claimed_at = now()
      where university_id = v_legacy_id and claimed_uid is null;

      insert into public.student_grade_links (user_id, university_id, claimed_at)
      values (v_uid, v_legacy_id, now())
      on conflict do nothing;
    end if;
  end if;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'bind_student_id',
    'student_identities',
    v_target.id::text,
    jsonb_build_object('bound_user_id', null, 'verification_status', v_target.verification_status),
    jsonb_build_object('bound_user_id', v_uid, 'university_id', v_target.university_id, 'verification_status', 'self_bound')
  );

  return jsonb_build_object(
    'ok', true,
    'already_bound', false,
    'student_identity_id', v_target.id,
    'university_id', v_target.university_id,
    'cohort_id', v_target.cohort_id,
    'is_anonymous', v_target.is_anonymous
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. admin_unbind_student_identity — Scoped Admin Manual Unbind
-- ---------------------------------------------------------------------------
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
  v_uid uuid := auth.uid();
  v_target public.student_identities%rowtype;
  v_old_bound uuid;
  v_legacy_id text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select * into v_target
  from public.student_identities si
  where si.id = p_student_identity_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Student identity not found.');
  end if;

  if not public.has_batch_admin_scope(v_target.cohort_id) then
    raise exception 'FORBIDDEN: insufficient scope to unbind this student identity' using errcode = '42501';
  end if;

  v_old_bound := v_target.bound_user_id;
  v_legacy_id := upper(regexp_replace(v_target.university_id, '[^A-Za-z0-9]', '', 'g'));

  update public.student_identities
  set bound_user_id = null,
      bound_at = null,
      updated_at = now()
  where id = v_target.id;

  -- Mirror unbind to legacy tables if matching
  if v_legacy_id ~ '^[A-Z0-9]{4,15}$' then
    update public.student_grades
    set claimed_uid = null, claimed_at = null
    where university_id = v_legacy_id
      and (claimed_uid = v_old_bound or v_old_bound is null);

    delete from public.student_grade_links
    where university_id = v_legacy_id
       or (v_old_bound is not null and user_id = v_old_bound);
  end if;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'admin_unbind_student_identity',
    'student_identities',
    v_target.id::text,
    jsonb_build_object('bound_user_id', v_old_bound, 'bound_at', v_target.bound_at, 'university_id', v_target.university_id),
    jsonb_build_object('bound_user_id', null, 'bound_at', null, 'reason', left(btrim(coalesce(p_reason, '')), 500))
  );

  return jsonb_build_object(
    'ok', true,
    'student_identity_id', v_target.id,
    'university_id', v_target.university_id,
    'previous_bound_user_id', v_old_bound
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. set_my_anonymity — Self-Service Leaderboard Anonymity Toggle
-- ---------------------------------------------------------------------------
create or replace function public.set_my_anonymity(p_is_anonymous boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.student_identities%rowtype;
  v_new_val boolean := coalesce(p_is_anonymous, false);
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select * into v_target
  from public.student_identities si
  where si.bound_user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_BOUND', 'error', 'Bind your student ID first.');
  end if;

  update public.student_identities
  set is_anonymous = v_new_val,
      updated_at = now()
  where id = v_target.id;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'set_my_anonymity',
    'student_identities',
    v_target.id::text,
    jsonb_build_object('is_anonymous', v_target.is_anonymous),
    jsonb_build_object('is_anonymous', v_new_val)
  );

  return jsonb_build_object(
    'ok', true,
    'student_identity_id', v_target.id,
    'is_anonymous', v_new_val
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. get_course_leaderboard — 4-Mode Anti-Leak Course Leaderboard
-- ---------------------------------------------------------------------------
create or replace function public.get_course_leaderboard(
  p_offering_id uuid,
  p_view_scope text default null,
  p_section_filter text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cohort_id uuid;
  v_cw_max numeric;
  v_fin_max numeric;
  v_rank_metric text;
  v_override_mode text;
  v_global_mode text;
  v_effective_mode text;
  v_resolved_scope text;
  v_can_toggle boolean := false;
  v_is_admin boolean := false;
  v_viewer_identity_id uuid;
  v_sec_filter text := lower(btrim(coalesce(p_section_filter, '')));
  v_stats jsonb;
  v_histogram jsonb;
  v_rows jsonb;
  v_my_row jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select t.cohort_id,
         cgc.official_coursework_max,
         cgc.official_final_max,
         cgc.course_rank_metric,
         cgc.leaderboard_mode_override
    into v_cohort_id, v_cw_max, v_fin_max, v_rank_metric, v_override_mode
  from public.course_offerings co
  join public.terms t on t.id = co.term_id
  join public.course_grade_configs cgc on cgc.course_offering_id = co.id
  where co.id = p_offering_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'OFFERING_NOT_FOUND', 'error', 'Course offering or config not found.');
  end if;

  v_is_admin := public.has_batch_admin_scope(v_cohort_id);
  v_viewer_identity_id := public.current_student_identity_id();

  -- Content moderators without admin scope or bound student identity have zero access to grades
  if not v_is_admin
     and v_viewer_identity_id is null
     and exists (
       select 1 from public.user_roles ur
       where ur.user_id = v_uid
         and ur.role = 'content_moderator'
     ) then
    raise exception 'FORBIDDEN: content_moderator has no access to grade leaderboards' using errcode = '42501';
  end if;

  select s.default_leaderboard_mode
    into v_global_mode
  from public.app_settings s
  where s.cohort_id = v_cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_effective_mode := coalesce(v_override_mode, v_global_mode, 'rank_only');
  v_can_toggle := (v_effective_mode = 'both_student_toggle');

  if v_effective_mode = 'both_student_toggle' then
    v_resolved_scope := case when lower(btrim(coalesce(p_view_scope, ''))) = 'all' then 'all' else 'bound' end;
  elsif v_effective_mode = 'bound_only' then
    v_resolved_scope := 'bound';
  elsif v_effective_mode = 'all_graded' then
    v_resolved_scope := 'all';
  else
    v_resolved_scope := case when v_is_admin then 'all' else 'rank_only' end;
  end if;

  with full_cohort as (
    select
      ge.student_identity_id,
      si.university_id,
      si.full_name,
      si.section_group,
      (si.bound_user_id is not null) as is_bound,
      si.is_anonymous,
      ge.raw_score,
      ge.effective_score,
      ge.effective_bonus,
      ge.overflow_bonus,
      ge.final_score,
      ge.official_total_score,
      case when v_rank_metric = 'effective' then ge.effective_score else ge.raw_score end as metric_score,
      pg_catalog.md5(p_offering_id::text || ':' || ge.student_identity_id::text) as tie_hash
    from public.grade_entries ge
    join public.student_identities si on si.id = ge.student_identity_id
    where ge.course_offering_id = p_offering_id
      and ge.publish_status = 'published'
      and ge.is_absent = false
      and ge.raw_score is not null
  ),
  ranked as (
    select
      fc.*,
      rank() over (order by fc.metric_score desc) as true_rank,
      count(*) over () as n_course,
      row_number() over (order by fc.metric_score desc, fc.tie_hash asc) as neutral_pos
    from full_cohort fc
  ),
  cohort_stats as (
    select
      count(*)::int as n_course,
      (
        select count(*)::int
        from public.grade_entries ge2
        where ge2.course_offering_id = p_offering_id
          and ge2.publish_status = 'published'
          and ge2.is_absent = true
      ) as absent_count,
      count(*) filter (where is_bound)::int as bound_count,
      count(*) filter (where is_anonymous)::int as anonymous_count,
      count(*) filter (where overflow_bonus > 0)::int as overflow_count,
      max(raw_score) as raw_max,
      min(raw_score) as raw_min,
      round(avg(raw_score), 2) as raw_avg,
      round(avg(effective_score), 2) as effective_avg,
      round((percentile_cont(0.5) within group (order by effective_score))::numeric, 2) as effective_median
    from full_cohort
  ),
  bin_defs as (
    select
      gs.bin_start::numeric as bin_min,
      least((gs.bin_start + 5)::numeric, v_cw_max) as bin_max,
      false as is_overflow,
      (gs.bin_start::int::text || '–' || least((gs.bin_start + 5)::numeric, v_cw_max)::text) as label,
      gs.ord
    from (
      select g as bin_start, row_number() over (order by g) as ord
      from generate_series(0, greatest(0, ceil(v_cw_max)::int - 1), 5) as g
    ) gs
    union all
    select
      v_cw_max as bin_min,
      null::numeric as bin_max,
      true as is_overflow,
      ('> ' || v_cw_max::text || ' (Overflow)') as label,
      9999 as ord
  ),
  hist as (
    select
      bd.label,
      bd.bin_min,
      bd.bin_max,
      bd.is_overflow,
      case
        when bd.is_overflow then (select count(*)::int from full_cohort fc where fc.raw_score > v_cw_max)
        when bd.ord = 1 then (select count(*)::int from full_cohort fc where fc.raw_score >= bd.bin_min and fc.raw_score <= bd.bin_max)
        else (select count(*)::int from full_cohort fc where fc.raw_score > bd.bin_min and fc.raw_score <= bd.bin_max)
      end as count
    from bin_defs bd
    order by bd.ord
  ),
  bound_ranked as (
    select
      r.*,
      case
        when r.is_bound then rank() over (partition by r.is_bound order by r.metric_score desc)
        else null::bigint
      end as bound_rank
    from ranked r
  ),
  formatted_all as (
    select
      br.student_identity_id,
      br.is_bound,
      br.is_anonymous,
      br.section_group,
      br.true_rank,
      br.bound_rank,
      br.neutral_pos,
      br.tie_hash,
      jsonb_build_object(
        'true_rank', br.true_rank,
        'bound_rank', br.bound_rank,
        'percentile', round(((br.n_course - br.true_rank + 1)::numeric / greatest(1, br.n_course)) * 100, 1),
        'is_self', (v_viewer_identity_id is not null and br.student_identity_id = v_viewer_identity_id),
        'is_bound', br.is_bound,
        'is_anonymous', br.is_anonymous,
        'section_group', br.section_group,
        'student_identity_id', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id then null
          else br.student_identity_id
        end,
        'university_id', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id then null
          else br.university_id
        end,
        'display_name', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id then 'طالب مجهول'
          else br.full_name
        end,
        'opaque_tag', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id
            then 'ANON-' || upper(substr(br.tie_hash, 1, 6))
          else null
        end,
        'raw_score', br.raw_score,
        'effective_score', br.effective_score,
        'effective_bonus', br.effective_bonus,
        'overflow_bonus', br.overflow_bonus,
        'final_score', br.final_score,
        'official_total_score', br.official_total_score
      ) as row_json
    from bound_ranked br
  )
  select
    (select to_jsonb(cs) from cohort_stats cs),
    (select coalesce(jsonb_agg(to_jsonb(h) order by h.is_overflow, h.bin_min), '[]'::jsonb) from hist h),
    (
      select fa.row_json
      from formatted_all fa
      where v_viewer_identity_id is not null
        and fa.student_identity_id = v_viewer_identity_id
      limit 1
    ),
    (
      select coalesce(jsonb_agg(fa.row_json order by fa.neutral_pos asc), '[]'::jsonb)
      from formatted_all fa
      where
        (
          v_resolved_scope = 'rank_only'
          and v_viewer_identity_id is not null
          and fa.student_identity_id = v_viewer_identity_id
        )
        or (
          v_resolved_scope = 'bound'
          and fa.is_bound = true
          and (v_sec_filter = '' or v_sec_filter = 'all' or lower(btrim(fa.section_group)) = v_sec_filter)
        )
        or (
          v_resolved_scope = 'all'
          and (v_sec_filter = '' or v_sec_filter = 'all' or lower(btrim(fa.section_group)) = v_sec_filter)
        )
    )
  into v_stats, v_histogram, v_my_row, v_rows;

  return jsonb_build_object(
    'ok', true,
    'course_offering_id', p_offering_id,
    'official_coursework_max', v_cw_max,
    'official_final_max', v_fin_max,
    'rank_metric', v_rank_metric,
    'effective_mode', v_effective_mode,
    'view_scope', v_resolved_scope,
    'can_toggle_scope', v_can_toggle,
    'stats', coalesce(v_stats, '{}'::jsonb),
    'histogram', coalesce(v_histogram, '[]'::jsonb),
    'my_row', v_my_row,
    'rows', coalesce(v_rows, '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. get_overall_leaderboard — Coursework-Only Weighted % (4-Mode Anti-Leak)
-- ---------------------------------------------------------------------------
create or replace function public.get_overall_leaderboard(
  p_term_id uuid,
  p_view_scope text default null,
  p_section_filter text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cohort_id uuid;
  v_global_mode text;
  v_min_courses_cfg integer;
  v_max_courses integer := 0;
  v_effective_min_courses integer := 1;
  v_effective_mode text;
  v_resolved_scope text;
  v_can_toggle boolean := false;
  v_is_admin boolean := false;
  v_viewer_identity_id uuid;
  v_sec_filter text := lower(btrim(coalesce(p_section_filter, '')));
  v_stats jsonb;
  v_rows jsonb;
  v_my_row jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select t.cohort_id into v_cohort_id
  from public.terms t
  where t.id = p_term_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'TERM_NOT_FOUND', 'error', 'Term not found.');
  end if;

  v_is_admin := public.has_batch_admin_scope(v_cohort_id);
  v_viewer_identity_id := public.current_student_identity_id();

  if not v_is_admin
     and v_viewer_identity_id is null
     and exists (
       select 1 from public.user_roles ur
       where ur.user_id = v_uid
         and ur.role = 'content_moderator'
     ) then
    raise exception 'FORBIDDEN: content_moderator has no access to grade leaderboards' using errcode = '42501';
  end if;

  select s.default_leaderboard_mode, s.min_courses_for_official_rank
    into v_global_mode, v_min_courses_cfg
  from public.app_settings s
  where s.cohort_id = v_cohort_id or s.cohort_id is null
  order by (s.cohort_id is not null) desc
  limit 1;

  v_effective_mode := coalesce(v_global_mode, 'rank_only');
  v_can_toggle := (v_effective_mode = 'both_student_toggle');

  if v_effective_mode = 'both_student_toggle' then
    v_resolved_scope := case when lower(btrim(coalesce(p_view_scope, ''))) = 'all' then 'all' else 'bound' end;
  elsif v_effective_mode = 'bound_only' then
    v_resolved_scope := 'bound';
  elsif v_effective_mode = 'all_graded' then
    v_resolved_scope := 'all';
  else
    v_resolved_scope := case when v_is_admin then 'all' else 'rank_only' end;
  end if;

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

  with agg as (
    select
      ge.student_identity_id,
      si.university_id,
      si.full_name,
      si.section_group,
      (si.bound_user_id is not null) as is_bound,
      si.is_anonymous,
      count(*)::int as graded_course_count,
      sum(ge.effective_score) as sum_effective,
      sum(cgc.official_coursework_max) as sum_effective_max,
      (sum(ge.effective_score) / nullif(sum(cgc.official_coursework_max), 0)) * 100.0 as exact_pct,
      pg_catalog.md5(p_term_id::text || ':' || ge.student_identity_id::text) as tie_hash
    from public.grade_entries ge
    join public.course_offerings co on co.id = ge.course_offering_id
    join public.course_grade_configs cgc on cgc.course_offering_id = co.id
    join public.student_identities si on si.id = ge.student_identity_id
    where co.term_id = p_term_id
      and ge.publish_status = 'published'
      and ge.is_absent = false
      and ge.effective_score is not null
    group by ge.student_identity_id, si.university_id, si.full_name, si.section_group, si.bound_user_id, si.is_anonymous
  ),
  labeled as (
    select
      a.*,
      case when a.graded_course_count >= v_effective_min_courses then 'official' else 'provisional' end as load_status
    from agg a
  ),
  ranked as (
    select
      l.*,
      rank() over (partition by l.load_status order by l.exact_pct desc) as true_rank,
      count(*) over (partition by l.load_status) as group_size,
      row_number() over (order by (l.load_status = 'official') desc, l.exact_pct desc, l.tie_hash asc) as neutral_pos
    from labeled l
  ),
  bound_ranked as (
    select
      r.*,
      case
        when r.is_bound then rank() over (partition by r.load_status, r.is_bound order by r.exact_pct desc)
        else null::bigint
      end as bound_rank
    from ranked r
  ),
  cohort_stats as (
    select
      count(*)::int as total_students,
      count(*) filter (where load_status = 'official')::int as official_count,
      count(*) filter (where load_status = 'provisional')::int as provisional_count,
      count(*) filter (where is_bound)::int as bound_count,
      count(*) filter (where is_anonymous)::int as anonymous_count,
      v_max_courses as max_courses_in_cohort,
      v_effective_min_courses as min_courses_for_official_rank
    from labeled
  ),
  formatted as (
    select
      br.student_identity_id,
      br.is_bound,
      br.section_group,
      br.neutral_pos,
      jsonb_build_object(
        'load_status', br.load_status,
        'true_rank', br.true_rank,
        'bound_rank', br.bound_rank,
        'percentile', round(((br.group_size - br.true_rank + 1)::numeric / greatest(1, br.group_size)) * 100, 1),
        'graded_course_count', br.graded_course_count,
        'sum_effective', br.sum_effective,
        'sum_effective_max', br.sum_effective_max,
        'weighted_pct', round(br.exact_pct, 2),
        'is_self', (v_viewer_identity_id is not null and br.student_identity_id = v_viewer_identity_id),
        'is_bound', br.is_bound,
        'is_anonymous', br.is_anonymous,
        'section_group', br.section_group,
        'student_identity_id', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id then null
          else br.student_identity_id
        end,
        'university_id', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id then null
          else br.university_id
        end,
        'display_name', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id then 'طالب مجهول'
          else br.full_name
        end,
        'opaque_tag', case
          when br.is_anonymous and br.student_identity_id is distinct from v_viewer_identity_id
            then 'ANON-' || upper(substr(br.tie_hash, 1, 6))
          else null
        end
      ) as row_json
    from bound_ranked br
  )
  select
    (select to_jsonb(cs) from cohort_stats cs),
    (
      select f.row_json
      from formatted f
      where v_viewer_identity_id is not null
        and f.student_identity_id = v_viewer_identity_id
      limit 1
    ),
    (
      select coalesce(jsonb_agg(f.row_json order by f.neutral_pos asc), '[]'::jsonb)
      from formatted f
      where
        (
          v_resolved_scope = 'rank_only'
          and v_viewer_identity_id is not null
          and f.student_identity_id = v_viewer_identity_id
        )
        or (
          v_resolved_scope = 'bound'
          and f.is_bound = true
          and (v_sec_filter = '' or v_sec_filter = 'all' or lower(btrim(f.section_group)) = v_sec_filter)
        )
        or (
          v_resolved_scope = 'all'
          and (v_sec_filter = '' or v_sec_filter = 'all' or lower(btrim(f.section_group)) = v_sec_filter)
        )
    )
  into v_stats, v_my_row, v_rows;

  return jsonb_build_object(
    'ok', true,
    'term_id', p_term_id,
    'effective_mode', v_effective_mode,
    'view_scope', v_resolved_scope,
    'can_toggle_scope', v_can_toggle,
    'stats', coalesce(v_stats, '{}'::jsonb),
    'my_row', v_my_row,
    'rows', coalesce(v_rows, '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. admin_inspect_student — Non-Binding Admin Inspection (Audit Logged)
-- ---------------------------------------------------------------------------
create or replace function public.admin_inspect_student(
  p_target_identity_id uuid,
  p_term_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target public.student_identities%rowtype;
  v_grades jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select * into v_target
  from public.student_identities si
  where si.id = p_target_identity_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Student identity not found.');
  end if;

  if not public.has_batch_admin_scope(v_target.cohort_id) then
    raise exception 'FORBIDDEN: insufficient scope to inspect this student' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'course_offering_id', co.id,
    'course_code', cc.course_code,
    'course_title', cc.title,
    'credits', cc.credits,
    'official_coursework_max', cgc.official_coursework_max,
    'official_final_max', cgc.official_final_max,
    'publish_status', ge.publish_status,
    'is_absent', ge.is_absent,
    'is_final_absent', ge.is_final_absent,
    'raw_score', ge.raw_score,
    'effective_score', ge.effective_score,
    'overflow_bonus', ge.overflow_bonus,
    'final_score', ge.final_score,
    'official_total_score', ge.official_total_score,
    'component_scores_json', ge.component_scores_json
  ) order by cc.course_code), '[]'::jsonb)
  into v_grades
  from public.enrollments e
  join public.course_offerings co on co.id = e.course_offering_id
  join public.course_catalog cc on cc.id = co.course_catalog_id
  left join public.course_grade_configs cgc on cgc.course_offering_id = co.id
  left join public.grade_entries ge on ge.course_offering_id = co.id and ge.student_identity_id = v_target.id
  where e.student_identity_id = v_target.id
    and co.term_id = p_term_id;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'admin_inspect_student',
    'student_identities',
    v_target.id::text,
    null,
    jsonb_build_object('term_id', p_term_id, 'university_id', v_target.university_id)
  );

  return jsonb_build_object(
    'ok', true,
    'student', jsonb_build_object(
      'id', v_target.id,
      'university_id', v_target.university_id,
      'full_name', v_target.full_name,
      'section_group', v_target.section_group,
      'bound_user_id', v_target.bound_user_id,
      'is_anonymous', v_target.is_anonymous,
      'cohort_id', v_target.cohort_id
    ),
    'term_id', p_term_id,
    'grades', v_grades
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. admin_export_backup_json — Super-Admin Manual JSON Backup RPC
-- ---------------------------------------------------------------------------
create or replace function public.admin_export_backup_json()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_snapshot jsonb;
begin
  if v_uid is null or not public.is_super_admin() then
    raise exception 'FORBIDDEN: super_admin required for backup export' using errcode = '42501';
  end if;

  v_snapshot := jsonb_build_object(
    'exported_at', now(),
    'schema_version', 'phase0_v1',
    'universities', coalesce((select jsonb_agg(to_jsonb(t)) from public.universities t), '[]'::jsonb),
    'faculties', coalesce((select jsonb_agg(to_jsonb(t)) from public.faculties t), '[]'::jsonb),
    'programs', coalesce((select jsonb_agg(to_jsonb(t)) from public.programs t), '[]'::jsonb),
    'regulations', coalesce((select jsonb_agg(to_jsonb(t)) from public.regulations t), '[]'::jsonb),
    'cohorts', coalesce((select jsonb_agg(to_jsonb(t)) from public.cohorts t), '[]'::jsonb),
    'terms', coalesce((select jsonb_agg(to_jsonb(t)) from public.terms t), '[]'::jsonb),
    'course_catalog', coalesce((select jsonb_agg(to_jsonb(t)) from public.course_catalog t), '[]'::jsonb),
    'course_aliases', coalesce((select jsonb_agg(to_jsonb(t)) from public.course_aliases t), '[]'::jsonb),
    'course_prerequisites', coalesce((select jsonb_agg(to_jsonb(t)) from public.course_prerequisites t), '[]'::jsonb),
    'course_offerings', coalesce((select jsonb_agg(to_jsonb(t)) from public.course_offerings t), '[]'::jsonb),
    'app_settings', coalesce((select jsonb_agg(to_jsonb(t)) from public.app_settings t), '[]'::jsonb),
    'course_grade_configs', coalesce((select jsonb_agg(to_jsonb(t)) from public.course_grade_configs t), '[]'::jsonb),
    'user_profiles', coalesce((select jsonb_agg(to_jsonb(t)) from public.user_profiles t), '[]'::jsonb),
    'student_identities', coalesce((select jsonb_agg(to_jsonb(t)) from public.student_identities t), '[]'::jsonb),
    'enrollments', coalesce((select jsonb_agg(to_jsonb(t)) from public.enrollments t), '[]'::jsonb),
    'grade_upload_batches', coalesce((select jsonb_agg(to_jsonb(t)) from public.grade_upload_batches t), '[]'::jsonb),
    'grade_entries', coalesce((select jsonb_agg(to_jsonb(t)) from public.grade_entries t), '[]'::jsonb),
    'user_roles', coalesce((select jsonb_agg(to_jsonb(t)) from public.user_roles t), '[]'::jsonb)
  );

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'admin_export_backup_json',
    'database_snapshot',
    null,
    null,
    jsonb_build_object(
      'student_identities', jsonb_array_length(v_snapshot->'student_identities'),
      'grade_entries', jsonb_array_length(v_snapshot->'grade_entries')
    )
  );

  return v_snapshot;
end;
$$;

revoke all on function public.bind_my_student_id(uuid, text) from public, anon;
revoke all on function public.admin_unbind_student_identity(uuid, text) from public, anon;
revoke all on function public.set_my_anonymity(boolean) from public, anon;
revoke all on function public.get_course_leaderboard(uuid, text, text) from public, anon;
revoke all on function public.get_overall_leaderboard(uuid, text, text) from public, anon;
revoke all on function public.admin_inspect_student(uuid, uuid) from public, anon;
revoke all on function public.admin_export_backup_json() from public, anon;

grant execute on function public.bind_my_student_id(uuid, text) to authenticated;
grant execute on function public.admin_unbind_student_identity(uuid, text) to authenticated;
grant execute on function public.set_my_anonymity(boolean) to authenticated;
grant execute on function public.get_course_leaderboard(uuid, text, text) to authenticated;
grant execute on function public.get_overall_leaderboard(uuid, text, text) to authenticated;
grant execute on function public.admin_inspect_student(uuid, uuid) to authenticated;
grant execute on function public.admin_export_backup_json() to authenticated;
