-- A teacher may see their own announcement regardless of target role,
-- plus other announcements addressed to teachers or the whole school.
-- Class-specific access is limited to classes represented in that teacher's
-- current subject/student allocations.

ALTER POLICY "Users can view announcements for their role and class"
ON public.announcements
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = announcements.school_id
          AND p.is_active = TRUE
          AND (
              p.role = 'admin'

              OR (
                  p.role = 'student'
                  AND lower(coalesce(announcements.target_role, 'all')) IN ('all', 'student')
                  AND (
                      announcements.target_class IS NULL
                      OR btrim(announcements.target_class) = ''
                      OR lower(btrim(announcements.target_class)) IN ('all', 'all classes')
                      OR EXISTS (
                          SELECT 1
                          FROM public.students AS s
                          WHERE s.user_id = p.id
                            AND s.school_id = announcements.school_id
                            AND regexp_replace(lower(btrim(s.class_name)), '^(year|form)\s*', '') =
                                regexp_replace(lower(btrim(announcements.target_class)), '^(year|form)\s*', '')
                      )
                  )
              )

              OR (
                  p.role = 'parent'
                  AND lower(coalesce(announcements.target_role, 'all')) IN ('all', 'parent')
                  AND (
                      announcements.target_class IS NULL
                      OR btrim(announcements.target_class) = ''
                      OR lower(btrim(announcements.target_class)) IN ('all', 'all classes')
                      OR EXISTS (
                          SELECT 1
                          FROM public.parent_students AS ps
                          JOIN public.students AS s
                            ON s.id = ps.student_id
                           AND s.school_id = ps.school_id
                          WHERE ps.parent_id = p.id
                            AND ps.school_id = announcements.school_id
                            AND regexp_replace(lower(btrim(s.class_name)), '^(year|form)\s*', '') =
                                regexp_replace(lower(btrim(announcements.target_class)), '^(year|form)\s*', '')
                      )
                  )
              )

              OR (
                  p.role = 'teacher'
                  AND (
                      announcements.created_by = p.id
                      OR lower(coalesce(announcements.target_role, 'all')) IN ('all', 'teacher')
                  )
                  AND (
                      announcements.target_class IS NULL
                      OR btrim(announcements.target_class) = ''
                      OR lower(btrim(announcements.target_class)) IN ('all', 'all classes')
                      OR EXISTS (
                          SELECT 1
                          FROM public.teacher_subjects AS ts
                          JOIN public.student_subjects AS ss
                            ON ss.subject_id = ts.subject_id
                           AND ss.school_id = ts.school_id
                          JOIN public.students AS s
                            ON s.id = ss.student_id
                           AND s.school_id = ss.school_id
                          WHERE ts.teacher_id = p.id
                            AND ts.school_id = announcements.school_id
                            AND regexp_replace(lower(btrim(s.class_name)), '^(year|form)\s*', '') =
                                regexp_replace(lower(btrim(announcements.target_class)), '^(year|form)\s*', '')
                      )
                  )
              )
          )
    )
);

ALTER POLICY "Active teachers can create their own announcements"
ON public.announcements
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
    AND (
        announcements.target_class IS NULL
        OR btrim(announcements.target_class) = ''
        OR lower(btrim(announcements.target_class)) IN ('all', 'all classes')
        OR EXISTS (
            SELECT 1
            FROM public.teacher_subjects AS ts
            JOIN public.student_subjects AS ss
              ON ss.subject_id = ts.subject_id
             AND ss.school_id = ts.school_id
            JOIN public.students AS s
              ON s.id = ss.student_id
             AND s.school_id = ss.school_id
            WHERE ts.teacher_id = (SELECT auth.uid())
              AND ts.school_id = announcements.school_id
              AND regexp_replace(lower(btrim(s.class_name)), '^(year|form)\s*', '') =
                  regexp_replace(lower(btrim(announcements.target_class)), '^(year|form)\s*', '')
        )
    )
);
