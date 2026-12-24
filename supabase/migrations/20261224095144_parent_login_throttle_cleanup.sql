CREATE INDEX IF NOT EXISTS parent_login_attempt_limits_updated_at_idx
  ON public.parent_login_attempt_limits (updated_at);

CREATE OR REPLACE FUNCTION public.parent_login_rate_limit_start(p_identifier_hash text, p_max_attempts integer DEFAULT 10)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE v_allowed boolean;
BEGIN
  DELETE FROM public.parent_login_attempt_limits
    WHERE updated_at < now() - interval '24 hours';
  IF p_identifier_hash IS NULL OR length(p_identifier_hash) <> 64 OR p_identifier_hash !~ '^[0-9a-f]+$' OR p_max_attempts < 5 OR p_max_attempts > 100 THEN
    RETURN false;
  END IF;
  INSERT INTO public.parent_login_attempt_limits(identifier_hash, failure_count, window_started_at, locked_until, updated_at)
  VALUES (p_identifier_hash, 1, now(), NULL, now())
  ON CONFLICT (identifier_hash) DO UPDATE SET
    failure_count = CASE
      WHEN public.parent_login_attempt_limits.locked_until IS NOT NULL AND public.parent_login_attempt_limits.locked_until > now() THEN public.parent_login_attempt_limits.failure_count
      WHEN public.parent_login_attempt_limits.window_started_at < now() - interval '10 minutes' THEN 1
      ELSE public.parent_login_attempt_limits.failure_count + 1
    END,
    window_started_at = CASE
      WHEN public.parent_login_attempt_limits.locked_until IS NOT NULL AND public.parent_login_attempt_limits.locked_until > now() THEN public.parent_login_attempt_limits.window_started_at
      WHEN public.parent_login_attempt_limits.window_started_at < now() - interval '10 minutes' THEN now()
      ELSE public.parent_login_attempt_limits.window_started_at
    END,
    locked_until = CASE
      WHEN public.parent_login_attempt_limits.locked_until IS NOT NULL AND public.parent_login_attempt_limits.locked_until > now() THEN public.parent_login_attempt_limits.locked_until
      WHEN public.parent_login_attempt_limits.window_started_at < now() - interval '10 minutes' THEN NULL
      WHEN public.parent_login_attempt_limits.failure_count + 1 >= p_max_attempts THEN now() + interval '15 minutes'
      ELSE NULL
    END,
    updated_at = now();
  SELECT (failure_count < p_max_attempts AND (locked_until IS NULL OR locked_until <= now()))
    INTO v_allowed FROM public.parent_login_attempt_limits WHERE identifier_hash = p_identifier_hash;
  RETURN coalesce(v_allowed, false);
END;
$$;
DROP FUNCTION IF EXISTS public.parent_login_rate_limit_check(text);
DROP FUNCTION IF EXISTS public.parent_login_rate_limit_fail(text);
DROP FUNCTION IF EXISTS public.parent_login_rate_limit_start(text);
