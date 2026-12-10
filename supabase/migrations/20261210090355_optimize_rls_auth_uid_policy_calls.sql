-- Wrap direct auth.uid() calls in scalar subqueries so PostgreSQL can
-- evaluate them once per query instead of once per row. This does not
-- change policy roles, commands, permissive/restrictive status or logic.

DO $$
DECLARE
    policy_row record;
    rewritten_using text;
    rewritten_check text;
BEGIN
    FOR policy_row IN
        SELECT schemaname, tablename, policyname, qual, with_check
        FROM pg_policies
        WHERE schemaname IN ('public', 'storage')
          AND (
              coalesce(qual, '') ~ 'auth\.uid\(\)'
              OR coalesce(with_check, '') ~ 'auth\.uid\(\)'
          )
    LOOP
        rewritten_using := CASE
            WHEN policy_row.qual IS NULL THEN NULL
            ELSE regexp_replace(
                policy_row.qual,
                '(?<!SELECT )auth\.uid\(\)',
                '(SELECT auth.uid())',
                'gi'
            )
        END;

        rewritten_check := CASE
            WHEN policy_row.with_check IS NULL THEN NULL
            ELSE regexp_replace(
                policy_row.with_check,
                '(?<!SELECT )auth\.uid\(\)',
                '(SELECT auth.uid())',
                'gi'
            )
        END;

        IF rewritten_using IS DISTINCT FROM policy_row.qual
           OR rewritten_check IS DISTINCT FROM policy_row.with_check THEN
            EXECUTE format(
                'ALTER POLICY %I ON %I.%I%s%s',
                policy_row.policyname,
                policy_row.schemaname,
                policy_row.tablename,
                CASE
                    WHEN rewritten_using IS NOT NULL
                    THEN format(' USING (%s)', rewritten_using)
                    ELSE ''
                END,
                CASE
                    WHEN rewritten_check IS NOT NULL
                    THEN format(' WITH CHECK (%s)', rewritten_check)
                    ELSE ''
                END
            );
        END IF;
    END LOOP;
END
$$;
