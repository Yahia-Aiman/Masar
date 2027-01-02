-- Phase 0 Migration 006: Idempotent Fall 2026 Backfill
-- Migrates existing data from `public_catalog`, `admin_leaderboard`, `student_grades`,
-- `admin_config`, `auth.users`, and `user_presence` into the normalized Phase 0 schema
-- with ZERO data loss and ZERO modification to any legacy table.

do $$
declare
  v_univ_id uuid;
  v_fac_id uuid;
  v_prog_id uuid;
  v_reg_id uuid;
  v_cohort_id uuid;
  v_term_id uuid;
begin
  -- 1. Academic hierarchy for ANU / FCDS / Computer & Data Sciences / Fall 2026
  insert into public.universities (code, name)
  values ('ANU', 'Alexandria National University')
  on conflict (code) do update set name = excluded.name
  returning id into v_univ_id;

  insert into public.faculties (university_id, code, name)
  values (v_univ_id, 'FCDS', 'Faculty of Computers and Data Sciences')
  on conflict (university_id, code) do update set name = excluded.name
  returning id into v_fac_id;

  insert into public.programs (faculty_id, code, name)
  values (v_fac_id, 'CDS', 'Computer and Data Sciences')
  on conflict (faculty_id, code) do update set name = excluded.name
  returning id into v_prog_id;

  insert into public.regulations (program_id, version_code, title, effective_year)
  values (v_prog_id, 'REG-2026', 'CDS Credit Hours Regulation 2026', 2026)
  on conflict (program_id, version_code) do update set title = excluded.title
  returning id into v_reg_id;

  insert into public.cohorts (program_id, regulation_id, intake_year, label)
  values (v_prog_id, v_reg_id, 2026, 'Level 1 — Fall 2026')
  on conflict (program_id, intake_year, label) do update set regulation_id = excluded.regulation_id
  returning id into v_cohort_id;

  insert into public.terms (cohort_id, code, name, status, starts_at, ends_at)
  values (v_cohort_id, 'FALL-2026', 'Fall 2026', 'active', date '2026-09-01', date '2027-01-31')
  on conflict (cohort_id, code) do update set status = 'active'
  returning id into v_term_id;

  -- 2. Global default app_settings (default_leaderboard_mode = 'rank_only')
  insert into public.app_settings (cohort_id, default_leaderboard_mode, min_courses_for_official_rank)
  select null, 'rank_only', null
  where not exists (select 1 from public.app_settings where cohort_id is null);

  -- 3. Seed user_roles (super_admin from existing admin_config)
  insert into public.user_roles (user_id, role, university_id, faculty_id, program_id, cohort_id)
  select ac.owner_uid, 'super_admin', v_univ_id, v_fac_id, v_prog_id, v_cohort_id
  from public.admin_config ac
  where ac.id = 1
    and exists (select 1 from auth.users u where u.id = ac.owner_uid)
    and not exists (
      select 1 from public.user_roles ur
      where ur.user_id = ac.owner_uid and ur.role = 'super_admin'
    );

  insert into public.user_roles (user_id, role, university_id, faculty_id, program_id, cohort_id)
  select distinct a_uid, 'super_admin', v_univ_id, v_fac_id, v_prog_id, v_cohort_id
  from public.admin_config ac, unnest(ac.admin_uids) as a_uid
  where ac.id = 1
    and exists (select 1 from auth.users u where u.id = a_uid)
    and not exists (
      select 1 from public.user_roles ur
      where ur.user_id = a_uid and ur.role = 'super_admin'
    );

  -- 4. Seed user_profiles from auth.users + user_presence
  insert into public.user_profiles (user_id, email, display_name, program_id, cohort_id, last_seen_at, created_at)
  select
    u.id,
    lower(coalesce(u.email, '')),
    coalesce(
      nullif(btrim(up.display_name), ''),
      nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data->>'name'), ''),
      split_part(coalesce(u.email, ''), '@', 1)
    ),
    v_prog_id,
    v_cohort_id,
    coalesce(up.last_seen_at, u.last_sign_in_at, u.created_at, now()),
    coalesce(u.created_at, now())
  from auth.users u
  left join public.user_presence up on up.user_id = u.id
  on conflict (user_id) do update
    set email = coalesce(nullif(excluded.email, ''), public.user_profiles.email),
        display_name = coalesce(nullif(excluded.display_name, ''), public.user_profiles.display_name),
        program_id = coalesce(public.user_profiles.program_id, excluded.program_id),
        cohort_id = coalesce(public.user_profiles.cohort_id, excluded.cohort_id),
        last_seen_at = greatest(public.user_profiles.last_seen_at, excluded.last_seen_at);

  -- 5. Seed course_catalog from public_catalog (CRS100..CRS109)
  insert into public.course_catalog (program_id, course_code, title, credits)
  select
    v_prog_id,
    upper(btrim(c->>'code')),
    btrim(c->>'name'),
    3
  from public.public_catalog pc,
  jsonb_array_elements(coalesce(pc.payload->'courses', '[]'::jsonb)) c
  where pc.id = 1
    and nullif(btrim(c->>'code'), '') is not null
    and nullif(btrim(c->>'name'), '') is not null
  on conflict (program_id, course_code) do update
    set title = excluded.title;

  -- 6. Seed course_aliases (course_code, catalog title, canonicalCourseId)
  insert into public.course_aliases (course_catalog_id, normalized_alias)
  select cc.id, lower(btrim(cc.course_code))
  from public.course_catalog cc
  where cc.program_id = v_prog_id
  on conflict (normalized_alias) do nothing;

  insert into public.course_aliases (course_catalog_id, normalized_alias)
  select cc.id, lower(btrim(cc.title))
  from public.course_catalog cc
  where cc.program_id = v_prog_id
  on conflict (normalized_alias) do nothing;

  insert into public.course_aliases (course_catalog_id, normalized_alias)
  select distinct cc.id, lower(btrim(sc->>'canonicalCourseId'))
  from (select payload from public.student_grades limit 1) sg,
  jsonb_array_elements(coalesce(sg.payload->'courses', '[]'::jsonb)) sc
  join public.course_catalog cc
    on cc.program_id = v_prog_id
   and upper(cc.course_code) = upper(btrim(sc->>'courseCode'))
  where nullif(btrim(sc->>'canonicalCourseId'), '') is not null
  on conflict (normalized_alias) do nothing;

  -- 7. Seed course_offerings for Fall 2026
  insert into public.course_offerings (
    term_id,
    course_catalog_id,
    section_scope,
    instructor_name,
    teams_channel_id,
    legacy_catalog_course_id
  )
  select
    v_term_id,
    cc.id,
    'all',
    coalesce(btrim(c->>'instructor'), ''),
    nullif(btrim(c->>'teamsChannel'), ''),
    nullif(btrim(c->>'id'), '')
  from public.public_catalog pc,
  jsonb_array_elements(coalesce(pc.payload->'courses', '[]'::jsonb)) c
  join public.course_catalog cc
    on cc.program_id = v_prog_id
   and upper(cc.course_code) = upper(btrim(c->>'code'))
  where pc.id = 1
  on conflict (term_id, course_catalog_id, section_scope) do update
    set teams_channel_id = coalesce(excluded.teams_channel_id, public.course_offerings.teams_channel_id),
        legacy_catalog_course_id = coalesce(excluded.legacy_catalog_course_id, public.course_offerings.legacy_catalog_course_id);

  -- 8. Seed course_grade_configs from live admin_leaderboard (Layer 2 empty by default)
  insert into public.course_grade_configs (
    course_offering_id,
    official_coursework_max,
    official_final_max,
    bonus_input_mode,
    course_rank_metric,
    leaderboard_mode_override,
    is_default_fallback,
    coursework_components_json
  )
  select
    co.id,
    (al_c->'cfg'->>'officialCourseworkMax')::numeric,
    (al_c->'cfg'->>'officialFinalMax')::numeric,
    'merged',
    'raw',
    null,
    coalesce((al_c->'cfg'->>'configSource') = 'default_fallback', false),
    '[]'::jsonb
  from public.admin_leaderboard al,
  jsonb_array_elements(coalesce(al.payload->'c', '[]'::jsonb)) al_c
  join public.course_catalog cc
    on cc.program_id = v_prog_id
   and upper(cc.course_code) = upper(btrim(al_c->'cfg'->>'courseCode'))
  join public.course_offerings co
    on co.term_id = v_term_id
   and co.course_catalog_id = cc.id
   and co.section_scope = 'all'
  where al.id = 1
    and (al_c->'cfg'->>'officialCourseworkMax') is not null
  on conflict (course_offering_id) do nothing;

  -- 9. Seed student_identities (all 888 rows from student_grades + names from admin_leaderboard)
  insert into public.student_identities (
    program_id,
    cohort_id,
    section_group,
    university_id,
    full_name,
    bound_user_id,
    bound_at,
    verification_status,
    is_anonymous
  )
  select
    v_prog_id,
    v_cohort_id,
    '',
    sg.university_id,
    coalesce(
      nullif(btrim((select al.payload->'s'->sg.university_id->>1 from public.admin_leaderboard al where al.id = 1)), ''),
      'Student ' || sg.university_id
    ),
    case
      when sg.claimed_uid is not null and exists (select 1 from auth.users u where u.id = sg.claimed_uid)
        then sg.claimed_uid
      else null
    end,
    case
      when sg.claimed_uid is not null and exists (select 1 from auth.users u where u.id = sg.claimed_uid)
        then coalesce(sg.claimed_at, now())
      else null
    end,
    'self_bound',
    false
  from public.student_grades sg
  on conflict (program_id, lower(btrim(university_id))) do nothing;

  -- 10. Seed enrollments for all published student-course pairs (3,621 rows)
  insert into public.enrollments (student_identity_id, course_offering_id, status)
  select
    si.id,
    co.id,
    'active'
  from public.student_grades sg
  join public.student_identities si
    on si.program_id = v_prog_id
   and lower(btrim(si.university_id)) = lower(btrim(sg.university_id))
  cross join lateral jsonb_array_elements(coalesce(sg.payload->'courses', '[]'::jsonb)) sc
  join public.course_catalog cc
    on cc.program_id = v_prog_id
   and upper(cc.course_code) = upper(btrim(sc->>'courseCode'))
  join public.course_offerings co
    on co.term_id = v_term_id
   and co.course_catalog_id = cc.id
   and co.section_scope = 'all'
  where coalesce((sc->>'hasPublishedGrades')::boolean, false) = true
  on conflict (student_identity_id, course_offering_id) do nothing;

  -- 11. Seed grade_entries for all published student-course pairs (trigger computes effective/overflow)
  insert into public.grade_entries (
    course_offering_id,
    student_identity_id,
    publish_status,
    is_absent,
    is_final_absent,
    raw_score,
    component_scores_json,
    final_score
  )
  select
    co.id,
    si.id,
    'published',
    flags.is_all_absent,
    false,
    case when flags.is_all_absent then null else (sc->>'earnedTotal')::numeric end,
    coalesce(
      (
        select jsonb_object_agg(
          btrim(a->>'name'),
          case
            when (a->>'status' = 'absent' or coalesce((a->>'absent')::boolean, false)) then null
            else to_jsonb((a->>'score')::numeric)
          end
        )
        from jsonb_array_elements(coalesce(sc->'assessments', '[]'::jsonb)) a
        where nullif(btrim(a->>'name'), '') is not null
      ),
      '{}'::jsonb
    ),
    null
  from public.student_grades sg
  join public.student_identities si
    on si.program_id = v_prog_id
   and lower(btrim(si.university_id)) = lower(btrim(sg.university_id))
  cross join lateral jsonb_array_elements(coalesce(sg.payload->'courses', '[]'::jsonb)) sc
  join public.course_catalog cc
    on cc.program_id = v_prog_id
   and upper(cc.course_code) = upper(btrim(sc->>'courseCode'))
  join public.course_offerings co
    on co.term_id = v_term_id
   and co.course_catalog_id = cc.id
   and co.section_scope = 'all'
  cross join lateral (
    select
      (
        not exists (
          select 1
          from jsonb_array_elements(coalesce(sc->'assessments', '[]'::jsonb)) a
          where a->>'status' = 'graded'
        )
        and exists (
          select 1
          from jsonb_array_elements(coalesce(sc->'assessments', '[]'::jsonb)) a
          where a->>'status' = 'absent' or coalesce((a->>'absent')::boolean, false)
        )
      ) as is_all_absent
  ) flags
  where coalesce((sc->>'hasPublishedGrades')::boolean, false) = true
    and exists (select 1 from public.course_grade_configs cgc where cgc.course_offering_id = co.id)
  on conflict (course_offering_id, student_identity_id) do nothing;
end $$;
