// The native Tasks performance harness (step 0 of the native perf plan). Dev-only, slow (~2.5 min
// for 2k, 10k and 50k tasks), so not part of native:check.
//
//   bun run native:perf                    every scenario at 2k/10k/50k: a table, .perf/last.json
//   bun run native:perf --check            the same, then fail when a metric is over its budget
//   bun run native:perf --write-budgets    the same, then reset the budgets to this run + slack
//   bun run native:perf --sizes 10000 --only scroll,edit   (passed to the binary)
//   bun run native:perf --from <report.json> --check       (check or write budgets from a saved run)
//
// It builds and runs `cargo run --release -p moduo-perf` from apps/native (the toolchain pin is read
// from there). Nothing needs the network or the local Supabase stack. Run --check on an idle
// machine: timings are wall-clock and another build running beside it moves them.
//
// Budgets (apps/native/perf-budgets.json) are a ratchet: each timing's p50 and a few exact counts
// (view runs, elements, snapshots, frames) at the measured value + 15% (timings at least +0.5 ms).
// A step that makes something faster tightens them with --write-budgets in its own commit.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const NATIVE = join(ROOT, "apps/native");
const OUT_DIR = join(ROOT, ".perf");
const LAST = join(OUT_DIR, "last.json");
const BUDGETS = join(NATIVE, "perf-budgets.json");
const SLACK_PCT = 15;
const SLACK_MIN_MS = 0.5;
/** Counts that are exact (not timing-dependent), so a budget on them never flakes. */
const BUDGET_COUNTS = new Set(["view_runs", "elements", "snapshots", "frames"]);
/** Counts that depend on timing (how often the window caught up): reported, never budgeted. */
const TIMED_COUNTS: Record<string, string[]> = { burst_50: ["view_runs", "ui_rebuilds"] };

type Timing = { p50: number; p95: number; max: number; n: number };
type Result = {
  size: number;
  scenario: string;
  timings: Record<string, Timing>;
  counts: Record<string, number>;
};
type Report = { results: Result[] };
type Budgets = {
  about: string;
  slack: { pct: number; min_ms: number };
  budgets: Record<string, number>;
};

const argv = process.argv.slice(2);
const check = argv.includes("--check");
const writeBudgets = argv.includes("--write-budgets");
const fromAt = argv.indexOf("--from");
const from = fromAt >= 0 ? argv[fromAt + 1] : undefined;
const passThrough = argv.filter(
  (a, i) =>
    a !== "--check" &&
    a !== "--write-budgets" &&
    (fromAt < 0 || (i !== fromAt && i !== fromAt + 1)),
);

mkdirSync(OUT_DIR, { recursive: true });
// The folder's own ignore file: its output never reaches git.
if (!existsSync(join(OUT_DIR, ".gitignore"))) writeFileSync(join(OUT_DIR, ".gitignore"), "*\n");

if (!from) {
  const run = Bun.spawnSync(
    [
      "cargo",
      "run",
      "--release",
      "--quiet",
      "-p",
      "moduo-perf",
      "--",
      "--json",
      LAST,
      ...passThrough,
    ],
    { cwd: NATIVE, stdout: "inherit", stderr: "inherit" },
  );
  if (run.exitCode !== 0) {
    console.error(`native:perf: the harness failed (exit ${run.exitCode})`);
    process.exit(run.exitCode ?? 1);
  }
  console.log(`native:perf: wrote ${LAST}`);
}
const report = JSON.parse(readFileSync(from ?? LAST, "utf8")) as Report;

/** Every budgetable value of this run, by `size/scenario/metric`. */
function measured(r: Report): Map<string, { value: number; timing: boolean }> {
  const out = new Map<string, { value: number; timing: boolean }>();
  for (const row of r.results) {
    const base = `${row.size}/${row.scenario}`;
    for (const [name, t] of Object.entries(row.timings))
      out.set(`${base}/${name}.p50`, { value: t.p50, timing: true });
    for (const [name, v] of Object.entries(row.counts)) {
      if (!BUDGET_COUNTS.has(name) || TIMED_COUNTS[row.scenario]?.includes(name)) continue;
      out.set(`${base}/${name}`, { value: v, timing: false });
    }
  }
  return out;
}

function budgetOf(value: number, timing: boolean): number {
  if (!timing) return Math.ceil(value * (1 + SLACK_PCT / 100));
  const b = Math.max(value * (1 + SLACK_PCT / 100), value + SLACK_MIN_MS);
  return Math.ceil(b * 100) / 100;
}

const now = measured(report);

if (writeBudgets) {
  const budgets: Budgets = {
    about:
      "Ratchet for bun run native:perf --check: p50 ms per timing and exact counts, measured + 15% (timings at least +0.5 ms). Tighten with --write-budgets when a step lands faster.",
    slack: { pct: SLACK_PCT, min_ms: SLACK_MIN_MS },
    budgets: Object.fromEntries(
      [...now].map(([k, { value, timing }]) => [k, budgetOf(value, timing)]),
    ),
  };
  writeFileSync(BUDGETS, `${JSON.stringify(budgets, null, 2)}\n`);
  console.log(`native:perf: wrote ${now.size} budgets to ${BUDGETS}`);
}

if (check) {
  if (!existsSync(BUDGETS)) {
    console.error(`native:perf: no budgets at ${BUDGETS}`);
    process.exit(1);
  }
  const { budgets } = JSON.parse(readFileSync(BUDGETS, "utf8")) as Budgets;
  const over: string[] = [];
  let checked = 0;
  for (const [key, limit] of Object.entries(budgets)) {
    const m = now.get(key);
    if (!m) continue; // a size or scenario this run skipped (--sizes, --only)
    checked++;
    if (m.value > limit) over.push(`  ${key}: ${m.value} > ${limit}`);
  }
  if (over.length > 0) {
    console.error(
      `native:perf --check: ${over.length} of ${checked} over budget:\n${over.join("\n")}`,
    );
    process.exit(1);
  }
  console.log(`native:perf --check: ${checked} metrics within budget`);
}
