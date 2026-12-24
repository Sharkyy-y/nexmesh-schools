-- Restore the missing Admin Portal permission to edit student records.
-- The restrictive school-isolation and admin-MFA policies remain in force.

CREATE POLICY "Admins can update students"
ON public.students
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE profiles.id = (SELECT auth.uid())
          AND profiles.role = 'admin'
          AND profiles.is_active IS TRUE
          AND profiles.school_id = students.school_id
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE profiles.id = (SELECT auth.uid())
          AND profiles.role = 'admin'
          AND profiles.is_active IS TRUE
          AND profiles.school_id = students.school_id
    )
);