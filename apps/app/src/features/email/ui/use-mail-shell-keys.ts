// The Mail shell's keys (specs/mail-v3.md §7, AC21): every email binding in
// the registry gets its handler here, so no key the `?` sheet lists is dead.

import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";

import type { HotkeyId } from "@/lib/hotkeys/registry";
import {
  type AppHotkeyHandlers,
  type HotkeyHandler,
  useAppHotkeys,
} from "@/lib/hotkeys/use-app-hotkeys";
import type { MailOpInput, MailTab, MailView } from "@/lib/runtime.types.mail-engine";

import type { MailKeyId } from "../keys";
import { openMailSearch } from "../search/open";
import { overlayOpen } from "../shell/overlay";
import {
  extendPick,
  type MailSelection,
  moveCursor,
  togglePick,
  togglePicks,
} from "../shell/selection";
import type { MailPanelView } from "../store/mail-store";

/** Where each `g` chord goes (spec §7). */
export const MAIL_GO_VIEWS = {
  "email.go-inbox": { kind: "unified", role: "inbox" },
  "email.go-followups": { kind: "followups" },
  "email.go-snoozed": { kind: "snoozed" },
  "email.go-archive": { kind: "unified", role: "archive" },
  "email.go-sent": { kind: "unified", role: "sent" },
  "email.go-drafts": { kind: "unified", role: "drafts" },
  // Mail v4 (MV4-6): the shell's `goTo` declines it outside v4.
  "email.go-set-aside": { kind: "set_aside" },
  // Mail v4 (MV4-9): V4_ONLY_KEYS keeps g r out of today's Mail.
  "email.go-recent": { kind: "recent" },
} as const satisfies Partial<Record<MailKeyId, MailView>>;

/** Where each tab chord goes (specs/mail-improve.md §6); `custom` is the first custom tab. */
export const MAIL_GO_TABS = {
  "email.go-personal": "personal",
  "email.go-custom": "custom",
  "email.go-notifications": "notifications",
  "email.go-newsletters": "newsletters",
} as const satisfies Partial<Record<MailKeyId, MailTab["kind"]>>;

// Mail v4 reads these by position (⌥1 is its first view, Contact): `setPanel` maps them.
const PANEL_KEYS = {
  "email.panel-today": "today",
  "email.panel-contact": "contact",
  "email.panel-task": "task",
  "email.panel-details": "details",
  "email.panel-note": "note",
} as const satisfies Partial<Record<MailKeyId, MailPanelView>>;

/** Keys handed to the page as intents (pickers, compose, the spine). */
const INTENT_KEYS = [
  "email.snooze",
  "email.set-aside",
  "email.move",
  "email.convert",
  "email.link",
  "email.note",
  "email.reply",
  "email.reply-all",
  "email.forward",
  "email.compose",
  "email.remind",
  // The reader's keys (MV-8): `o` expands every message, `y`/`b` decide a new sender.
  "email.expand-all",
  "email.allow",
  "email.block",
  // Mail v4's reader keys (MV4-3); the shell gives them up while v4 is off.
  "email.maybe",
  "email.decline",
  "email.schedule",
  "email.discuss",
  "email.assign",
  "email.print",
] as const satisfies readonly MailKeyId[];

export type MailShellKeys = {
  ids: readonly string[];
  sel: MailSelection;
  setSel: Dispatch<SetStateAction<MailSelection>>;
  /** What an action applies to now: the picked set, else the cursor. */
  targets(): string[];
  /** Enter on a folded newsletter sender expands it (spec §3); false otherwise. */
  expandAt(cursor: string | null): false | undefined;
  /** Moves keyboard focus into the reader; false when there is no reader. */
  focusReader(): boolean;
  /** A key's op: acts, then the hint line says what it did. */
  actKey(kind: MailOpInput["kind"], threadIds: string[]): void;
  toggle(on: MailOpInput["kind"], off: MailOpInput["kind"], flag: "unread" | "pinned"): void;
  undo(): void;
  /** `[` / `]`; false outside the tabbed Inbox. */
  cycleTab(delta: 1 | -1): false | undefined;
  openLegend(): void;
  /** Hands a key to the page; false when it has nothing to act on. */
  intent(id: MailKeyId, threadIds: string[]): false | undefined;
  /** A place; false leaves the key alone (Set aside outside Mail v4). */
  goTo(view: MailView): false | undefined | void;
  /** ⌘A: every thread in the tab (AC20). */
  selectAll(): void;
  /** ⌥1–⌥5 while the panel is hidden; false leaves the key alone. */
  setPanel(view: MailPanelView): false | undefined;
  /** ⌥0: show or hide the side panel. */
  togglePanel(): void;
  /** F6 / ⇧F6: focus the next or previous pane. */
  cyclePane(delta: 1 | -1): void;
  /** `g p` `g v` `g n` `g l`: a tab of the Inbox; false when there is no such tab. */
  goTab(kind: MailTab["kind"]): false | undefined;
  /** Mail v4 (MV4-2): Enter after a folded sender; false hands it to the default. */
  open?(): false | undefined;
  /** Mail v4: Esc once nothing is picked (the open email, an opened group); false: unhandled. */
  escape?(event?: KeyboardEvent): false | undefined;
  /** Mail v4: ⇧E's "Done all" in a section or group; false falls back to Not done. */
  doneAll?(): false | undefined;
  /** Mail v4 (MV4-8): `/` opens Mail's own search; absent, ⌘K's Email group. */
  search?(): false | undefined;
  /** Where the cursor's row last sat in `ids`, for j/k after it left on its own. */
  lastIndex?: () => number | null;
  /** Mail v4: what a pick of the row takes (a folded grouped sender: all of it). */
  expand?(ids: readonly string[]): string[];
  /** Mail v4: false where nothing is picked by key (Set aside's page: x, ⇧J/⇧K, ⌘A). */
  canPick?(): boolean;
  /** Mail v4: j/k of its own (Set aside's Skip goes round); false: the list's j/k. */
  step?(delta: 1 | -1): false | undefined;
  /** Mail v4: `[` `]` and `g p`… outside the Tabs layout (a section, or nothing); false:
   *  the tabs'. */
  section?(to: 1 | -1 | MailTab["kind"]): false | undefined;
};

function intentHandlers(k: MailShellKeys): AppHotkeyHandlers {
  const out: AppHotkeyHandlers = {};
  for (const id of INTENT_KEYS) out[id] = () => k.intent(id, k.targets());
  return out;
}

function goHandlers(k: MailShellKeys): AppHotkeyHandlers {
  const out: AppHotkeyHandlers = {};
  for (const [id, view] of Object.entries(MAIL_GO_VIEWS) as [MailKeyId, MailView][])
    out[id] = () => k.goTo(view);
  for (const [id, panel] of Object.entries(PANEL_KEYS) as [MailKeyId, MailPanelView][])
    out[id] = () => k.setPanel(panel);
  for (const [id, kind] of Object.entries(MAIL_GO_TABS) as [MailKeyId, MailTab["kind"]][])
    out[id] = () => (k.section && k.section(kind) !== false ? undefined : k.goTab(kind));
  return out;
}

/** j/k: v4's own step first, else the list's, from where a row that left last sat. */
function stepHandler(k: MailShellKeys, delta: 1 | -1) {
  return () => {
    if (k.step && k.step(delta) !== false) return;
    const at = k.lastIndex?.() ?? null;
    k.setSel((s) => moveCursor(k.ids, s, delta, at));
  };
}

/** `[` / `]`: a section outside the Tabs layout, else the next tab. */
function tabHandler(k: MailShellKeys, delta: 1 | -1) {
  return () => {
    if (k.section && k.section(delta) !== false) return;
    return k.cycleTab(delta);
  };
}

/** The picking keys (x, ⇧J/⇧K, ⌘A); swallowed where nothing is picked by key (no text
 *  selection behind ⌘A either). */
function pickHandlers(k: MailShellKeys): AppHotkeyHandlers {
  const off = () => k.canPick?.() === false;
  const grow = (s: MailSelection) => (k.expand ? { ...s, picked: k.expand(s.picked) } : s);
  return {
    "email.extend-down": () => (off() ? undefined : k.setSel((s) => grow(extendPick(k.ids, s, 1)))),
    "email.extend-up": () => (off() ? undefined : k.setSel((s) => grow(extendPick(k.ids, s, -1)))),
    "email.select": () => {
      if (off()) return;
      k.setSel((s) =>
        k.expand ? togglePicks(s, s.cursor, s.cursor ? k.expand([s.cursor]) : []) : togglePick(s),
      );
    },
    "email.select-all": () => (off() ? undefined : k.selectAll()),
  };
}

/** Controls Enter activates on its own: a focused button or link keeps its Enter. */
const ACTIVATES_ON_ENTER =
  'button, a[href], summary, [role="button"], [role="menuitem"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"]';

/** Enter: expand a folded sender, else open the thread (the first one when none is). */
function openHandler(k: MailShellKeys) {
  return (event: KeyboardEvent) => {
    if (event.target instanceof Element && event.target.closest(ACTIVATES_ON_ENTER)) return false;
    if (k.expandAt(k.sel.cursor) !== false) return;
    if (k.open && k.open() !== false) return;
    if (!k.sel.cursor) {
      if (k.ids.length === 0) return false;
      k.setSel((s) => moveCursor(k.ids, s, 1));
      return;
    }
    if (!k.focusReader()) return false;
  };
}

/** Every key declines while a dialog, menu or sheet is open over the list (Esc too: the
 *  overlay closes on it, and the picks under it stay). */
function guarded(handlers: AppHotkeyHandlers): AppHotkeyHandlers {
  const out: AppHotkeyHandlers = {};
  for (const [id, run] of Object.entries(handlers) as [HotkeyId, HotkeyHandler][])
    out[id] = (event: KeyboardEvent) => (overlayOpen() ? false : run(event));
  return out;
}

export function mailShellHandlers(k: MailShellKeys): AppHotkeyHandlers {
  return guarded({
    ...intentHandlers(k),
    ...goHandlers(k),
    ...pickHandlers(k),
    "email.open": openHandler(k),
    "email.next": stepHandler(k, 1),
    "email.prev": stepHandler(k, -1),
    "email.clear-selection": (event?: KeyboardEvent) => {
      if (k.sel.picked.length === 0) return k.escape ? k.escape(event) : false;
      k.setSel((s) => ({ ...s, picked: [] }));
    },
    "email.archive": () => k.actKey("done", k.targets()),
    "email.undone": () => {
      if (k.doneAll && k.doneAll() !== false) return;
      k.actKey("undone", k.targets());
    },
    "email.delete": () => k.actKey("delete", k.targets()),
    "email.pin": () => k.toggle("pin", "unpin", "pinned"),
    "email.unread": () => k.toggle("mark_unread", "mark_read", "unread"),
    "email.undo": () => k.undo(),
    "email.tab-prev": tabHandler(k, -1),
    "email.tab-next": tabHandler(k, 1),
    "email.legend": () => k.openLegend(),
    "email.panel-toggle": () => k.togglePanel(),
    "email.pane-next": () => k.cyclePane(1),
    "email.pane-prev": () => k.cyclePane(-1),
    // `/` opens ⌘K on the Email chip (MR-13, AC32); Mail v4 has its own search.
    "email.search": () => (k.search ? k.search() : openMailSearch()),
  });
}

type Neighbours = { id: string; before?: string; after?: string };

/** Where a cursor that left `ids` sat: its old next row's index (or after its old previous). */
export function placeOf(
  at: Neighbours | null,
  cursor: string | null,
  ids: readonly string[],
): number | null {
  if (!at || at.id !== cursor || ids.includes(at.id)) return null;
  const after = at.after ? ids.indexOf(at.after) : -1;
  if (after >= 0) return after;
  const before = at.before ? ids.indexOf(at.before) : -1;
  return before >= 0 ? before + 1 : null;
}

export function useMailShellKeys(k: MailShellKeys) {
  // The cursor's row and its neighbours as last drawn: once the row leaves the list on
  // its own, j/k step from its place (L10). Another list (a tab) has neither neighbour.
  const last = useRef<Neighbours | null>(null);
  const { ids } = k;
  const cursor = k.sel.cursor;
  useEffect(() => {
    const index = cursor ? ids.indexOf(cursor) : -1;
    if (index >= 0) last.current = { id: cursor!, before: ids[index - 1], after: ids[index + 1] };
    else if (!cursor || last.current?.id !== cursor) last.current = null;
  }, [ids, cursor]);
  const lastIndex = () => placeOf(last.current, k.sel.cursor, k.ids);
  useAppHotkeys(mailShellHandlers({ ...k, lastIndex }));
}
