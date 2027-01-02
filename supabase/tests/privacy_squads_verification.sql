-- Mandatory Verification Suite for Migration 008 (Privacy Mode & Private Friend Squads)
-- Runs ENTIRELY inside BEGIN ... ROLLBACK so zero test data persists in live Supabase.
-- Covers all 6 required verification suites:
--   1. Global Rank-Only Anti-Leak (0 peer rows in course & overall leaderboards)
--   2. Squad Isolation & Dual Ranks (4-student cohort, 2-member squad, Course + Overall, absent unranked)
--   3. Blind ID Invite Anti-Enumeration (non-existent, unbound, bound -> identical JSON)
--   4. Invite Accept / Decline (24h cooldown) / Block / 7-Day Expiry
--   5. Unauthorized Access (non-member rejected with 42501) & Instant Leave
--   6. Anti-Bypass Limits (`max_squad_members`, `squads_enabled = false`, `max_squads_per_student`)
--      & `preview_friend_squad_by_code` exposes zero member names/scores

begin;

do $$
declare
  v_univ_id uuid;
  v_fac_id uuid;
  v_prog_id uuid;
  v_reg_id uuid;
  v_cohort_id uuid;
  v_term_id uuid;
  v_cat_1 uuid;
  v_cat_2 uuid;
  v_off_1 uuid;
  v_off_2 uuid;
  v_uid_a uuid := gen_random_uuid();
  v_uid_b uuid := gen_random_uuid();
  v_uid_c uuid := gen_random_uuid();
  v_uid_d uuid := gen_random_uuid();
  v_si_a uuid;
  v_si_b uuid;
  v_si_c uuid;
  v_si_d uuid;
  v_si_unbound uuid;
  v_res jsonb;
  v_res2 jsonb;
  v_res3 jsonb;
  v_squad_id uuid;
  v_squad_2_id uuid;
  v_code text;
  v_inv_id uuid;
  v_err_caught boolean;
  v_row jsonb;
  v_settings_id uuid;
  v_cnt int;
begin
  -- Create isolated synthetic program/cohort/term/courses so real Fall 2026 data is untouched
  insert into public.universities (name, code) values ('Test Univ P8', 'TSTU8_' || substr(gen_random_uuid()::text, 1, 6))
  returning id into v_univ_id;
  insert into public.faculties (university_id, name, code) values (v_univ_id, 'Test Fac', 'TSTF8')
  returning id into v_fac_id;
  insert into public.programs (faculty_id, name, code) values (v_fac_id, 'Test Prog', 'TSTP8')
  returning id into v_prog_id;
  insert into public.regulations (program_id, version_code, title, effective_year) values (v_prog_id, 'R2099', 'Test Reg 2099', 2099)
  returning id into v_reg_id;
  insert into public.cohorts (program_id, regulation_id, intake_year, label) values (v_prog_id, v_reg_id, 2099, 'Test Cohort 2099')
  returning id into v_cohort_id;
  insert into public.terms (cohort_id, code, name, status) values (v_cohort_id, 'TST2099', 'Test Term 2099', 'active')
  returning id into v_term_id;

  -- App settings for isolated cohort (rank_only enforced!)
  insert into public.app_settings (cohort_id, default_leaderboard_mode, min_courses_for_official_rank, squads_enabled, max_squad_members, max_squads_per_student, max_pending_invites_per_squad)
  values (v_cohort_id, 'rank_only', 1, true, 2, 2, 10)
  returning id into v_settings_id;

  -- 2 courses: C1 (60/40) and C2 (50/50)
  insert into public.course_catalog (program_id, course_code, title, credits)
  values (v_prog_id, 'T101', 'Test Course 1', 3) returning id into v_cat_1;
  insert into public.course_offerings (term_id, course_catalog_id, section_scope)
  values (v_term_id, v_cat_1, 'all') returning id into v_off_1;
  insert into public.course_grade_configs (course_offering_id, official_coursework_max, official_final_max, bonus_input_mode, course_rank_metric, is_default_fallback)
  values (v_off_1, 60, 40, 'merged', 'raw', false);

  insert into public.course_catalog (program_id, course_code, title, credits)
  values (v_prog_id, 'T102', 'Test Course 2', 3) returning id into v_cat_2;
  insert into public.course_offerings (term_id, course_catalog_id, section_scope)
  values (v_term_id, v_cat_2, 'all') returning id into v_off_2;
  insert into public.course_grade_configs (course_offering_id, official_coursework_max, official_final_max, bonus_input_mode, course_rank_metric, is_default_fallback)
  values (v_off_2, 50, 50, 'merged', 'raw', false);

  -- Create 4 synthetic auth users (A, B, C, D)
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_uid_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ta@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tb@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tc@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'td@example.test', '{}'::jsonb, '{}'::jsonb, now(), now());

  -- 4 bound students + 1 unbound student
  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, bound_at, verification_status)
  values (v_prog_id, v_cohort_id, '900001', 'Student A', v_uid_a, now(), 'self_bound') returning id into v_si_a;
  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, bound_at, verification_status)
  values (v_prog_id, v_cohort_id, '900002', 'Student B', v_uid_b, now(), 'self_bound') returning id into v_si_b;
  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, bound_at, verification_status)
  values (v_prog_id, v_cohort_id, '900003', 'Student C', v_uid_c, now(), 'self_bound') returning id into v_si_c;
  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, bound_at, verification_status)
  values (v_prog_id, v_cohort_id, '900004', 'Student D', v_uid_d, now(), 'self_bound') returning id into v_si_d;
  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, verification_status)
  values (v_prog_id, v_cohort_id, '900099', 'Unbound U', null, 'unbound') returning id into v_si_unbound;

  -- Enrollments
  insert into public.enrollments (course_offering_id, student_identity_id)
  values
    (v_off_1, v_si_a), (v_off_1, v_si_b), (v_off_1, v_si_c), (v_off_1, v_si_d),
    (v_off_2, v_si_a), (v_off_2, v_si_b), (v_off_2, v_si_c), (v_off_2, v_si_d);

  -- Grades for C1 (60 max): C=58 (#1), A=50 (#2), B=40 (#3), D=30 (#4)
  -- Grades for C2 (50 max): C=48 (#1), A=45 (#2), B=ABSENT (unranked in C2!), D=20 (#3)
  insert into public.grade_entries (course_offering_id, student_identity_id, raw_score, is_absent, publish_status)
  values
    (v_off_1, v_si_c, 58, false, 'published'),
    (v_off_1, v_si_a, 50, false, 'published'),
    (v_off_1, v_si_b, 40, false, 'published'),
    (v_off_1, v_si_d, 30, false, 'published'),
    (v_off_2, v_si_c, 48, false, 'published'),
    (v_off_2, v_si_a, 45, false, 'published'),
    (v_off_2, v_si_b, null, true, 'published'),
    (v_off_2, v_si_d, 20, false, 'published');

  -- Helper: impersonate Student A
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);

  -- SUITE 1: Global Rank-Only Anti-Leak
  v_res := public.get_course_leaderboard(v_off_1, 'all', null);
  assert (v_res->>'ok')::boolean = true, 'S1: course lb ok';
  assert v_res->>'view_scope' = 'rank_only', 'S1: forced rank_only scope';
  assert not exists (
    select 1 from jsonb_array_elements(v_res->'rows') r
    where coalesce((r->>'is_self')::boolean, false) = false
  ), 'S1: zero peer rows in course lb';
  assert not (v_res::text like '%900002%') and not (v_res::text like '%900003%') and not (v_res::text like '%900004%'), 'S1: zero peer IDs in course lb';
  assert (v_res->'my_row'->>'true_rank')::int = 2, 'S1: A exact course rank = 2';
  assert (v_res->'stats'->>'n_course')::int = 4, 'S1: cohort n = 4';

  v_res := public.get_overall_leaderboard(v_term_id, 'all', null);
  assert (v_res->>'ok')::boolean = true, 'S1: overall lb ok';
  assert not exists (
    select 1 from jsonb_array_elements(v_res->'rows') r
    where coalesce((r->>'is_self')::boolean, false) = false
  ), 'S1: zero peer rows in overall lb';
  assert not (v_res::text like '%900002%') and not (v_res::text like '%900003%') and not (v_res::text like '%900004%'), 'S1: zero peer IDs in overall lb';
  assert (v_res->'my_row'->>'true_rank')::int = 2, 'S1: A exact overall rank = 2';

  -- SUITE 2: Squad Isolation & Dual Ranks (Course + Overall + Absent Unranked)
  v_res := public.create_friend_squad('Alpha Squad', v_term_id);
  assert (v_res->>'ok')::boolean = true, 'S2: create squad ok';
  v_squad_id := (v_res->'squad'->>'id')::uuid;
  v_code := v_res->'squad'->>'invite_code';

  -- Preview must expose zero member names/scores/IDs
  v_res := public.preview_friend_squad_by_code(v_code);
  assert (v_res->>'ok')::boolean = true, 'S2: preview ok';
  assert v_res->>'name' = 'Alpha Squad', 'S2: preview name';
  assert (v_res->>'member_count')::int = 1, 'S2: preview count=1';
  assert not (v_res ? 'rows') and not (v_res ? 'members') and not (v_res ? 'invite_code'), 'S2: preview zero leak';

  -- Impersonate B and join via code
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_b::text, 'role', 'authenticated')::text, true);
  v_res := public.join_friend_squad(v_code);
  assert (v_res->>'ok')::boolean = true, 'S2: B joined ok';

  -- A views C1 squad leaderboard -> ONLY A & B, A=#1/2 squad & #2/4 cohort, B=#2/2 squad & #3/4 cohort
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.get_squad_leaderboard(v_squad_id, v_term_id, v_off_1);
  assert (v_res->>'ok')::boolean = true, 'S2: squad c1 lb ok';
  assert jsonb_array_length(v_res->'rows') = 2, 'S2: ONLY A and B returned';
  assert (v_res->>'squad_ranked_count')::int = 2, 'S2: N_squad = 2';
  v_row := (v_res->'rows')->0;
  assert v_row->>'university_id' = '900001' and (v_row->>'squad_rank')::int = 1 and (v_row->>'cohort_rank')::int = 2 and (v_row->>'cohort_total')::int = 4, 'S2: A dual rank';
  v_row := (v_res->'rows')->1;
  assert v_row->>'university_id' = '900002' and (v_row->>'squad_rank')::int = 2 and (v_row->>'cohort_rank')::int = 3 and (v_row->>'cohort_total')::int = 4, 'S2: B dual rank';
  assert not (v_res::text like '%900003%') and not (v_res::text like '%900004%'), 'S2: C & D strictly absent from JSON';

  -- A views C2 squad leaderboard -> B is ABSENT (unranked at bottom), N_squad = 1, N_cohort = 3
  v_res := public.get_squad_leaderboard(v_squad_id, v_term_id, v_off_2);
  assert (v_res->>'squad_ranked_count')::int = 1, 'S2: C2 N_squad = 1';
  assert (v_res->'cohort_stats'->>'cohort_total')::int = 3, 'S2: C2 N_cohort = 3';
  v_row := (v_res->'rows')->1;
  assert v_row->>'university_id' = '900002' and (v_row->>'is_unranked')::boolean = true and (v_row->'squad_rank') = 'null'::jsonb, 'S2: absent B is unranked';

  -- A views Overall squad leaderboard -> ONLY A & B
  v_res := public.get_squad_leaderboard(v_squad_id, v_term_id, null);
  assert (v_res->>'mode') = 'overall', 'S2: overall mode';
  assert jsonb_array_length(v_res->'rows') = 2, 'S2: overall ONLY A & B';
  assert not (v_res::text like '%900003%') and not (v_res::text like '%900004%'), 'S2: overall C & D absent';

  -- SUITE 3: Blind ID Invite Anti-Enumeration
  v_res  := public.send_squad_invite_by_id(v_squad_id, '000000'); -- non-existent
  v_res2 := public.send_squad_invite_by_id(v_squad_id, '900099'); -- unbound
  v_res3 := public.send_squad_invite_by_id(v_squad_id, '900003'); -- valid bound C
  assert v_res = v_res2 and v_res2 = v_res3, 'S3: byte-identical blind invite response';
  assert (v_res->>'ok')::boolean = true, 'S3: uniform ok=true';

  -- Verify C received exactly 1 pending invite (and zero scores exposed)
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_c::text, 'role', 'authenticated')::text, true);
  v_res := public.get_my_squad_invites();
  assert jsonb_array_length(v_res->'invites') = 1, 'S3: C received 1 invite';
  assert not ((v_res->'invites')->0 ? 'score') and not ((v_res->'invites')->0 ? 'raw_score'), 'S3: invite exposes zero scores';
  v_inv_id := (((v_res->'invites')->0)->>'invite_id')::uuid;

  -- SUITE 4: Decline (24h cooldown) / Block / Expiry / Accept
  v_res := public.respond_squad_invite(v_inv_id, 'decline');
  assert (v_res->>'ok')::boolean = true and v_res->>'status' = 'declined', 'S4: decline ok';

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.send_squad_invite_by_id(v_squad_id, '900003');
  assert v_res = v_res3, 'S4: cooldown still returns uniform response';
  select count(*)::int into v_cnt from public.friend_squad_invites where squad_id = v_squad_id and target_identity_id = v_si_c and status = 'pending';
  assert v_cnt = 0, 'S4: 24h cooldown prevented re-invite';

  update public.friend_squad_invites set responded_at = now() - interval '25 hours' where id = v_inv_id;
  v_res := public.send_squad_invite_by_id(v_squad_id, '900003');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_c::text, 'role', 'authenticated')::text, true);
  v_res := public.get_my_squad_invites();
  assert jsonb_array_length(v_res->'invites') = 1, 'S4: re-invite after 24h allowed';
  v_inv_id := (((v_res->'invites')->0)->>'invite_id')::uuid;
  v_res := public.respond_squad_invite(v_inv_id, 'block');
  assert (v_res->>'ok')::boolean = true and v_res->>'status' = 'blocked', 'S4: block ok';

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.send_squad_invite_by_id(v_squad_id, '900003');
  select count(*)::int into v_cnt from public.friend_squad_invites where squad_id = v_squad_id and target_identity_id = v_si_c and status = 'pending';
  assert v_cnt = 0, 'S4: blocked prevented future invite';

  v_res := public.send_squad_invite_by_id(v_squad_id, '900004');
  select id into v_inv_id from public.friend_squad_invites where squad_id = v_squad_id and target_identity_id = v_si_d and status = 'pending';
  update public.friend_squad_invites set expires_at = now() - interval '1 hour' where id = v_inv_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_d::text, 'role', 'authenticated')::text, true);
  v_res := public.respond_squad_invite(v_inv_id, 'accept');
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'INVITE_EXPIRED', 'S4: expired invite rejected';

  -- SUITE 5: Unauthorized Access & Instant Leave
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_c::text, 'role', 'authenticated')::text, true);
  v_err_caught := false;
  begin
    perform public.get_squad_leaderboard(v_squad_id, v_term_id, null);
  exception when sqlstate '42501' then
    v_err_caught := true;
  end;
  assert v_err_caught, 'S5: non-member C rejected with 42501';

  -- SUITE 6: Anti-Bypass Limits (SQUAD_FULL, MAX_SQUADS_REACHED, SQUADS_DISABLED)
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_d::text, 'role', 'authenticated')::text, true);
  v_res := public.join_friend_squad(v_code);
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'SQUAD_FULL', 'S6: max_squad_members enforced';

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_b::text, 'role', 'authenticated')::text, true);
  v_res := public.leave_friend_squad(v_squad_id);
  assert (v_res->>'ok')::boolean = true, 'S5: B left ok';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.get_squad_leaderboard(v_squad_id, v_term_id, v_off_1);
  assert jsonb_array_length(v_res->'rows') = 1 and not (v_res::text like '%900002%'), 'S5: instant leave excluded B';

  v_res := public.create_friend_squad('Beta Squad', v_term_id);
  assert (v_res->>'ok')::boolean = true, 'S6: squad #2 ok';
  v_squad_2_id := (v_res->'squad'->>'id')::uuid;
  v_res := public.create_friend_squad('Gamma Squad', v_term_id);
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'MAX_SQUADS_REACHED', 'S6: max_squads_per_student enforced';

  v_res := public.send_squad_invite_by_id(v_squad_2_id, '900003');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_c::text, 'role', 'authenticated')::text, true);
  v_res := public.get_my_squad_invites();
  v_inv_id := (((v_res->'invites')->0)->>'invite_id')::uuid;
  v_res := public.respond_squad_invite(v_inv_id, 'accept');
  assert (v_res->>'ok')::boolean = true and v_res->>'status' = 'accepted', 'S4: C accepted Beta invite ok';

  update public.app_settings set squads_enabled = false where id = v_settings_id;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_d::text, 'role', 'authenticated')::text, true);
  v_res := public.join_friend_squad(v_code);
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'SQUADS_DISABLED', 'S6: join blocked when disabled';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.get_squad_leaderboard(v_squad_id, v_term_id, null);
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'SQUADS_DISABLED', 'S6: leaderboard blocked when disabled';

  raise notice 'ALL_6_PRIVACY_SQUADS_SUITES_PASSED';
end;
$$;

rollback;
