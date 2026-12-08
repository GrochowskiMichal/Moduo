// NV-1 contract tests: the parity seed (specs/native-visual-parity.md).
// Runs against the LOCAL Supabase stack only (`bun run local:up`); skipped
// where there is none (CI). It seeds the parity person's own workspace and a
// neighbour person of its own, and never touches anyone else's rows.

import { describe, expect, it } from "bun:test";

import {
  localStackOrNull,
  PARITY_FIXTURE,
  PARITY_PEOPLE,
  parityFingerprint,
  psql,
  seedParity,
} from "./seed";

const stack = localStackOrNull();

/** A person and workspace of the test's own, to prove the seed leaves others alone. */
const NEIGHBOUR = { email: "parity-neighbour@moduo.local", workspace: "Parity neighbour" };

async function ensureNeighbour(db: string, api: string, service: string): Promise<string> {
  const admin = {
    apikey: service,
    Authorization: `Bearer ${service}`,
    "Content-Type": "application/json",
  };
  const list = await fetch(`${api}/auth/v1/admin/users?per_page=1000`, { headers: admin });
  const users = ((await list.json()) as { users: Array<{ id: string; email: string }> }).users;
  let user = users.find((u) => u.email === NEIGHBOUR.email);
  if (!user) {
    const made = await fetch(`${api}/auth/v1/admin/users`, {
      method: "POST",
      headers: admin,
      body: JSON.stringify({ email: NEIGHBOUR.email, email_confirm: true }),
    });
    user = (await made.json()) as { id: string; email: string };
  }
  return psql(
    db,
    `
with ws as (
  insert into public.workspaces (owner_id, name)
  select '${user.id}', '${NEIGHBOUR.workspace}'
  where not exists (select 1 from public.workspaces where owner_id = '${user.id}' and name = '${NEIGHBOUR.workspace}')
  returning id
)
select id from ws
union all
select id from public.workspaces where owner_id = '${user.id}' and name = '${NEIGHBOUR.workspace}';
`,
  )
    .split("\n")
    .filter(Boolean)[0] as string;
}

/** The neighbour's rows, each with its row version: any write to one changes it. */
function neighbourRows(db: string, workspaceId: string): string {
  return psql(
    db,
    `
select 'workspaces', id::text, xmin::text from public.workspaces where id = '${workspaceId}'
union all select 'buckets', id::text, xmin::text from public.buckets where workspace_id = '${workspaceId}'
union all select 'tasks', id::text, xmin::text from public.tasks where workspace_id = '${workspaceId}'
union all select 'members', id::text, xmin::text from public.workspace_members where workspace_id = '${workspaceId}'
order by 1, 2;
`,
  );
}

describe.skipIf(!stack)("parity seed (local stack)", () => {
  it("the seed is idempotent", async () => {
    const first = await seedParity();
    const full = parityFingerprint(first.workspaceId);
    const content = parityFingerprint(first.workspaceId, { content: true });

    // Seeding again leaves a seeded workspace alone: not one row rewritten.
    const again = await seedParity();
    expect(again.seeded).toBe(false);
    expect(again.workspaceId).toBe(first.workspaceId);
    expect(parityFingerprint(again.workspaceId)).toBe(full);

    // --force seeds from scratch and gives the same rows.
    const forced = await seedParity({ force: true });
    expect(forced.seeded).toBe(true);
    expect(forced.workspaceId).toBe(first.workspaceId);
    expect(parityFingerprint(forced.workspaceId, { content: true })).toBe(content);
    const tasks = Number(
      psql(
        stack!.DB_URL,
        `select count(*) from public.tasks where workspace_id = '${forced.workspaceId}' and deleted_at is null;`,
      ),
    );
    expect(tasks).toBe(PARITY_FIXTURE.tasks.filter((t) => !t.deleted).length);
  }, 120_000);

  // The fixture's dates sit around its frozen "now" (Oct 2026), long before the wall clock, so
  // the server's 15-minute roll-over (tasks__roll_over, pg_cron) would move every open repeat
  // to today's occurrence mid-run: one app captures the seeded day, the other the rolled one.
  it("the server's roll-over leaves the seeded repeats alone", async () => {
    const { workspaceId } = await seedParity({ force: true });
    const before = parityFingerprint(workspaceId, { content: true });
    const rolled = psql(
      stack!.DB_URL,
      `begin;
       select count(*) from public.tasks__roll_over('${workspaceId}', now(), 1000, interval '30 seconds');
       rollback;`,
    );
    expect(Number(rolled)).toBe(0);
    // Months on, too: the wall clock keeps moving past every seeded occurrence.
    const later = psql(
      stack!.DB_URL,
      `begin;
       select count(*) from public.tasks__roll_over('${workspaceId}', now() + interval '400 days', 1000, interval '30 seconds');
       rollback;`,
    );
    expect(Number(later)).toBe(0);
    expect(parityFingerprint(workspaceId, { content: true })).toBe(before);
  }, 120_000);

  it("it touches only its own person", async () => {
    const s = stack!;
    const service = s.SERVICE_ROLE_KEY ?? s.SECRET_KEY ?? "";
    const neighbourWs = await ensureNeighbour(s.DB_URL, s.API_URL, service);
    const before = neighbourRows(s.DB_URL, neighbourWs);

    const res = await seedParity({ force: true });

    // The neighbour's rows are all there, unwritten.
    expect(neighbourRows(s.DB_URL, neighbourWs)).toBe(before);

    // Every row the seed's transaction wrote belongs to the parity people or their workspace.
    const own = [res.workspaceId, ...Object.values(res.userIds)];
    expect(Object.keys(res.userIds).sort()).toEqual(PARITY_PEOPLE.map((p) => p.key).sort());
    const tables = psql(
      s.DB_URL,
      "select quote_ident(table_schema) || '.' || quote_ident(table_name) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' union all select 'auth.users';",
    )
      .split("\n")
      .filter(Boolean);
    const ownList = own.map((id) => `'${id}'`).join(",");
    const strays = psql(
      s.DB_URL,
      tables
        .map(
          (t) =>
            `select '${t}' as t, count(*) as n from ${t} x where x.xmin::text = '${res.txid}' and not exists (select 1 from unnest(array[${ownList}]) o where to_jsonb(x)::text like '%' || o || '%')`,
        )
        .join("\nunion all\n") + ";",
    )
      .split("\n")
      .filter((line) => line && !line.endsWith("|0"));
    expect(strays).toEqual([]);
    // And it did write: the check above saw the seed's own rows.
    const wrote = Number(
      psql(
        s.DB_URL,
        `select count(*) from public.tasks where workspace_id = '${res.workspaceId}' and xmin::text = '${res.txid}';`,
      ),
    );
    expect(wrote).toBeGreaterThan(0);
  }, 120_000);
});
