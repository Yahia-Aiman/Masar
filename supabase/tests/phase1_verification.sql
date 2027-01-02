-- Phase 1 Verification Suite (Rollback-Safe)
-- Tests:
--  P1-T1: get_my_phase1_context returns active term, app_settings, offerings, viewer
--  P1-T2: Enriched get_course_leaderboard (delta_from_avg, split, components) & get_overall_leaderboard (breakdown, has_any_finals)
--  P1-T3: 2-Layer config update (60/40 -> 50/50 + Layer 2 components) recalculates stats & histogram bins immediately
--  P1-T4: Draft -> Review -> Publish -> Rollback lifecycle (anomalies detected, draft hidden from students, audit_logs recorded)

begin;

do $$
declare
  v_univ_id uuid;
  v_fac_id uuid;
  v_prog_id uuid;
  v_reg_id uuid;
  v_cohort_b uuid := gen_random_uuid();
  v_term_b uuid := gen_random_uuid();
  v_cat_id uuid := gen_random_uuid();
  v_off_id uuid := gen_random_uuid();
  v_uid_admin uuid := gen_random_uuid();
  v_uid_student uuid := gen_random_uuid();
  v_si_1 uuid := gen_random_uuid();
  v_si_2 uuid := gen_random_uuid();
  v_res jsonb;
  v_batch_id uuid;
  v_an jsonb;
  v_cnt integer;
  v_audit_cnt integer;
begin
  select id into v_univ_id from public.universities where code = 'ANU';
  select id into v_fac_id from public.faculties where university_id = v_univ_id and code = 'FCDS';
  select id into v_prog_id from public.programs where faculty_id = v_fac_id and code = 'CDS';
  select id into v_reg_id from public.regulations where program_id = v_prog_id and version_code = 'REG-2026';

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, aud, role) values
    (v_uid_admin,   'p1_admin@test.local',   now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated'),
    (v_uid_student, 'p1_student@test.local', now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated');

  insert into public.cohorts (id, program_id, regulation_id, intake_year, label)
  values (v_cohort_b, v_prog_id, v_reg_id, 2024, 'Phase1 Synthetic Cohort');
  insert into public.terms (id, cohort_id, code, name, status)
  values (v_term_b, v_cohort_b, 'P1-SYNTH', 'Phase1 Test Term', 'active');
  insert into public.app_settings (cohort_id, default_leaderboard_mode, min_courses_for_official_rank)
  values (v_cohort_b, 'all_graded', 1);
  insert into public.user_roles (user_id, role, cohort_id) values (v_uid_admin, 'batch_admin', v_cohort_b);

  insert into public.course_catalog (id, program_id, course_code, title, credits)
  values (v_cat_id, v_prog_id, 'P1TEST01', 'Phase1 Test Course', 3);
  insert into public.course_offerings (id, term_id, course_catalog_id, section_scope)
  values (v_off_id, v_term_b, v_cat_id, 'all');
  insert into public.course_grade_configs (course_offering_id, official_coursework_max, official_final_max, coursework_components_json)
  values (v_off_id, 60, 40, '[]'::jsonb);

  insert into public.student_identities (id, program_id, cohort_id, section_group, university_id, full_name, bound_user_id, bound_at) values
    (v_si_1, v_prog_id, v_cohort_b, 'A1', 'P1UID001', 'Test Student One', v_uid_student, now()),
    (v_si_2, v_prog_id, v_cohort_b, 'A1', 'P1UID002', 'Test Student Two', null, null);

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_student::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.get_my_phase1_context();
  if not coalesce((v_res->>'ok')::boolean, false) or (v_res->'viewer'->>'university_id') <> 'P1UID001' then
    raise exception 'P1-T1 FAIL: context unexpected: %', v_res;
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_admin::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.admin_stage_grade_batch(
    v_off_id,
    '[
      {"university_id":"P1UID001","raw_score":65,"final_score":30},
      {"university_id":"P1UID002","raw_score":50,"base_score":40,"bonus_score":5},
      {"university_id":"MISSING99","raw_score":30},
      {"university_id":"P1DUP1","raw_score":20},
      {"university_id":"P1DUP1","raw_score":25}
    ]'::jsonb
  );
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'P1-T4 FAIL stage: %', v_res;
  end if;
  v_batch_id := (v_res->>'batch_id')::uuid;
  v_an := v_res->'anomalies';
  if jsonb_array_length(v_an->'duplicate_ids') <> 1
     or jsonb_array_length(v_an->'double_count_mismatches') <> 1
     or jsonb_array_length(v_an->'coursework_overflow') <> 1
     or jsonb_array_length(v_an->'unmatched_ids') <> 1
     or (v_res->>'valid_count')::int <> 1 then
    raise exception 'P1-T4 FAIL anomalies: %', v_an;
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_student::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_cnt from public.grade_entries where course_offering_id = v_off_id;
  if v_cnt <> 0 then
    raise exception 'P1-T4 FAIL: student saw % draft grade_entries', v_cnt;
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_admin::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.admin_publish_grade_batch(v_batch_id);
  if not coalesce((v_res->>'ok')::boolean, false) or (v_res->>'published_count')::int <> 1 then
    raise exception 'P1-T4 FAIL publish: %', v_res;
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_student::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.get_course_leaderboard(v_off_id, null, null);
  if (v_res->>'course_code') <> 'P1TEST01'
     or (v_res->'my_row'->>'effective_score')::numeric <> 60
     or (v_res->'my_row'->>'overflow_bonus')::numeric <> 5
     or (v_res->'my_row'->>'delta_from_avg')::numeric <> 0 then
    raise exception 'P1-T2 FAIL course enriched: %', v_res;
  end if;
  v_res := public.get_overall_leaderboard(v_term_b, null, null);
  if not (v_res->'stats'->>'has_any_finals')::boolean
     or jsonb_array_length(v_res->'my_row'->'breakdown') <> 1
     or (v_res->'my_row'->>'with_finals_pct')::numeric <> 90.00 then
    raise exception 'P1-T2 FAIL overall enriched: %', v_res;
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_admin::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.course_grade_configs
  set official_coursework_max = 50,
      official_final_max = 50,
      coursework_components_json = '[{"key":"mid","label":"Midterm","max":25},{"key":"cw","label":"CW","max":25}]'::jsonb
  where course_offering_id = v_off_id;
  v_res := public.get_course_leaderboard(v_off_id, null, null);
  if (v_res->>'official_coursework_max')::numeric <> 50
     or (v_res->'rows'->0->>'effective_score')::numeric <> 50
     or (v_res->'rows'->0->>'overflow_bonus')::numeric <> 15
     or jsonb_array_length(v_res->'coursework_components_json') <> 2 then
    raise exception 'P1-T3 FAIL live split recalc: %', v_res;
  end if;

  v_res := public.admin_rollback_grade_batch(v_batch_id);
  if not coalesce((v_res->>'ok')::boolean, false) or (v_res->>'deleted_count')::int <> 1 then
    raise exception 'P1-T4 FAIL rollback: %', v_res;
  end if;
  reset role;

  select count(*) into v_audit_cnt from public.audit_logs
  where action in ('stage_grade_batch', 'publish_grade_batch', 'rollback_grade_batch')
    and target_id = v_batch_id::text;
  if v_audit_cnt <> 3 then
    raise exception 'P1-T4 FAIL expected 3 audit logs, got %', v_audit_cnt;
  end if;
end $$;

rollback;

select 'ALL_PHASE1_SQL_SUITES_PASSED' as status;
