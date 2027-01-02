-- Mandatory 7-Suite Verification for Migration 009
-- Runs ENTIRELY inside BEGIN ... ROLLBACK — zero test rows persist.

begin;

do $$
declare
  v_admin_uid uuid := gen_random_uuid();
  v_uid_a uuid := gen_random_uuid();
  v_uid_b uuid := gen_random_uuid();
  v_term_id uuid;
  v_cohort_id uuid;
  v_prog_id uuid;
  v_si_1 uuid;
  v_si_2 uuid;
  v_id_1 text := '8800001';
  v_id_2 text := '8800002';
  v_res jsonb;
  v_cnt int;
  v_meta jsonb;
  v_us_payload jsonb;
begin
  select t.id, t.cohort_id, c.program_id
    into v_term_id, v_cohort_id, v_prog_id
  from public.terms t join public.cohorts c on c.id = t.cohort_id
  order by (t.status = 'active') desc, t.created_at desc limit 1;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (v_admin_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adm9@example.test', '{}'::jsonb, '{}'::jsonb, now(), now()),
    (v_uid_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a9@example.test', '{}'::jsonb, jsonb_build_object('university_id', v_id_1, 'student_id', v_id_1), now(), now()),
    (v_uid_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b9@example.test', '{}'::jsonb, '{}'::jsonb, now(), now());

  insert into public.user_roles (user_id, role) values (v_admin_uid, 'super_admin');

  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, bound_at, binding_verified, verification_status, is_anonymous)
  values (v_prog_id, v_cohort_id, v_id_1, 'Official Name One', v_uid_a, now(), true, 'self_bound', true)
  returning id into v_si_1;

  insert into public.student_identities (program_id, cohort_id, university_id, full_name, bound_user_id, binding_verified, verification_status, is_anonymous)
  values (v_prog_id, v_cohort_id, v_id_2, 'Official Name Two', null, false, 'unbound', false)
  returning id into v_si_2;

  insert into public.student_grades (university_id, payload, claimed_uid, claimed_at, synced_at)
  values
    (v_id_1, '{"ok":true,"courses":[{"courseName":"CS101"}],"profile":{"fullName":"22","universityId":"8800001"}}'::jsonb, v_uid_a, now(), now()),
    (v_id_2, '{"ok":true,"courses":[{"courseName":"CS102"}],"profile":{"fullName":"22","universityId":"8800002"}}'::jsonb, null, null, now());

  insert into public.student_grade_links (user_id, university_id, claimed_at) values (v_uid_a, v_id_1, now());
  insert into public.user_profiles (user_id, email, display_name, program_id, cohort_id) values (v_uid_a, 'a9@example.test', '22', v_prog_id, v_cohort_id);
  insert into public.user_presence (user_id, email, display_name, has_university_id) values (v_uid_a, 'a9@example.test', '22', true);
  insert into public.user_states (user_id, payload, updated_at)
  values (v_uid_a, jsonb_build_object('settings', jsonb_build_object('studentProfile', jsonb_build_object('fullName', '22', 'universityId', v_id_1)), 'myGradesCache', jsonb_build_object('courses', jsonb_build_array('CS101'))), now());

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.create_friend_squad('Wrong Squad', v_term_id);
  assert (v_res->>'ok')::boolean = true, 'Setup: squad created';

  -- SUITE 1 & 2: Atomic Admin Unbind + Zero Stale Grades + Squad/Anonymity Cleanup
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  v_res := public.admin_unbind_student(v_uid_a, null, 'Test unbind');
  assert (v_res->>'ok')::boolean = true, 'S1: admin_unbind_student ok';
  assert (v_res->>'squad_memberships_removed')::int = 1, 'S2: squad membership removed';

  select count(*)::int into v_cnt from public.student_grade_links where user_id = v_uid_a or university_id = v_id_1;
  assert v_cnt = 0, 'S1: legacy link deleted';
  select count(*)::int into v_cnt from public.student_grades where university_id = v_id_1 and claimed_uid is not null;
  assert v_cnt = 0, 'S1: student_grades claimed_uid cleared';
  select count(*)::int into v_cnt from public.student_identities where id = v_si_1 and (bound_user_id is not null or is_anonymous = true or binding_verified = true);
  assert v_cnt = 0, 'S1/S2: identity unbound, binding_verified=false, is_anonymous=false';
  select count(*)::int into v_cnt from public.friend_squad_members where student_identity_id = v_si_1;
  assert v_cnt = 0, 'S2: zero squad memberships left';
  select raw_user_meta_data into v_meta from auth.users where id = v_uid_a;
  assert not (v_meta ? 'university_id') and not (v_meta ? 'student_id'), 'S1: auth metadata stripped';
  select payload into v_us_payload from public.user_states where user_id = v_uid_a;
  assert not (v_us_payload ? 'myGradesCache') and not (coalesce(v_us_payload->'settings', '{}'::jsonb) ? 'studentProfile'), 'S1: user_states purged';

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_a::text, 'role', 'authenticated')::text, true);
  v_res := public.get_my_bound_grades();
  assert (v_res->>'bound')::boolean = false, 'S1: A is unbound';
  assert jsonb_array_length(v_res->'grades') = 0, 'S1: A sees zero grades';

  -- SUITE 4: Typo Protection
  v_res := public.bind_university_id('9999999');
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'ROSTER_NOT_FOUND', 'S4: typo rejected';

  -- SUITE 3: ID-Only Re-Bind (Arabic-Indic + directional marks) & Re-Lock
  v_res := public.bind_university_id(E'\u200f٨٨٠٠٠٠٢\u200e');
  assert (v_res->>'ok')::boolean = true and v_res->>'university_id' = v_id_2, 'S3: Arabic digits normalized & bound';
  assert v_res->>'official_name' = 'Official Name Two', 'S3: official roster name returned (not 22)';

  v_res := public.get_my_bound_grades();
  assert (v_res->>'bound')::boolean = true and v_res->>'official_name' = 'Official Name Two', 'S3: get_my_bound_grades enforces official name';
  assert v_res->'payload'->'profile'->>'fullName' = 'Official Name Two', 'S3: payload profile overwritten with official name';

  v_res := public.bind_university_id(v_id_1);
  assert (v_res->>'ok')::boolean = false and v_res->>'code' = 'USER_ALREADY_BOUND', 'S3: re-locked after binding';

  -- SUITE 5: Smart Official Name Guard
  assert public.is_better_official_name('Official Name Two', '22') = false, 'S5: numeric junk rejected';
  assert public.is_better_official_name('Official Name Two', 'Off') = false, 'S5: shorter garbled rejected';
  assert public.is_better_official_name('22', 'Official Name Two') = true, 'S5: clean name upgrades junk';
  assert public.resolve_student_official_name('22', null, '8800001') = 'طالب #8800001', 'S5: numeric fallback safe';

  -- SUITE 6: Old ID Re-Claimed by Real Owner
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid_b::text, 'role', 'authenticated')::text, true);
  v_res := public.bind_university_id(v_id_1);
  assert (v_res->>'ok')::boolean = true and v_res->>'university_id' = v_id_1 and v_res->>'official_name' = 'Official Name One', 'S6: B claimed freed ID cleanly';

  -- SUITE 7: Admin Inspect Regression Check
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin_uid::text, 'role', 'authenticated')::text, true);
  v_res := public.admin_inspect_student(v_si_1, v_term_id);
  assert (v_res->>'ok')::boolean = true, 'S7: admin_inspect_student works';
  v_res := public.claim_student_grade(v_id_1);
  assert (v_res->>'ok')::boolean = true and (v_res->>'adminPreview')::boolean = true, 'S7: admin preview works';
  select count(*)::int into v_cnt from public.student_identities where bound_user_id = v_admin_uid;
  assert v_cnt = 0, 'S7: admin account remained unbound';
end;
$$;

select 'ALL_7_UNBIND_ID_ONLY_SUITES_PASSED' as result;

rollback;
