// Mail's keyboard map, generated from the hotkey registry (AC42): the `?`
// legend and ⌘K's mail actions both read this, so neither can drift from the
// keys the shell actually binds.

import { activeKeyMap } from "@/lib/hotkeys/preset";
import {
  type HotkeyBinding,
  type HotkeyDef,
  type HotkeyId,
  HOTKEYS,
  isSequenceKey,
  keysFor,
} from "@/lib/hotkeys/registry";

import { readMailV4 } from "./v4/flag";

export type MailKeyId = Extract<HotkeyId, `email.${string}`>;

/** Mail v4's reader keys (MV4-3): only v4 lists and binds them; today's Mail leaves them
 *  to the browser (⌘P stays Print). */
export const V4_READER_KEYS: readonly MailKeyId[] = [
  "email.maybe",
  "email.decline",
  "email.schedule",
  "email.discuss",
  "email.assign",
  "email.print",
];

/** Mail v4's panel keys (MV4-5): ⌥4 Details and ⌥5 Note while the panel is hidden. */
export const V4_PANEL_KEYS: readonly MailKeyId[] = ["email.panel-details", "email.panel-note"];

/** Set aside (MV4-6): ⇧S and g h exist only in Mail v4; today's Mail leaves both keys be. */
export const V4_SET_ASIDE_KEYS: readonly MailKeyId[] = ["email.set-aside", "email.go-set-aside"];

/** Recently seen (MV4-9): g r exists only in Mail v4. */
export const V4_PLACE_KEYS: readonly MailKeyId[] = ["email.go-recent"];

/** Keys only Mail v4 lists and binds. */
export const V4_ONLY_KEYS: readonly MailKeyId[] = [
  ...V4_READER_KEYS,
  ...V4_PANEL_KEYS,
  ...V4_SET_ASIDE_KEYS,
  ...V4_PLACE_KEYS,
];

export type MailKeyEntry = { id: MailKeyId; label: string; keys: string[] };

/** A legend row: one or more registry keys under one label ("j k" next · previous).
 *  `all` lists every key of each binding ("m # ⌫"); otherwise each binding's first.
 *  A row with `show` and no ids is a key another surface owns (the composer's). */
type LegendRowDef = {
  label: string;
  ids: MailKeyId[];
  all?: boolean;
  show?: (isMac: boolean) => string[];
  /** The keys are alternatives: they read "z or ⌘Z". */
  or?: boolean;
  /** Listed only with Mail v4 on (true) or only with it off (false). */
  v4?: boolean;
};

type LegendGroupDef = { title: string; column: 0 | 1 | 2; rows: LegendRowDef[] };

/** The `?` sheet (specs/mail-v3.md §7): three columns Move, Act and Connect, with
 *  Select under Move and Write and More under Connect. */
const LEGEND: LegendGroupDef[] = [
  {
    title: "Move",
    column: 0,
    rows: [
      { label: "Next · previous thread", ids: ["email.next", "email.prev"] },
      { label: "Next · previous tab", ids: ["email.tab-next", "email.tab-prev"] },
      { label: "Into the thread", ids: ["email.open"] },
      { label: "Expand all messages", ids: ["email.expand-all"] },
      {
        label: "Inbox · Follow-ups · Snoozed",
        ids: ["email.go-inbox", "email.go-followups", "email.go-snoozed"],
      },
      {
        label: "Archive · Sent · Drafts",
        ids: ["email.go-archive", "email.go-sent", "email.go-drafts"],
      },
      {
        label: "Personal · your tab · Notifications · Newsletters",
        ids: [
          "email.go-personal",
          "email.go-custom",
          "email.go-notifications",
          "email.go-newsletters",
        ],
      },
      // Mail v4 (MV4-6).
      { label: "Set aside", ids: ["email.go-set-aside"] },
      // Mail v4 (MV4-9).
      { label: "Recently seen", ids: ["email.go-recent"] },
      { label: "Next · previous pane", ids: ["email.pane-next", "email.pane-prev"] },
    ],
  },
  {
    title: "Select",
    column: 0,
    rows: [
      { label: "Select", ids: ["email.select"] },
      { label: "Extend down · up", ids: ["email.extend-down", "email.extend-up"] },
      { label: "All in tab", ids: ["email.select-all"] },
      { label: "Clear the selection", ids: ["email.clear-selection"] },
    ],
  },
  {
    title: "Act",
    column: 1,
    rows: [
      { label: "Done · not done", ids: ["email.archive", "email.undone"] },
      { label: "Snooze", ids: ["email.snooze"] },
      { label: "Set aside", ids: ["email.set-aside"] },
      { label: "Remind me if no reply", ids: ["email.remind"] },
      { label: "Allow · block a new sender", ids: ["email.allow", "email.block"] },
      // Mail v4: an invite's Maybe and Decline (y accepts it outside New senders).
      { label: "Invite: Maybe, Decline", ids: ["email.maybe", "email.decline"] },
      // Mail v4's reader (MV4-3).
      { label: "Schedule", ids: ["email.schedule"] },
      { label: "Discuss in chat", ids: ["email.discuss"] },
      { label: "Assign to a teammate", ids: ["email.assign"] },
      { label: "Print or Save as PDF", ids: ["email.print"] },
      { label: "Pin · unread", ids: ["email.pin", "email.unread"] },
      { label: "Move · delete", ids: ["email.move", "email.delete"], all: true },
      { label: "Undo", ids: ["email.undo"], all: true, or: true },
    ],
  },
  {
    title: "Connect",
    column: 2,
    rows: [
      {
        label: "Today · Contact · Task",
        ids: ["email.panel-today", "email.panel-contact", "email.panel-task"],
        v4: false,
      },
      // Mail v4 (MV4-5): ⌥1–⌥5 follow the panel's menu.
      {
        label: "Contact, Today, Task, Details, Note",
        ids: [
          "email.panel-today",
          "email.panel-contact",
          "email.panel-task",
          "email.panel-details",
          "email.panel-note",
        ],
        v4: true,
      },
      { label: "Show or hide the panel", ids: ["email.panel-toggle"] },
      // A pointer gesture: no key cap (specs/mail-improve.md §6).
      { label: "Drag a thread onto Today or a task", ids: [], show: () => [] },
      { label: "Make a task", ids: ["email.convert"] },
      { label: "Link to a task, contact or note", ids: ["email.link"] },
      { label: "Private note", ids: ["email.note"] },
    ],
  },
  {
    title: "Write",
    column: 2,
    rows: [
      {
        label: "Reply · reply all · forward",
        ids: ["email.reply", "email.reply-all", "email.forward"],
      },
      { label: "New message", ids: ["email.compose"], all: true },
      { label: "Send", ids: [], show: (isMac) => [isMac ? "⌘↵" : "Ctrl+↵"] },
      // Mail v4 (MV4-6): on Set aside's page ⌘↵ sends, marks the email Done and goes on.
      {
        label: "Send & next, on Set aside",
        ids: [],
        show: (isMac) => [isMac ? "⌘↵" : "Ctrl+↵"],
        v4: true,
      },
      { label: "Snippet", ids: [], show: () => [";;"] },
      { label: "Close, keep the draft", ids: [], show: () => ["Esc"] },
    ],
  },
  {
    title: "More",
    column: 2,
    rows: [
      { label: "Search mail", ids: ["email.search"] },
      { label: "Mail keys", ids: ["email.legend"] },
    ],
  },
];

/** Keys that open surfaces rather than act on mail: not ⌘K actions. */
const NOT_ACTIONS = new Set<MailKeyId>(["email.legend", "email.search", "email.clear-selection"]);

const PRETTY: Record<string, string> = {
  "Shift+3": "#",
  "Shift+2": "@",
  "Shift+/": "?",
  Escape: "Esc",
  Enter: "↵",
  Backspace: "⌫",
  ArrowDown: "↓",
  ArrowUp: "↑",
  // Keyboard presets (MV4-12b): Spark's → ← and Delete.
  ArrowRight: "→",
  ArrowLeft: "←",
  Delete: "Del",
  "Shift+F6": "⇧F6",
};

/** How a key reads in the legend: ⌘A, ⇧J, #, ?; a `g` chord reads "gi". */
export function formatMailKey(chord: HotkeyBinding, isMac = true): string {
  if (isSequenceKey(chord)) return chord.map((step) => formatMailKey(step, isMac)).join("");
  if (PRETTY[chord]) return PRETTY[chord];
  return (
    chord
      .split("+")
      .map((part) => {
        if (part === "Mod") return isMac ? "⌘" : "Ctrl+";
        if (part === "Shift") return "⇧";
        if (part === "Alt") return isMac ? "⌥" : "Alt+";
        // Apple Mail's ⌃⌘A (MV4-12b), spelled out only in a preset's keys.
        if (part === "Control") return isMac ? "⌃" : "Ctrl+";
        if (part === "Meta") return isMac ? "⌘" : "Win+";
        return part.length === 1 ? part.toLowerCase() : part;
      })
      .join("")
      // A letter after a modifier reads upper-case: ⇧E, ⌘Z, ⌥⇧N.
      .replace(
        /^((?:⌘|⌃|Ctrl\+|⌥|Alt\+|⇧)+)([a-z])$/,
        (_, mods: string, c: string) => mods + c.toUpperCase(),
      )
  );
}

/** A binding with the keyboard preset's keys, when one is on (lib/hotkeys/preset.ts). */
export function liveDef(id: HotkeyId): HotkeyDef {
  const keys = activeKeyMap()?.[id];
  return keys ? { ...HOTKEYS[id], keys } : HOTKEYS[id];
}

/** Every mail binding in the registry, in registry order, with the preset's keys. */
export function mailKeys(isMac = true): MailKeyEntry[] {
  return (Object.keys(HOTKEYS) as HotkeyId[])
    .map((id) => [id, liveDef(id)] as const)
    .filter(([, def]) => def.scope === "email")
    .map(([id, def]) => ({
      id: id as MailKeyId,
      label: def.label,
      keys: keysFor(def, isMac).map((k) => formatMailKey(k, isMac)),
    }));
}

export type MailLegendRow = { ids: MailKeyId[]; label: string; keys: string[]; or?: boolean };

export type MailLegendGroup = { title: string; column: 0 | 1 | 2; rows: MailLegendRow[] };

/** The `?` sheet: every mail key exactly once, in rows grouped into three columns. */
/** Today's Mail hides v4's keys from the ? sheet and ⌘K (MV4-3, MV4-5, MV4-6). */
const listed = (id: MailKeyId, v4: boolean) => v4 || !V4_ONLY_KEYS.includes(id);

export function mailLegend(isMac = true, v4 = readMailV4()): MailLegendGroup[] {
  const byId = new Map(mailKeys(isMac).map((e) => [e.id, e]));
  const keysOf = (row: LegendRowDef) =>
    row.show?.(isMac) ??
    row.ids.flatMap((id) => {
      const keys = byId.get(id)?.keys ?? [];
      return row.all ? keys : keys.slice(0, 1);
    });
  return LEGEND.map((g) => ({
    title: g.title,
    column: g.column,
    rows: g.rows
      .filter((row) => row.v4 === undefined || row.v4 === v4)
      .filter((row) => row.ids.length === 0 || row.ids.some((id) => listed(id, v4)))
      .map((row) => ({
        ids: row.ids,
        label: row.label,
        keys: keysOf(row),
        ...(row.or ? { or: true } : {}),
      })),
  }));
}

/** Mail v4 on Windows reads Shift as a word, as `keyText` does (AC67): "Shift+E". */
const shiftWord = (key: string, isMac: boolean, v4: boolean) =>
  v4 && !isMac ? key.replace(/⇧/g, "Shift+") : key;

export type MailPaletteAction = { id: MailKeyId; label: string; shortcut: string };

/** ⌘K's mail actions: the registry's acting keys, with their shortcut. */
export function mailPaletteActions(isMac = true, v4 = readMailV4()): MailPaletteAction[] {
  return mailKeys(isMac)
    .filter((e) => !NOT_ACTIONS.has(e.id) && listed(e.id, v4))
    .map((e) => ({ id: e.id, label: e.label, shortcut: shiftWord(e.keys[0] ?? "", isMac, v4) }));
}

/** The key to teach after a click (shortcut hints, X21), with the preset's keys. */
export function mailKeyHint(id: MailKeyId, isMac = true, v4 = readMailV4()): string | null {
  if (!(id in HOTKEYS)) return null;
  const key = keysFor(liveDef(id), isMac)[0];
  return key ? shiftWord(formatMailKey(key, isMac), isMac, v4) : null;
}
