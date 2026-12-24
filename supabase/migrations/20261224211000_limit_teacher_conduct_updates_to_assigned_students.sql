DROP POLICY IF EXISTS "Teachers can update their own conduct records"
    ON public.conduct_records;

CREATE POLICY "Teachers can update their own conduct records"
    ON public.conduct_records
    AS PERMISSIVE
    FOR UPDATE
    TO authenticated
    USING (
        created_by = (SELECT auth.uid())
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = (SELECT auth.uid())
              AND p.role = 'teacher'
              AND p.is_active IS TRUE
              AND p.school_id = conduct_records.school_id
        )
    )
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
