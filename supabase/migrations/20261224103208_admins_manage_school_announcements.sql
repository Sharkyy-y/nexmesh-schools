-- Allow active administrators to manage announcements within their own school.
-- Existing restrictive MFA and school-isolation policies remain unchanged.
-- The insert trigger fills school_id from the authenticated profile.

CREATE POLICY "Admins can create school announcements"
ON public.announcements
FOR INSERT
TO authenticated
WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1
        FROM public.profiles AS admin_profile
        WHERE admin_profile.id = (SELECT auth.uid())
          AND admin_profile.role = 'admin'
          AND admin_profile.is_active IS TRUE
          AND admin_profile.school_id = announcements.school_id
    )
);

CREATE POLICY "Admins can update school announcements"
ON public.announcements
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS admin_profile
        WHERE admin_profile.id = (SELECT auth.uid())
          AND admin_profile.role = 'admin'
          AND admin_profile.is_active IS TRUE
          AND admin_profile.school_id = announcements.school_id
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS admin_profile
        WHERE admin_profile.id = (SELECT auth.uid())
          AND admin_profile.role = 'admin'
          AND admin_profile.is_active IS TRUE
          AND admin_profile.school_id = announcements.school_id
    )
);

CREATE POLICY "Admins can delete school announcements"
ON public.announcements
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS admin_profile
        WHERE admin_profile.id = (SELECT auth.uid())
          AND admin_profile.role = 'admin'
          AND admin_profile.is_active IS TRUE
          AND admin_profile.school_id = announcements.school_id
    )
);