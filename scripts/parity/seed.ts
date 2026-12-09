#!/usr/bin/env bun
// `bun run parity:seed` — the parity workspace (specs/native-visual-parity.md, NV-1) on
// the LOCAL stack only (`bun run local:up`). Both apps capture their scenes from it: the web
// app (NV-2) and the native app (NV-3) sign in as parity@moduo.local and open
// the "Parity" workspace, the clock frozen at PARITY_NOW in PARITY_TZ.
//
// Data: 3 areas, 6 projects with colours (one empty) and an archived one, 2
// saved views, 5 tags, 80 tasks covering every row cell (tags, assignees,
// dates, priority, energy, subtasks, attachments, comments, blocked, waiting,
// repeat, agent session, done, Won't do, Backlog, deleted), one task with a
// rich description and a comment thread, two teammates, a Focus queue and
// tracked time. Every date is fixed relative to PARITY_NOW, never today, and
// every id is derived from a name, so a reseed gives the same rows.
//
// Idempotent: a workspace that still holds exactly what the last seed wrote
// (same fixture, not one row rewritten since) is left alone; anything else is
// wiped and seeded again. `--force` reseeds. It touches only its own people
// (PARITY_PEOPLE) and their workspace; it never resets the stack. Rows go in
// through psql as the database owner with no signed-in person, which the
// write checks treat as system work; every trigger still runs.
//
//   bun run parity:seed            seed (or keep) the workspace
//   bun run parity:seed --force    seed it again from scratch

import {
  PARITY_PASSWORD,
  PARITY_PEOPLE,
  PARITY_USER,
  PARITY_WORKSPACE_ID,
  type PersonKey,
} from "./fixture";
import { fixtureSql, lit } from "./sql";

export * from "./fixture";

/**
 * What the seed writes, as a hash of the very SQL it runs: any change that writes other rows
 * reseeds, whichever file (or constant) it was made in, and a comment-only edit does not.
 */
const sqlHash = (sql: string) => new Bun.CryptoHasher("md5").update(sql).digest("hex");

// ── the stack ───────────────────────────────────────────────────────────────

export type Stack = {
  API_URL: string;
  DB_URL: string;
  SERVICE_ROLE_KEY?: string;
  SECRET_KEY?: string;
};

function supabaseStatus(env?: Record<string, string>): Stack | null {
  try {
    const r = Bun.spawnSync(["supabase", "status", "-o", "json"], {
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, ...env },
    });
    if (!r.success) return null;
    return JSON.parse(r.stdout.toString()) as Stack;
  } catch {
    return null;
  }
}

const isLocal = (s: Stack) =>
  !!s.API_URL?.includes("127.0.0.1") && !!s.DB_URL?.includes("127.0.0.1");

let cachedStack: Stack | null | undefined;

/** The local stack, or null when there is none (or no psql): tests skip then. */
export function localStackOrNull(): Stack | null {
  if (cachedStack !== undefined) return cachedStack;
  const s = supabaseStatus() ?? supabaseStatus({ DOCKER_CONTEXT: "orbstack" });
  const psqlThere = Bun.which("psql") !== null;
  cachedStack = s && isLocal(s) && psqlThere ? s : null;
  return cachedStack;
}

let checkedStack: Stack | null = null;

/** The local stack; refuses anything else (AGENTS rules 11 and 13: never the cloud). */
export function stack(): Stack {
  if (checkedStack) return checkedStack;
  const s = supabaseStatus() ?? supabaseStatus({ DOCKER_CONTEXT: "orbstack" });
  if (!s) throw new Error("No local Supabase stack (bun run local:up).");
  if (!isLocal(s))
    throw new Error("The parity seed is for the local stack only (bun run local:up).");
  checkedStack = s;
  return s;
}

export function psql(dbUrl: string, sql: string): string {
  if (!/@(127\.0\.0\.1|localhost)[:/]/.test(dbUrl)) throw new Error("psql: local stack only.");
  let run: Bun.SyncSubprocess<"pipe", "pipe">;
  try {
    run = Bun.spawnSync(["psql", dbUrl, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
      stdin: Buffer.from(sql),
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    throw new Error(`psql couldn't run (${(error as Error).message}). brew install libpq.`);
  }
  if (run.exitCode !== 0) throw new Error(`psql failed:\n${run.stderr}`);
  return run.stdout.toString().trim();
}

/** The parity people, made once through the Auth admin API (never INSERT INTO auth.users). */
async function ensurePeople(s: Stack): Promise<Record<PersonKey, string>> {
  const service = s.SERVICE_ROLE_KEY ?? s.SECRET_KEY ?? "";
  const admin = {
    apikey: service,
    Authorization: `Bearer ${service}`,
    "Content-Type": "application/json",
  };
  const list = await fetch(`${s.API_URL}/auth/v1/admin/users?per_page=1000`, { headers: admin });
  if (!list.ok) throw new Error(`listing users failed: ${list.status}`);
  const users = ((await list.json()) as { users: Array<{ id: string; email: string }> }).users;
  const ids = {} as Record<PersonKey, string>;
  for (const person of PARITY_PEOPLE) {
    let user = users.find((u) => u.email === person.email);
    if (!user) {
      const made = await fetch(`${s.API_URL}/auth/v1/admin/users`, {
        method: "POST",
        headers: admin,
        body: JSON.stringify({
          email: person.email,
          email_confirm: true,
          user_metadata: { full_name: person.name, display_name: person.name },
        }),
      });
      if (!made.ok)
        throw new Error(`creating ${person.email} failed: ${made.status} ${await made.text()}`);
      user = (await made.json()) as { id: string; email: string };
    }
    ids[person.key] = user.id;
  }
  return ids;
}

// ── fingerprint ─────────────────────────────────────────────────────────────

/** The tables the seed writes for the workspace (each has workspace_id). */
const WORKSPACE_TABLES = [
  "workspaces",
  "workspace_members",
  "areas",
  "buckets",
  "tags",
  "tag_links",
  "task_views",
  "tasks",
  "task_relations",
  "task_waiting",
  "agent_sessions",
  "attachments",
  "comments",
  "comment_reactions",
  "task_time_entries",
  "task_queue",
  // Not seeded: a note here was made by an app (Notes' welcome note), so the next seed wipes it.
  "notes",
];
/** Columns a reseed fills afresh (trigger-made ids, stamps): left out of the content fingerprint. */
const FRESH = ["id", "created_at", "updated_at", "joined_at", "deleted_at", "status_id", "role_id"];

/**
 * A fingerprint of the parity workspace's rows. Full (default): every column
 * and each row's version, so any write since changes it. Content: the rows'
 * values without what a reseed makes afresh, so two seeds compare equal.
 */
export function parityFingerprint(workspaceId: string, opts: { content?: boolean } = {}): string {
  const s = stack();
  const people = PARITY_PEOPLE.map((p) => lit(p.email)).join(", ");
  const row = (alias: string) =>
    opts.content
      ? `((to_jsonb(${alias}) - array[${FRESH.map((c) => `'${c}'`).join(", ")}]) || jsonb_build_object('_deleted', to_jsonb(${alias}) ->> 'deleted_at' is not null))::text`
      : `to_jsonb(${alias})::text || ${alias}.xmin::text`;
  const parts = WORKSPACE_TABLES.map((t) => {
    const where =
      t === "workspaces" ? `x.id = '${workspaceId}'` : `x.workspace_id = '${workspaceId}'`;
    return `select '${t}' as t, ${row("x")} as r from public.${t} x where ${where}`;
  });
  parts.push(
    `select 'user_preferences', ${row("x")} from public.user_preferences x where x.user_id in (select id from auth.users where email in (${people}))`,
    `select 'profiles', ${row("x")} from public.profiles x where x.id in (select id from auth.users where email in (${people}))`,
  );
  return psql(
    s.DB_URL,
    `select md5(coalesce(string_agg(t || ':' || r, E'\\n' order by t, r), '')) from (${parts.join("\nunion all\n")}) z;`,
  );
}

// ── seed ────────────────────────────────────────────────────────────────────

type Marker = { fixture: string; fingerprint: string };

function readMarker(db: string, me: string): Marker | null {
  const raw = psql(
    db,
    `select coalesce(raw_app_meta_data -> 'parity', 'null'::jsonb)::text from auth.users where id = '${me}';`,
  );
  const m = JSON.parse(raw || "null") as Marker | null;
  return m && typeof m.fixture === "string" && typeof m.fingerprint === "string" ? m : null;
}

/** The fixture hash the workspace was last seeded with (by any checkout), or null. */
export function seededFixture(): string | null {
  const s = stack();
  const me = psql(
    s.DB_URL,
    `select id from auth.users where email = ${lit(PARITY_PEOPLE[0]!.email)};`,
  );
  return me ? (readMarker(s.DB_URL, me)?.fixture ?? null) : null;
}

export async function seedParity(opts: { force?: boolean } = {}): Promise<{
  workspaceId: string;
  userIds: Record<PersonKey, string>;
  seeded: boolean;
  /** The seed transaction's id (rows it wrote carry it as xmin), or null when left alone. */
  txid: string | null;
}> {
  const s = stack();
  const userIds = await ensurePeople(s);
  const workspaceId = PARITY_WORKSPACE_ID;
  const sql = fixtureSql(userIds);
  const fixture = sqlHash(sql);
  const exists =
    psql(s.DB_URL, `select count(*) from public.workspaces where id = '${workspaceId}';`) === "1";
  if (!opts.force && exists) {
    const marker = readMarker(s.DB_URL, userIds.me);
    if (marker?.fixture === fixture && marker.fingerprint === parityFingerprint(workspaceId)) {
      return { workspaceId, userIds, seeded: false, txid: null };
    }
  }
  const out = psql(
    s.DB_URL,
    `begin;
set local statement_timeout = 0;
select pg_advisory_xact_lock(hashtext('moduo-parity-seed'));
${sql}
select 'txid:' || pg_current_xact_id()::xid::text;
commit;
`,
  );
  const txid =
    out
      .split("\n")
      .find((l) => l.startsWith("txid:"))
      ?.slice(5) ?? null;
  if (!txid) throw new Error(`The seed didn't report its transaction:\n${out}`);
  const marker: Marker = { fixture, fingerprint: parityFingerprint(workspaceId) };
  psql(
    s.DB_URL,
    `update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('parity', ${lit(JSON.stringify(marker))}::jsonb)
      where id = '${userIds.me}';`,
  );
  return { workspaceId, userIds, seeded: true, txid };
}

if (import.meta.main) {
  const force = process.argv.includes("--force");
  const res = await seedParity({ force });
  console.log(
    res.seeded
      ? `Parity workspace seeded: ${res.workspaceId} (${PARITY_USER.email} / ${PARITY_PASSWORD}).`
      : `Parity workspace already in place: ${res.workspaceId} (${PARITY_USER.email}).`,
  );
}
