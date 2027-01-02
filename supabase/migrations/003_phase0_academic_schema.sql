-- Phase 0 Migration 003: Additive Academic Schema, Catalog/Offering Separation,
-- Dynamic 2-Layer Course Config, Instant 1:1 Student Binding, Bonus-Isolated Grades,
-- Scoped RBAC & Immutable Audit Logs.
--
-- Guardrails:
-- 1) 100% additive & idempotent (zero DROP TABLE, zero TRUNCATE, zero changes to legacy tables).
-- 2) Lecture PDFs remain on Google Drive (external folder/file IDs only).
-- 3) Enables defense-in-depth RLS on masar_private.owner_bootstrap.

-- ---------------------------------------------------------------------------
-- 0. Defense-in-Depth RLS on Existing Private Bootstrap Table
-- ---------------------------------------------------------------------------
alter table if exists masar_private.owner_bootstrap enable row level security;

-- ---------------------------------------------------------------------------
-- 1. Academic Hierarchy & Multi-Term Archiving
-- ---------------------------------------------------------------------------
create table if not exists public.universities (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(btrim(code)) between 2 and 32),
  name text not null check (length(btrim(name)) between 2 and 200),
  created_at timestamptz not null default now()
);

create table if not exists public.faculties (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete restrict,
  code text not null check (length(btrim(code)) between 2 and 32),
  name text not null check (length(btrim(name)) between 2 and 200),
  created_at timestamptz not null default now(),
  unique (university_id, code)
);

create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null references public.faculties(id) on delete restrict,
  code text not null check (length(btrim(code)) between 2 and 32),
  name text not null check (length(btrim(name)) between 2 and 200),
  created_at timestamptz not null default now(),
  unique (faculty_id, code)
);

create table if not exists public.regulations (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete restrict,
  version_code text not null check (length(btrim(version_code)) between 2 and 32),
  title text not null check (length(btrim(title)) between 2 and 200),
  effective_year integer not null check (effective_year between 2000 and 2100),
  created_at timestamptz not null default now(),
  unique (program_id, version_code)
);

create table if not exists public.cohorts (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete restrict,
  regulation_id uuid not null references public.regulations(id) on delete restrict,
  intake_year integer not null check (intake_year between 2000 and 2100),
  label text not null check (length(btrim(label)) between 2 and 120),
  created_at timestamptz not null default now(),
  unique (program_id, intake_year, label)
);

create table if not exists public.terms (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid not null references public.cohorts(id) on delete restrict,
  code text not null check (length(btrim(code)) between 2 and 40),
  name text not null check (length(btrim(name)) between 2 and 160),
  status text not null default 'planned' check (status in ('planned', 'active', 'archived_readonly')),
  starts_at date,
  ends_at date,
  created_at timestamptz not null default now(),
  unique (cohort_id, code)
);

-- ---------------------------------------------------------------------------
-- 2. Catalog vs Offering Separation + Advisory Prerequisites
-- ---------------------------------------------------------------------------
create table if not exists public.course_catalog (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete restrict,
  course_code text not null check (length(btrim(course_code)) between 2 and 32),
  title text not null check (length(btrim(title)) between 2 and 200),
  credits numeric not null default 3 check (credits > 0),
  deprecated_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (program_id, course_code)
);

create table if not exists public.course_aliases (
  id uuid primary key default gen_random_uuid(),
  course_catalog_id uuid not null references public.course_catalog(id) on delete cascade,
  normalized_alias text not null unique check (length(btrim(normalized_alias)) >= 2),
  created_at timestamptz not null default now()
);

create table if not exists public.course_prerequisites (
  course_catalog_id uuid not null references public.course_catalog(id) on delete cascade,
  required_course_catalog_id uuid not null references public.course_catalog(id) on delete cascade,
  relation_type text not null check (relation_type in ('prerequisite', 'corequisite')),
  primary key (course_catalog_id, required_course_catalog_id),
  check (course_catalog_id <> required_course_catalog_id)
);

create table if not exists public.course_offerings (
  id uuid primary key default gen_random_uuid(),
  term_id uuid not null references public.terms(id) on delete restrict,
  course_catalog_id uuid not null references public.course_catalog(id) on delete restrict,
  section_scope text not null default 'all' check (length(btrim(section_scope)) between 1 and 64),
  instructor_name text not null default '',
  teams_team_id text,
  teams_channel_id text,
  drive_root_folder_id text,
  legacy_catalog_course_id text,
  created_at timestamptz not null default now(),
  unique (term_id, course_catalog_id, section_scope)
);

-- ---------------------------------------------------------------------------
-- 3. Dynamic 2-Layer Admin Course Config & 4-Mode Leaderboard Policy
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  id uuid primary key default gen_random_uuid(),
  cohort_id uuid null references public.cohorts(id) on delete cascade,
  default_leaderboard_mode text not null default 'rank_only'
    check (default_leaderboard_mode in ('rank_only', 'bound_only', 'all_graded', 'both_student_toggle')),
  min_courses_for_official_rank integer null
    check (min_courses_for_official_rank is null or min_courses_for_official_rank >= 1),
  updated_by uuid null references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create unique index if not exists app_settings_global_default_uidx
  on public.app_settings ((true))
  where cohort_id is null;

create unique index if not exists app_settings_cohort_uidx
  on public.app_settings (cohort_id)
  where cohort_id is not null;

create table if not exists public.course_grade_configs (
  course_offering_id uuid primary key references public.course_offerings(id) on delete cascade,
  official_coursework_max numeric not null check (official_coursework_max > 0),
  official_final_max numeric not null check (official_final_max >= 0),
  bonus_input_mode text not null default 'merged' check (bonus_input_mode in ('merged', 'separate')),
  course_rank_metric text not null default 'raw' check (course_rank_metric in ('raw', 'effective')),
  leaderboard_mode_override text null
    check (leaderboard_mode_override is null or leaderboard_mode_override in ('rank_only', 'bound_only', 'all_graded', 'both_student_toggle')),
  is_default_fallback boolean not null default false,
  coursework_components_json jsonb not null default '[]'::jsonb,
  updated_by uuid null references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create or replace function masar_private.trg_validate_course_grade_config()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_elem jsonb;
  v_key text;
  v_label text;
  v_max numeric;
begin
  if jsonb_typeof(new.coursework_components_json) <> 'array' then
    raise exception 'INVALID_COMPONENTS_JSON: coursework_components_json must be a JSON array'
      using errcode = '22023';
  end if;

  for v_elem in select * from jsonb_array_elements(new.coursework_components_json) loop
    if jsonb_typeof(v_elem) <> 'object' then
      raise exception 'INVALID_COMPONENT_ITEM: each coursework component must be a JSON object'
        using errcode = '22023';
    end if;

    v_key := btrim(coalesce(v_elem->>'key', ''));
    v_label := btrim(coalesce(v_elem->>'label', ''));
    if v_key = '' or v_label = '' then
      raise exception 'INVALID_COMPONENT_ITEM: component key and label must be non-empty strings'
        using errcode = '22023';
    end if;

    if jsonb_typeof(v_elem->'max') <> 'number' then
      raise exception 'INVALID_COMPONENT_MAX: component max must be a positive number'
        using errcode = '22023';
    end if;

    v_max := (v_elem->>'max')::numeric;
    if v_max <= 0 then
      raise exception 'INVALID_COMPONENT_MAX: component "%" max (%) must be > 0', v_key, v_max
        using errcode = '22023';
    end if;
  end loop;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists validate_course_grade_config_trg on public.course_grade_configs;
create trigger validate_course_grade_config_trg
  before insert or update on public.course_grade_configs
  for each row execute function masar_private.trg_validate_course_grade_config();

-- ---------------------------------------------------------------------------
-- 4. User Tracking & Instant 1:1 Student ID Binding
-- ---------------------------------------------------------------------------
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  program_id uuid null references public.programs(id) on delete set null,
  cohort_id uuid null references public.cohorts(id) on delete set null,
  section_group text not null default '',
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.student_identities (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs(id) on delete restrict,
  cohort_id uuid not null references public.cohorts(id) on delete restrict,
  section_group text not null default '',
  university_id text not null check (length(btrim(university_id)) between 4 and 32),
  full_name text not null check (length(btrim(full_name)) >= 1),
  bound_user_id uuid null references auth.users(id) on delete set null,
  bound_at timestamptz null,
  verification_status text not null default 'self_bound',
  is_anonymous boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists student_identities_program_uid_uidx
  on public.student_identities (program_id, lower(btrim(university_id)));

create unique index if not exists student_identities_bound_user_uidx
  on public.student_identities (bound_user_id)
  where bound_user_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Enrollments, Upload Batches & Bonus-Isolated Grade Entries
-- ---------------------------------------------------------------------------
create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_identity_id uuid not null references public.student_identities(id) on delete cascade,
  course_offering_id uuid not null references public.course_offerings(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'passed', 'failed', 'withdrawn', 'retake')),
  created_at timestamptz not null default now(),
  unique (student_identity_id, course_offering_id)
);

create table if not exists public.grade_upload_batches (
  id uuid primary key default gen_random_uuid(),
  course_offering_id uuid not null references public.course_offerings(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'published', 'rolled_back')),
  uploaded_by uuid null references auth.users(id) on delete set null,
  published_by uuid null references auth.users(id) on delete set null,
  published_at timestamptz null,
  anomalies_json jsonb not null default '[]'::jsonb,
  previous_snapshot_json jsonb null,
  created_at timestamptz not null default now()
);

create table if not exists public.grade_entries (
  id uuid primary key default gen_random_uuid(),
  course_offering_id uuid not null references public.course_offerings(id) on delete cascade,
  student_identity_id uuid not null references public.student_identities(id) on delete cascade,
  upload_batch_id uuid null references public.grade_upload_batches(id) on delete set null,
  publish_status text not null default 'draft' check (publish_status in ('draft', 'published')),
  is_absent boolean not null default false,
  is_final_absent boolean not null default false,
  raw_score numeric null check (raw_score is null or raw_score >= 0),
  base_score numeric null check (base_score is null or base_score >= 0),
  bonus_score numeric null check (bonus_score is null or bonus_score >= 0),
  component_scores_json jsonb not null default '{}'::jsonb,
  effective_score numeric null,
  effective_bonus numeric null,
  overflow_bonus numeric not null default 0 check (overflow_bonus >= 0),
  final_score numeric null check (final_score is null or final_score >= 0),
  official_total_score numeric null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_offering_id, student_identity_id)
);

create or replace function masar_private.trg_grade_entries_compute()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_cw_max numeric;
  v_fin_max numeric;
  v_bonus_mode text;
begin
  select c.official_coursework_max, c.official_final_max, c.bonus_input_mode
    into v_cw_max, v_fin_max, v_bonus_mode
  from public.course_grade_configs c
  where c.course_offering_id = new.course_offering_id;

  if not found then
    raise exception 'MISSING_COURSE_GRADE_CONFIG: configure course_grade_configs before saving grades for offering %', new.course_offering_id
      using errcode = '23503';
  end if;

  if new.is_absent then
    new.raw_score := null;
    new.base_score := null;
    new.bonus_score := null;
    new.effective_score := null;
    new.effective_bonus := null;
    new.overflow_bonus := 0;
    new.official_total_score := null;
    if new.is_final_absent then
      new.final_score := null;
    end if;
    new.updated_at := now();
    return new;
  end if;

  -- Double-count guard when raw_score, base_score, and bonus_score are all provided
  if new.base_score is not null and new.bonus_score is not null then
    if new.raw_score is not null and abs(new.raw_score - (new.base_score + new.bonus_score)) > 0.001 then
      raise exception 'DOUBLE_COUNT_GUARD: raw_score (%) does not equal base_score (%) + bonus_score (%)',
        new.raw_score, new.base_score, new.bonus_score
        using errcode = '22023';
    end if;
    if new.raw_score is null then
      new.raw_score := new.base_score + new.bonus_score;
    end if;
  end if;

  -- Dynamic capping with ZERO proportional rescaling
  if new.raw_score is not null then
    new.effective_score := least(new.raw_score, v_cw_max);
    new.overflow_bonus := greatest(0::numeric, new.raw_score - v_cw_max);
    if new.base_score is not null and new.bonus_score is not null then
      new.effective_bonus := greatest(0::numeric, new.effective_score - least(new.base_score, v_cw_max));
    else
      new.effective_bonus := 0;
    end if;
  else
    new.effective_score := null;
    new.effective_bonus := null;
    new.overflow_bonus := 0;
  end if;

  -- Final score isolation: NULL means pending, ZERO overflow carryover
  if new.is_final_absent then
    new.final_score := null;
    new.official_total_score := null;
  elsif new.effective_score is not null and new.final_score is not null then
    new.official_total_score := new.effective_score + least(new.final_score, v_fin_max);
  else
    new.official_total_score := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists grade_entries_compute_trg on public.grade_entries;
create trigger grade_entries_compute_trg
  before insert or update on public.grade_entries
  for each row execute function masar_private.trg_grade_entries_compute();

create or replace function masar_private.trg_course_grade_config_recalc()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.official_coursework_max is distinct from old.official_coursework_max
     or new.official_final_max is distinct from old.official_final_max
     or new.bonus_input_mode is distinct from old.bonus_input_mode then
    update public.grade_entries
    set updated_at = now()
    where course_offering_id = new.course_offering_id;
  end if;
  return new;
end;
$$;

drop trigger if exists course_grade_config_recalc_trg on public.course_grade_configs;
create trigger course_grade_config_recalc_trg
  after update of official_coursework_max, official_final_max, bonus_input_mode on public.course_grade_configs
  for each row execute function masar_private.trg_course_grade_config_recalc();

-- ---------------------------------------------------------------------------
-- 6. Scoped RBAC & Immutable Audit Logs
-- ---------------------------------------------------------------------------
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin', 'program_admin', 'batch_admin', 'content_moderator', 'student')),
  university_id uuid null references public.universities(id) on delete cascade,
  faculty_id uuid null references public.faculties(id) on delete cascade,
  program_id uuid null references public.programs(id) on delete cascade,
  cohort_id uuid null references public.cohorts(id) on delete cascade,
  course_offering_id uuid null references public.course_offerings(id) on delete cascade,
  granted_by uuid null references auth.users(id) on delete set null,
  granted_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid null references auth.users(id) on delete set null,
  action text not null check (length(btrim(action)) between 2 and 120),
  target_table text not null check (length(btrim(target_table)) between 2 and 120),
  target_id text null,
  before_json jsonb null,
  after_json jsonb null,
  created_at timestamptz not null default now()
);

create or replace function masar_private.trg_audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'AUDIT_LOG_IMMUTABLE: audit_logs is append-only and cannot be modified or deleted'
    using errcode = '42501';
end;
$$;

drop trigger if exists audit_logs_immutable_trg on public.audit_logs;
create trigger audit_logs_immutable_trg
  before update or delete on public.audit_logs
  for each row execute function masar_private.trg_audit_logs_immutable();

-- ---------------------------------------------------------------------------
-- 7. Indexes for Foreign Keys & RLS Filter Columns
-- ---------------------------------------------------------------------------
create index if not exists faculties_university_id_idx on public.faculties (university_id);
create index if not exists programs_faculty_id_idx on public.programs (faculty_id);
create index if not exists regulations_program_id_idx on public.regulations (program_id);
create index if not exists cohorts_program_id_idx on public.cohorts (program_id);
create index if not exists terms_cohort_id_idx on public.terms (cohort_id);
create index if not exists course_catalog_program_id_idx on public.course_catalog (program_id);
create index if not exists course_aliases_catalog_id_idx on public.course_aliases (course_catalog_id);
create index if not exists course_offerings_term_id_idx on public.course_offerings (term_id);
create index if not exists course_offerings_catalog_id_idx on public.course_offerings (course_catalog_id);
create index if not exists user_profiles_cohort_id_idx on public.user_profiles (cohort_id);
create index if not exists student_identities_cohort_id_idx on public.student_identities (cohort_id);
create index if not exists enrollments_student_identity_id_idx on public.enrollments (student_identity_id);
create index if not exists enrollments_course_offering_id_idx on public.enrollments (course_offering_id);
create index if not exists grade_upload_batches_offering_id_idx on public.grade_upload_batches (course_offering_id);
create index if not exists grade_entries_offering_status_idx on public.grade_entries (course_offering_id, publish_status);
create index if not exists grade_entries_student_identity_id_idx on public.grade_entries (student_identity_id);
create index if not exists user_roles_user_id_role_idx on public.user_roles (user_id, role);
create index if not exists user_roles_cohort_id_idx on public.user_roles (cohort_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);
create index if not exists audit_logs_actor_user_id_idx on public.audit_logs (actor_user_id);

-- Revoke public execute on internal trigger functions
revoke all on function masar_private.trg_validate_course_grade_config() from public, anon, authenticated;
revoke all on function masar_private.trg_grade_entries_compute() from public, anon, authenticated;
revoke all on function masar_private.trg_course_grade_config_recalc() from public, anon, authenticated;
revoke all on function masar_private.trg_audit_logs_immutable() from public, anon, authenticated;
