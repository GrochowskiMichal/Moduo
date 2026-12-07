-- AO-S2 · Invite preview read (specs/auth-onboarding.md, REPLAN call 19).
--
-- Before accepting, and before signing in, the join page names the invite:
-- "Northwind Studio / Invited by Jamie Ross" (frames I1–I6). The recipient
-- can't read workspace_invites (SELECT is the workspace's), so this is one
-- server-only read, called by the `workspace-invite-preview` Edge Function.
-- Signed-out pages reach the database only through Edge Functions (no
-- definer function runs for anon: rls_matrix's RPC probe, db:reconcile
-- query 4), as waitlist-join and booking-public do.
--
-- workspace_invite_preview(token, caller, ip_hash) answers one jsonb object.
-- `state` is one of INVITE_PREVIEW_STATES (contracts/vocabularies.ts):
--   not_found      unknown, malformed or empty token, or the workspace is
--                  deleted. Nothing else, signed in or not.
--   rate_limited   this caller made too many unknown-token reads (below).
--   used           accepted.                      + workspace_name, inviter_name
--   expired        revoked, expired, or pending past expires_at. Moduo doesn't
--                  say which.                     + workspace_name, inviter_name
--   other_address  pending, and the signed-in caller's address isn't the
--                  invite's.                      + workspace_name, inviter_name,
--                                                   email_hint (t•••@becker.studio)
--   valid          pending, and the caller is signed out or signed in with the
--                  invite's address.              + workspace_name, inviter_name,
--                                                   role_name, role_key, email
-- In that order: a used invite reads as used whoever opens it (I6's "If that
-- was you, sign in"). `email` is the full invited address, for I1's filled-in
-- field: the token is the credential, sent only to that address, and anyone
-- holding it can read the address signed out. So the hint a signed-in other
-- address gets (the one the accept refusal carries) shapes I4; it isn't a
-- secret. An invitee who is already a member reads `valid`; accepting then
-- answers "You're already a member", which the join page maps (AO-7).
-- `inviter_name` is null when the inviter has no name (or no account any
-- more); it never falls back to their address. `role_key` is the system role
-- (admin, member, viewer) or null for a custom role, whose name is role_name.
--
-- Token and role are read as workspace_op_accept_invite reads them (TX-7):
-- trimmed, a space back to '+', the role by id or else its tier.
--
-- Guessing: tokens are 24 random bytes, so the token is the protection, as for
-- accepting. On top, each caller (the Edge Function's HMAC of the client IP)
-- gets 20 unknown-token reads in any hour; past that, every read from that
-- caller answers rate_limited until its oldest miss is an hour old, valid
-- tokens included. Only unknown tokens count (not a deleted workspace's
-- invite), so an office of real invitees behind one address is never slowed.
-- Callers the platform sends no address for share one key ("unknown"), as in
-- waitlist-join and booking-public. There's no project-wide cap: one would let
-- a few addresses switch the preview off for everyone (as booking_rate_check).
-- Each miss prunes misses older than 2 days; the ledger holds no token,
-- account or raw address.

BEGIN;

CREATE TABLE IF NOT EXISTS public.workspace_invite_preview_misses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ip_hash text NOT NULL CHECK (char_length(ip_hash) <= 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_invite_preview_misses_ip_created_idx
  ON public.workspace_invite_preview_misses (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS workspace_invite_preview_misses_created_idx
  ON public.workspace_invite_preview_misses (created_at);
ALTER TABLE public.workspace_invite_preview_misses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workspace_invite_preview_misses FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.workspace_invite_preview_misses TO service_role;
REVOKE ALL ON SEQUENCE public.workspace_invite_preview_misses_id_seq FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.workspace_invite_preview(
  p_token text,
  p_user_id uuid,
  p_ip_hash text
) RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token text := replace(btrim(coalesce(p_token, '')), ' ', '+');
  v_invite public.workspace_invites;
  v_workspace text;
  v_inviter text;
  v_role public.workspace_roles;
  v_invited text;
  v_caller_email text;
  v_names jsonb;
BEGIN
  IF p_ip_hash IS NULL OR char_length(p_ip_hash) NOT BETWEEN 16 AND 128 THEN
    RAISE EXCEPTION 'invalid_ip_hash' USING ERRCODE = '22023';
  END IF;

  -- One caller at a time, so a burst can't slip past the count.
  PERFORM pg_advisory_xact_lock(hashtextextended('workspace_invite_preview:' || p_ip_hash, 0));
  IF (SELECT count(*) FROM public.workspace_invite_preview_misses m
       WHERE m.ip_hash = p_ip_hash AND m.created_at > now() - interval '1 hour') >= 20 THEN
    RETURN jsonb_build_object('state', 'rate_limited');
  END IF;

  IF v_token <> '' AND char_length(v_token) <= 256 THEN
    SELECT i.* INTO v_invite FROM public.workspace_invites i WHERE i.token = v_token LIMIT 1;
    IF v_invite.id IS NOT NULL THEN
      SELECT w.name INTO v_workspace
        FROM public.workspaces w
       WHERE w.id = v_invite.workspace_id AND w.deleted_at IS NULL;
    END IF;
  END IF;

  IF v_invite.id IS NULL THEN
    INSERT INTO public.workspace_invite_preview_misses (ip_hash) VALUES (p_ip_hash);
    DELETE FROM public.workspace_invite_preview_misses m WHERE m.created_at < now() - interval '2 days';
    RETURN jsonb_build_object('state', 'not_found');
  END IF;
  IF v_workspace IS NULL THEN
    RETURN jsonb_build_object('state', 'not_found');
  END IF;

  SELECT nullif(btrim(p.display_name), '') INTO v_inviter
    FROM public.profiles p WHERE p.id = v_invite.created_by;
  v_names := jsonb_build_object(
    'workspace_name', coalesce(nullif(btrim(v_workspace), ''), 'a workspace'),
    'inviter_name', v_inviter
  );

  IF v_invite.status = 'accepted' THEN
    RETURN jsonb_build_object('state', 'used') || v_names;
  END IF;
  IF v_invite.status <> 'pending' OR v_invite.expires_at < now() THEN
    RETURN jsonb_build_object('state', 'expired') || v_names;
  END IF;

  v_invited := lower(btrim(v_invite.email));
  IF p_user_id IS NOT NULL THEN
    SELECT lower(btrim(u.email)) INTO v_caller_email FROM auth.users u WHERE u.id = p_user_id;
    IF v_caller_email IS DISTINCT FROM v_invited THEN
      RETURN jsonb_build_object(
        'state', 'other_address',
        'email_hint', left(split_part(v_invited, '@', 1), 1) || '•••@'
                      || substring(v_invited FROM position('@' IN v_invited) + 1)
      ) || v_names;
    END IF;
  END IF;

  SELECT r.* INTO v_role
    FROM public.workspace_roles r
   WHERE r.id = coalesce(
     (SELECT r2.id FROM public.workspace_roles r2
       WHERE r2.id = v_invite.role_id AND r2.workspace_id = v_invite.workspace_id),
     public.perm_system_role_id(v_invite.workspace_id,
       CASE lower(coalesce(v_invite.role, 'member'))
         WHEN 'admin' THEN 'admin' WHEN 'viewer' THEN 'viewer' ELSE 'member' END));

  RETURN jsonb_build_object(
    'state', 'valid',
    'role_name', v_role.name,
    'role_key', v_role.system_key,
    'email', v_invited
  ) || v_names;
END;
$$;

COMMENT ON FUNCTION public.workspace_invite_preview(text, uuid, text) IS
  'AO-S2: an invite''s workspace, inviter, role and state before accepting. Server only: the workspace-invite-preview Edge Function passes the verified caller (or null) and an HMAC of the client IP.';

REVOKE ALL ON FUNCTION public.workspace_invite_preview(text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_invite_preview(text, uuid, text) TO service_role;

COMMIT;
