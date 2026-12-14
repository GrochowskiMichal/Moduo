-- DP-0 (specs/data-plane.md AC1): a person reads only their own mail settings
-- items, and the read rule asks auth.uid() once per statement (an init plan),
-- not once per row (DB-PERF-1: policies wrap auth.uid() as (SELECT …)).

SELECT test.person(n) FROM unnest(ARRAY['A', 'B']) AS n;

INSERT INTO public.email_settings_items (id, user_id, kind, value) VALUES
  (test.id('a1'), test.id('A'), 'rule', '{}'),
  (test.id('a2'), test.id('A'), 'rule', '{}'),
  (test.id('b1'), test.id('B'), 'rule', '{}');

SELECT test.ok(test.value_as('A', 'SELECT count(*) FROM public.email_settings_items') = '2',
  'A reads their two items');
SELECT test.ok(test.value_as('B', 'SELECT count(*) FROM public.email_settings_items') = '1',
  'B reads only their own item');
SELECT test.ok(test.value_as('A', format('SELECT count(*) FROM public.email_settings_items WHERE user_id = %L', test.id('B'))) = '0',
  'A cannot read B''s items');

SELECT test.ok(
  (SELECT qual FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'email_settings_items'
      AND policyname = 'email_settings_items_select_own') ~* '\(\s*SELECT\s+(auth\.)?uid\(\)',
  'the read rule asks auth.uid() once per statement');
SELECT test.ok(has_table_privilege('authenticated', 'public.email_settings_items', 'SELECT'),
  'signed-in people may read the table (the rule decides which rows)');
SELECT test.ok(NOT has_table_privilege('anon', 'public.email_settings_items', 'SELECT'),
  'signed-out callers may not');
