-- MV4-4 (specs/mail-v4.md, Assumption 7): two new mail settings kinds that
-- follow the person like snippets do.
--   template        a composer template (14 a): name, subject, recipients and a
--                   body with {blanks}. Its files can't ride in the item (values
--                   are capped at 64 KB), so a template names them only.
--   grouped_sender  a sender or domain grouped into one Inbox row (7 a); MV4-2
--                   keeps it on the device until this kind is live.
-- Only the kind CHECK widens; the table, RLS, grants and the two definer ops
-- (email_op_settings_upsert / _delete) take any kind the CHECK allows, so
-- nothing else changes. The list matches EMAIL_SETTINGS_KINDS in
-- supabase/functions/_shared/contracts/vocabularies.ts (drift-gates.test.ts).
-- Re-runnable on the local stack.

ALTER TABLE public.email_settings_items DROP CONSTRAINT IF EXISTS email_settings_items_kind_check;
ALTER TABLE public.email_settings_items ADD CONSTRAINT email_settings_items_kind_check
  CHECK (kind IN ('rule','custom_tab','priority_person','blocked_sender','screener_decision','sender_override','snippet','alias','saved_search','template','grouped_sender'));
