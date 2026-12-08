-- A run that names a wake keeps that wake's narrowing even after the wake is
-- finished (security review of 20261201140000): the named wake is added to the
-- D.I.'s claimed, unfinished wakes whether or not it is done, so the header can
-- never drop a request's askers.

CREATE OR REPLACE FUNCTION public.anw__run_wakes()
  RETURNS uuid[]
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_raw text;
  v_di uuid;
  v_wake uuid;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    RETURN '{}'::uuid[];
  END IF;
  v_di := public.perm_di_id();
  IF v_di IS NULL THEN
    RETURN '{}'::uuid[];
  END IF;
  v_raw := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'x-moduo-wake-id';
  IF v_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    -- The named wake, finished or not: it adds to the claimed wakes, never
    -- replaces them, so a header can't drop any wake's askers (fail closed).
    SELECT w.id INTO v_wake FROM public.anw_wakes w
     WHERE w.id = v_raw::uuid AND w.di_id = v_di;
  END IF;
  RETURN coalesce((SELECT array_agg(DISTINCT w.id) FROM public.anw_wakes w
                    WHERE w.di_id = v_di
                      AND ((w.claimed_at IS NOT NULL AND w.done_at IS NULL) OR w.id = v_wake)), '{}'::uuid[]);
END;
$$;
REVOKE ALL ON FUNCTION public.anw__run_wakes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__run_wakes() TO service_role;
