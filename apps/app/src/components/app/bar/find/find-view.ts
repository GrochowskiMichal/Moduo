// The bar's Search, laid out (specs/search-and-new.md §2.2, SN-3). Pure, so every state is
// testable without a runtime. The server ranks (search_all, GS-3); this file only lays the
// answer out by the grammar:
// - Everywhere (⌘1, or Home): a Top result, then the modules in tab order, three rows each,
//   each heading with its number and "Show all N", which switches to that module (9 a).
// - Scoped to a module: that module's rows, flat, best first; Email and Chat end with
//   "See all in Email / Chat" (10 a).
// - Nothing in this module: "No matches in Notes", then the first three from everywhere (2).
// Late rows never move the highlighted row: they go below it (AC17).

import type { SearchAllRow } from "@contracts/search";

import { PALETTE_GROUPS, type PaletteGroupKey } from "../../../../lib/palette-search";
import type { BarModuleId, BarTab } from "../scope";

const GROUP_MODULE: Record<PaletteGroupKey, Exclude<BarModuleId, "home">> = {
  tasks: "tasks",
  projects: "tasks",
  notes: "notes",
  contacts: "contacts",
  events: "calendar",
  messages: "chat",
  conversations: "chat",
  email: "email",
};

/** The module a search_all row belongs to; null for a type the bar can't open. */
export function moduleOfRow(row: Pick<SearchAllRow, "entity_type">): BarModuleId | null {
  const group = PALETTE_GROUPS.find((g) => g.types.includes(row.entity_type));
  return group ? GROUP_MODULE[group.key] : null;
}

/** A row's identity in the list (cmdk's value). */
export const rowKey = (row: Pick<SearchAllRow, "entity_type" | "entity_id">): string =>
  `entity:${row.entity_type}:${row.entity_id}`;

const same = (a: SearchAllRow, b: SearchAllRow) =>
  a.entity_type === b.entity_type && a.entity_id === b.entity_id;

export type FindGroup = {
  module: BarModuleId;
  /** The module's number (⌘3), shown beside its heading. */
  n: number;
  heading: string;
  rows: SearchAllRow[];
  total: number;
  /** More matched than the three shown: "Show all N". */
  more: boolean;
};

export type FindView =
  | { kind: "everywhere"; top: SearchAllRow | null; groups: FindGroup[] }
  | { kind: "scoped"; module: BarModuleId; rows: SearchAllRow[]; seeAll: "email" | "chat" | null }
  | {
      kind: "nothing";
      module: BarModuleId;
      /** The first three from everywhere, each with its module's name beside it. */
      everywhere: SearchAllRow[];
    };

/** A group's total: the server counts per type, and a module may fold two (task, project). */
function totalOf(rows: readonly SearchAllRow[]): number {
  const perType = new Map<string, number>();
  for (const r of rows) {
    perType.set(r.entity_type, Math.max(perType.get(r.entity_type) ?? 0, r.type_total));
  }
  return Math.max(
    [...perType.values()].reduce((a, b) => a + b, 0),
    rows.length,
  );
}

/**
 * A module's rows best first. search_all already sends them in its order: a task's
 * handle, exact titles, what you picked for these letters (SN-12), the other exact
 * hits, typo-forgiven titles, each by score. The score alone doesn't carry those
 * bands, so re-sorting by it would undo them. Mail is the exception when this computer's
 * threads (GS-9) joined the server's: then its rows sort by score.
 */
function bestFirst(rows: readonly SearchAllRow[], byScore: boolean): SearchAllRow[] {
  if (!byScore) return [...rows];
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => b.row.score - a.row.score || a.i - b.i)
    .map((x) => x.row);
}

/** Put `lead` (a task this device found by its ID) first, once. */
function withLead(rows: readonly SearchAllRow[], lead: SearchAllRow | null | undefined) {
  return lead ? [lead, ...rows.filter((r) => !same(r, lead))] : [...rows];
}

export type FindViewInput = {
  /** The server's rows for the query, already merged with this device's (Mail, a task ID). */
  hits: readonly SearchAllRow[];
  scope: BarModuleId;
  tabs: readonly BarTab[];
  /** A task this device found by its ID (MOD-144): the Top result, or first in Tasks. */
  lead?: SearchAllRow | null;
  /** Scoped and empty: the everywhere rows to fall back on (a second search). */
  fallback?: readonly SearchAllRow[];
  /** Rows per module group everywhere (3). */
  perGroup?: number;
  /** The desktop's Mail engine is on, so this computer's threads join the server's (GS-9). */
  localMail?: boolean;
};

function inModule(module: BarModuleId) {
  return (h: SearchAllRow) => moduleOfRow(h) === module;
}

/** Everywhere: the Top result, then each module's first rows in tab order. */
function everywhereView(
  known: readonly SearchAllRow[],
  input: FindViewInput,
): Extract<FindView, { kind: "everywhere" }> {
  const ordered = withLead(known, input.lead);
  const first = input.lead ?? ordered.find((h) => h.top) ?? ordered[0] ?? null;
  const perGroup = input.perGroup ?? 3;
  const groups: FindGroup[] = [];
  for (const tab of input.tabs) {
    if (tab.id === "home") continue;
    const mine = ordered.filter(inModule(tab.id));
    const rest = first ? mine.filter((h) => !same(h, first)) : mine;
    const rows = rest.slice(0, perGroup);
    if (rows.length === 0) continue;
    const total = totalOf(mine);
    const shown = rows.length + (mine.length > rest.length ? 1 : 0);
    groups.push({ module: tab.id, n: tab.n, heading: tab.label, rows, total, more: total > shown });
  }
  return { kind: "everywhere", top: first, groups };
}

/** One module: its rows best first; with none, the first three from everywhere (call 2). */
function scopedView(
  known: readonly SearchAllRow[],
  input: FindViewInput,
  listed: ReadonlySet<BarModuleId>,
): FindView {
  const { scope } = input;
  const lead = input.lead && moduleOfRow(input.lead) === scope ? input.lead : null;
  const byScore = scope === "email" && !!input.localMail;
  const mine = withLead(bestFirst(known.filter(inModule(scope)), byScore), lead);
  if (mine.length === 0) {
    const everywhere = (input.fallback ?? [])
      .filter((h) => {
        const m = moduleOfRow(h);
        return m !== null && m !== scope && listed.has(m);
      })
      .slice(0, 3);
    return { kind: "nothing", module: scope, everywhere };
  }
  const seeAll = scope === "email" || scope === "chat" ? scope : null;
  return { kind: "scoped", module: scope, rows: mine, seeAll };
}

/** Lay one answer out (see the file's header). */
export function buildFindView(input: FindViewInput): FindView {
  const listed = new Set(input.tabs.map((t) => t.id));
  const known = input.hits.filter((h) => {
    const m = moduleOfRow(h);
    return m !== null && listed.has(m);
  });
  return input.scope === "home" ? everywhereView(known, input) : scopedView(known, input, listed);
}

/** The rows in the order the list draws them (for the highlight and the stable merge). */
export function viewRows(view: FindView): SearchAllRow[] {
  switch (view.kind) {
    case "everywhere":
      return [...(view.top ? [view.top] : []), ...view.groups.flatMap((g) => g.rows)];
    case "scoped":
      return view.rows;
    case "nothing":
      return view.everywhere;
  }
}

/**
 * Late results never move the highlighted row (AC17): once you've moved the highlight off
 * the first row, the rows down to it stay as they were and anything new goes below them.
 * With nothing highlighted (or the first row), the new answer shows as it came.
 */
export function keepAboveHighlight<T>(
  prev: readonly T[],
  next: readonly T[],
  keyOf: (row: T) => string,
  highlighted: string | null,
): T[] {
  if (!highlighted) return [...next];
  const at = prev.findIndex((r) => keyOf(r) === highlighted);
  if (at <= 0) return [...next];
  const head = prev.slice(0, at + 1);
  const seen = new Set(head.map(keyOf));
  return [...head, ...next.filter((r) => !seen.has(keyOf(r)))];
}

/**
 * Everywhere's version of keepAboveHighlight: the drawn Top result and groups down to the
 * highlighted row's group stay as they were; the new answer's rows not shown yet follow,
 * grouped by module (a module that is already above gets a second group down here).
 */
export function mergeEverywhereBelow(
  held: Extract<FindView, { kind: "everywhere" }>,
  next: Extract<FindView, { kind: "everywhere" }>,
  highlighted: string,
): Extract<FindView, { kind: "everywhere" }> {
  const at = held.groups.findIndex((g) => g.rows.some((r) => rowKey(r) === highlighted));
  if (at < 0) return next;
  const head = held.groups.slice(0, at + 1);
  const seen = new Set(
    [...(held.top ? [held.top] : []), ...head.flatMap((g) => g.rows)].map(rowKey),
  );
  const tail: FindGroup[] = [];
  for (const group of next.groups) {
    const rows = group.rows.filter((r) => !seen.has(rowKey(r)));
    if (rows.length > 0) tail.push({ ...group, rows });
  }
  return { kind: "everywhere", top: held.top, groups: [...head, ...tail] };
}

/** "Show all 50+" past the server's most per type. */
export function showAllText(total: number): string {
  return total >= 50 ? "Show all 50+" : `Show all ${total}`;
}
