-- Phase 1 Migration 007: Phase 1 Context RPC, Enriched Leaderboards (Breakdown + Finals + Delta),
-- and Atomic Draft → Review → Publish → Rollback Grade Batch RPCs.

alter table public.grade_upload_batches
  add column if not exists staged_rows_json jsonb not null default '[]'::jsonb;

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
    'app_settings', coalesce(v_settings, jsonb_build_object('default_leaderboard_mode', 'rank_only', 'min_courses_for_official_rank', null)),
    'offerings', v_offerings,
    'viewer', jsonb_build_object(
      'user_id', v_uid,
      'is_super_admin', v_is_super,
      'has_batch_admin_scope', v_is_batch_admin,
      'student_identity_id', v_si.id,
      'university_id', v_si.university_id,
      'is_anonymous', coalesce(v_si.is_anonymous, false),
      'bound_at', v_si.bound_at,
      'section_group', coalesce(v_si.section_group, '')
    )
  );
end;
$$;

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
  v_course_code text;
  v_course_title text;
  v_canonical_id text;
  v_cw_max numeric;
  v_fin_max numeric;
  v_bonus_mode text;
  v_rank_metric text;
  v_override_mode text;
  v_is_default_fallback boolean;
  v_components jsonb;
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
         cc.course_code,
         cc.title,
         coalesce(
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
         cgc.official_coursework_max,
         cgc.official_final_max,
         cgc.bonus_input_mode,
         cgc.course_rank_metric,
         cgc.leaderboard_mode_override,
         cgc.is_default_fallback,
         cgc.coursework_components_json
    into v_cohort_id, v_course_code, v_course_title, v_canonical_id,
         v_cw_max, v_fin_max, v_bonus_mode, v_rank_metric, v_override_mode,
         v_is_default_fallback, v_components
  from public.course_offerings co
  join public.terms t on t.id = co.term_id
  join public.course_catalog cc on cc.id = co.course_catalog_id
  join public.course_grade_configs cgc on cgc.course_offering_id = co.id
  where co.id = p_offering_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'OFFERING_NOT_FOUND', 'error', 'Course offering or config not found.');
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
      round(avg(fc.effective_score) over (), 2) as eff_avg_val,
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
        'delta_from_avg', round(br.effective_score - br.eff_avg_val, 2),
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
    'course_code', v_course_code,
    'course_title', v_course_title,
    'canonical_id', v_canonical_id,
    'official_coursework_max', v_cw_max,
    'official_final_max', v_fin_max,
    'bonus_input_mode', v_bonus_mode,
    'rank_metric', v_rank_metric,
    'is_default_fallback', v_is_default_fallback,
    'leaderboard_mode_override', v_override_mode,
    'coursework_components_json', coalesce(v_components, '[]'::jsonb),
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
  v_has_any_finals boolean := false;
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

  select exists (
    select 1
    from public.grade_entries ge
    join public.course_offerings co on co.id = ge.course_offering_id
    where co.term_id = p_term_id
      and ge.publish_status = 'published'
      and ge.is_absent = false
      and ge.final_score is not null
  ) into v_has_any_finals;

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
      ge.course_offering_id,
      cc.course_code,
      cc.title as course_title,
      coalesce(
        (
          select ca.normalized_alias
          from public.course_aliases ca
          where ca.course_catalog_id = cc.id
            and ca.normalized_alias ~ '^[a-z0-9]+(-[a-z0-9]+)+$'
          order by length(ca.normalized_alias) asc
          limit 1
        ),
        lower(cc.course_code)
      ) as canonical_id,
      cgc.official_coursework_max,
      cgc.official_final_max,
      ge.raw_score,
      ge.effective_score,
      ge.overflow_bonus,
      ge.final_score,
      ge.official_total_score,
      rank() over (
        partition by ge.course_offering_id
        order by (case when cgc.course_rank_metric = 'effective' then ge.effective_score else ge.raw_score end) desc
      ) as course_rank,
      count(*) over (partition by ge.course_offering_id)::int as course_cohort_size
    from public.grade_entries ge
    join public.course_offerings co on co.id = ge.course_offering_id
    join public.course_catalog cc on cc.id = co.course_catalog_id
    join public.course_grade_configs cgc on cgc.course_offering_id = co.id
    where co.term_id = p_term_id
      and ge.publish_status = 'published'
      and ge.is_absent = false
      and ge.effective_score is not null
  ),
  agg as (
    select
      ce.student_identity_id,
      si.university_id,
      si.full_name,
      si.section_group,
      (si.bound_user_id is not null) as is_bound,
      si.is_anonymous,
      count(*)::int as graded_course_count,
      sum(ce.effective_score) as sum_effective,
      sum(ce.official_coursework_max) as sum_effective_max,
      (sum(ce.effective_score) / nullif(sum(ce.official_coursework_max), 0)) * 100.0 as exact_pct,
      sum(ce.official_total_score) filter (where ce.official_total_score is not null) as sum_official_total,
      sum(ce.official_coursework_max + ce.official_final_max) filter (where ce.official_total_score is not null) as sum_total_max,
      jsonb_agg(jsonb_build_object(
        'course_offering_id', ce.course_offering_id,
        'canonical_id', ce.canonical_id,
        'course_code', ce.course_code,
        'course_title', ce.course_title,
        'official_coursework_max', ce.official_coursework_max,
        'official_final_max', ce.official_final_max,
        'raw_score', ce.raw_score,
        'effective_score', ce.effective_score,
        'overflow_bonus', ce.overflow_bonus,
        'final_score', ce.final_score,
        'official_total_score', ce.official_total_score,
        'course_rank', ce.course_rank,
        'course_cohort_size', ce.course_cohort_size
      ) order by ce.course_code) as breakdown,
      pg_catalog.md5(p_term_id::text || ':' || ce.student_identity_id::text) as tie_hash
    from course_entries ce
    join public.student_identities si on si.id = ce.student_identity_id
    group by ce.student_identity_id, si.university_id, si.full_name, si.section_group, si.bound_user_id, si.is_anonymous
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
      v_effective_min_courses as min_courses_for_official_rank,
      v_has_any_finals as has_any_finals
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
        'sum_official_total', br.sum_official_total,
        'sum_total_max', br.sum_total_max,
        'with_finals_pct', case
          when br.sum_total_max is not null and br.sum_total_max > 0
            then round((br.sum_official_total / br.sum_total_max) * 100.0, 2)
          else null
        end,
        'breakdown', br.breakdown,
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

create or replace function public.admin_stage_grade_batch(
  p_offering_id uuid,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cohort_id uuid;
  v_program_id uuid;
  v_cw_max numeric;
  v_fin_max numeric;
  v_batch_id uuid;
  v_elem jsonb;
  v_norm_id text;
  v_disp_id text;
  v_si_id uuid;
  v_is_absent boolean;
  v_is_final_absent boolean;
  v_raw numeric;
  v_base numeric;
  v_bonus numeric;
  v_final numeric;
  v_eff_raw numeric;
  v_comp jsonb;
  v_seen_counts jsonb := '{}'::jsonb;
  v_dup_ids jsonb := '[]'::jsonb;
  v_dc_mismatches jsonb := '[]'::jsonb;
  v_cw_overflow jsonb := '[]'::jsonb;
  v_fin_overflow jsonb := '[]'::jsonb;
  v_unmatched jsonb := '[]'::jsonb;
  v_valid_rows jsonb := '[]'::jsonb;
  v_anomalies jsonb;
  v_total_rows integer := 0;
  v_valid_count integer := 0;
  v_cur_cnt integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select t.cohort_id, c.program_id, cgc.official_coursework_max, cgc.official_final_max
    into v_cohort_id, v_program_id, v_cw_max, v_fin_max
  from public.course_offerings co
  join public.terms t on t.id = co.term_id
  join public.cohorts c on c.id = t.cohort_id
  join public.course_grade_configs cgc on cgc.course_offering_id = co.id
  where co.id = p_offering_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'OFFERING_NOT_FOUND', 'error', 'Course offering or config not found.');
  end if;

  if not public.has_batch_admin_scope(v_cohort_id) then
    raise exception 'FORBIDDEN: insufficient scope to stage grades' using errcode = '42501';
  end if;

  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ROWS', 'error', 'p_rows must be a JSON array.');
  end if;

  for v_elem in select * from jsonb_array_elements(p_rows) loop
    v_total_rows := v_total_rows + 1;
    v_norm_id := lower(btrim(coalesce(v_elem->>'university_id', '')));
    if v_norm_id <> '' then
      v_cur_cnt := coalesce((v_seen_counts->>v_norm_id)::int, 0) + 1;
      v_seen_counts := jsonb_set(v_seen_counts, array[v_norm_id], to_jsonb(v_cur_cnt), true);
    end if;
  end loop;

  for v_norm_id, v_cur_cnt in select key, value::int from jsonb_each_text(v_seen_counts) loop
    if v_cur_cnt > 1 then
      v_dup_ids := v_dup_ids || jsonb_build_array(jsonb_build_object('university_id', upper(v_norm_id), 'count', v_cur_cnt));
    end if;
  end loop;

  for v_elem in select * from jsonb_array_elements(p_rows) loop
    v_disp_id := btrim(coalesce(v_elem->>'university_id', ''));
    v_norm_id := lower(v_disp_id);

    if v_norm_id = '' then
      v_unmatched := v_unmatched || jsonb_build_array(jsonb_build_object('university_id', '', 'reason', 'missing_id'));
      continue;
    end if;

    if coalesce((v_seen_counts->>v_norm_id)::int, 0) > 1 then
      continue;
    end if;

    select si.id into v_si_id
    from public.student_identities si
    where si.program_id = v_program_id
      and lower(btrim(si.university_id)) = v_norm_id
    limit 1;

    if not found then
      v_unmatched := v_unmatched || jsonb_build_array(jsonb_build_object('university_id', upper(v_disp_id), 'reason', 'not_found'));
      continue;
    end if;

    v_is_absent := coalesce((v_elem->>'is_absent')::boolean, false);
    v_is_final_absent := coalesce((v_elem->>'is_final_absent')::boolean, false);
    v_raw := case when jsonb_typeof(v_elem->'raw_score') = 'number' then (v_elem->>'raw_score')::numeric else null end;
    v_base := case when jsonb_typeof(v_elem->'base_score') = 'number' then (v_elem->>'base_score')::numeric else null end;
    v_bonus := case when jsonb_typeof(v_elem->'bonus_score') = 'number' then (v_elem->>'bonus_score')::numeric else null end;
    v_final := case when jsonb_typeof(v_elem->'final_score') = 'number' then (v_elem->>'final_score')::numeric else null end;
    v_comp := case when jsonb_typeof(v_elem->'component_scores_json') = 'object' then v_elem->'component_scores_json' else '{}'::jsonb end;

    if not v_is_absent and v_base is not null and v_bonus is not null and v_raw is not null then
      if abs(v_raw - (v_base + v_bonus)) > 0.001 then
        v_dc_mismatches := v_dc_mismatches || jsonb_build_array(jsonb_build_object(
          'university_id', upper(v_disp_id),
          'raw_score', v_raw,
          'base_score', v_base,
          'bonus_score', v_bonus
        ));
        continue;
      end if;
    end if;

    v_eff_raw := case
      when v_is_absent then null
      when v_raw is not null then v_raw
      when v_base is not null and v_bonus is not null then v_base + v_bonus
      else null
    end;

    if v_eff_raw is not null and v_eff_raw > v_cw_max then
      v_cw_overflow := v_cw_overflow || jsonb_build_array(jsonb_build_object(
        'university_id', upper(v_disp_id),
        'raw_score', v_eff_raw,
        'effective_score', v_cw_max,
        'overflow_bonus', v_eff_raw - v_cw_max
      ));
    end if;

    if not v_is_final_absent and v_final is not null and v_final > v_fin_max then
      v_fin_overflow := v_fin_overflow || jsonb_build_array(jsonb_build_object(
        'university_id', upper(v_disp_id),
        'final_score', v_final,
        'official_final_max', v_fin_max
      ));
    end if;

    v_valid_rows := v_valid_rows || jsonb_build_array(jsonb_build_object(
      'student_identity_id', v_si_id,
      'university_id', upper(v_disp_id),
      'is_absent', v_is_absent,
      'is_final_absent', v_is_final_absent,
      'raw_score', v_raw,
      'base_score', v_base,
      'bonus_score', v_bonus,
      'final_score', v_final,
      'component_scores_json', v_comp
    ));
    v_valid_count := v_valid_count + 1;
  end loop;

  v_anomalies := jsonb_build_object(
    'duplicate_ids', v_dup_ids,
    'double_count_mismatches', v_dc_mismatches,
    'coursework_overflow', v_cw_overflow,
    'final_overflow', v_fin_overflow,
    'unmatched_ids', v_unmatched,
    'total_rows', v_total_rows,
    'valid_count', v_valid_count
  );

  insert into public.grade_upload_batches (
    course_offering_id,
    status,
    uploaded_by,
    anomalies_json,
    staged_rows_json
  )
  values (
    p_offering_id,
    'draft',
    v_uid,
    v_anomalies,
    v_valid_rows
  )
  returning id into v_batch_id;

  for v_elem in select * from jsonb_array_elements(v_valid_rows) loop
    v_si_id := (v_elem->>'student_identity_id')::uuid;
    if not exists (
      select 1 from public.grade_entries ge
      where ge.course_offering_id = p_offering_id
        and ge.student_identity_id = v_si_id
    ) then
      insert into public.grade_entries (
        course_offering_id,
        student_identity_id,
        upload_batch_id,
        publish_status,
        is_absent,
        is_final_absent,
        raw_score,
        base_score,
        bonus_score,
        final_score,
        component_scores_json
      )
      values (
        p_offering_id,
        v_si_id,
        v_batch_id,
        'draft',
        coalesce((v_elem->>'is_absent')::boolean, false),
        coalesce((v_elem->>'is_final_absent')::boolean, false),
        case when jsonb_typeof(v_elem->'raw_score') = 'number' then (v_elem->>'raw_score')::numeric else null end,
        case when jsonb_typeof(v_elem->'base_score') = 'number' then (v_elem->>'base_score')::numeric else null end,
        case when jsonb_typeof(v_elem->'bonus_score') = 'number' then (v_elem->>'bonus_score')::numeric else null end,
        case when jsonb_typeof(v_elem->'final_score') = 'number' then (v_elem->>'final_score')::numeric else null end,
        coalesce(v_elem->'component_scores_json', '{}'::jsonb)
      )
      on conflict (course_offering_id, student_identity_id) do nothing;
    end if;
  end loop;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'stage_grade_batch',
    'grade_upload_batches',
    v_batch_id::text,
    null,
    jsonb_build_object('course_offering_id', p_offering_id, 'total_rows', v_total_rows, 'valid_count', v_valid_count)
  );

  return jsonb_build_object(
    'ok', true,
    'batch_id', v_batch_id,
    'status', 'draft',
    'total_rows', v_total_rows,
    'valid_count', v_valid_count,
    'anomalies', v_anomalies
  );
end;
$$;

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
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select * into v_batch
  from public.grade_upload_batches b
  where b.id = p_batch_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'BATCH_NOT_FOUND', 'error', 'Upload batch not found.');
  end if;

  v_cohort_id := masar_private.offering_cohort_id(v_batch.course_offering_id);
  if not public.has_batch_admin_scope(v_cohort_id) then
    raise exception 'FORBIDDEN: insufficient scope to publish this batch' using errcode = '42501';
  end if;

  if v_batch.status <> 'draft' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'error', 'Only draft batches can be published.');
  end if;

  for v_elem in select * from jsonb_array_elements(coalesce(v_batch.staged_rows_json, '[]'::jsonb)) loop
    v_si_id := (v_elem->>'student_identity_id')::uuid;

    select * into v_prev
    from public.grade_entries ge
    where ge.course_offering_id = v_batch.course_offering_id
      and ge.student_identity_id = v_si_id
    for update;

    if found and v_prev.publish_status = 'published' then
      v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
        'student_identity_id', v_si_id,
        'existed', true,
        'publish_status', v_prev.publish_status,
        'upload_batch_id', v_prev.upload_batch_id,
        'is_absent', v_prev.is_absent,
        'is_final_absent', v_prev.is_final_absent,
        'raw_score', v_prev.raw_score,
        'base_score', v_prev.base_score,
        'bonus_score', v_prev.bonus_score,
        'final_score', v_prev.final_score,
        'component_scores_json', v_prev.component_scores_json
      ));
    else
      v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
        'student_identity_id', v_si_id,
        'existed', false
      ));
    end if;

    insert into public.enrollments (student_identity_id, course_offering_id, status)
    values (v_si_id, v_batch.course_offering_id, 'active')
    on conflict (student_identity_id, course_offering_id) do nothing;

    insert into public.grade_entries (
      course_offering_id,
      student_identity_id,
      upload_batch_id,
      publish_status,
      is_absent,
      is_final_absent,
      raw_score,
      base_score,
      bonus_score,
      final_score,
      component_scores_json
    )
    values (
      v_batch.course_offering_id,
      v_si_id,
      v_batch.id,
      'published',
      coalesce((v_elem->>'is_absent')::boolean, false),
      coalesce((v_elem->>'is_final_absent')::boolean, false),
      case when jsonb_typeof(v_elem->'raw_score') = 'number' then (v_elem->>'raw_score')::numeric else null end,
      case when jsonb_typeof(v_elem->'base_score') = 'number' then (v_elem->>'base_score')::numeric else null end,
      case when jsonb_typeof(v_elem->'bonus_score') = 'number' then (v_elem->>'bonus_score')::numeric else null end,
      case when jsonb_typeof(v_elem->'final_score') = 'number' then (v_elem->>'final_score')::numeric else null end,
      coalesce(v_elem->'component_scores_json', '{}'::jsonb)
    )
    on conflict (course_offering_id, student_identity_id) do update
      set upload_batch_id = excluded.upload_batch_id,
          publish_status = 'published',
          is_absent = excluded.is_absent,
          is_final_absent = excluded.is_final_absent,
          raw_score = excluded.raw_score,
          base_score = excluded.base_score,
          bonus_score = excluded.bonus_score,
          final_score = excluded.final_score,
          component_scores_json = excluded.component_scores_json;

    v_published_count := v_published_count + 1;
  end loop;

  update public.grade_upload_batches
  set status = 'published',
      published_by = v_uid,
      published_at = now(),
      previous_snapshot_json = v_snapshot
  where id = v_batch.id;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'publish_grade_batch',
    'grade_upload_batches',
    v_batch.id::text,
    jsonb_build_object('status', 'draft'),
    jsonb_build_object('status', 'published', 'published_count', v_published_count, 'course_offering_id', v_batch.course_offering_id)
  );

  return jsonb_build_object(
    'ok', true,
    'batch_id', v_batch.id,
    'status', 'published',
    'published_count', v_published_count
  );
end;
$$;

create or replace function public.admin_rollback_grade_batch(p_batch_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.grade_upload_batches%rowtype;
  v_cohort_id uuid;
  v_in_last_three boolean := false;
  v_elem jsonb;
  v_si_id uuid;
  v_restored integer := 0;
  v_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = '42501';
  end if;

  select * into v_batch
  from public.grade_upload_batches b
  where b.id = p_batch_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'BATCH_NOT_FOUND', 'error', 'Upload batch not found.');
  end if;

  v_cohort_id := masar_private.offering_cohort_id(v_batch.course_offering_id);
  if not public.has_batch_admin_scope(v_cohort_id) then
    raise exception 'FORBIDDEN: insufficient scope to rollback this batch' using errcode = '42501';
  end if;

  if v_batch.status <> 'published' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATUS', 'error', 'Only published batches can be rolled back.');
  end if;

  select exists (
    select 1
    from (
      select b2.id
      from public.grade_upload_batches b2
      where b2.course_offering_id = v_batch.course_offering_id
        and b2.status = 'published'
      order by b2.published_at desc nulls last, b2.created_at desc
      limit 3
    ) recent
    where recent.id = v_batch.id
  ) into v_in_last_three;

  if not v_in_last_three then
    return jsonb_build_object('ok', false, 'code', 'ROLLBACK_WINDOW_EXCEEDED', 'error', 'Only the last 3 published batches can be rolled back.');
  end if;

  for v_elem in select * from jsonb_array_elements(coalesce(v_batch.previous_snapshot_json, '[]'::jsonb)) loop
    v_si_id := (v_elem->>'student_identity_id')::uuid;
    if coalesce((v_elem->>'existed')::boolean, false) then
      insert into public.grade_entries (
        course_offering_id,
        student_identity_id,
        upload_batch_id,
        publish_status,
        is_absent,
        is_final_absent,
        raw_score,
        base_score,
        bonus_score,
        final_score,
        component_scores_json
      )
      values (
        v_batch.course_offering_id,
        v_si_id,
        case when nullif(v_elem->>'upload_batch_id', '') is not null then (v_elem->>'upload_batch_id')::uuid else null end,
        coalesce(v_elem->>'publish_status', 'published'),
        coalesce((v_elem->>'is_absent')::boolean, false),
        coalesce((v_elem->>'is_final_absent')::boolean, false),
        case when jsonb_typeof(v_elem->'raw_score') = 'number' then (v_elem->>'raw_score')::numeric else null end,
        case when jsonb_typeof(v_elem->'base_score') = 'number' then (v_elem->>'base_score')::numeric else null end,
        case when jsonb_typeof(v_elem->'bonus_score') = 'number' then (v_elem->>'bonus_score')::numeric else null end,
        case when jsonb_typeof(v_elem->'final_score') = 'number' then (v_elem->>'final_score')::numeric else null end,
        coalesce(v_elem->'component_scores_json', '{}'::jsonb)
      )
      on conflict (course_offering_id, student_identity_id) do update
        set upload_batch_id = excluded.upload_batch_id,
            publish_status = excluded.publish_status,
            is_absent = excluded.is_absent,
            is_final_absent = excluded.is_final_absent,
            raw_score = excluded.raw_score,
            base_score = excluded.base_score,
            bonus_score = excluded.bonus_score,
            final_score = excluded.final_score,
            component_scores_json = excluded.component_scores_json;
      v_restored := v_restored + 1;
    else
      delete from public.grade_entries ge
      where ge.course_offering_id = v_batch.course_offering_id
        and ge.student_identity_id = v_si_id
        and ge.upload_batch_id = v_batch.id;
      v_deleted := v_deleted + 1;
    end if;
  end loop;

  update public.grade_upload_batches
  set status = 'rolled_back'
  where id = v_batch.id;

  insert into public.audit_logs (actor_user_id, action, target_table, target_id, before_json, after_json)
  values (
    v_uid,
    'rollback_grade_batch',
    'grade_upload_batches',
    v_batch.id::text,
    jsonb_build_object('status', 'published'),
    jsonb_build_object('status', 'rolled_back', 'restored_count', v_restored, 'deleted_count', v_deleted)
  );

  return jsonb_build_object(
    'ok', true,
    'batch_id', v_batch.id,
    'status', 'rolled_back',
    'restored_count', v_restored,
    'deleted_count', v_deleted
  );
end;
$$;

revoke all on function public.get_my_phase1_context() from public, anon;
revoke all on function public.admin_stage_grade_batch(uuid, jsonb) from public, anon;
revoke all on function public.admin_publish_grade_batch(uuid) from public, anon;
revoke all on function public.admin_rollback_grade_batch(uuid) from public, anon;

grant execute on function public.get_my_phase1_context() to authenticated;
grant execute on function public.admin_stage_grade_batch(uuid, jsonb) to authenticated;
grant execute on function public.admin_publish_grade_batch(uuid) to authenticated;
grant execute on function public.admin_rollback_grade_batch(uuid) to authenticated;
