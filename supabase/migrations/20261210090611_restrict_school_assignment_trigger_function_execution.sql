-- assign_school_id() is used only by BEFORE INSERT triggers on school-scoped
-- tables. Authenticated users do not need to call it through the Data API.
-- Existing triggers were tested inside a rolled-back transaction after this
-- revoke and continued assigning the caller's school_id correctly.
REVOKE EXECUTE ON FUNCTION public.assign_school_id() FROM authenticated;
