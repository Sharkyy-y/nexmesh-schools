-- Assignments: restrict records to the authenticated user's actual role and
-- student/class/subject relationships. The restrictive School isolation guard
-- remains in force and continues enforcing current_user_school_id().

DROP POLICY IF EXISTS "Authenticated users can view assignments" ON public.assignments;

CREATE POLICY "Users can view assignments for authorised classes"
ON public.assignments
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = assignments.school_id
          AND p.is_active = TRUE
          AND (
              p.role = 'admin'

              OR (
                  p.role = 'student'
                  AND EXISTS (
                      SELECT 1
                      FROM public.students AS st
                      WHERE st.user_id = p.id
                        AND st.school_id = assignments.school_id
                        AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
                            regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
                  )
              )

              OR (
                  p.role = 'parent'
                  AND EXISTS (
                      SELECT 1
                      FROM public.parent_students AS ps
                      JOIN public.students AS st
                        ON st.id = ps.student_id
                       AND st.school_id = ps.school_id
                      WHERE ps.parent_id = p.id
                        AND ps.school_id = assignments.school_id
                        AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
                            regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
                  )
              )

              OR (
                  p.role = 'teacher'
                  AND EXISTS (
                      SELECT 1
                      FROM public.teacher_subjects AS ts
                      JOIN public.student_subjects AS ss
                        ON ss.subject_id = ts.subject_id
                       AND ss.school_id = ts.school_id
                      JOIN public.students AS st
                        ON st.id = ss.student_id
                       AND st.school_id = ss.school_id
                      WHERE ts.teacher_id = p.id
                        AND ts.subject_id = assignments.subject_id
                        AND ts.school_id = assignments.school_id
                        AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
                            regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
                  )
              )
          )
    )
);

-- Teachers can create assignments only for a subject and class which are
-- actually represented in their current school-scoped allocations.

DROP POLICY IF EXISTS "Teachers can create assignments" ON public.assignments;
DROP POLICY IF EXISTS "Teachers can update their assignments" ON public.assignments;
DROP POLICY IF EXISTS "Teachers can delete their assignments" ON public.assignments;

CREATE POLICY "Active teachers can create assigned class assignments"
ON public.assignments
FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = assignments.school_id
    )
    AND EXISTS (
        SELECT 1
        FROM public.teacher_subjects AS ts
        JOIN public.student_subjects AS ss
          ON ss.subject_id = ts.subject_id
         AND ss.school_id = ts.school_id
        JOIN public.students AS st
          ON st.id = ss.student_id
         AND st.school_id = ss.school_id
        WHERE ts.teacher_id = (SELECT auth.uid())
          AND ts.subject_id = assignments.subject_id
          AND ts.school_id = assignments.school_id
          AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
              regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
    )
);

CREATE POLICY "Teachers can update assigned class assignments"
ON public.assignments
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = assignments.school_id
    )
    AND EXISTS (
        SELECT 1
        FROM public.teacher_subjects AS ts
        JOIN public.student_subjects AS ss
          ON ss.subject_id = ts.subject_id
         AND ss.school_id = ts.school_id
        JOIN public.students AS st
          ON st.id = ss.student_id
         AND st.school_id = ss.school_id
        WHERE ts.teacher_id = (SELECT auth.uid())
          AND ts.subject_id = assignments.subject_id
          AND ts.school_id = assignments.school_id
          AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
              regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = assignments.school_id
    )
    AND EXISTS (
        SELECT 1
        FROM public.teacher_subjects AS ts
        JOIN public.student_subjects AS ss
          ON ss.subject_id = ts.subject_id
         AND ss.school_id = ts.school_id
        JOIN public.students AS st
          ON st.id = ss.student_id
         AND st.school_id = ss.school_id
        WHERE ts.teacher_id = (SELECT auth.uid())
          AND ts.subject_id = assignments.subject_id
          AND ts.school_id = assignments.school_id
          AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
              regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
    )
);

CREATE POLICY "Teachers can delete assigned class assignments"
ON public.assignments
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.role = 'teacher'
          AND p.is_active = TRUE
          AND p.school_id = assignments.school_id
    )
    AND EXISTS (
        SELECT 1
        FROM public.teacher_subjects AS ts
        JOIN public.student_subjects AS ss
          ON ss.subject_id = ts.subject_id
         AND ss.school_id = ts.school_id
        JOIN public.students AS st
          ON st.id = ss.student_id
         AND st.school_id = ss.school_id
        WHERE ts.teacher_id = (SELECT auth.uid())
          AND ts.subject_id = assignments.subject_id
          AND ts.school_id = assignments.school_id
          AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
              regexp_replace(lower(btrim(assignments.class_name)), '^(year|form)\s*', '')
    )
);

-- Timetable: students and parents see only their own class/linked child classes;
-- teachers see only their own lessons; administrators see their whole school.

DROP POLICY IF EXISTS "Authenticated users can view timetable" ON public.timetable;

CREATE POLICY "Users can view timetable for authorised classes"
ON public.timetable
FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = timetable.school_id
          AND p.is_active = TRUE
          AND (
              p.role = 'admin'

              OR (
                  p.role = 'student'
                  AND EXISTS (
                      SELECT 1
                      FROM public.students AS st
                      WHERE st.user_id = p.id
                        AND st.school_id = timetable.school_id
                        AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
                            regexp_replace(lower(btrim(timetable.class_name)), '^(year|form)\s*', '')
                  )
              )

              OR (
                  p.role = 'parent'
                  AND EXISTS (
                      SELECT 1
                      FROM public.parent_students AS ps
                      JOIN public.students AS st
                        ON st.id = ps.student_id
                       AND st.school_id = ps.school_id
                      WHERE ps.parent_id = p.id
                        AND ps.school_id = timetable.school_id
                        AND regexp_replace(lower(btrim(st.class_name)), '^(year|form)\s*', '') =
                            regexp_replace(lower(btrim(timetable.class_name)), '^(year|form)\s*', '')
                  )
              )

              OR (
                  p.role = 'teacher'
                  AND timetable.teacher_id = p.id
              )
          )
    )
);
