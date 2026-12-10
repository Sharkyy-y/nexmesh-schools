-- Restrict student profile-photo operations to the authenticated user's folder.
-- Existing application paths are stored as: <auth.uid()>/<timestamp>.<extension>
-- The bucket remains public for compatibility with existing getPublicUrl() references.
-- Public visibility will be reviewed separately before moving the app to signed URLs.

DROP POLICY IF EXISTS "Students can upload profile photos" ON storage.objects;
CREATE POLICY "Students can upload profile photos"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

DROP POLICY IF EXISTS "Students can update profile photos" ON storage.objects;
CREATE POLICY "Students can update profile photos"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
)
WITH CHECK (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

DROP POLICY IF EXISTS "Students can delete profile photos" ON storage.objects;
CREATE POLICY "Students can delete profile photos"
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

DROP POLICY IF EXISTS "Students can view profile photos" ON storage.objects;
CREATE POLICY "Students can view profile photos"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'student-profile-photos'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

-- Enforce the same image constraints at the Storage service layer.
UPDATE storage.buckets
SET
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
WHERE id = 'student-profile-photos';
