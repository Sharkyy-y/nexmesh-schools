-- Constrain assignment attachments at Storage as well as in the browser.
-- Students already store attachments under: <auth.uid()>/<assignment_id>/<filename>
-- This policy permits cleanup of only the signed-in student's own files.

DROP POLICY IF EXISTS "Students can delete own assignment files" ON storage.objects;
CREATE POLICY "Students can delete own assignment files"
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

UPDATE storage.buckets
SET
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY[
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.oasis.opendocument.text',
        'application/vnd.oasis.opendocument.spreadsheet',
        'application/vnd.oasis.opendocument.presentation',
        'application/rtf',
        'text/plain',
        'text/csv',
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/gif'
    ]::text[]
WHERE id = 'assignment-submissions';
