CREATE TABLE IF NOT EXISTS public.parent_login_attempt_limits (
  identifier_hash text PRIMARY KEY,
  failure_count integer NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.parent_login_attempt_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.parent_login_attempt_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.parent_login_attempt_limits TO service_role;
CREATE OR REPLACE FUNCTION public.parent_login_rate_limit_check(p_identifier_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_row public.parent_login_attempt_limits%ROWTYPE;
BEGIN
 IF p_identifier_hash IS NULL OR length(p_identifier_hash) <> 64 OR p_identifier_hash !~ '^[0-9a-f]+$' THEN RETURN false; END IF;
 SELECT * INTO v_row FROM public.parent_login_attempt_limits WHERE identifier_hash = p_identifier_hash;
 IF NOT FOUND THEN RETURN true; END IF;
 IF v_row.locked_until IS NOT NULL AND v_row.locked_until > now() THEN RETURN false; END IF;
 IF v_row.window_started_at < now() - interval '10 minutes' THEN DELETE FROM public.parent_login_attempt_limits WHERE identifier_hash = p_identifier_hash; RETURN true; END IF;
 RETURN v_row.failure_count < 10;
END; $$;
CREATE OR REPLACE FUNCTION public.parent_login_rate_limit_fail(p_identifier_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF p_identifier_hash IS NULL OR length(p_identifier_hash) <> 64 OR p_identifier_hash !~ '^[0-9a-f]+$' THEN RETURN; END IF;
 INSERT INTO public.parent_login_attempt_limits(identifier_hash,failure_count,window_started_at,updated_at) VALUES(p_identifier_hash,1,now(),now())
 ON CONFLICT(identifier_hash) DO UPDATE SET
 failure_count=CASE WHEN public.parent_login_attempt_limits.window_started_at < now()-interval '10 minutes' THEN 1 ELSE public.parent_login_attempt_limits.failure_count+1 END,
 window_started_at=CASE WHEN public.parent_login_attempt_limits.window_started_at < now()-interval '10 minutes' THEN now() ELSE public.parent_login_attempt_limits.window_started_at END,
 locked_until=CASE WHEN (CASE WHEN public.parent_login_attempt_limits.window_started_at < now()-interval '10 minutes' THEN 1 ELSE public.parent_login_attempt_limits.failure_count+1 END)>=10 THEN now()+interval '15 minutes' ELSE NULL END,
 updated_at=now();
END; $$;
CREATE OR REPLACE FUNCTION public.parent_login_rate_limit_clear(p_identifier_hash text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$ DELETE FROM public.parent_login_attempt_limits WHERE identifier_hash=p_identifier_hash AND length(p_identifier_hash)=64 AND p_identifier_hash ~ '^[0-9a-f]+$'; $$;
REVOKE ALL ON FUNCTION public.parent_login_rate_limit_check(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.parent_login_rate_limit_fail(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.parent_login_rate_limit_clear(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.parent_login_rate_limit_check(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.parent_login_rate_limit_fail(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.parent_login_rate_limit_clear(text) TO service_role;