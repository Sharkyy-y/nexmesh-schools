-- Move RLS-only SECURITY DEFINER helpers out of the exposed public schema.
-- Keep the same auth.uid(), role, active-user and school isolation checks.

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.current_user_school_id()
returns uuid
language sql
stable
security definer
set search_path to ''
as $function$
    select p.school_id
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active = true
    limit 1;
$function$;

create or replace function private.parent_can_view_subject(p_subject_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
    select exists (
        select 1
        from public.parent_students ps
        join public.student_subjects ss
            on ss.student_id = ps.student_id
           and ss.school_id = ps.school_id
        join public.subjects s
            on s.id = ss.subject_id
           and s.school_id = ss.school_id
        join public.profiles p
            on p.id = ps.parent_id
           and p.school_id = ps.school_id
        where ps.parent_id = (select auth.uid())
          and ps.school_id = (
              select private.current_user_school_id()
          )
          and ss.subject_id = p_subject_id
          and p.role = 'parent'
    );
$function$;

create or replace function private.parent_is_linked_to_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
    select exists (
        select 1
        from public.parent_students ps
        join public.students s
            on s.id = ps.student_id
           and s.school_id = ps.school_id
        join public.profiles p
            on p.id = ps.parent_id
           and p.school_id = ps.school_id
        where ps.parent_id = (select auth.uid())
          and ps.student_id = p_student_id
          and ps.school_id = (
              select private.current_user_school_id()
          )
          and p.role = 'parent'
    );
$function$;

create or replace function private.teacher_can_view_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
    select exists (
        select 1
        from public.profiles p
        join public.teacher_subjects ts
            on ts.teacher_id = p.id
           and ts.school_id = p.school_id
        join public.student_subjects ss
            on ss.subject_id = ts.subject_id
           and ss.school_id = ts.school_id
        join public.students s
            on s.id = ss.student_id
           and s.school_id = ss.school_id
        where p.id = (select auth.uid())
          and p.role = 'teacher'
          and p.school_id = (
              select private.current_user_school_id()
          )
          and s.id = target_student_id
          and s.school_id = p.school_id
    );
$function$;

alter function private.current_user_school_id() owner to postgres;
alter function private.parent_can_view_subject(uuid) owner to postgres;
alter function private.parent_is_linked_to_student(uuid) owner to postgres;
alter function private.teacher_can_view_student(uuid) owner to postgres;

revoke all on function private.current_user_school_id() from public, anon;
revoke all on function private.parent_can_view_subject(uuid) from public, anon;
revoke all on function private.parent_is_linked_to_student(uuid) from public, anon;
revoke all on function private.teacher_can_view_student(uuid) from public, anon;

grant execute on function private.current_user_school_id() to authenticated, service_role;
grant execute on function private.parent_can_view_subject(uuid) to authenticated, service_role;
grant execute on function private.parent_is_linked_to_student(uuid) to authenticated, service_role;
grant execute on function private.teacher_can_view_student(uuid) to authenticated, service_role;

do $policy$
declare
    policy_record record;
    updated_qual text;
    updated_check text;
    alter_statement text;
begin
    for policy_record in
        select schemaname, tablename, policyname, qual, with_check
        from pg_policies
        where schemaname = 'public'
          and (
              coalesce(qual, '') like '%current_user_school_id(%'
              or coalesce(with_check, '') like '%current_user_school_id(%'
              or coalesce(qual, '') like '%parent_can_view_subject(%'
              or coalesce(qual, '') like '%parent_is_linked_to_student(%'
              or coalesce(qual, '') like '%teacher_can_view_student(%'
          )
    loop
        updated_qual := policy_record.qual;
        updated_check := policy_record.with_check;

        if updated_qual is not null then
            updated_qual := replace(updated_qual, 'current_user_school_id()', 'private.current_user_school_id()');
            updated_qual := replace(updated_qual, 'parent_can_view_subject(', 'private.parent_can_view_subject(');
            updated_qual := replace(updated_qual, 'parent_is_linked_to_student(', 'private.parent_is_linked_to_student(');
            updated_qual := replace(updated_qual, 'teacher_can_view_student(', 'private.teacher_can_view_student(');
        end if;

        if updated_check is not null then
            updated_check := replace(updated_check, 'current_user_school_id()', 'private.current_user_school_id()');
            updated_check := replace(updated_check, 'parent_can_view_subject(', 'private.parent_can_view_subject(');
            updated_check := replace(updated_check, 'parent_is_linked_to_student(', 'private.parent_is_linked_to_student(');
            updated_check := replace(updated_check, 'teacher_can_view_student(', 'private.teacher_can_view_student(');
        end if;

        alter_statement := format(
            'alter policy %I on %I.%I',
            policy_record.policyname,
            policy_record.schemaname,
            policy_record.tablename
        );

        if updated_qual is not null then
            alter_statement := alter_statement || format(' using (%s)', updated_qual);
        end if;

        if updated_check is not null then
            alter_statement := alter_statement || format(' with check (%s)', updated_check);
        end if;

        execute alter_statement;
    end loop;
end;
$policy$;

revoke all on function public.current_user_school_id() from public, anon, authenticated, service_role;
revoke all on function public.parent_can_view_subject(uuid) from public, anon, authenticated, service_role;
revoke all on function public.parent_is_linked_to_student(uuid) from public, anon, authenticated, service_role;
revoke all on function public.teacher_can_view_student(uuid) from public, anon, authenticated, service_role;
