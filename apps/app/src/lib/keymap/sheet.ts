// The ? sheet's rows (SN-1, AC37, frame #keys-sheet): generated from the key table,
// grouped as Settings → Keyboard groups them, with the keys that work now (the
// preset's where it moved one and the person's own, marked "yours" (SN-2), through
// `liveDef`). A key that isn't bound here
// isn't listed (CV22-7): zoom and full screen only in the desktop app (a browser keeps
// its own full-screen keys),
// each "Go to" only for a module you may use, and only the module you're in.

import { liveDef } from "../hotkeys/live-def";
import { type HotkeyId, keysFor } from "../hotkeys/registry";
import { type Bindings, currentBindings } from "./bindings";
import { isYours } from "./effective";
import { formatKey } from "./format";
import {
  type CommandEntry,
  type CommandGroup,
  type CommandId,
  COMMANDS,
  goToKeys,
  isPositionalKey,
  type PositionalCommandId,
} from "./table";

export type SheetRow = {
  id: CommandId;
  label: string;
  /** Each key as it reads here; with `range`, the first and last of a run (⌘1–⌘7). */
  keys: string[];
  range?: boolean;
  /** Where inside its group the key works, when that's narrower (Catch up in Chat). */
  where?: string;
  /** The person changed this key (SN-2): the sheet marks it "yours". */
  yours?: boolean;
};

export type SheetGroup = { title: CommandGroup; rows: SheetRow[] };

export type SheetContext = {
  isMac: boolean;
  /** A browser build: a command's web keys stand in for the ones the browser keeps. */
  web: boolean;
  /** The route the sheet opened on: its module's group follows the shared ones. */
  pathname: string;
  /** The modules you may use, in tab order (the ⌘ numbers' list). */
  modules: readonly string[];
  /** The desktop app, where zoom and full screen are bound (lib/zoom-keys.ts, app-chrome). */
  desktop: boolean;
  /** A command that only some builds bind (Mail v4's keys): false leaves it off. */
  bound?: (id: CommandId) => boolean;
  /** The person's own keys (defaults to the ones in use). */
  bindings?: Bindings;
};

/** A route's module group; routes without keys of their own (Notes, Contacts) have none. */
const ROUTE_GROUPS: ReadonlyArray<[string, CommandGroup]> = [
  ["/tasks", "Tasks"],
  ["/calendar", "Calendar"],
  ["/chat", "Chat"],
  ["/email", "Email"],
];

export function routeGroup(pathname: string): CommandGroup | null {
  if (pathname === "/") return "Home";
  for (const [path, group] of ROUTE_GROUPS)
    if (pathname === path || pathname.startsWith(`${path}/`)) return group;
  return null;
}

/** Zoom and full screen are bound in the desktop app only. */
const DESKTOP_ONLY = new Set<CommandId>(["zoom-in", "zoom-out", "zoom-reset", "fullscreen"]);

const RANGE_FROM = 4;

/** Scopes narrower than their group's page, named as the sheet heads them. */
const WHERE: Partial<Record<CommandEntry["scope"], string>> = {
  "task-page": "A task's page",
  focus: "Focus",
  catchup: "Catch up",
  "home-tile": "A widget",
  "home-edit": "Editing Home",
  panel: "The right panel",
};

function rowKeys(entry: CommandEntry, ctx: SheetContext): Pick<SheetRow, "keys" | "range"> {
  // The web build's keys stand in only while the key is the table's (AC40, edge case
  // "a rebound key and the web"): a person's own key holds on both builds.
  const own = isYours(entry.id, ctx.bindings ?? currentBindings());
  const bindings =
    ctx.web && entry.web && !own ? entry.web : keysFor(liveDef(entry.id as HotkeyId), ctx.isMac);
  const keys = [...new Set(bindings.map((k) => formatKey(k, ctx.isMac)))];
  // A run of numbered keys (the capture's ⌘1–⌘7, the panel's ⌥1–⌥9) reads as a range.
  return keys.length >= RANGE_FROM
    ? { keys: [keys[0], keys[keys.length - 1]], range: true }
    : { keys };
}

const where = (entry: CommandEntry) => (WHERE[entry.scope] ? { where: WHERE[entry.scope] } : {});

const shown = (entry: CommandEntry, ctx: SheetContext) =>
  (!DESKTOP_ONLY.has(entry.id) || ctx.desktop) && (ctx.bound?.(entry.id) ?? true);

/** The page's own keys first, then each narrower place's, in table order within each. */
function byWhere(rows: SheetRow[]): SheetRow[] {
  const own = rows.filter((r) => r.where === undefined);
  const places = [...new Set(rows.flatMap((r) => (r.where === undefined ? [] : [r.where])))];
  return [...own, ...places.flatMap((place) => rows.filter((r) => r.where === place))];
}

/** Route scopes: always on while their page is open, so their `overrides` always win there. */
const ROUTE_SCOPES = new Set<CommandEntry["scope"]>([
  "tasks",
  "chat",
  "notes",
  "calendar",
  "contacts",
  "home",
  "email",
]);

/** The keys the open page takes from the app-wide ones (Mail's ? legend, its ⌘N). */
function takenByPage(module: CommandGroup | null, ctx: SheetContext): Set<string> {
  const taken = new Set<string>();
  for (const c of COMMANDS) {
    if (c.group !== module || !c.overrides || !ROUTE_SCOPES.has(c.scope) || !shown(c, ctx))
      continue;
    for (const k of keysFor(liveDef(c.id as HotkeyId), ctx.isMac))
      taken.add(formatKey(k, ctx.isMac));
  }
  return taken;
}

/** The sheet's groups, in the frame's order: Search and New, Go to, the module, General. */
export function keyboardSheet(ctx: SheetContext): SheetGroup[] {
  const bindings = ctx.bindings ?? currentBindings();
  const goTo = goToKeys(ctx.modules, { bindings });
  const mark = (id: CommandId) => (isYours(id, bindings) ? { yours: true } : {});
  const module = routeGroup(ctx.pathname);
  const taken = takenByPage(module, ctx);
  const order: CommandGroup[] = ["Search and New", "Go to", ...(module ? [module] : []), "General"];
  return order
    .map((title): SheetGroup => {
      const rows = COMMANDS.filter((c) => c.group === title && shown(c, ctx)).flatMap(
        (c): SheetRow[] => {
          if (!c.defaultKeys.some(isPositionalKey)) {
            const row: SheetRow = {
              id: c.id,
              label: c.label,
              ...rowKeys(c, ctx),
              ...where(c),
              ...mark(c.id),
            };
            // A key the page took isn't this row's here (CV22-7: list what works).
            if (c.scope === "global" && !row.range)
              row.keys = row.keys.filter((k) => !taken.has(k));
            return row.keys.length > 0 ? [row] : [];
          }
          const key = goTo.get(c.id as PositionalCommandId);
          // "Go to Tasks" reads "Tasks" under its "Go to" heading.
          return key
            ? [
                {
                  id: c.id,
                  label: c.label.replace(/^Go to /, ""),
                  keys: [formatKey(key, ctx.isMac)],
                  ...mark(c.id),
                },
              ]
            : [];
        },
      );
      return { title, rows: byWhere(rows) };
    })
    .filter((g) => g.rows.length > 0);
}
