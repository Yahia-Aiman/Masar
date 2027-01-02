-- Phase 0 Mandatory Verification Test Suite (Rollback-Safe)
-- Run inside a transaction that ALWAYS rolls back so ZERO synthetic test data persists in prod.
-- Covers:
--   T1: Zero data loss & exact Fall 2026 baseline parity
--   T2: 4-Mode Leaderboard & Zero DevTools Leak (rank_only, bound_only, all_graded, both_student_toggle, anonymous)
--   T3: Instant 1:1 ID Binding, ID_ALREADY_BOUND conflict & admin_unbind_student_identity + audit_logs
--   T4: Dynamic Capping (60/40 & 50/50), Optional Components Validation, Double-Count Guard & Zero Carryover
--   T5: NULL/is_absent vs explicit 0 & draft isolation
--   T6: Scoped RBAC Isolation (batch_admin other cohort, content_moderator zero grade access, student no peers) & Neutral Tie Order
--   T7: admin_inspect_student (non-binding) & admin_export_backup_json() (super_admin only)

begin;

do $$
declare
  -- Existing prod IDs
  v_univ_id uuid;
  v_fac_id uuid;
  v_prog_id uuid;
  v_reg_id uuid;
  v_cohort_a uuid;
  v_term_a uuid;

  -- Synthetic test entities (rolled back at end)
  v_cohort_b uuid := gen_random_uuid();
  v_term_b uuid := gen_random_uuid();
  v_cat_60 uuid := gen_random_uuid();
  v_cat_50 uuid := gen_random_uuid();
  v_off_60 uuid := gen_random_uuid();
  v_off_50 uuid := gen_random_uuid();
  v_off_b uuid := gen_random_uuid();

  v_uid_super uuid := gen_random_uuid();
  v_uid_batch_b uuid := gen_random_uuid();
  v_uid_mod uuid := gen_random_uuid();
  v_uid_s1 uuid := gen_random_uuid();
  v_uid_s2 uuid := gen_random_uuid();
  v_uid_s3 uuid := gen_random_uuid();

  v_si_1 uuid := gen_random_uuid();
  v_si_2 uuid := gen_random_uuid();
  v_si_3 uuid := gen_random_uuid();
  v_si_draft uuid := gen_random_uuid();
  v_si_absent uuid := gen_random_uuid();
  v_si_zero uuid := gen_random_uuid();
  v_si_tie_a uuid := gen_random_uuid();
  v_si_tie_b uuid := gen_random_uuid();

  v_res jsonb;
  v_ge public.grade_entries%rowtype;
  v_err_caught boolean;
  v_cnt integer;
  v_sg_cnt integer;
  v_si_cnt integer;
  v_enr_cnt integer;
  v_ge_cnt integer;
  v_ge_graded integer;
  v_ge_absent integer;
  v_mismatch integer;
  v_backup jsonb;
  v_tie_ids text[];
begin
  -- =========================================================================
  -- T1: ZERO DATA LOSS & EXACT FALL 2026 PARITY
  -- =========================================================================
  select count(*) into v_sg_cnt from public.student_grades;
  select count(*) into v_si_cnt from public.student_identities;
  select count(*) into v_enr_cnt from public.enrollments;
  select count(*) into v_ge_cnt from public.grade_entries;
  select count(*) filter (where not is_absent and raw_score is not null) into v_ge_graded from public.grade_entries;
  select count(*) filter (where is_absent) into v_ge_absent from public.grade_entries;

  if v_si_cnt <> v_sg_cnt then
    raise exception 'T1 FAIL: student_identities (%) <> student_grades (%)', v_si_cnt, v_sg_cnt;
  end if;
  if v_enr_cnt <> 3621 or v_ge_cnt <> 3621 or v_ge_graded <> 3500 or v_ge_absent <> 121 then
    raise exception 'T1 FAIL: enrollment/grade counts mismatch enr=% ge=% graded=% absent=%',
      v_enr_cnt, v_ge_cnt, v_ge_graded, v_ge_absent;
  end if;

  with expected as (
    select
      al_c->'cfg'->>'courseCode' as course_code,
      (al_c->'st'->>'cohortSize')::int as exp_n,
      (al_c->'st'->>'absentCount')::int as exp_absent,
      (al_c->'st'->>'rawMax')::numeric as exp_raw_max,
      (al_c->'st'->>'overflowStudentCount')::int as exp_overflow,
      (al_c->'st'->>'rawAvg')::numeric as exp_raw_avg,
      (al_c->'st'->>'effectiveAvg')::numeric as exp_eff_avg
    from public.admin_leaderboard al,
    jsonb_array_elements(al.payload->'c') al_c
    where al.id = 1
  ),
  actual as (
    select
      cc.course_code,
      count(*) filter (where not ge.is_absent and ge.raw_score is not null)::int as act_n,
      count(*) filter (where ge.is_absent)::int as act_absent,
      max(ge.raw_score) filter (where not ge.is_absent) as act_raw_max,
      count(*) filter (where ge.overflow_bonus > 0)::int as act_overflow,
      round(avg(ge.raw_score) filter (where not ge.is_absent), 2) as act_raw_avg,
      round(avg(ge.effective_score) filter (where not ge.is_absent), 2) as act_eff_avg
    from public.grade_entries ge
    join public.course_offerings co on co.id = ge.course_offering_id
    join public.course_catalog cc on cc.id = co.course_catalog_id
    group by cc.course_code
  )
  select count(*) into v_mismatch
  from expected e
  full outer join actual a using (course_code)
  where e.course_code is null or a.course_code is null
     or e.exp_n <> a.act_n
     or e.exp_absent <> a.act_absent
     or e.exp_raw_max <> a.act_raw_max
     or e.exp_overflow <> a.act_overflow
     or abs(e.exp_raw_avg - a.act_raw_avg) > 0.01
     or abs(e.exp_eff_avg - a.act_eff_avg) > 0.01;

  if v_mismatch <> 0 then
    raise exception 'T1 FAIL: % course(s) mismatched admin_leaderboard baseline', v_mismatch;
  end if;

  raise notice 'T1 PASS: zero data loss (students=%, enr=%, graded=%, absent=%, mismatches=0)',
    v_si_cnt, v_enr_cnt, v_ge_graded, v_ge_absent;

  -- Setup synthetic isolated hierarchy for T2–T7
  select id into v_univ_id from public.universities where code = 'ANU';
  select id into v_fac_id from public.faculties where university_id = v_univ_id and code = 'FCDS';
  select id into v_prog_id from public.programs where faculty_id = v_fac_id and code = 'CDS';
  select id into v_reg_id from public.regulations where program_id = v_prog_id and version_code = 'REG-2026';
  select id into v_cohort_a from public.cohorts where program_id = v_prog_id and label = 'Level 1 — Fall 2026';
  select id into v_term_a from public.terms where cohort_id = v_cohort_a and code = 'FALL-2026';

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, aud, role)
  values
    (v_uid_super,   'p0_super@test.local',  now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated'),
    (v_uid_batch_b, 'p0_batchb@test.local', now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated'),
    (v_uid_mod,     'p0_mod@test.local',    now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated'),
    (v_uid_s1,      'p0_s1@test.local',     now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated'),
    (v_uid_s2,      'p0_s2@test.local',     now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated'),
    (v_uid_s3,      'p0_s3@test.local',     now(), '{"provider":"email"}'::jsonb, 'authenticated', 'authenticated');

  insert into public.cohorts (id, program_id, regulation_id, intake_year, label)
  values (v_cohort_b, v_prog_id, v_reg_id, 2025, 'Phase0 Synthetic Cohort B');

  insert into public.terms (id, cohort_id, code, name, status)
  values (v_term_b, v_cohort_b, 'P0-SYNTH-B', 'Synthetic Test Term B', 'active');

  insert into public.app_settings (cohort_id, default_leaderboard_mode, min_courses_for_official_rank)
  values (v_cohort_b, 'rank_only', null);

  insert into public.user_roles (user_id, role, cohort_id) values
    (v_uid_super,   'super_admin',       v_cohort_a),
    (v_uid_batch_b, 'batch_admin',       v_cohort_b),
    (v_uid_mod,     'content_moderator', v_cohort_b);

  insert into public.course_catalog (id, program_id, course_code, title, credits) values
    (v_cat_60, v_prog_id, 'P0TEST60', 'Test 60/40 Course', 3),
    (v_cat_50, v_prog_id, 'P0TEST50', 'Test 50/50 Course', 3);

  insert into public.course_offerings (id, term_id, course_catalog_id, section_scope) values
    (v_off_60, v_term_b, v_cat_60, 'all'),
    (v_off_50, v_term_b, v_cat_50, 'all'),
    (v_off_b,  v_term_b, v_cat_60, 'sec1');

  insert into public.course_grade_configs (course_offering_id, official_coursework_max, official_final_max, coursework_components_json) values
    (v_off_60, 60, 40, '[{"key":"mid","label":"Midterm","max":30},{"key":"quiz","label":"Quizzes","max":30}]'::jsonb),
    (v_off_50, 50, 50, '[]'::jsonb),
    (v_off_b,  60, 40, '[]'::jsonb);

  -- =========================================================================
  -- T4: DYNAMIC CAPPING, OPTIONAL COMPONENTS, DOUBLE-COUNT GUARD & ZERO CARRYOVER
  -- =========================================================================
  v_err_caught := false;
  begin
    update public.course_grade_configs
    set coursework_components_json = '[{"key":"bad","label":"Bad","max":0}]'::jsonb
    where course_offering_id = v_off_50;
  exception when others then
    v_err_caught := true;
  end;
  if not v_err_caught then
    raise exception 'T4 FAIL: component max=0 was accepted';
  end if;

  insert into public.student_identities (id, program_id, cohort_id, section_group, university_id, full_name) values
    (v_si_1,      v_prog_id, v_cohort_b, 'G1', 'P0UID001', 'Alpha Student One'),
    (v_si_2,      v_prog_id, v_cohort_b, 'G1', 'P0UID002', 'Beta Student Two'),
    (v_si_3,      v_prog_id, v_cohort_b, 'G2', 'P0UID003', 'Gamma Student Three'),
    (v_si_draft,  v_prog_id, v_cohort_b, 'G1', 'P0UID004', 'Draft Student Four'),
    (v_si_absent, v_prog_id, v_cohort_b, 'G1', 'P0UID005', 'Absent Student Five'),
    (v_si_zero,   v_prog_id, v_cohort_b, 'G1', 'P0UID006', 'Zero Student Six'),
    (v_si_tie_a,  v_prog_id, v_cohort_b, 'G2', 'P0UID007', 'AAA Tied Student'),
    (v_si_tie_b,  v_prog_id, v_cohort_b, 'G2', 'P0UID008', 'ZZZ Tied Student');

  -- 60/40: 55 stays 55/60 (no rescaling from 70 sheet)
  insert into public.grade_entries (course_offering_id, student_identity_id, publish_status, raw_score, final_score)
  values (v_off_60, v_si_1, 'published', 55, null)
  returning * into v_ge;
  if v_ge.effective_score <> 55 or v_ge.overflow_bonus <> 0 or v_ge.official_total_score is not null then
    raise exception 'T4 FAIL: 60/40 raw=55 unexpected: eff=% ov=% tot=%', v_ge.effective_score, v_ge.overflow_bonus, v_ge.official_total_score;
  end if;

  -- 60/40: 67 + 30 final => 60 + 30 = 90/100 (+7 overflow, ZERO carryover)
  insert into public.grade_entries (course_offering_id, student_identity_id, publish_status, raw_score, final_score)
  values (v_off_60, v_si_2, 'published', 67, 30)
  returning * into v_ge;
  if v_ge.effective_score <> 60 or v_ge.overflow_bonus <> 7 or v_ge.official_total_score <> 90 then
    raise exception 'T4 FAIL: 60/40 raw=67 final=30 unexpected: eff=% ov=% tot=%', v_ge.effective_score, v_ge.overflow_bonus, v_ge.official_total_score;
  end if;

  -- 50/50: 44 stays 44/50
  insert into public.grade_entries (course_offering_id, student_identity_id, publish_status, raw_score, final_score)
  values (v_off_50, v_si_1, 'published', 44, null)
  returning * into v_ge;
  if v_ge.effective_score <> 44 or v_ge.overflow_bonus <> 0 then
    raise exception 'T4 FAIL: 50/50 raw=44 unexpected: eff=% ov=%', v_ge.effective_score, v_ge.overflow_bonus;
  end if;

  -- 50/50: 47 base + 6 bonus => effective 50, overflow 3, effective_bonus 3
  insert into public.grade_entries (course_offering_id, student_identity_id, publish_status, base_score, bonus_score, final_score)
  values (v_off_50, v_si_2, 'published', 47, 6, 40)
  returning * into v_ge;
  if v_ge.raw_score <> 53 or v_ge.effective_score <> 50 or v_ge.effective_bonus <> 3 or v_ge.overflow_bonus <> 3 or v_ge.official_total_score <> 90 then
    raise exception 'T4 FAIL: 50/50 base=47 bonus=6 final=40 unexpected: raw=% eff=% eb=% ov=% tot=%',
      v_ge.raw_score, v_ge.effective_score, v_ge.effective_bonus, v_ge.overflow_bonus, v_ge.official_total_score;
  end if;

  -- Double-count guard must reject mismatched raw vs base+bonus
  v_err_caught := false;
  begin
    insert into public.grade_entries (course_offering_id, student_identity_id, publish_status, raw_score, base_score, bonus_score)
    values (v_off_50, v_si_3, 'published', 55, 45, 5);
  exception when others then
    v_err_caught := sqlerrm like '%DOUBLE_COUNT_GUARD%';
  end;
  if not v_err_caught then
    raise exception 'T4 FAIL: DOUBLE_COUNT_GUARD did not trigger';
  end if;

  -- Remaining rows for T2, T5, T6
  insert into public.grade_entries (course_offering_id, student_identity_id, publish_status, is_absent, raw_score) values
    (v_off_60, v_si_3,      'published', false, 40),
    (v_off_60, v_si_draft,  'draft',     false, 59),
    (v_off_60, v_si_absent, 'published', true,  null),
    (v_off_60, v_si_zero,   'published', false, 0),
    (v_off_60, v_si_tie_a,  'published', false, 45),
    (v_off_60, v_si_tie_b,  'published', false, 45);

  insert into public.enrollments (student_identity_id, course_offering_id, status) values
    (v_si_1, v_off_60, 'active'),
    (v_si_1, v_off_50, 'active'),
    (v_si_2, v_off_60, 'active'),
    (v_si_2, v_off_50, 'active');

  raise notice 'T4 PASS: dynamic capping (60/40 & 50/50), components check, double-count guard, zero carryover';

  -- =========================================================================
  -- T3: INSTANT 1:1 ID BINDING & ADMIN UNBIND + AUDIT LOGS
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s1::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.bind_my_student_id(v_prog_id, 'P0UID001');
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'T3 FAIL: s1 bind failed: %', v_res;
  end if;

  -- Second user trying same ID must get ID_ALREADY_BOUND with zero owner leak
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s2::text, 'role', 'authenticated')::text, true);
  v_res := public.bind_my_student_id(v_prog_id, 'p0uid001');
  if (v_res->>'code') <> 'ID_ALREADY_BOUND' or v_res::text like '%' || v_uid_s1::text || '%' then
    raise exception 'T3 FAIL: s2 conflict unexpected: %', v_res;
  end if;

  -- Bind s2 to its own ID
  v_res := public.bind_my_student_id(v_prog_id, 'P0UID002');
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'T3 FAIL: s2 bind own failed: %', v_res;
  end if;

  -- Admin unbind frees s2's ID and logs to audit_logs
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_batch_b::text, 'role', 'authenticated')::text, true);
  v_res := public.admin_unbind_student_identity(v_si_2, 'test manual unbind');
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'T3 FAIL: admin unbind failed: %', v_res;
  end if;

  -- Now s3 can bind P0UID002 cleanly
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s3::text, 'role', 'authenticated')::text, true);
  v_res := public.bind_my_student_id(v_prog_id, 'P0UID002');
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'T3 FAIL: s3 re-bind after unbind failed: %', v_res;
  end if;

  -- S1 enables anonymity
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s1::text, 'role', 'authenticated')::text, true);
  v_res := public.set_my_anonymity(true);
  if not coalesce((v_res->>'is_anonymous')::boolean, false) then
    raise exception 'T3 FAIL: set_my_anonymity failed: %', v_res;
  end if;
  reset role;

  select count(*) into v_cnt from public.audit_logs
  where action in ('bind_student_id', 'admin_unbind_student_identity', 'set_my_anonymity')
    and target_id in (v_si_1::text, v_si_2::text);
  if v_cnt < 4 then
    raise exception 'T3 FAIL: expected >= 4 audit_logs entries, got %', v_cnt;
  end if;

  -- Verify audit_logs immutability trigger
  v_err_caught := false;
  begin
    delete from public.audit_logs where target_id = v_si_1::text;
  exception when others then
    v_err_caught := sqlerrm like '%AUDIT_LOG_IMMUTABLE%';
  end;
  if not v_err_caught then
    raise exception 'T3 FAIL: audit_logs was mutable!';
  end if;

  raise notice 'T3 PASS: 1:1 instant binding, ID_ALREADY_BOUND, admin unbind, anonymity, immutable audit_logs';

  -- =========================================================================
  -- T2 & T5: 4-MODE LEADERBOARD, ZERO DEVTOOLS LEAK, NULL VS 0 & DRAFT ISOLATION
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s3::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.get_course_leaderboard(v_off_60, null, null);
  if (v_res->>'effective_mode') <> 'rank_only'
     or jsonb_array_length(v_res->'rows') <> 1
     or (v_res->'rows'->0->>'is_self')::boolean is not true
     or (v_res->'stats'->>'n_course')::int <> 6
     or (v_res->'stats'->>'absent_count')::int <> 1
     or (v_res->'stats'->>'raw_min')::numeric <> 0
     or v_res::text like '%Draft Student Four%'
     or v_res::text like '%Alpha Student One%'
     or v_res::text like '%P0UID001%' then
    raise exception 'T2/T5 FAIL rank_only: %', v_res;
  end if;

  -- Direct SELECT on grade_entries by student must return ONLY own published row (no draft, no peers)
  select count(*) into v_cnt from public.grade_entries where course_offering_id = v_off_60;
  if v_cnt <> 1 then
    raise exception 'T5 FAIL: student direct SELECT saw % grade_entries (expected 1)', v_cnt;
  end if;
  reset role;

  -- Mode 2: bound_only
  update public.course_grade_configs set leaderboard_mode_override = 'bound_only' where course_offering_id = v_off_60;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s3::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.get_course_leaderboard(v_off_60, null, null);
  if jsonb_array_length(v_res->'rows') <> 2
     or v_res::text like '%Alpha Student One%'
     or v_res::text like '%P0UID001%'
     or v_res::text not like '%طالب مجهول%' then
    raise exception 'T2 FAIL bound_only / anon redaction: %', v_res;
  end if;
  reset role;

  -- Mode 3: both_student_toggle
  update public.course_grade_configs set leaderboard_mode_override = 'both_student_toggle' where course_offering_id = v_off_60;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_s3::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.get_course_leaderboard(v_off_60, 'bound', null);
  if not (v_res->>'can_toggle_scope')::boolean or jsonb_array_length(v_res->'rows') <> 2 then
    raise exception 'T2 FAIL both_student_toggle bound: %', v_res;
  end if;
  v_res := public.get_course_leaderboard(v_off_60, 'all', null);
  if jsonb_array_length(v_res->'rows') <> 6
     or v_res::text like '%Alpha Student One%'
     or v_res::text like '%P0UID001%' then
    raise exception 'T2 FAIL both_student_toggle all: %', v_res;
  end if;

  -- Overall leaderboard check (coursework-only weighted %, anon redaction)
  v_res := public.get_overall_leaderboard(v_term_b, 'bound', null);
  if not (v_res->>'ok')::boolean or (v_res->'rows'->0->>'weighted_pct')::numeric <> 100.00 then
    raise exception 'T2 FAIL overall bound: %', v_res;
  end if;
  reset role;

  -- Neutral tie ordering in all_graded
  update public.course_grade_configs set leaderboard_mode_override = 'all_graded' where course_offering_id = v_off_60;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_batch_b::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.get_course_leaderboard(v_off_60, null, null);
  select array_agg(elem->>'university_id') into v_tie_ids
  from jsonb_array_elements(v_res->'rows') elem
  where (elem->>'raw_score')::numeric = 45;
  reset role;

  if v_tie_ids[1] is distinct from (
    select si.university_id from public.student_identities si
    where si.id in (v_si_tie_a, v_si_tie_b)
    order by md5(v_off_60::text || ':' || si.id::text) asc
    limit 1
  ) then
    raise exception 'T6 FAIL: tie order did not match neutral MD5 hash';
  end if;

  raise notice 'T2/T5 PASS: 4 modes, anonymous redaction, NULL/absent vs 0, draft isolation, overall %, neutral tie order';

  -- =========================================================================
  -- T6: SCOPED RBAC ISOLATION (batch_admin cross-cohort & content_moderator)
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_mod::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_cnt from public.student_identities;
  if v_cnt <> 0 then
    raise exception 'T6 FAIL: content_moderator saw % student_identities', v_cnt;
  end if;
  select count(*) into v_cnt from public.grade_entries;
  if v_cnt <> 0 then
    raise exception 'T6 FAIL: content_moderator saw % grade_entries', v_cnt;
  end if;
  v_err_caught := false;
  begin
    perform public.get_course_leaderboard(v_off_60, 'all', null);
  exception when insufficient_privilege then
    v_err_caught := true;
  end;
  if not v_err_caught then
    raise exception 'T6 FAIL: content_moderator was allowed into get_course_leaderboard';
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_batch_b::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_cnt from public.student_identities where cohort_id = v_cohort_a;
  if v_cnt <> 0 then
    raise exception 'T6 FAIL: batch_admin B saw % rows from Cohort A', v_cnt;
  end if;
  select count(*) into v_cnt from public.grade_entries ge
  join public.course_offerings co on co.id = ge.course_offering_id
  where co.term_id = v_term_a;
  if v_cnt <> 0 then
    raise exception 'T6 FAIL: batch_admin B saw % grade_entries from Term A', v_cnt;
  end if;
  reset role;

  raise notice 'T6 PASS: RBAC cross-cohort isolation & content_moderator zero grade access';

  -- =========================================================================
  -- T7: admin_inspect_student (non-binding) & admin_export_backup_json()
  -- =========================================================================
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_batch_b::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := public.admin_inspect_student(v_si_1, v_term_b);
  if not (v_res->>'ok')::boolean or jsonb_array_length(v_res->'grades') <> 2 then
    raise exception 'T7 FAIL: admin_inspect_student failed: %', v_res;
  end if;
  if public.current_student_identity_id() is not null then
    raise exception 'T7 FAIL: admin_inspect_student bound the admin account!';
  end if;

  v_err_caught := false;
  begin
    perform public.admin_export_backup_json();
  exception when insufficient_privilege then
    v_err_caught := true;
  end;
  if not v_err_caught then
    raise exception 'T7 FAIL: non-super_admin ran admin_export_backup_json()';
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid_super::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_backup := public.admin_export_backup_json();
  if jsonb_array_length(v_backup->'student_identities') < 888 then
    raise exception 'T7 FAIL: backup missing student_identities';
  end if;
  reset role;

  raise notice 'T7 PASS: admin_inspect_student non-binding & admin_export_backup_json super_admin-only';
  raise notice 'ALL 7 PHASE 0 VERIFICATION SUITES PASSED — ROLLING BACK SYNTHETIC DATA';
end $$;

rollback;
