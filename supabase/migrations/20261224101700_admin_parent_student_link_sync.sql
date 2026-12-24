-- Atomically replace a parent's linked-student set.
-- Access is limited to active administrators with an AAL2 session
-- and is always scoped to the administrator's current school.

CREATE OR REPLACE FUNCTION public.admin_sync_parent_student_links(
    p_parent_id uuid,
    p_links jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_school_id uuid;
    v_requested_count integer;
    v_distinct_count integer;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Authentication required.';
    END IF;

    IF COALESCE(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Administrator MFA verification is required.';
    END IF;

    v_school_id := private.current_user_school_id();

    IF v_school_id IS NULL THEN
        RAISE EXCEPTION USING
            ERRCODE = '42501',
            MESSAGE = 'Administrator school could not be verified.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles AS administrator
        WHERE administrator.id = auth.uid()
          AND administrator.role = 'admin'
          AND administrator.is_active IS TRUE
          AND administrator.school_id = v_school_id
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
          AND parent_profile.school_id = v_school_id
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
         AND student.school_id = v_school_id
        WHERE student.id IS NULL
           OR (
                student.is_active IS NOT TRUE
                AND NOT EXISTS (
                    SELECT 1
                    FROM public.parent_students AS existing_link
                    WHERE existing_link.parent_id = p_parent_id
                      AND existing_link.student_id = student.id
                      AND existing_link.school_id = v_school_id
                )
           )
    ) THEN
        RAISE EXCEPTION USING
            ERRCODE = '22023',
            MESSAGE = 'A selected student is unavailable or belongs to another school.';
    END IF;

    -- Upsert selected links first. Any error aborts the whole function call.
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
        v_school_id
    FROM jsonb_array_elements(p_links) AS item(value)
    ON CONFLICT (parent_id, student_id)
    DO UPDATE SET
        relationship = EXCLUDED.relationship,
        school_id = EXCLUDED.school_id;

    -- Remove only this parent's links in the administrator's school
    -- that were deliberately omitted from the submitted set.
    DELETE FROM public.parent_students AS existing_link
    WHERE existing_link.parent_id = p_parent_id
      AND existing_link.school_id = v_school_id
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

REVOKE ALL ON FUNCTION public.admin_sync_parent_student_links(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_sync_parent_student_links(uuid, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_sync_parent_student_links(uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.admin_sync_parent_student_links(uuid, jsonb)
IS 'Atomically synchronizes a parent student-link set for the active AAL2 administrator and current school.';
