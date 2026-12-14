// Writes the Tasks contract for the native app (specs/native-tasks.md NT-1): the vocabularies and
// row schemas from supabase/functions/_shared/contracts/ as tasks-native.json, and the Rust copies
// in apps/native/crates/contracts/src/ (generated: never edit them by hand). `--check` exits 1 when
// any of them is stale. The Rust drift test reads the JSON; the bun test reads the contracts.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import * as rows from "../../supabase/functions/_shared/contracts/rows.ts";
import * as v from "../../supabase/functions/_shared/contracts/vocabularies.ts";

const ROOT = join(import.meta.dir, "../..");
const JSON_PATH = "supabase/functions/_shared/contracts/tasks-native.json";
const VOCAB_RS = "apps/native/crates/contracts/src/vocab_gen.rs";
const ROWS_RS = "apps/native/crates/contracts/src/rows_gen.rs";

/** The Tasks vocabularies: name in the JSON, the array, its lax reader (when the contract has one). */
const VOCABS: [string, readonly (string | number)[], ((x: unknown) => unknown) | null][] = [
  ["task_statuses", v.TASK_STATUSES, v.normalizeTaskStatus],
  ["task_open_statuses", v.TASK_OPEN_STATUSES, null],
  ["task_status_categories", v.TASK_STATUS_CATEGORIES, v.normalizeTaskStatusCategory],
  ["task_open_categories", v.TASK_OPEN_CATEGORIES, null],
  ["task_closed_categories", v.TASK_CLOSED_CATEGORIES, null],
  ["task_time_entry_kinds", v.TASK_TIME_ENTRY_KINDS, null],
  ["task_time_actions", v.TASK_TIME_ACTIONS, null],
  ["task_time_statuses", v.TASK_TIME_STATUSES, null],
  ["task_time_adjustment_reasons", v.TASK_TIME_ADJUSTMENT_REASONS, null],
  ["hour_cycles", v.HOUR_CYCLES, null],
  ["date_orders", v.DATE_ORDERS, null],
  ["focus_run_statuses", v.FOCUS_RUN_STATUSES, v.normalizeFocusRunStatus],
  ["focus_timer_modes", v.FOCUS_TIMER_MODES, v.normalizeFocusTimerMode],
  ["focus_run_phases", v.FOCUS_RUN_PHASES, v.normalizeFocusRunPhase],
  ["project_states", v.PROJECT_STATES, v.normalizeProjectState],
  ["task_reminder_kinds", v.TASK_REMINDER_KINDS, v.normalizeTaskReminderKind],
  ["recurrence_modes", v.RECURRENCE_MODES, v.normalizeRecurrenceMode],
  ["agent_session_states", v.AGENT_SESSION_STATES, v.normalizeAgentSessionState],
  ["task_waiting_kinds", v.TASK_WAITING_KINDS, v.normalizeTaskWaitingKind],
  ["access_change_resources", v.ACCESS_CHANGE_RESOURCES, v.normalizeAccessChangeResource],
  ["sync_tombstone_tables", v.SYNC_TOMBSTONE_TABLES, v.normalizeSyncTombstoneTable],
  ["energy_levels", v.ENERGY_LEVELS, null],
  ["priority_levels", v.PRIORITY_LEVELS, null],
  ["activity_actor_types", v.ACTIVITY_ACTOR_TYPES, null],
  ["relation_kinds", v.RELATION_KINDS, v.normalizeRelationKind],
  ["tasks_roles", v.TASKS_ROLES, null],
  ["task_view_scopes", v.TASK_VIEW_SCOPES, null],
  ["task_view_id_dimensions", v.TASK_VIEW_ID_DIMENSIONS, null],
  ["task_view_word_dimensions", v.TASK_VIEW_WORD_DIMENSIONS, null],
  ["attachment_statuses", v.ATTACHMENT_STATUSES, null],
  ["label_colors", v.LABEL_COLORS, v.normalizeLabelColor],
  ["template_kinds", v.TEMPLATE_KINDS, null],
  ["import_entity_types", v.IMPORT_ENTITY_TYPES, null],
  ["import_row_actions", v.IMPORT_ROW_ACTIONS, null],
];

/** Vocabularies whose lax reader knows more than "unknown → fallback": written by hand in Rust. */
const HAND_NORMALIZED = new Set(["task_statuses", "task_status_categories"]);

const ROWS: [string, z.ZodType][] = [
  ["task", rows.taskRowSchema],
  ["task_completion", rows.taskCompletionRowSchema],
  ["project_status", rows.projectStatusRowSchema],
  ["area", rows.areaRowSchema],
  ["section", rows.sectionRowSchema],
  ["team", rows.teamRowSchema],
  ["team_member", rows.teamMemberRowSchema],
  ["task_session", rows.taskSessionRowSchema],
  ["task_reminder", rows.taskReminderRowSchema],
  ["task_waiting", rows.taskWaitingRowSchema],
  ["agent_session", rows.agentSessionRowSchema],
  ["bucket", rows.bucketRowSchema],
  ["tag", rows.tagRowSchema],
  ["tag_link", rows.tagLinkRowSchema],
  ["task_relation", rows.taskRelationRowSchema],
  ["task_queue", rows.taskQueueRowSchema],
  ["task_time_answer", rows.taskTimeAnswerSchema],
  ["task_time_totals", rows.taskTimeTotalsRowSchema],
  ["task_time_entry", rows.taskTimeEntryRowSchema],
  ["time_report", rows.timeReportRowSchema],
  ["time_region", rows.timeRegionRowSchema],
  ["activity", rows.activityRowSchema],
  ["comment", rows.commentRowSchema],
  ["attachment", rows.attachmentRowSchema],
];

type Schema = {
  type?: string | string[];
  anyOf?: Schema[];
  enum?: unknown[];
  const?: unknown;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
};

/** The non-null branch of a schema, and whether null is allowed. */
function unwrap(s: Schema): { s: Schema; nullable: boolean } {
  if (s.anyOf) {
    const rest = s.anyOf.filter((b) => b.type !== "null");
    const nullable = rest.length < s.anyOf.length;
    if (rest.length === 1) {
      const inner = unwrap(rest[0]!);
      return { s: inner.s, nullable: nullable || inner.nullable };
    }
    return { s: {}, nullable };
  }
  if (Array.isArray(s.type)) {
    const rest = s.type.filter((t) => t !== "null");
    return {
      s: { ...s, type: rest.length === 1 ? rest[0] : undefined },
      nullable: rest.length < s.type.length,
    };
  }
  return { s, nullable: false };
}

/** A value the schema accepts, for the Rust side to parse; `full` fills every property. */
function example(schema: Schema, full = false): unknown {
  const { s } = unwrap(schema);
  if (s.const !== undefined) return s.const;
  if (s.enum) return s.enum[0];
  switch (s.type) {
    case "string":
      return "x";
    case "number":
      return 1.5;
    case "integer":
      return 1;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object": {
      const out: Record<string, unknown> = {};
      const keys = full ? Object.keys(s.properties ?? {}) : (s.required ?? []);
      for (const key of keys) out[key] = example(s.properties![key]!, full);
      return out;
    }
    default:
      return null;
  }
}

export function buildTasksNative() {
  const vocabularies: Record<string, (string | number)[]> = {};
  const lax: Record<string, string> = {};
  for (const [name, values, normalize] of VOCABS) {
    vocabularies[name] = [...values];
    if (normalize) {
      const fallback = normalize("~ a value no build knows");
      if (typeof fallback === "string") lax[name] = fallback;
    }
  }
  const out: Record<
    string,
    {
      schema: Schema & { properties: Record<string, Schema> };
      example: unknown;
      example_full: unknown;
    }
  > = {};
  for (const [name, schema] of ROWS) {
    const json = z.toJSONSchema(schema, { target: "draft-7", unrepresentable: "any" }) as Schema & {
      properties: Record<string, Schema>;
    };
    delete (json as Record<string, unknown>).$schema;
    out[name] = { schema: json, example: example(json), example_full: example(json, true) };
  }
  return { vocabularies, lax, rows: out };
}

const pascal = (s: string) =>
  s
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0]!.toUpperCase() + p.slice(1).toLowerCase())
    .join("")
    .replace(/^(\d)/, "V$1");
const singular = (name: string) =>
  pascal(
    name
      .replace(/ies$/, "y")
      .replace(/uses$/, "us")
      .replace(/(ss|sh|ch|x)es$/, "$1")
      .replace(/([^u])s$/, "$1"),
  );

function renderVocab(c: ReturnType<typeof buildTasksNative>): string {
  let out = `// @generated by scripts/native/export-contracts.ts from supabase/functions/_shared/contracts/.
// Never edit by hand: change the contract and run \`bun run native:contracts\`.
// Each line declares an enum through \`vocab!\` (lib.rs): its wire words, \`parse\` (strict) and, with
// a fallback, \`normalize\` (lax).
`;
  for (const [name, values] of Object.entries(c.vocabularies)) {
    if (values.some((x) => typeof x !== "string")) continue;
    const ty = singular(name);
    const variants = (values as string[]).map((x) => `${pascal(x)} = "${x}"`).join(", ");
    const lax = c.lax[name] && !HAND_NORMALIZED.has(name) ? `; lax ${pascal(c.lax[name])}` : "";
    out += `vocab!(${ty} { ${variants} }${lax});\n`;
  }
  out += `
/// Every vocabulary, by its name in tasks-native.json.
pub const VOCABULARIES: &[(&str, &[&str])] = &[
${Object.entries(c.vocabularies)
  .map(([n, vals]) => `    ("${n}", &[${vals.map((x) => JSON.stringify(String(x))).join(", ")}]),`)
  .join("\n")}
];

/// Every enum's words, read back from the enum (the drift test holds them to VOCABULARIES).
pub const ENUM_WORDS: &[(&str, crate::WordsFn)] = &[
${Object.entries(c.vocabularies)
  .filter(([, vals]) => vals.every((x) => typeof x === "string"))
  .map(([n]) => `    ("${n}", ${singular(n)}::words),`)
  .join("\n")}
];

/// Every lax reader, applied (the drift test holds unknown input to LAX).
pub const LAX_READERS: &[(&str, crate::ReadFn)] = &[
${Object.keys(c.lax)
  .map((n) => `    ("${n}", |s| ${singular(n)}::normalize(s).as_str()),`)
  .join("\n")}
];

/// The lax readers' fallbacks, by vocabulary.
pub const LAX: &[(&str, &str)] = &[
${Object.entries(c.lax)
  .map(([n, f]) => `    ("${n}", "${f}"),`)
  .join("\n")}
];
`;
  return out;
}

const KEYWORDS = new Set([
  "type",
  "ref",
  "use",
  "mod",
  "match",
  "move",
  "self",
  "fn",
  "loop",
  "where",
]);

function rustType(schema: Schema, required: boolean): string {
  const { s, nullable } = unwrap(schema);
  let t: string;
  switch (s.type) {
    case "string":
      t = s.enum || s.const !== undefined ? "String" : "String";
      break;
    case "number":
      t = "f64";
      break;
    case "integer":
      t = "i64";
      break;
    case "boolean":
      t = "bool";
      break;
    default:
      return "serde_json::Value";
  }
  return required && !nullable ? t : `Option<${t}>`;
}

function renderRows(c: ReturnType<typeof buildTasksNative>): string {
  let out = `// @generated by scripts/native/export-contracts.ts from supabase/functions/_shared/contracts/rows.ts.
// Never edit by hand: change the contract and run \`bun run native:contracts\`.
// Every optional column is an Option (absent and null read the same); unknown columns are ignored;
// timestamps stay strings; a lax vocabulary column stays a string (read it through \`normalize\`).

use serde::{Deserialize, Serialize};
`;
  for (const [name, { schema }] of Object.entries(c.rows)) {
    const ty = `${pascal(name)}Row`;
    const req = new Set(schema.required ?? []);
    out += `
/// A \`${name}\` row.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ${ty} {
${Object.entries(schema.properties)
  .map(([field, fs]) => {
    const rt = rustType(fs, req.has(field));
    const ident = KEYWORDS.has(field) ? `r#${field}` : field;
    const def =
      rt.startsWith("Option") || rt === "serde_json::Value" ? "    #[serde(default)]\n" : "";
    return `${def}    pub ${ident}: ${rt},`;
  })
  .join("\n")}
}
`;
  }
  out += `
/// Every row's columns, by its name in tasks-native.json.
pub const ROW_FIELDS: &[(&str, &[&str])] = &[
${Object.entries(c.rows)
  .map(
    ([n, { schema }]) =>
      `    ("${n}", &[${Object.keys(schema.properties)
        .map((k) => JSON.stringify(k))
        .join(", ")}]),`,
  )
  .join("\n")}
];

/// Parses a row by its name (the drift test's door).
pub fn parse_example(name: &str, value: serde_json::Value) -> Result<(), String> {
    let r = match name {
${Object.keys(c.rows)
  .map((n) => `        "${n}" => serde_json::from_value::<${pascal(n)}Row>(value).map(|_| ()),`)
  .join("\n")}
        other => return Err(format!("no row named {other}")),
    };
    r.map_err(|e| e.to_string())
}
`;
  return out;
}

/** Rust as \`cargo fmt\` leaves it, so the check and \`native:check\` agree. */
function rustfmt(source: string): string {
  // Without Rust on this machine the committed file is taken as is: the Rust drift test still
  // holds the generated code to the JSON.
  if (!Bun.which("rustfmt")) return null as unknown as string;
  const r = Bun.spawnSync(["rustfmt", "--edition", "2021", "--emit", "stdout"], {
    stdin: new TextEncoder().encode(source),
  });
  if (r.exitCode !== 0) throw new Error(`rustfmt failed: ${r.stderr.toString()}`);
  return r.stdout.toString();
}

function committed(path: string): string {
  console.warn(`rustfmt is not installed: ${path} is not regenerated or checked here`);
  return readFileSync(join(ROOT, path), "utf8");
}

/** Every generated file, by its path from the repo root. */
export function renderAll(): Record<string, string> {
  const c = buildTasksNative();
  return {
    [JSON_PATH]: `${JSON.stringify(c, null, 2)}\n`,
    [VOCAB_RS]: rustfmt(renderVocab(c)) ?? committed(VOCAB_RS),
    [ROWS_RS]: rustfmt(renderRows(c)) ?? committed(ROWS_RS),
  };
}

if (import.meta.main) {
  const outputs = renderAll();
  const check = process.argv.includes("--check");
  let stale = false;
  for (const [path, text] of Object.entries(outputs)) {
    const full = join(ROOT, path);
    if (check) {
      let now = "";
      try {
        now = readFileSync(full, "utf8");
      } catch {}
      if (now !== text) {
        console.error(`${path} is stale: run bun run native:contracts`);
        stale = true;
      }
    } else writeFileSync(full, text);
  }
  if (stale) process.exit(1);
}
