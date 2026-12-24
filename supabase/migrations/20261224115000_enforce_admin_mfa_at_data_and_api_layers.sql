-- Enforce MFA assurance for administrator data access.
-- Non-admin users keep their existing role-specific access policies.
-- Admins may read only their own profile at AAL1 so the login flow can
-- identify the account and complete its MFA challenge.

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.is_current_user_admin()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
  );
$function$;

alter function private.is_current_user_admin() owner to postgres;
revoke all on function private.is_current_user_admin() from public, anon;
grant execute on function private.is_current_user_admin() to authenticated, service_role;

-- Apply a restrictive policy to every RLS-protected public table other than profiles.
-- The profile table needs a narrowly scoped AAL1 read exception for the login flow.
do $policy$
declare
  table_record record;
begin
  for table_record in
    select n.nspname as schema_name, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relrowsecurity = true
      and c.relname <> 'profiles'
  loop
    execute format(
      'drop policy if exists %I on %I.%I',
      'Admin sessions require MFA',
      table_record.schema_name,
      table_record.table_name
    );
    execute format(
      'create policy %I on %I.%I as restrictive for all to authenticated using (not (select private.is_current_user_admin()) or (select auth.jwt() ->> ''aal'') = ''aal2'') with check (not (select private.is_current_user_admin()) or (select auth.jwt() ->> ''aal'') = ''aal2'')',
      'Admin sessions require MFA',
      table_record.schema_name,
      table_record.table_name
    );
  end loop;
end;
$policy$;

-- Allow an AAL1 administrator to read only their own profile during MFA login.
drop policy if exists "Admin profile reads require MFA" on public.profiles;
create policy "Admin profile reads require MFA"
  on public.profiles
  as restrictive
  for select
  to authenticated
  using (
    not (select private.is_current_user_admin())
    or id = (select auth.uid())
    or (select auth.jwt() ->> 'aal') = 'aal2'
  );

drop policy if exists "Admin profile inserts require MFA" on public.profiles;
create policy "Admin profile inserts require MFA"
  on public.profiles
  as restrictive
  for insert
  to authenticated
  with check (
    not (select private.is_current_user_admin())
    or (select auth.jwt() ->> 'aal') = 'aal2'
  );

drop policy if exists "Admin profile updates require MFA" on public.profiles;
create policy "Admin profile updates require MFA"
  on public.profiles
  as restrictive
  for update
  to authenticated
  using (
    not (select private.is_current_user_admin())
    or (select auth.jwt() ->> 'aal') = 'aal2'
  )
  with check (
    not (select private.is_current_user_admin())
    or (select auth.jwt() ->> 'aal') = 'aal2'
  );

drop policy if exists "Admin profile deletes require MFA" on public.profiles;
create policy "Admin profile deletes require MFA"
  on public.profiles
  as restrictive
  for delete
  to authenticated
  using (
    not (select private.is_current_user_admin())
    or (select auth.jwt() ->> 'aal') = 'aal2'
  );

-- Keep admin storage operations behind the same AAL2 requirement.
do $storage$
begin
  if exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'storage'
      and c.relname = 'objects'
      and c.relrowsecurity = true
  ) then
    execute 'drop policy if exists "Admin storage sessions require MFA" on storage.objects';
    execute 'create policy "Admin storage sessions require MFA" on storage.objects as restrictive for all to authenticated using (not (select private.is_current_user_admin()) or (select auth.jwt() ->> ''aal'') = ''aal2'') with check (not (select private.is_current_user_admin()) or (select auth.jwt() ->> ''aal'') = ''aal2'')';
  end if;
end;
$storage$;
