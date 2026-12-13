-- CREW-1 (specs/anw-crew.md AC1-AC3): a person's crew of agents.
--
-- A person may now have up to five live D.I.s (agents) per workspace instead of
-- one. Each stores its identity: a name (2 to 24 characters, unique among the
-- workspace's live agents in any case), a colour from the avatar hues, a face,
-- an optional role (up to 40 characters), a model and an effort. Only its person
-- changes them, in Moduo (anw_op_di_set_identity). Existing D.I.s are named
-- "<first name>'s agent" (a number on collision) and keep everything else.
--
-- anw__di_json (anw_dis and every anw_op_di_* answer) reads the stored name
-- through anw__di_label. The ~30 other callers of the derived
-- anw__di_name(principal, workspace) move to stored names in CREW-2.
--
-- Builds on the live bodies of anw_op_di_create (20261130200000) and
-- anw__di_json (20261130210000). Re-runnable.

SET LOCAL lock_timeout = '5s';

-- ── Columns ─────────────────────────────────────────────────────────────────

ALTER TABLE public.delegated_identities
  ADD COLUMN IF NOT EXISTS name text
    CONSTRAINT delegated_identities_name_check CHECK (name IS NULL OR char_length(name) BETWEEN 2 AND 24),
  ADD COLUMN IF NOT EXISTS color text
    CONSTRAINT delegated_identities_color_check
      CHECK (color IS NULL OR color IN ('blue', 'green', 'amber', 'violet', 'teal', 'pink')),
  ADD COLUMN IF NOT EXISTS face text NOT NULL DEFAULT 'f1'
    CONSTRAINT delegated_identities_face_check
      CHECK (face IN ('f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12')),
  ADD COLUMN IF NOT EXISTS role text
    CONSTRAINT delegated_identities_role_check CHECK (role IS NULL OR char_length(role) <= 40),
  ADD COLUMN IF NOT EXISTS model text NOT NULL DEFAULT 'auto'
    CONSTRAINT delegated_identities_model_check CHECK (model IN ('auto', 'opus', 'sonnet', 'haiku')),
  ADD COLUMN IF NOT EXISTS effort text NOT NULL DEFAULT 'auto'
    CONSTRAINT delegated_identities_effort_check CHECK (effort IN ('auto', 'low', 'medium', 'high'));

COMMENT ON COLUMN public.delegated_identities.name IS
  'CREW-1: the agent''s name, 2-24 characters, unique among the workspace''s live agents (any case). NULL only on rows from before crews, until anw__crew_backfill names them.';
COMMENT ON COLUMN public.delegated_identities.color IS
  'CREW-1: an avatar hue (DI_COLORS); NULL takes its person''s.';
COMMENT ON COLUMN public.delegated_identities.face IS 'CREW-1: one of the face set (DI_FACES).';
COMMENT ON COLUMN public.delegated_identities.role IS 'CREW-1: an optional role, up to 40 characters.';
COMMENT ON COLUMN public.delegated_identities.model IS 'CREW-1: the model it runs on (DI_MODELS), auto by default.';
COMMENT ON COLUMN public.delegated_identities.effort IS 'CREW-1: its reasoning effort (DI_EFFORTS), auto by default.';

-- Up to five per person now (counted in anw_op_di_create); names unique per workspace.
DROP INDEX IF EXISTS public.delegated_identities_one_live;
CREATE UNIQUE INDEX IF NOT EXISTS delegated_identities_name_live
  ON public.delegated_identities (workspace_id, lower(name)) WHERE state <> 'revoked' AND name IS NOT NULL;

-- ── Internal: names ─────────────────────────────────────────────────────────

-- The stored name, else the old derived one (a row not yet backfilled).
CREATE OR REPLACE FUNCTION public.anw__di_label(p_di_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(d.name, public.anw__di_name(d.principal_id, d.workspace_id))
    FROM public.delegated_identities d WHERE d.id = p_di_id
$function$;

COMMENT ON FUNCTION public.anw__di_label(uuid) IS
  'CREW-1: a D.I.''s name: the stored one, else the derived "D.I. <first name>". Internal: the service role only.';

-- "<first name>'s agent", then "… 2", "… 3": the first not taken (any case)
-- among the workspace's live agents. The first name is the display name's first
-- word (never the email), cut to 12 characters so a number still fits 24.
CREATE OR REPLACE FUNCTION public.anw__di_default_name(p_person uuid, p_workspace_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_base text;
  v_name text;
  v_n integer := 1;
BEGIN
  SELECT left(nullif((regexp_split_to_array(btrim(coalesce(p.display_name, '')), '\s+'))[1], ''), 12)
    INTO v_base FROM public.profiles p WHERE p.id = p_person;
  v_base := coalesce(v_base, 'Member') || '''s agent';
  v_name := v_base;
  WHILE EXISTS (SELECT 1 FROM public.delegated_identities d
                 WHERE d.workspace_id = p_workspace_id AND d.state <> 'revoked'
                   AND lower(d.name) = lower(v_name)) LOOP
    v_n := v_n + 1;
    v_name := v_base || ' ' || v_n;
  END LOOP;
  RETURN v_name;
END;
$function$;

COMMENT ON FUNCTION public.anw__di_default_name(uuid, uuid) IS
  'CREW-1: the next free "<first name>''s agent [n]" in a workspace. Internal: the service role only.';

-- A D.I. with an identity patch applied, refused in words unless valid: only the
-- keys present change; a blank role is none; colour may be NULL (its person's).
CREATE OR REPLACE FUNCTION public.anw__di_identity(p_di public.delegated_identities, p_identity jsonb)
 RETURNS public.delegated_identities
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v public.delegated_identities := p_di;
BEGIN
  IF p_identity IS NOT NULL AND jsonb_typeof(p_identity) <> 'object' THEN
    RAISE EXCEPTION 'An identity is a name, colour, face, role, model and effort.' USING ERRCODE = '22023';
  END IF;
  -- A misspelt key would otherwise change nothing and still answer success.
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(coalesce(p_identity, '{}'::jsonb)) k
              WHERE k NOT IN ('name', 'role', 'color', 'face', 'model', 'effort')) THEN
    RAISE EXCEPTION 'An identity takes only name, role, color, face, model and effort.' USING ERRCODE = '22023';
  END IF;
  IF p_identity ? 'name' AND jsonb_typeof(p_identity -> 'name') <> 'string' THEN
    RAISE EXCEPTION 'A name is text.' USING ERRCODE = '22023';
  END IF;
  IF p_identity ? 'role' AND jsonb_typeof(p_identity -> 'role') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'A role is text.' USING ERRCODE = '22023';
  END IF;
  -- Names and roles show in trails and @mentions: one line, runs of spaces folded,
  -- no control or invisible formatting characters (bidi overrides, zero-width).
  IF p_identity ? 'name' THEN
    v.name := btrim(regexp_replace(p_identity ->> 'name', '[[:space:]]+', ' ', 'g'));
  END IF;
  IF p_identity ? 'role' THEN
    v.role := nullif(btrim(regexp_replace(p_identity ->> 'role', '[[:space:]]+', ' ', 'g')), '');
  END IF;
  IF v.name ~ '[[:cntrl:]\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]' OR v.role ~ '[[:cntrl:]\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]' THEN
    RAISE EXCEPTION 'A name or role can''t hold control or invisible characters.' USING ERRCODE = '22023';
  END IF;
  IF p_identity ? 'color' THEN v.color := p_identity ->> 'color'; END IF;
  IF p_identity ? 'face' THEN v.face := p_identity ->> 'face'; END IF;
  IF p_identity ? 'model' THEN v.model := p_identity ->> 'model'; END IF;
  IF p_identity ? 'effort' THEN v.effort := p_identity ->> 'effort'; END IF;

  IF coalesce(char_length(v.name) NOT BETWEEN 2 AND 24, true) THEN
    RAISE EXCEPTION 'A name is 2 to 24 characters.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.delegated_identities d
              WHERE d.workspace_id = v.workspace_id AND d.state <> 'revoked'
                AND lower(d.name) = lower(v.name) AND d.id IS DISTINCT FROM v.id) THEN
    RAISE EXCEPTION 'Name taken in this workspace.' USING ERRCODE = '23505';
  END IF;
  IF char_length(v.role) > 40 THEN
    RAISE EXCEPTION 'A role is up to 40 characters.' USING ERRCODE = '22023';
  END IF;
  IF v.color IS NOT NULL AND v.color NOT IN ('blue', 'green', 'amber', 'violet', 'teal', 'pink') THEN
    RAISE EXCEPTION 'That colour isn''t one of the avatar colours.' USING ERRCODE = '22023';
  END IF;
  IF NOT coalesce(v.face IN ('f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11', 'f12'), false) THEN
    RAISE EXCEPTION 'That face isn''t one of the faces.' USING ERRCODE = '22023';
  END IF;
  IF NOT coalesce(v.model IN ('auto', 'opus', 'sonnet', 'haiku'), false) THEN
    RAISE EXCEPTION 'The model is auto, opus, sonnet or haiku.' USING ERRCODE = '22023';
  END IF;
  IF NOT coalesce(v.effort IN ('auto', 'low', 'medium', 'high'), false) THEN
    RAISE EXCEPTION 'The effort is auto, low, medium or high.' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$function$;

COMMENT ON FUNCTION public.anw__di_identity(public.delegated_identities, jsonb) IS
  'CREW-1: a D.I. row with an identity patch applied and checked (anw_op_di_create, anw_op_di_set_identity). Internal: the service role only.';

-- One D.I. as the app and the connector read it, with its identity.
CREATE OR REPLACE FUNCTION public.anw__di_json(p_di public.delegated_identities)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', p_di.id,
    'workspace_id', p_di.workspace_id,
    'principal_id', p_di.principal_id,
    -- The row's own name, else the old derived one (a row the backfill hasn't reached).
    'name', coalesce(p_di.name, public.anw__di_name(p_di.principal_id, p_di.workspace_id)),
    'color', p_di.color,
    'face', p_di.face,
    'role', p_di.role,
    'model', p_di.model,
    'effort', p_di.effort,
    'mandate', p_di.mandate,
    'state', p_di.state,
    'requests_from_others', p_di.requests_from_others,
    'hands_off', p_di.hands_off,
    'created_at', p_di.created_at,
    'updated_at', p_di.updated_at,
    'revoked_at', p_di.revoked_at)
$function$;

-- Names every live D.I. that has none, oldest first. Re-runnable.
CREATE OR REPLACE FUNCTION public.anw__crew_backfill()
 RETURNS void
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT d.id, d.principal_id, d.workspace_id FROM public.delegated_identities d
            WHERE d.name IS NULL AND d.state <> 'revoked'
            ORDER BY d.created_at, d.id LOOP
    UPDATE public.delegated_identities
       SET name = public.anw__di_default_name(r.principal_id, r.workspace_id)
     WHERE id = r.id;
  END LOOP;
END;
$function$;

COMMENT ON FUNCTION public.anw__crew_backfill() IS
  'CREW-1: gives every live unnamed D.I. its default name, oldest first. Re-runnable. Internal: the service role only.';

-- ── Ops ─────────────────────────────────────────────────────────────────────

-- Create one of my agents in a workspace, up to five live. p_mandate may name
-- some modules (the rest take the defaults); p_identity may set its name,
-- colour, face, role, model and effort (unnamed: "<first name>'s agent").
DROP FUNCTION IF EXISTS public.anw_op_di_create(uuid, jsonb);
CREATE OR REPLACE FUNCTION public.anw_op_di_create(
  p_workspace_id uuid, p_mandate jsonb DEFAULT NULL, p_identity jsonb DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  crew_max CONSTANT integer := 5;
  v_me uuid := public.perm_actor_id();
  v_di public.delegated_identities;
  v_named boolean := coalesce(jsonb_strip_nulls(p_identity) ? 'name', false);
  v_try integer;
BEGIN
  PERFORM public.anw__guard(p_workspace_id);
  IF v_me IS NULL OR NOT public.chat_is_workspace_member(p_workspace_id, v_me) THEN
    RAISE EXCEPTION 'Not available in this workspace.' USING ERRCODE = '42501';
  END IF;
  -- Only the person, in the app: a key (a connection, a D.I.-bound session)
  -- must never lift its own D.I.'s mandate cap or state.
  IF public.module_api_key_id() IS NOT NULL THEN
    RAISE EXCEPTION 'Only the person a D.I. acts for can change it, in Moduo.' USING ERRCODE = '42501';
  END IF;
  -- One at a time per person: a second concurrent create waits, then counts the first.
  PERFORM pg_advisory_xact_lock(hashtextextended('anw_di:' || p_workspace_id::text || ':' || v_me::text, 0));
  -- The identity is checked first, so a bad value reads as itself even at the cap.
  v_di.workspace_id := p_workspace_id;
  v_di.name := public.anw__di_default_name(v_me, p_workspace_id);
  v_di.face := 'f1';
  v_di.model := 'auto';
  v_di.effort := 'auto';
  v_di := public.anw__di_identity(v_di, jsonb_strip_nulls(p_identity));
  IF (SELECT count(*) FROM public.delegated_identities
       WHERE workspace_id = p_workspace_id AND principal_id = v_me AND state <> 'revoked') >= crew_max THEN
    RAISE EXCEPTION 'You have % agents. Remove one to add another.', crew_max USING ERRCODE = '54000';
  END IF;
  -- The lock is per person, so two people with the same first name can race for
  -- the same default name: an unnamed create takes the next free one and retries.
  FOR v_try IN 1..3 LOOP
    BEGIN
      INSERT INTO public.delegated_identities
        (workspace_id, principal_id, sponsor_id, mandate, name, color, face, role, model, effort)
      VALUES (p_workspace_id, v_me, v_me,
              public.anw__mandate_merge(
                '{"notes": "watch", "tasks": "pencil", "calendar": "pencil", "contacts": "watch", "chat": "watch"}'::jsonb,
                p_mandate),
              v_di.name, v_di.color, v_di.face, v_di.role, v_di.model, v_di.effort)
      RETURNING * INTO v_di;
      RETURN public.anw__di_json(v_di);
    EXCEPTION WHEN unique_violation THEN
      IF v_named OR v_try = 3 THEN
        RAISE EXCEPTION 'Name taken in this workspace.' USING ERRCODE = '23505';
      END IF;
      v_di.name := public.anw__di_default_name(v_me, p_workspace_id);
    END;
  END LOOP;
  RETURN NULL;
END;
$function$;

COMMENT ON FUNCTION public.anw_op_di_create(uuid, jsonb, jsonb) IS
  'CREW-1: create one of the caller''s agents (up to five live per workspace), with an optional mandate and identity. The person only, in Moduo.';

-- Change my agent's identity: only the keys given change.
CREATE OR REPLACE FUNCTION public.anw_op_di_set_identity(p_di_id uuid, p_identity jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_di public.delegated_identities := public.anw__di_for_principal(p_di_id);
BEGIN
  -- anw__di_for_principal already guards; said again here so every anw_* op reads as guarded (anw_gate).
  PERFORM public.anw__guard(v_di.workspace_id);
  v_di := public.anw__di_identity(v_di, p_identity);
  UPDATE public.delegated_identities
     SET name = v_di.name, color = v_di.color, face = v_di.face, role = v_di.role,
         model = v_di.model, effort = v_di.effort, updated_at = now()
   WHERE id = v_di.id
  RETURNING * INTO v_di;
  RETURN public.anw__di_json(v_di);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Name taken in this workspace.' USING ERRCODE = '23505';
END;
$function$;

COMMENT ON FUNCTION public.anw_op_di_set_identity(uuid, jsonb) IS
  'CREW-1: change the caller''s agent''s name, colour, face, role, model or effort (a patch). The person only, in Moduo.';

COMMENT ON TABLE public.delegated_identities IS
  'ANW Delegated Identities: a person''s crew of agents (CREW-1), up to five live per (workspace, person), each with a stored name unique among the workspace''s live agents, a colour, face, role, model and effort. Members read through RLS while ANW is on; writes only through anw_op_di_*.';

-- ── Grants ──────────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.anw_op_di_create(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_create(uuid, jsonb, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.anw_op_di_set_identity(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anw_op_di_set_identity(uuid, jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.anw__di_label(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_label(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.anw__di_default_name(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_default_name(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.anw__di_identity(public.delegated_identities, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_identity(public.delegated_identities, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.anw__di_json(public.delegated_identities) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__di_json(public.delegated_identities) TO service_role;
REVOKE ALL ON FUNCTION public.anw__crew_backfill() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anw__crew_backfill() TO service_role;

-- ── Backfill: name the D.I.s from before crews (not an edit) ───────────────

ALTER TABLE public.delegated_identities DISABLE TRIGGER USER;
SELECT public.anw__crew_backfill();
ALTER TABLE public.delegated_identities ENABLE TRIGGER USER;
