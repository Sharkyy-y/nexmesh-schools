-- Keep parent/student link synchronization behind the already-authenticated
-- manage-parents Edge Function. The database RPC is service-role only.

DROP FUNCTION IF EXISTS public.admin_sync_parent_student_links(uuid, jsonb);

CREATE FUNCTION public.admin_sync_parent_student_links(
    p_admin_id uuid,
    p_school_id uuid,
    p_verified_aal text,
    p_parent_id uuid,
    p_links jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_requested_count integer;
    v_distinct_count integer;
BEGIN
    IF p_admin_id IS NULL OR p_school_id IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Administrator identity could not be verified.';
    END IF;

    IF COALESCE(p_verified_aal, '') <> 'aal2' THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Administrator MFA verification is required.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS administrator
        WHERE administrator.id = p_admin_id
          AND administrator.role = 'admin'
          AND administrator.is_active IS TRUE
          AND administrator.school_id = p_school_id
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Active administrator access is required.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS parent_profile
        WHERE parent_profile.id = p_parent_id
          AND parent_profile.role = 'parent'
          AND parent_profile.is_active IS TRUE
          AND parent_profile.school_id = p_school_id
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = 'P0002',
            MESSAGE = 'Active parent account not found in this school.';
    END IF;

    IF p_links IS NULL OR jsonb_typeof(p_links) <> 'array' THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'Student links must be supplied as an array.';
    END IF;

    v_requested_count := jsonb_array_length(p_links);

    IF v_requested_count > 1000 THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'Too many student links were supplied.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_links) AS item(value)
        WHERE jsonb_typeof(item.value) <> 'object'
           OR COALESCE(item.value ->> 'student_id', '') !~*
              '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           OR lower(btrim(COALESCE(item.value ->> 'relationship', '')))
              NOT IN ('parent', 'mother', 'father', 'guardian', 'grandparent', 'other')
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'One or more student links contain invalid details.';
    END IF;

    SELECT COUNT(DISTINCT (item.value ->> 'student_id')::uuid)
    INTO v_distinct_count
    FROM jsonb_array_elements(p_links) AS item(value);

    IF v_distinct_count <> v_requested_count THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'A student can only be linked once to this parent.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_links) AS item(value)
        LEFT JOIN public.students AS student
          ON student.id = (item.value ->> 'student_id')::uuid
         AND student.school_id = p_school_id
        WHERE student.id IS NULL
           OR (
                student.is_active IS NOT TRUE
                AND NOT EXISTS (
                    SELECT 1
                    FROM public.parent_students AS existing_link
                    WHERE existing_link.parent_id = p_parent_id
                      AND existing_link.student_id = student.id
                      AND existing_link.school_id = p_school_id
                )
           )
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'A selected student is unavailable or belongs to another school.';
    END IF;

    -- PostgreSQL executes the complete function call in one transaction.
    INSERT INTO public.parent_students (
        parent_id,
        student_id,
        relationship,
        school_id
    )
    SELECT
        p_parent_id,
        (item.value ->> 'student_id')::uuid,
        initcap(lower(btrim(item.value ->> 'relationship'))),
        p_school_id
    FROM jsonb_array_elements(p_links) AS item(value)
    ON CONFLICT (parent_id, student_id)
    DO UPDATE SET
        relationship = EXCLUDED.relationship,
        school_id = EXCLUDED.school_id;

    DELETE FROM public.parent_students AS existing_link
    WHERE existing_link.parent_id = p_parent_id
      AND existing_link.school_id = p_school_id
      AND NOT EXISTS (
          SELECT 1
          FROM jsonb_array_elements(p_links) AS item(value)
          WHERE (item.value ->> 'student_id')::uuid = existing_link.student_id
      );

    RETURN jsonb_build_object(
        'success', true,
        'linked_students', v_requested_count
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_sync_parent_student_links(uuid, uuid, text, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_sync_parent_student_links(uuid, uuid, text, uuid, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.admin_sync_parent_student_links(uuid, uuid, text, uuid, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.admin_sync_parent_student_links(uuid, uuid, text, uuid, jsonb) TO service_role;

COMMENT ON FUNCTION public.admin_sync_parent_student_links(uuid, uuid, text, uuid, jsonb)
IS 'Service-role-only transactional parent/student link synchronization; called only after manage-parents verifies admin identity, school and MFA.';
