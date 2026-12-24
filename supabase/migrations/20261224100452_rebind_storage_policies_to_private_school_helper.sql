DO $migration$
DECLARE
  policy_row record;
  role_list text;
  command_name text;
  policy_kind text;
  using_expression text;
  check_expression text;
  create_statement text;
  changed_count integer := 0;
BEGIN
  FOR policy_row IN
    SELECT pol.oid, pol.polname, pol.polrelid, pol.polcmd,
           pol.polpermissive, pol.polroles, pol.polqual, pol.polwithcheck
    FROM pg_policy pol
    WHERE EXISTS (
      SELECT 1
      FROM pg_depend d
      WHERE d.classid = 'pg_policy'::regclass
        AND d.objid = pol.oid
        AND d.refclassid = 'pg_proc'::regclass
        AND d.refobjid = 'public.current_user_school_id()'::regprocedure
    )
    ORDER BY pol.polname
  LOOP
    SELECT string_agg(
      CASE WHEN role_oid = 0 THEN 'PUBLIC' ELSE quote_ident(role_row.rolname) END,
      ', ' ORDER BY role_oid
    )
    INTO role_list
    FROM unnest(policy_row.polroles) AS role_oid
    LEFT JOIN pg_roles role_row ON role_row.oid = role_oid;

    command_name := CASE policy_row.polcmd
      WHEN '*' THEN 'ALL'
      WHEN 'r' THEN 'SELECT'
      WHEN 'a' THEN 'INSERT'
      WHEN 'w' THEN 'UPDATE'
      WHEN 'd' THEN 'DELETE'
      ELSE NULL
    END;

    IF command_name IS NULL OR role_list IS NULL THEN
      RAISE EXCEPTION 'Could not safely reconstruct policy %', policy_row.polname;
    END IF;

    policy_kind := CASE WHEN policy_row.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END;
    using_expression := replace(
      pg_get_expr(policy_row.polqual, policy_row.polrelid),
      'current_user_school_id()',
      'private.current_user_school_id()'
    );
    check_expression := replace(
      pg_get_expr(policy_row.polwithcheck, policy_row.polrelid),
      'current_user_school_id()',
      'private.current_user_school_id()'
    );

    EXECUTE format(
      'DROP POLICY %I ON %s',
      policy_row.polname,
      policy_row.polrelid::regclass
    );

    create_statement := format(
      'CREATE POLICY %I ON %s AS %s FOR %s TO %s',
      policy_row.polname,
      policy_row.polrelid::regclass,
      policy_kind,
      command_name,
      role_list
    );

    IF using_expression IS NOT NULL THEN
      create_statement := create_statement || format(' USING (%s)', using_expression);
    END IF;

    IF check_expression IS NOT NULL THEN
      create_statement := create_statement || format(' WITH CHECK (%s)', check_expression);
    END IF;

    EXECUTE create_statement;
    changed_count := changed_count + 1;
  END LOOP;

  IF changed_count <> 12 THEN
    RAISE EXCEPTION 'Expected to rebind 12 storage policies, rebound %', changed_count;
  END IF;
END
$migration$;
