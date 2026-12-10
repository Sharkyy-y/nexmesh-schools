-- Record the authenticated creator for new announcements.
-- Existing rows remain NULL because their original creator cannot be verified.
ALTER TABLE public.announcements
    ADD COLUMN IF NOT EXISTS created_by uuid;

ALTER TABLE public.announcements
    ALTER COLUMN created_by SET DEFAULT auth.uid();

ALTER TABLE public.announcements
    ADD CONSTRAINT announcements_created_by_school_fkey
    FOREIGN KEY (created_by, school_id)
    REFERENCES public.profiles (id, school_id);

CREATE INDEX IF NOT EXISTS idx_announcements_created_by_school
    ON public.announcements (created_by, school_id);

-- Replace broad teacher write rights with creator-only management.
DROP POLICY IF EXISTS "Teachers can create announcements" ON public.announcements;
DROP POLICY IF EXISTS "Teachers can update announcements" ON public.announcements;
DROP POLICY IF EXISTS "Teachers can delete announcements" ON public.announcements;

CREATE POLICY "Active teachers can create their own announcements"
ON public.announcements
FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = announcements.school_id
    )
);

CREATE POLICY "Teachers can update their own announcements"
ON public.announcements
FOR UPDATE
TO authenticated
USING (
    created_by = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = announcements.school_id
    )
)
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = announcements.school_id
    )
);

CREATE POLICY "Teachers can delete their own announcements"
ON public.announcements
FOR DELETE
TO authenticated
USING (
    created_by = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = announcements.school_id
    )
);
