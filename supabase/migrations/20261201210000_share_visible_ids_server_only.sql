-- share_visible_ids goes back to server-only. The 2026-10-22 security advisor
-- pass (20261022130000) revoked it from signed-in people: its only caller is
-- the connector, which runs as service_role. ANW-15's redefinition
-- (20261201140500) granted it to authenticated again by mistake. No policy and
-- no other function calls it, so nothing a signed-in person does needs it.

REVOKE ALL ON FUNCTION public.share_visible_ids(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_visible_ids(uuid, text) TO service_role;
