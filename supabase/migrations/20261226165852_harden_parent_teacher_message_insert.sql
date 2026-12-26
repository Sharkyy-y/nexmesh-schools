-- Parents may contact only an active teacher who teaches the selected child.
-- The selected subject is optional, but when supplied it must be taught by
-- that teacher to that child. All checks execute inside Postgres RLS.

CREATE OR REPLACE FUNCTION private.parent_can_contact_teacher(
    p_student_id uuid,
    p_teacher_id uuid,
    p_subject_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS parent_profile
        JOIN public.parent_students AS ps
          ON ps.parent_id = parent_profile.id
         AND ps.school_id = parent_profile.school_id
        JOIN public.students AS student
          ON student.id = ps.student_id
         AND student.school_id = ps.school_id
        JOIN public.student_subjects AS ss
          ON ss.student_id = student.id
         AND ss.school_id = student.school_id
        JOIN public.teacher_subjects AS ts
          ON ts.subject_id = ss.subject_id
         AND ts.school_id = ss.school_id
        JOIN public.teachers AS teacher
          ON teacher.id = ts.teacher_id
         AND teacher.school_id = ts.school_id
        JOIN public.profiles AS teacher_profile
          ON teacher_profile.id = teacher.id
         AND teacher_profile.school_id = teacher.school_id
        WHERE parent_profile.id = (SELECT auth.uid())
          AND parent_profile.role = 'parent'
          AND parent_profile.is_active IS TRUE
          AND ps.student_id = p_student_id
          AND student.is_active IS TRUE
          AND teacher.id = p_teacher_id
          AND teacher.is_active IS TRUE
          AND teacher_profile.role = 'teacher'
          AND teacher_profile.is_active IS TRUE
          AND (
              p_subject_id IS NULL
              OR ss.subject_id = p_subject_id
          )
    );
$function$;

ALTER FUNCTION private.parent_can_contact_teacher(uuid, uuid, uuid)
    OWNER TO postgres;

REVOKE ALL ON FUNCTION private.parent_can_contact_teacher(uuid, uuid, uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.parent_can_contact_teacher(uuid, uuid, uuid)
    TO authenticated, service_role;

DROP POLICY IF EXISTS "Parents can send communication"
    ON public.parent_teacher_messages;

CREATE POLICY "Parents can send communication"
    ON public.parent_teacher_messages
    FOR INSERT
    TO authenticated
    WITH CHECK (
        parent_id = (SELECT auth.uid())
        AND request_type IN ('message', 'meeting')
        AND char_length(btrim(COALESCE(message, ''))) BETWEEN 1 AND 5000
        AND status = 'pending'
        AND teacher_response IS NULL
        AND response_at IS NULL
        AND teacher_read_at IS NULL
        AND (
            (
                request_type = 'meeting'
                AND preferred_meeting_date IS NOT NULL
                AND preferred_meeting_time IS NOT NULL
            )
            OR
            (
                request_type = 'message'
                AND preferred_meeting_date IS NULL
                AND preferred_meeting_time IS NULL
            )
        )
        AND private.parent_can_contact_teacher(
            student_id,
            teacher_id,
            subject_id
        )
    );

COMMENT ON FUNCTION private.parent_can_contact_teacher(uuid, uuid, uuid)
IS 'Returns true only when the authenticated active parent is linked to the active student and the selected active teacher teaches that student; an optional subject must match their shared enrolment.';
