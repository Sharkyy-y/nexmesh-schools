-- Storage rules for user-owned private files also require an active school account.
-- current_user_school_id() returns NULL for inactive or unassigned profiles.

ALTER POLICY "Students can upload profile photos"
ON storage.objects
WITH CHECK (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Students can update profile photos"
ON storage.objects
USING (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
)
WITH CHECK (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Students can delete profile photos"
ON storage.objects
USING (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Students can upload assignment files"
ON storage.objects
WITH CHECK (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Students can update own assignment files"
ON storage.objects
USING (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
)
WITH CHECK (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Students can view own assignment files"
ON storage.objects
USING (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Students can delete own assignment files"
ON storage.objects
USING (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Users can upload their own profile photo"
ON storage.objects
WITH CHECK (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Users can update their own profile photo"
ON storage.objects
USING (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
)
WITH CHECK (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Users can delete their own profile photo"
ON storage.objects
USING (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);

ALTER POLICY "Users can view their own profile photo"
ON storage.objects
USING (
    bucket_id = 'profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND (SELECT public.current_user_school_id()) IS NOT NULL
);
