-- Make the calendar admin policy explicitly require an active
-- administrator whose profile belongs to the event's school.
-- The existing restrictive MFA and school-isolation policies remain intact.

DROP POLICY IF EXISTS "Admins can manage school events"
ON public.school_events;

CREATE POLICY "Admins can manage school events"
ON public.school_events
FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS administrator
        WHERE administrator.id = (SELECT auth.uid())
          AND administrator.role = 'admin'
          AND administrator.is_active IS TRUE
          AND administrator.school_id = school_events.school_id
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS administrator
        WHERE administrator.id = (SELECT auth.uid())
          AND administrator.role = 'admin'
          AND administrator.is_active IS TRUE
          AND administrator.school_id = school_events.school_id
    )
);