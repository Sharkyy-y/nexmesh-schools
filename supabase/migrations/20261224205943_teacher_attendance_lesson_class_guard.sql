-- A teacher may see or change lesson attendance only for students
-- enrolled in that lesson's subject AND in the class assigned to
-- that exact timetable lesson. This is enforced by RLS, not only UI filtering.

DROP POLICY IF EXISTS "Teachers can record their lesson attendance"
    ON public.attendance;

CREATE POLICY "Teachers can record their lesson attendance"
    ON public.attendance
    AS PERMISSIVE
    FOR INSERT
    TO authenticated
    WITH CHECK (
        timetable_id IS NOT NULL
        AND subject_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            JOIN public.timetable t
              ON t.teacher_id = p.id
             AND t.school_id = p.school_id
            JOIN public.students s
              ON s.id = attendance.student_id
             AND s.school_id = attendance.school_id
            JOIN public.student_subjects ss
              ON ss.student_id = s.id
             AND ss.subject_id = t.subject_id
             AND ss.school_id = t.school_id
            WHERE p.id = (SELECT auth.uid())
              AND p.role = 'teacher'
              AND p.is_active IS TRUE
              AND p.school_id = attendance.school_id
              AND t.id = attendance.timetable_id
              AND t.subject_id = attendance.subject_id
              AND t.school_id = attendance.school_id
              AND regexp_replace(
                    lower(btrim(s.class_name)),
                    '^(year|form)\s*',
                    ''
                  ) = regexp_replace(
                    lower(btrim(t.class_name)),
                    '^(year|form)\s*',
                    ''
                  )
        )
    );

DROP POLICY IF EXISTS "Teachers can update their lesson attendance"
    ON public.attendance;

CREATE POLICY "Teachers can update their lesson attendance"
    ON public.attendance
    AS PERMISSIVE
    FOR UPDATE
    TO authenticated
    USING (
        timetable_id IS NOT NULL
        AND subject_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            JOIN public.timetable t
              ON t.teacher_id = p.id
             AND t.school_id = p.school_id
            JOIN public.students s
              ON s.id = attendance.student_id
             AND s.school_id = attendance.school_id
            JOIN public.student_subjects ss
              ON ss.student_id = s.id
             AND ss.subject_id = t.subject_id
             AND ss.school_id = t.school_id
            WHERE p.id = (SELECT auth.uid())
              AND p.role = 'teacher'
              AND p.is_active IS TRUE
              AND p.school_id = attendance.school_id
              AND t.id = attendance.timetable_id
              AND t.subject_id = attendance.subject_id
              AND t.school_id = attendance.school_id
              AND regexp_replace(
                    lower(btrim(s.class_name)),
                    '^(year|form)\s*',
                    ''
                  ) = regexp_replace(
                    lower(btrim(t.class_name)),
                    '^(year|form)\s*',
                    ''
                  )
        )
    )
    WITH CHECK (
        timetable_id IS NOT NULL
        AND subject_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            JOIN public.timetable t
              ON t.teacher_id = p.id
             AND t.school_id = p.school_id
            JOIN public.students s
              ON s.id = attendance.student_id
             AND s.school_id = attendance.school_id
            JOIN public.student_subjects ss
              ON ss.student_id = s.id
             AND ss.subject_id = t.subject_id
             AND ss.school_id = t.school_id
            WHERE p.id = (SELECT auth.uid())
              AND p.role = 'teacher'
              AND p.is_active IS TRUE
              AND p.school_id = attendance.school_id
              AND t.id = attendance.timetable_id
              AND t.subject_id = attendance.subject_id
              AND t.school_id = attendance.school_id
              AND regexp_replace(
                    lower(btrim(s.class_name)),
                    '^(year|form)\s*',
                    ''
                  ) = regexp_replace(
                    lower(btrim(t.class_name)),
                    '^(year|form)\s*',
                    ''
                  )
        )
    );

DROP POLICY IF EXISTS "Teachers can view attendance for their lessons"
    ON public.attendance;

CREATE POLICY "Teachers can view attendance for their lessons"
    ON public.attendance
    AS PERMISSIVE
    FOR SELECT
    TO authenticated
    USING (
        timetable_id IS NOT NULL
        AND subject_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            JOIN public.timetable t
              ON t.teacher_id = p.id
             AND t.school_id = p.school_id
            JOIN public.students s
              ON s.id = attendance.student_id
             AND s.school_id = attendance.school_id
            JOIN public.student_subjects ss
              ON ss.student_id = s.id
             AND ss.subject_id = t.subject_id
             AND ss.school_id = t.school_id
            WHERE p.id = (SELECT auth.uid())
              AND p.role = 'teacher'
              AND p.is_active IS TRUE
              AND p.school_id = attendance.school_id
              AND t.id = attendance.timetable_id
              AND t.subject_id = attendance.subject_id
              AND t.school_id = attendance.school_id
              AND regexp_replace(
                    lower(btrim(s.class_name)),
                    '^(year|form)\s*',
                    ''
                  ) = regexp_replace(
                    lower(btrim(t.class_name)),
                    '^(year|form)\s*',
                    ''
                  )
        )
    );
