DROP POLICY IF EXISTS "Parents can view teacher directory" ON public.teachers;

CREATE POLICY "Parents can view teachers assigned to linked children"
ON public.teachers
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.parent_students AS ps
        JOIN public.student_subjects AS ss
          ON ss.student_id = ps.student_id
         AND ss.school_id = ps.school_id
        JOIN public.teacher_subjects AS ts
          ON ts.subject_id = ss.subject_id
         AND ts.school_id = ss.school_id
        WHERE ps.parent_id = (SELECT auth.uid())
          AND ts.teacher_id = teachers.id
          AND ts.school_id = teachers.school_id
          AND teachers.is_active = TRUE
    )
);
