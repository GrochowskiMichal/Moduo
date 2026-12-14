// Settings → Keyboard's rows (SN-2, AC38, frame #keys-settings): every command a person can
// move, under Settings' headings (General, Search and New, Go to, then each module), with
// the keys it has now; then the Fixed keys, shown locked. Pure, so the list is tested
// without drawing it.

import { fixedKeys } from "@/lib/keymap/conflicts";
import {
  bindingOn,
  commandKeys,
  isYours,
  type KeymapLayers,
  TABLE_MODULES,
} from "@/lib/keymap/effective";
import { formatKey } from "@/lib/keymap/format";
import { type CommandEntry, type CommandId, COMMANDS, isPositionalKey } from "@/lib/keymap/table";

/** Settings' headings, in order (table.test.ts pins the same list). */
export const SETTINGS_HEADINGS: readonly string[] = [
  "General",
  "Search and New",
  "Go to",
  "Home",
  "Notes",
  "Tasks",
  "Calendar",
  "Email",
  "Contacts",
  "Chat",
];

export type KeyRowModel = {
  /** A command's id; a fixed key's row has none. */
  id: CommandId | null;
  label: string;
  /** Each key as it reads here; with `range`, the first and last of a run (⌥1–⌥9). */
  keys: string[];
  range?: boolean;
  yours: boolean;
  locked: boolean;
};

export type KeyGroupModel = { title: string; rows: KeyRowModel[] };

export type KeyListContext = {
  layers: KeymapLayers;
  isMac: boolean;
  /** A browser build: a command still at its default shows the web build's keys. */
  web: boolean;
  /** The desktop app, where full screen is bound. */
  desktop: boolean;
  /** A command only some builds bind (Mail v4's keys): false leaves it out. */
  bound?: (id: CommandId) => boolean;
};

const RANGE_FROM = 4;

function readKeys(entry: CommandEntry, ctx: KeyListContext): Pick<KeyRowModel, "keys" | "range"> {
  const own = isYours(entry.id, ctx.layers.bindings);
  const raw =
    ctx.web && entry.web && !own
      ? entry.web
      : commandKeys(entry.id, ctx.layers).flatMap((k) => {
          const b = bindingOn(k, ctx.isMac);
          return b ? [b] : [];
        });
  const keys = [...new Set(raw.map((k) => formatKey(k, ctx.isMac)))];
  return keys.length >= RANGE_FROM
    ? { keys: [keys[0], keys[keys.length - 1]], range: true }
    : { keys };
}

/** "Go to Tasks" reads "Tasks" under its "Go to" heading. */
const rowLabel = (entry: CommandEntry) => entry.label.replace(/^Go to /, "");

const DESKTOP_ONLY = new Set<CommandId>(["fullscreen"]);

/** The commands a person can move, grouped, and the Fixed keys after them. */
export function keyboardList(ctx: KeyListContext): KeyGroupModel[] {
  const modules = ctx.layers.modules ?? TABLE_MODULES;
  const listed = (c: CommandEntry) =>
    (ctx.bound?.(c.id) ?? true) &&
    // A "Go to" row only for a module the person may use.
    (!c.defaultKeys.some(isPositionalKey) || modules.includes(c.params?.module ?? ""));
  const groups: KeyGroupModel[] = SETTINGS_HEADINGS.map((title) => ({
    title,
    rows: COMMANDS.filter((c) => c.group === title && c.rebindable && listed(c)).map((c) => ({
      id: c.id,
      label: rowLabel(c),
      ...readKeys(c, ctx),
      yours: isYours(c.id, ctx.layers.bindings),
      locked: false,
    })),
  }));
  return [...groups, { title: "Fixed", rows: fixedRows(ctx) }].filter((g) => g.rows.length > 0);
}

/** The reserved keys, then each fixed command whose keys they don't already cover. */
function fixedRows(ctx: KeyListContext): KeyRowModel[] {
  const reserved = fixedKeys(ctx.isMac ? "mac" : "other", { web: ctx.web });
  const rows: KeyRowModel[] = reserved.map((f) => ({
    id: null,
    label: f.label,
    keys: f.keys.map((k) => formatKey(k, ctx.isMac)),
    yours: false,
    locked: true,
  }));
  const covered = new Set(rows.flatMap((r) => r.keys));
  for (const c of COMMANDS) {
    if (c.rebindable || !(ctx.bound?.(c.id) ?? true)) continue;
    if (DESKTOP_ONLY.has(c.id) && !ctx.desktop) continue;
    const { keys, range } = readKeys(c, ctx);
    if (keys.length === 0 || (!range && keys.every((k) => covered.has(k)))) continue;
    rows.push({ id: c.id, label: c.label, keys, range, yours: false, locked: true });
    for (const k of keys) covered.add(k);
  }
  return rows;
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** "Find a command or a key": rows whose name or key holds the words, groups that keep one. */
export function filterKeyList(groups: KeyGroupModel[], query: string): KeyGroupModel[] {
  const q = fold(query.trim());
  if (!q) return groups;
  return groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter(
        (r) => fold(r.label).includes(q) || r.keys.some((k) => fold(k).includes(q)),
      ),
    }))
    .filter((g) => g.rows.length > 0);
}
