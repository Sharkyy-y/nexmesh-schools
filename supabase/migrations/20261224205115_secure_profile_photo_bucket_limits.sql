-- Keep profile photos private and enforce safe upload limits at Storage level.
-- No existing objects were present in this bucket when this migration was applied.
UPDATE storage.buckets
SET
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp'
    ]::text[]
WHERE id = 'profile-photos';
