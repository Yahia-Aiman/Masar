-- Phase 0 Migration 004: Scoped RBAC Helper Functions & Strict Row Level Security (RLS)
-- Security invariants:
-- 1) RLS enabled on ALL 19 new Phase 0 tables.
-- 2) Every policy targets `TO authenticated` with `(select auth.uid())` initPlan caching.
-- 3) Every UPDATE policy specifies BOTH `USING` and `WITH CHECK`.
-- 4) Zero `auth.role()`, zero `user_metadata` authorization checks.
-- 5) `content_moderator` has ZERO access to `student_identities`, `enrollments`, `grade_upload_batches`, or `grade_entries`.
-- 6) `batch_admin` is strictly scoped to assigned `cohort_id`.
-- 7) Students can ONLY read their own `user_profiles`, `student_identities`, `enrollments`, and `published` `grade_entries`.

-- ---------------------------------------------------------------------------
-- 1. Scoped RBAC SECURITY DEFINER Helper Functions
-- ---------------------------------------------------------------------------
create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      masar_private.is_owner()
      or exists (
        select 1
        from public.user_roles ur
        where ur.user_id = (select auth.uid())
          and ur.role = 'super_admin'
      )
    );
$$;

create or replace function public.has_batch_admin_scope(p_cohort_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      public.is_super_admin()
      or exists (
        select 1
        from public.user_roles ur
        where ur.user_id = (select auth.uid())
          and (
            (ur.role = 'batch_admin' and ur.cohort_id = p_cohort_id)
            or (
              ur.role = 'program_admin'
              and exists (
                select 1
                from public.cohorts c
                where c.id = p_cohort_id
                  and c.program_id = ur.program_id
              )
            )
          )
      )
    );
$$;

create or replace function public.has_content_mod_scope(p_offering_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.course_offerings co
      join public.terms t on t.id = co.term_id
      join public.cohorts c on c.id = t.cohort_id
      where co.id = p_offering_id
        and (
          public.has_batch_admin_scope(t.cohort_id)
          or exists (
            select 1
            from public.user_roles ur
            where ur.user_id = (select auth.uid())
              and ur.role = 'content_moderator'
              and (
                ur.course_offering_id = co.id
                or (ur.course_offering_id is null and ur.cohort_id = t.cohort_id)
                or (ur.course_offering_id is null and ur.cohort_id is null and ur.program_id = c.program_id)
              )
          )
        )
    );
$$;

create or replace function public.current_student_identity_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select si.id
  from public.student_identities si
  where si.bound_user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function public.is_super_admin() from public, anon;
revoke all on function public.has_batch_admin_scope(uuid) from public, anon;
revoke all on function public.has_content_mod_scope(uuid) from public, anon;
revoke all on function public.current_student_identity_id() from public, anon;

grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.has_batch_admin_scope(uuid) to authenticated;
grant execute on function public.has_content_mod_scope(uuid) to authenticated;
grant execute on function public.current_student_identity_id() to authenticated;

-- Internal helper to resolve cohort_id from an offering_id
create or replace function masar_private.offering_cohort_id(p_offering_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.cohort_id
  from public.course_offerings co
  join public.terms t on t.id = co.term_id
  where co.id = p_offering_id
  limit 1;
$$;

revoke all on function masar_private.offering_cohort_id(uuid) from public, anon;
grant execute on function masar_private.offering_cohort_id(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Enable RLS & Explicit Grants on All 19 New Tables
-- ---------------------------------------------------------------------------
alter table public.universities enable row level security;
alter table public.faculties enable row level security;
alter table public.programs enable row level security;
alter table public.regulations enable row level security;
alter table public.cohorts enable row level security;
alter table public.terms enable row level security;
alter table public.course_catalog enable row level security;
alter table public.course_aliases enable row level security;
alter table public.course_prerequisites enable row level security;
alter table public.course_offerings enable row level security;
alter table public.app_settings enable row level security;
alter table public.course_grade_configs enable row level security;
alter table public.user_profiles enable row level security;
alter table public.student_identities enable row level security;
alter table public.enrollments enable row level security;
alter table public.grade_upload_batches enable row level security;
alter table public.grade_entries enable row level security;
alter table public.user_roles enable row level security;
alter table public.audit_logs enable row level security;

revoke all on public.universities from public, anon;
revoke all on public.faculties from public, anon;
revoke all on public.programs from public, anon;
revoke all on public.regulations from public, anon;
revoke all on public.cohorts from public, anon;
revoke all on public.terms from public, anon;
revoke all on public.course_catalog from public, anon;
revoke all on public.course_aliases from public, anon;
revoke all on public.course_prerequisites from public, anon;
revoke all on public.course_offerings from public, anon;
revoke all on public.app_settings from public, anon;
revoke all on public.course_grade_configs from public, anon;
revoke all on public.user_profiles from public, anon;
revoke all on public.student_identities from public, anon;
revoke all on public.enrollments from public, anon;
revoke all on public.grade_upload_batches from public, anon;
revoke all on public.grade_entries from public, anon;
revoke all on public.user_roles from public, anon;
revoke all on public.audit_logs from public, anon;

grant select, insert, update, delete on public.universities to authenticated;
grant select, insert, update, delete on public.faculties to authenticated;
grant select, insert, update, delete on public.programs to authenticated;
grant select, insert, update, delete on public.regulations to authenticated;
grant select, insert, update, delete on public.cohorts to authenticated;
grant select, insert, update, delete on public.terms to authenticated;
grant select, insert, update, delete on public.course_catalog to authenticated;
grant select, insert, update, delete on public.course_aliases to authenticated;
grant select, insert, update, delete on public.course_prerequisites to authenticated;
grant select, insert, update, delete on public.course_offerings to authenticated;
grant select, insert, update, delete on public.app_settings to authenticated;
grant select, insert, update, delete on public.course_grade_configs to authenticated;
grant select, insert, update on public.user_profiles to authenticated;
grant select, insert, update, delete on public.student_identities to authenticated;
grant select, insert, update, delete on public.enrollments to authenticated;
grant select, insert, update, delete on public.grade_upload_batches to authenticated;
grant select, insert, update, delete on public.grade_entries to authenticated;
grant select, insert, update, delete on public.user_roles to authenticated;
grant select on public.audit_logs to authenticated;
revoke insert, update, delete on public.audit_logs from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Academic Hierarchy Policies (authenticated read, super_admin write)
-- ---------------------------------------------------------------------------
drop policy if exists universities_select_auth on public.universities;
drop policy if exists universities_write_super on public.universities;
drop policy if exists universities_update_super on public.universities;
drop policy if exists universities_delete_super on public.universities;
create policy universities_select_auth on public.universities for select to authenticated using ((select auth.uid()) is not null);
create policy universities_write_super on public.universities for insert to authenticated with check ((select public.is_super_admin()));
create policy universities_update_super on public.universities for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy universities_delete_super on public.universities for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists faculties_select_auth on public.faculties;
drop policy if exists faculties_write_super on public.faculties;
drop policy if exists faculties_update_super on public.faculties;
drop policy if exists faculties_delete_super on public.faculties;
create policy faculties_select_auth on public.faculties for select to authenticated using ((select auth.uid()) is not null);
create policy faculties_write_super on public.faculties for insert to authenticated with check ((select public.is_super_admin()));
create policy faculties_update_super on public.faculties for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy faculties_delete_super on public.faculties for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists programs_select_auth on public.programs;
drop policy if exists programs_write_super on public.programs;
drop policy if exists programs_update_super on public.programs;
drop policy if exists programs_delete_super on public.programs;
create policy programs_select_auth on public.programs for select to authenticated using ((select auth.uid()) is not null);
create policy programs_write_super on public.programs for insert to authenticated with check ((select public.is_super_admin()));
create policy programs_update_super on public.programs for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy programs_delete_super on public.programs for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists regulations_select_auth on public.regulations;
drop policy if exists regulations_write_super on public.regulations;
drop policy if exists regulations_update_super on public.regulations;
drop policy if exists regulations_delete_super on public.regulations;
create policy regulations_select_auth on public.regulations for select to authenticated using ((select auth.uid()) is not null);
create policy regulations_write_super on public.regulations for insert to authenticated with check ((select public.is_super_admin()));
create policy regulations_update_super on public.regulations for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy regulations_delete_super on public.regulations for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists cohorts_select_auth on public.cohorts;
drop policy if exists cohorts_write_super on public.cohorts;
drop policy if exists cohorts_update_super on public.cohorts;
drop policy if exists cohorts_delete_super on public.cohorts;
create policy cohorts_select_auth on public.cohorts for select to authenticated using ((select auth.uid()) is not null);
create policy cohorts_write_super on public.cohorts for insert to authenticated with check ((select public.is_super_admin()));
create policy cohorts_update_super on public.cohorts for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy cohorts_delete_super on public.cohorts for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists terms_select_auth on public.terms;
drop policy if exists terms_insert_admin on public.terms;
drop policy if exists terms_update_admin on public.terms;
drop policy if exists terms_delete_super on public.terms;
create policy terms_select_auth on public.terms for select to authenticated using ((select auth.uid()) is not null);
create policy terms_insert_admin on public.terms for insert to authenticated with check ((select public.has_batch_admin_scope(cohort_id)));
create policy terms_update_admin on public.terms for update to authenticated using ((select public.has_batch_admin_scope(cohort_id))) with check ((select public.has_batch_admin_scope(cohort_id)));
create policy terms_delete_super on public.terms for delete to authenticated using ((select public.is_super_admin()));

-- ---------------------------------------------------------------------------
-- 4. Catalog, Aliases, Prerequisites & Offerings
-- ---------------------------------------------------------------------------
drop policy if exists course_catalog_select_auth on public.course_catalog;
drop policy if exists course_catalog_insert_super on public.course_catalog;
drop policy if exists course_catalog_update_super on public.course_catalog;
drop policy if exists course_catalog_delete_super on public.course_catalog;
create policy course_catalog_select_auth on public.course_catalog for select to authenticated using ((select auth.uid()) is not null);
create policy course_catalog_insert_super on public.course_catalog for insert to authenticated with check ((select public.is_super_admin()));
create policy course_catalog_update_super on public.course_catalog for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy course_catalog_delete_super on public.course_catalog for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists course_aliases_select_auth on public.course_aliases;
drop policy if exists course_aliases_insert_super on public.course_aliases;
drop policy if exists course_aliases_update_super on public.course_aliases;
drop policy if exists course_aliases_delete_super on public.course_aliases;
create policy course_aliases_select_auth on public.course_aliases for select to authenticated using ((select auth.uid()) is not null);
create policy course_aliases_insert_super on public.course_aliases for insert to authenticated with check ((select public.is_super_admin()));
create policy course_aliases_update_super on public.course_aliases for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy course_aliases_delete_super on public.course_aliases for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists course_prerequisites_select_auth on public.course_prerequisites;
drop policy if exists course_prerequisites_insert_super on public.course_prerequisites;
drop policy if exists course_prerequisites_update_super on public.course_prerequisites;
drop policy if exists course_prerequisites_delete_super on public.course_prerequisites;
create policy course_prerequisites_select_auth on public.course_prerequisites for select to authenticated using ((select auth.uid()) is not null);
create policy course_prerequisites_insert_super on public.course_prerequisites for insert to authenticated with check ((select public.is_super_admin()));
create policy course_prerequisites_update_super on public.course_prerequisites for update to authenticated using ((select public.is_super_admin())) with check ((select public.is_super_admin()));
create policy course_prerequisites_delete_super on public.course_prerequisites for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists course_offerings_select_auth on public.course_offerings;
drop policy if exists course_offerings_insert_admin on public.course_offerings;
drop policy if exists course_offerings_update_admin on public.course_offerings;
drop policy if exists course_offerings_delete_super on public.course_offerings;
create policy course_offerings_select_auth on public.course_offerings for select to authenticated using ((select auth.uid()) is not null);
create policy course_offerings_insert_admin on public.course_offerings for insert to authenticated
  with check (exists (select 1 from public.terms t where t.id = term_id and public.has_batch_admin_scope(t.cohort_id)));
create policy course_offerings_update_admin on public.course_offerings for update to authenticated
  using (public.has_content_mod_scope(id))
  with check (exists (select 1 from public.terms t where t.id = term_id and (public.has_batch_admin_scope(t.cohort_id) or public.has_content_mod_scope(id))));
create policy course_offerings_delete_super on public.course_offerings for delete to authenticated using ((select public.is_super_admin()));

-- ---------------------------------------------------------------------------
-- 5. App Settings & Course Grade Configs (NEVER student or moderator writes)
-- ---------------------------------------------------------------------------
drop policy if exists app_settings_select_auth on public.app_settings;
drop policy if exists app_settings_insert_admin on public.app_settings;
drop policy if exists app_settings_update_admin on public.app_settings;
drop policy if exists app_settings_delete_super on public.app_settings;
create policy app_settings_select_auth on public.app_settings for select to authenticated using ((select auth.uid()) is not null);
create policy app_settings_insert_admin on public.app_settings for insert to authenticated
  with check ((select public.is_super_admin()) or (cohort_id is not null and public.has_batch_admin_scope(cohort_id)));
create policy app_settings_update_admin on public.app_settings for update to authenticated
  using ((select public.is_super_admin()) or (cohort_id is not null and public.has_batch_admin_scope(cohort_id)))
  with check ((select public.is_super_admin()) or (cohort_id is not null and public.has_batch_admin_scope(cohort_id)));
create policy app_settings_delete_super on public.app_settings for delete to authenticated using ((select public.is_super_admin()));

drop policy if exists course_grade_configs_select_auth on public.course_grade_configs;
drop policy if exists course_grade_configs_insert_admin on public.course_grade_configs;
drop policy if exists course_grade_configs_update_admin on public.course_grade_configs;
drop policy if exists course_grade_configs_delete_admin on public.course_grade_configs;
create policy course_grade_configs_select_auth on public.course_grade_configs for select to authenticated using ((select auth.uid()) is not null);
create policy course_grade_configs_insert_admin on public.course_grade_configs for insert to authenticated
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy course_grade_configs_update_admin on public.course_grade_configs for update to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)))
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy course_grade_configs_delete_admin on public.course_grade_configs for delete to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));

-- ---------------------------------------------------------------------------
-- 6. User Profiles & Student Identities (STRICT NO-PEER / NO-MODERATOR LEAK)
-- ---------------------------------------------------------------------------
drop policy if exists user_profiles_select_self_or_admin on public.user_profiles;
drop policy if exists user_profiles_insert_self_or_super on public.user_profiles;
drop policy if exists user_profiles_update_self_or_super on public.user_profiles;
create policy user_profiles_select_self_or_admin on public.user_profiles for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_super_admin())
    or (cohort_id is not null and public.has_batch_admin_scope(cohort_id))
  );
create policy user_profiles_insert_self_or_super on public.user_profiles for insert to authenticated
  with check (user_id = (select auth.uid()) or (select public.is_super_admin()));
create policy user_profiles_update_self_or_super on public.user_profiles for update to authenticated
  using (user_id = (select auth.uid()) or (select public.is_super_admin()))
  with check (user_id = (select auth.uid()) or (select public.is_super_admin()));

drop policy if exists student_identities_select_self_or_admin on public.student_identities;
drop policy if exists student_identities_insert_admin on public.student_identities;
drop policy if exists student_identities_update_admin on public.student_identities;
drop policy if exists student_identities_delete_admin on public.student_identities;
create policy student_identities_select_self_or_admin on public.student_identities for select to authenticated
  using (
    bound_user_id = (select auth.uid())
    or public.has_batch_admin_scope(cohort_id)
  );
create policy student_identities_insert_admin on public.student_identities for insert to authenticated
  with check (public.has_batch_admin_scope(cohort_id));
create policy student_identities_update_admin on public.student_identities for update to authenticated
  using (public.has_batch_admin_scope(cohort_id))
  with check (public.has_batch_admin_scope(cohort_id));
create policy student_identities_delete_admin on public.student_identities for delete to authenticated
  using (public.has_batch_admin_scope(cohort_id));

-- ---------------------------------------------------------------------------
-- 7. Enrollments, Upload Batches & Grade Entries (STRICT DRAFT & MOD ISOLATION)
-- ---------------------------------------------------------------------------
drop policy if exists enrollments_select_self_or_admin on public.enrollments;
drop policy if exists enrollments_insert_admin on public.enrollments;
drop policy if exists enrollments_update_admin on public.enrollments;
drop policy if exists enrollments_delete_admin on public.enrollments;
create policy enrollments_select_self_or_admin on public.enrollments for select to authenticated
  using (
    student_identity_id = (select public.current_student_identity_id())
    or public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id))
  );
create policy enrollments_insert_admin on public.enrollments for insert to authenticated
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy enrollments_update_admin on public.enrollments for update to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)))
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy enrollments_delete_admin on public.enrollments for delete to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));

drop policy if exists grade_upload_batches_select_admin on public.grade_upload_batches;
drop policy if exists grade_upload_batches_insert_admin on public.grade_upload_batches;
drop policy if exists grade_upload_batches_update_admin on public.grade_upload_batches;
drop policy if exists grade_upload_batches_delete_admin on public.grade_upload_batches;
create policy grade_upload_batches_select_admin on public.grade_upload_batches for select to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy grade_upload_batches_insert_admin on public.grade_upload_batches for insert to authenticated
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy grade_upload_batches_update_admin on public.grade_upload_batches for update to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)))
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy grade_upload_batches_delete_admin on public.grade_upload_batches for delete to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));

drop policy if exists grade_entries_select_self_pub_or_admin on public.grade_entries;
drop policy if exists grade_entries_insert_admin on public.grade_entries;
drop policy if exists grade_entries_update_admin on public.grade_entries;
drop policy if exists grade_entries_delete_admin on public.grade_entries;
create policy grade_entries_select_self_pub_or_admin on public.grade_entries for select to authenticated
  using (
    (
      student_identity_id = (select public.current_student_identity_id())
      and publish_status = 'published'
    )
    or public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id))
  );
create policy grade_entries_insert_admin on public.grade_entries for insert to authenticated
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy grade_entries_update_admin on public.grade_entries for update to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)))
  with check (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));
create policy grade_entries_delete_admin on public.grade_entries for delete to authenticated
  using (public.has_batch_admin_scope(masar_private.offering_cohort_id(course_offering_id)));

-- ---------------------------------------------------------------------------
-- 8. User Roles & Immutable Audit Logs
-- ---------------------------------------------------------------------------
drop policy if exists user_roles_select_self_or_super on public.user_roles;
drop policy if exists user_roles_insert_super on public.user_roles;
drop policy if exists user_roles_update_super on public.user_roles;
drop policy if exists user_roles_delete_super on public.user_roles;
create policy user_roles_select_self_or_super on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_super_admin()));
create policy user_roles_insert_super on public.user_roles for insert to authenticated
  with check ((select public.is_super_admin()));
create policy user_roles_update_super on public.user_roles for update to authenticated
  using ((select public.is_super_admin()))
  with check ((select public.is_super_admin()));
create policy user_roles_delete_super on public.user_roles for delete to authenticated
  using ((select public.is_super_admin()));

drop policy if exists audit_logs_select_super on public.audit_logs;
create policy audit_logs_select_super on public.audit_logs for select to authenticated
  using ((select public.is_super_admin()));
