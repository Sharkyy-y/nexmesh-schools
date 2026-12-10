-- Teachers may read only submissions for students in classes attached to
-- subjects assigned to that teacher. School isolation remains restrictive.
CREATE POLICY "Teachers can view submissions for assigned subjects"
ON public.submissions
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.assignments AS a
        JOIN public.teacher_subjects AS ts
          ON ts.subject_id = a.subject_id
         AND ts.school_id = a.school_id
        JOIN public.students AS st
          ON st.id = submissions.student_id
         AND st.school_id = a.school_id
         AND st.class_name = a.class_name
        JOIN public.profiles AS teacher_profile
          ON teacher_profile.id = ts.teacher_id
         AND teacher_profile.school_id = a.school_id
         AND teacher_profile.role = 'teacher'
         AND teacher_profile.is_active = TRUE
        WHERE a.id = submissions.assignment_id
          AND a.school_id = submissions.school_id
          AND ts.teacher_id = (SELECT auth.uid())
          AND a.school_id = (SELECT public.current_user_school_id())
    )
);

-- Student submission paths are: <student-auth-user-id>/<assignment-id>/<file>.
-- Permit the responsible teacher to read (not change or delete) files only
-- when both the student class and assignment subject match their allocation.
CREATE POLICY "Teachers can view assigned student submission files"
ON storage.objects
FOR SELECT
TO authenticated
USING (
    bucket_id = 'assignment-submissions'
    AND EXISTS (
        SELECT 1
        FROM public.assignments AS a
        JOIN public.teacher_subjects AS ts
          ON ts.subject_id = a.subject_id
         AND ts.school_id = a.school_id
        JOIN public.students AS st
          ON st.user_id::text = (storage.foldername(name))[1]
         AND st.school_id = a.school_id
         AND st.class_name = a.class_name
        JOIN public.profiles AS teacher_profile
          ON teacher_profile.id = ts.teacher_id
         AND teacher_profile.school_id = a.school_id
         AND teacher_profile.role = 'teacher'
         AND teacher_profile.is_active = TRUE
        WHERE a.id::text = (storage.foldername(name))[2]
          AND ts.teacher_id = (SELECT auth.uid())
          AND a.school_id = (SELECT public.current_user_school_id())
    )
);
