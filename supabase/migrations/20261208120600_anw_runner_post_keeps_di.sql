-- A runner post carries its D.I.'s mark (ANW-16's intent, kept through the stamp trigger).
--
-- 20261201200000_anw_runner.sql writes the desktop runner's thread lines ("is on it", progress,
-- the final reply) through anw__runner_post with di_id set, "as a D.I.'s own message does". The
-- signed-in runner calls its ops without a bound key, so anw__stamp_di replaced that di_id with
-- perm_di_id(), which is NULL there, and the line lost its D.I. mark. This lets anw__stamp_di keep a di_id that anw__runner_post supplies, under a
-- definer-set transaction mark (anw.runner_post, as share.bypass and anw.ref_write are set), only
-- for a D.I. of the row's own workspace written as that D.I.'s person. Every other insert is
-- stamped as before.
--
-- Re-runnable (CREATE OR REPLACE). Reaches prod only through a release's `supabase` job, after a
-- founder approves the supabase-production environment (SF-2).

-- These bodies are 20261201040000's anw__stamp_di and 20261201200000's anw__runner_post with the
-- mark added: refuse unless those are what is live.
DO $guard$
BEGIN
  IF to_regprocedure('public.anw__stamp_di()') IS NULL
     OR to_regprocedure('public.anw__runner_post(public.anw_runs, text)') IS NULL
     OR position('d.workspace_id = NEW.workspace_id' IN (SELECT prosrc FROM pg_proc
          WHERE oid = 'public.anw__stamp_di()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'ANW (20261201040000, 20261201200000) is not applied; apply it first.';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.anw__stamp_di()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- The FK's own ON DELETE SET NULL (account or D.I. deleted) goes through.
    IF NEW.di_id IS NULL AND NOT EXISTS (
         SELECT 1 FROM public.delegated_identities d WHERE d.id = OLD.di_id) THEN
      RETURN NEW;
    END IF;
    NEW.di_id := OLD.di_id;
    RETURN NEW;
  END IF;
  -- anw__runner_post's own line: the D.I. it names, when that D.I. is of the
  -- row's workspace and the row is written as its person. (This trigger also
  -- runs on comments, which have no author_id: the field read is nested.)
  IF TG_TABLE_NAME = 'chat_messages' THEN
    IF NEW.di_id IS NOT NULL
       AND coalesce(current_setting('anw.runner_post', true), '') = '1'
       AND EXISTS (SELECT 1 FROM public.delegated_identities d
                    WHERE d.id = NEW.di_id AND d.workspace_id = NEW.workspace_id
                      AND d.principal_id = (to_jsonb(NEW) ->> 'author_id')::uuid) THEN
      RETURN NEW;
    END IF;
  END IF;
  SELECT * INTO v_di FROM public.anw__di_actor();
  -- Only a D.I. of the row's own workspace stamps it.
  IF v_di.o_di_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.delegated_identities d
        WHERE d.id = v_di.o_di_id AND d.workspace_id = NEW.workspace_id) THEN
    v_di.o_di_id := NULL;
  END IF;
  NEW.di_id := v_di.o_di_id;
  IF v_di.o_di_id IS NOT NULL THEN
    NEW.author_label := v_di.o_label;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.anw__stamp_di() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__stamp_di() TO service_role;

-- A message in the run's thread, authored by the D.I. (its person, labelled
-- "D.I. <Person>", carrying di_id as a D.I.'s own message does).
CREATE OR REPLACE FUNCTION public.anw__runner_post(p_run public.anw_runs, p_text text)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = 'public'
AS $$
DECLARE
  v_root public.chat_messages;
  v_di public.delegated_identities;
  v_bypass text;
  v_mark text;
  v_id uuid;
BEGIN
  SELECT * INTO v_root FROM public.chat_messages WHERE id = p_run.thread_root_id;
  IF v_root.id IS NULL OR nullif(btrim(coalesce(p_text, '')), '') IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_di FROM public.delegated_identities WHERE id = p_run.di_id;
  v_bypass := current_setting('share.bypass', true);
  v_mark := current_setting('anw.runner_post', true);
  PERFORM set_config('share.bypass', '1', true);
  PERFORM set_config('anw.runner_post', '1', true);
  INSERT INTO public.chat_messages
    (workspace_id, channel_id, parent_id, author_id, author_kind, author_label, di_id, body, format_version, created_at)
  VALUES
    (v_root.workspace_id, v_root.channel_id, v_root.id, v_di.principal_id, 'api_key',
     left(public.anw__di_name(v_di.principal_id, v_di.workspace_id), 80), v_di.id,
     left(p_text, 20000), 2, clock_timestamp())
  RETURNING id INTO v_id;
  PERFORM set_config('anw.runner_post', coalesce(v_mark, ''), true);
  UPDATE public.chat_messages
     SET reply_count = reply_count + 1, last_reply_at = clock_timestamp()
   WHERE id = v_root.id;
  PERFORM set_config('share.bypass', coalesce(v_bypass, ''), true);
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.anw__runner_post(public.anw_runs, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__runner_post(public.anw_runs, text) TO service_role;
