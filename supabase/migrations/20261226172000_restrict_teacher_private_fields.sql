-- Keep ordinary authenticated users on a minimal teacher directory surface.
-- Private contact and demographic fields are returned only through an
-- administrator-only RPC that independently verifies school, role, account
-- state and MFA assurance.

CREATE OR REPLACE FUNCTION public.admin_get_teacher_directory(
    p_teacher_id uuid DEFAULT NULL
)
RETURNS TABLE (
    id uuid,
    full_name text,
    email text,
    phone text,
    gender text,
    date_of_birth date,
    address text,
    is_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_user_id uuid;
    v_school_id uuid;
BEGIN
    v_user_id := (SELECT auth.uid());
    v_school_id := private.current_user_school_id();

    IF v_user_id IS NULL
       OR v_school_id IS NULL
       OR COALESCE((SELECT auth.jwt() ->> 'aal'), '') <> 'aal2'
       OR NOT EXISTS (
            SELECT 1
            FROM public.profiles AS administrator
            WHERE administrator.id = v_user_id
              AND administrator.role = 'admin'
              AND administrator.is_active IS TRUE
              AND administrator.school_id = v_school_id
       ) THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Active administrator access with verified MFA is required.';
    END IF;

    RETURN QUERY
    SELECT
        teacher.id,
        teacher.full_name,
        teacher.email,
        teacher.phone,
        teacher.gender,
        teacher.date_of_birth,
        teacher.address,
        teacher.is_active
    FROM public.teachers AS teacher
    WHERE teacher.school_id = v_school_id
      AND (p_teacher_id IS NULL OR teacher.id = p_teacher_id)
    ORDER BY teacher.full_name, teacher.id;
END;
$function$;

ALTER FUNCTION public.admin_get_teacher_directory(uuid)
    OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_get_teacher_directory(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_teacher_directory(uuid)
    TO authenticated, service_role;

-- Remove every existing authenticated column-level SELECT grant first.
REVOKE SELECT (
    address,
    created_at,
    date_of_birth,
    email,
    full_name,
    gender,
    id,
    is_active,
    phone,
    school_id
) ON TABLE public.teachers
FROM PUBLIC, anon, authenticated;

REVOKE SELECT ON TABLE public.teachers
    FROM PUBLIC, anon, authenticated;

-- These are the only teacher fields ordinary authenticated sessions need.
GRANT SELECT (id, full_name, is_active, school_id)
    ON TABLE public.teachers
    TO authenticated;

COMMENT ON FUNCTION public.admin_get_teacher_directory(uuid)
IS 'Returns private teacher directory fields only to an active administrator in the current school with aal2 MFA assurance.';
