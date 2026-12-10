-- Keep the inline UNIQUE constraint (students_user_id_key) and remove the
-- exactly duplicated UNIQUE constraint (students_user_id_unique).
-- This preserves user_id uniqueness while removing redundant index overhead.
ALTER TABLE public.students
    DROP CONSTRAINT students_user_id_unique;
