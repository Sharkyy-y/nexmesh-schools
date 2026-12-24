-- Support both school-wide daily attendance and lesson-specific registers.
-- Legacy daily records (timetable_id IS NULL) remain unique per student/date.
-- Lesson records are unique per student/lesson/date and may coexist on the same day.

ALTER TABLE public.attendance
    DROP CONSTRAINT IF EXISTS attendance_student_id_date_key;

DROP INDEX IF EXISTS public.attendance_student_lesson_date_unique;

ALTER TABLE public.attendance
    ADD CONSTRAINT attendance_student_lesson_date_key
    UNIQUE (student_id, timetable_id, date);

CREATE UNIQUE INDEX attendance_student_date_without_lesson_unique
    ON public.attendance (student_id, date)
    WHERE timetable_id IS NULL;

-- The teacher attendance form explicitly offers "Excused".
-- Keep the database constraint consistent with the supported UI values.
ALTER TABLE public.attendance
    DROP CONSTRAINT IF EXISTS attendance_status_check;

ALTER TABLE public.attendance
    ADD CONSTRAINT attendance_status_check
    CHECK (status = ANY (ARRAY[
        'present'::text,
        'absent'::text,
        'late'::text,
        'excused'::text
    ]));

-- A teacher may record conduct only for students visible through
-- their own assigned-subject enrolments, matching the students RLS policy.
DROP POLICY IF EXISTS "Teachers can insert conduct records"
    ON public.conduct_records;

CREATE POLICY "Teachers can insert conduct records for assigned students"
    ON public.conduct_records
    AS PERMISSIVE
    FOR INSERT
    TO authenticated
    WITH CHECK (
        created_by = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = (SELECT auth.uid())
              AND p.role = 'teacher'
              AND p.is_active IS TRUE
              AND p.school_id = conduct_records.school_id
        )
        AND private.teacher_can_view_student(conduct_records.student_id)
    );
