// Plans and renders the one-time repair of prod's migration history (SF-1) and
// checks it for drift before a release. It only prints SQL: applying it to prod
// is a person's call (AGENTS.md rule 11).
import { createHash } from "node:crypto";
import fs from "node:fs";

export type ProdRow = { version: string; name: string };
export type RepoFile = { version: string; name: string };
type Check = "pass" | "fail" | "missing";
export type Plan = {
  remove: string[];
  insert: RepoFile[];
  pending: RepoFile[];
  unmatched: { file: RepoFile; check: Check }[];
  ready: boolean;
  expectedVersions: string[];
};

// Every repo file older than this is on prod in some form (scripts/local/stack.sh).
export const CUTOFF = "20261010000000";

// Probes for the files prod has under no name; each returns one boolean `ok`.
export const CATALOG_CHECKS: Record<string, string> = {
  contacts_v2:
    "select to_regclass('public.contact_field_defs') is not null and exists (select 1 from information_schema.columns where table_schema='public' and table_name='contacts' and column_name='emails' and data_type='jsonb') and exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='contacts_op_set_favorite') as ok",
  companies_delete:
    "select exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='companies_op_delete') as ok",
  api_key_expiry:
    "select exists (select 1 from information_schema.columns where table_schema='public' and table_name='workspace_api_keys' and column_name='expires_at') and exists (select 1 from pg_constraint where conname='workspace_api_keys_expires_after_created') as ok",
};

export function parseRepoFile(fileName: string): RepoFile {
  const m = /^(\d{14})_([a-z0-9_]+)\.sql$/.exec(fileName);
  if (!m) throw new Error(`not a migration file: ${fileName}`);
  return { version: m[1], name: m[2] };
}

/** Where a repo file stands against prod: on it under its own version or another, not yet, or unknown. */
function classify(
  f: RepoFile,
  prodVersions: Set<string>,
  prodNames: Set<string>,
  checks: Record<string, boolean>,
): "applied" | "renamed" | "pending" | Check {
  if (prodVersions.has(f.version)) return "applied";
  if (prodNames.has(f.name)) return "renamed";
  if (f.version >= CUTOFF) return "pending";
  if (checks[f.name] === true) return "pass";
  return checks[f.name] === false ? "fail" : "missing";
}

export function planRepair({
  prod,
  repo,
  checks,
}: {
  prod: ProdRow[];
  repo: RepoFile[];
  checks: Record<string, boolean>;
}): Plan {
  const prodVersions = new Set(prod.map((r) => r.version));
  const prodNames = new Set(prod.map((r) => r.name));
  const repoVersions = new Set(repo.map((f) => f.version));
  const plan: Plan = {
    remove: [],
    insert: [],
    pending: [],
    unmatched: [],
    ready: true,
    expectedVersions: [],
  };
  const left = new Set<string>();
  for (const f of repo) {
    const kind = classify(f, prodVersions, prodNames, checks);
    if (kind === "applied") continue;
    if (kind === "pending") plan.pending.push(f);
    if (kind !== "renamed" && kind !== "pending") plan.unmatched.push({ file: f, check: kind });
    if (kind === "renamed" || kind === "pass") plan.insert.push(f);
    else left.add(f.version);
  }
  plan.ready = plan.unmatched.every((u) => u.check === "pass");
  plan.remove = prod.filter((r) => !repoVersions.has(r.version)).map((r) => r.version);
  plan.expectedVersions = [...repoVersions].filter((v) => !left.has(v)).sort();
  return plan;
}

export function fingerprint(rows: ProdRow[]): string {
  const sorted = [...rows].sort((a, b) =>
    a.version < b.version ? -1 : a.version > b.version ? 1 : 0,
  );
  return createHash("md5")
    .update(sorted.map((r) => `${r.version}:${r.name}`).join(","))
    .digest("hex");
}

const q = (s: string) => `'${s.replaceAll("'", "''")}'`;

export function renderRepairSql(plan: Plan, prod: ProdRow[]): string {
  if (!plan.ready) {
    const bad = plan.unmatched
      .filter((u) => u.check !== "pass")
      .map((u) => `${u.file.name} (${u.check})`);
    throw new Error(`not ready, catalog checks not passed: ${bad.join(", ")}`);
  }
  const t = "supabase_migrations.schema_migrations";
  const sql = [
    "begin;",
    `do $$ begin
  if (select md5(string_agg(version || ':' || name, ',' order by version)) from ${t}) is distinct from ${q(fingerprint(prod))} then
    raise exception 'schema_migrations changed since the plan';
  end if;
end $$;`,
    `create table ${t}_pre_sf1 as table ${t};`,
  ];
  if (plan.remove.length)
    sql.push(`delete from ${t} where version in (${plan.remove.map(q).join(", ")});`);
  if (plan.insert.length)
    sql.push(
      `insert into ${t} (version, name, statements) values\n` +
        plan.insert.map((f) => `  (${q(f.version)}, ${q(f.name)}, ARRAY[]::text[])`).join(",\n") +
        ";",
    );
  sql.push(
    `do $$ begin
  if (select count(*) from ${t}) <> ${plan.expectedVersions.length} then
    raise exception 'expected ${plan.expectedVersions.length} rows after the repair';
  end if;
end $$;`,
    "commit;",
  );
  return sql.join("\n") + "\n";
}

export function checkDrift(prod: ProdRow[], repo: RepoFile[]) {
  const repoVersions = new Set(repo.map((f) => f.version));
  const prodVersions = new Set(prod.map((r) => r.version));
  const prodOnly = prod.filter((r) => !repoVersions.has(r.version));
  const pending = repo.filter((f) => !prodVersions.has(f.version));
  return { ok: prodOnly.length === 0, prodOnly, pending };
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  const arg = (flag: string) => {
    const i = rest.indexOf(flag);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const prodPath = arg("--prod");
  if (!cmd || !prodPath) {
    console.error(
      "usage: migration-history.ts <plan|check|render-sql> --prod <rows.json> [--migrations <dir>] [--checks <checks.json>]",
    );
    process.exit(2);
  }
  const prod: ProdRow[] = JSON.parse(fs.readFileSync(prodPath, "utf8"));
  const dir = arg("--migrations") ?? "supabase/migrations";
  const repo = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map(parseRepoFile);
  const checksPath = arg("--checks");
  const checks: Record<string, boolean> = checksPath
    ? JSON.parse(fs.readFileSync(checksPath, "utf8"))
    : {};
  const list = (rows: { version: string; name: string }[]) =>
    rows.map((r) => `  ${r.version} ${r.name}`).join("\n");

  if (cmd === "check") {
    const d = checkDrift(prod, repo);
    console.log(
      `prod-only: ${d.prodOnly.length}\n${list(d.prodOnly)}\npending: ${d.pending.length}\n${list(d.pending)}`,
    );
    process.exit(d.ok ? 0 : 1);
  }
  const plan = planRepair({ prod, repo, checks });
  if (cmd === "plan") {
    console.log(`remove: ${plan.remove.length}\n${plan.remove.map((v) => `  ${v}`).join("\n")}`);
    console.log(`insert: ${plan.insert.length}\n${list(plan.insert)}`);
    console.log(`pending: ${plan.pending.length}\n${list(plan.pending)}`);
    console.log(`unmatched: ${plan.unmatched.length}`);
    for (const u of plan.unmatched) console.log(`  ${u.file.version} ${u.file.name}: ${u.check}`);
    for (const u of plan.unmatched.filter((u) => u.check !== "pass"))
      console.log(
        `run for ${u.file.name}: ${CATALOG_CHECKS[u.file.name] ?? "(no probe: check by hand)"}`,
      );
    console.log(
      `expected rows after repair: ${plan.expectedVersions.length}\nready: ${plan.ready}`,
    );
    process.exit(plan.ready ? 0 : 1);
  }
  if (cmd === "render-sql") {
    try {
      process.stdout.write(renderRepairSql(plan, prod));
    } catch (e) {
      console.error((e as Error).message);
      process.exit(1);
    }
    process.exit(0);
  }
  console.error(`unknown command: ${cmd}`);
  process.exit(2);
}
