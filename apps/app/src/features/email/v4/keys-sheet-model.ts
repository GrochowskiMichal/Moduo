// Mail's keys as #keys-sheet and #settings-keys draw them (specs/mail-v4.md §14, §16,
// AC63, AC68): the frame's groups (Triage, Reply, Write, Make work, Move and find, Go to,
// Panel, App, In the composer), each key read through a keyboard preset and in this
// computer's words. §16's other keys (u, #, ⌫, ⇧J, ⇧K, ⌘A, y, ⇧Y, ⇧N, c, ⌘N, o, F6 and
// the g chords) join the frame's groups, so every key Mail binds is listed.

import { presetDef, presetMap } from "@/lib/hotkeys/presets";
import { isSequenceKey, keysFor } from "@/lib/hotkeys/registry";
import { currentBindings } from "@/lib/keymap/bindings";
import { commandKeys } from "@/lib/keymap/effective";

import { formatMailKey, type MailKeyId } from "../keys";
import { keyWords } from "./keys-platform";

/** A row: the keys of its bindings (each binding's first, or the `nth`, or `all`), or
 *  keys another surface owns (`fixed`, the composer's); a `pair` reads "j / k". */
type RowDef = {
  label: string;
  ids?: MailKeyId[];
  fixed?: string[];
  nth?: number;
  all?: boolean;
  pair?: boolean;
};

/** A row's key caps; a pair reads as one cap, "j / k", as the frame draws it. */
export type KeyRow = { label: string; keys: string[] };
export type KeyGroup = { title: string; rows: KeyRow[] };

const GROUPS: { title: string; rows: RowDef[] }[] = [
  {
    title: "Triage",
    rows: [
      { label: "Done", ids: ["email.archive"] },
      { label: "Not done", ids: ["email.undone"] },
      { label: "Snooze", ids: ["email.snooze"] },
      { label: "Set aside", ids: ["email.set-aside"] },
      { label: "Pin", ids: ["email.pin"] },
      { label: "Remind if no reply", ids: ["email.remind"] },
      { label: "Select", ids: ["email.select"] },
      { label: "Select down / up", ids: ["email.extend-down", "email.extend-up"], pair: true },
      { label: "Select all", ids: ["email.select-all"] },
      { label: "Unread or read", ids: ["email.unread"] },
      { label: "Delete", ids: ["email.delete"], all: true },
    ],
  },
  {
    title: "Reply",
    rows: [
      { label: "Reply", ids: ["email.reply"] },
      { label: "Reply all", ids: ["email.reply-all"] },
      { label: "Forward", ids: ["email.forward"] },
      {
        label: "Invite: Yes, No, Maybe",
        ids: ["email.allow", "email.decline", "email.maybe"],
      },
      { label: "New senders: Allow, Block", ids: ["email.allow", "email.block"] },
    ],
  },
  {
    title: "Write",
    rows: [
      { label: "New email", ids: ["email.compose"], all: true },
      { label: "Send", fixed: ["⌘↵"] },
      { label: "Send & Done", fixed: ["⌘⇧↵"] },
      { label: "Send later", fixed: ["⌘⇧L"] },
      { label: "Remind if no reply", fixed: ["⌘⇧H"] },
      { label: "Templates", fixed: ["⌘;"] },
      { label: "Pop the draft out", fixed: ["⌘⇧D"] },
    ],
  },
  {
    title: "Make work",
    rows: [
      { label: "Task", ids: ["email.convert"] },
      { label: "Note", ids: ["email.note"] },
      { label: "Assign", ids: ["email.assign"] },
      { label: "Link to…", ids: ["email.link"] },
      { label: "Schedule", ids: ["email.schedule"] },
      { label: "Discuss in chat", ids: ["email.discuss"] },
    ],
  },
  {
    title: "Move and find",
    rows: [
      { label: "Next / previous", ids: ["email.next", "email.prev"], pair: true },
      { label: "Open", ids: ["email.open"] },
      { label: "Back", ids: ["email.clear-selection"] },
      { label: "Previous / next tab", ids: ["email.tab-prev", "email.tab-next"], pair: true },
      { label: "Search", ids: ["email.search"] },
      { label: "Move", ids: ["email.move"] },
      { label: "Expand every message", ids: ["email.expand-all"] },
      { label: "Next / previous pane", ids: ["email.pane-next", "email.pane-prev"], pair: true },
    ],
  },
  {
    title: "Go to",
    rows: [
      { label: "Set aside", ids: ["email.go-set-aside"] },
      { label: "Recently seen", ids: ["email.go-recent"] },
      {
        label: "Inbox, Follow-ups, Snoozed",
        ids: ["email.go-inbox", "email.go-followups", "email.go-snoozed"],
      },
      {
        label: "Archive, Sent, Drafts",
        ids: ["email.go-archive", "email.go-sent", "email.go-drafts"],
      },
      { label: "Personal, your first tab", ids: ["email.go-personal", "email.go-custom"] },
      {
        label: "Notifications, Newsletters",
        ids: ["email.go-notifications", "email.go-newsletters"],
      },
    ],
  },
  {
    title: "Panel",
    rows: [
      { label: "Contact, Today, Task, Details, Note", fixed: ["⌥1–⌥5"] },
      { label: "Show or hide", ids: ["email.panel-toggle"] },
    ],
  },
  {
    title: "App",
    rows: [
      // One row, both keys: "z ⌘Z" (D5).
      { label: "Undo", ids: ["email.undo"], all: true },
      { label: "These keys", ids: ["email.legend"] },
      { label: "Print", ids: ["email.print"] },
    ],
  },
  {
    title: "In the composer (type)",
    rows: [
      { label: "Snippet", fixed: [";;"] },
      { label: "Booking link", fixed: ["/book"] },
    ],
  },
];

/** Every key a binding has under a preset with the person's own keys over it (SN-2: theirs,
 *  and none where theirs took it), as Mail writes keys (a chord reads "g h"). */
function keysOf(id: MailKeyId, preset: string, mac: boolean): string[] {
  const def = presetDef(id, preset);
  const layers = { preset: presetMap(preset), bindings: currentBindings(), modules: null };
  // Deduped: `?` is bound twice (`?` and Shift+/, commands.json), and reads once.
  return [
    ...new Set(
      keysFor({ ...def, keys: commandKeys(id, layers) }, mac).map((k) =>
        isSequenceKey(k)
          ? k.map((step) => formatMailKey(step, mac)).join(" ")
          : formatMailKey(k, mac),
      ),
    ),
  ];
}

function rowKeys(row: RowDef, preset: string, mac: boolean): string[] {
  if (row.fixed) return row.fixed;
  return (row.ids ?? []).flatMap((id) => {
    const keys = keysOf(id, preset, mac);
    if (row.all) return keys;
    const key = keys[row.nth ?? 0];
    return key ? [key] : [];
  });
}

/** Mail's keys under a preset, in this computer's words; a row whose key the preset
 *  takes away (Apple Mail has no z) is left out. */
export function mailKeyGroups(preset: string, mac: boolean): KeyGroup[] {
  return GROUPS.map((g) => ({
    title: g.title,
    rows: g.rows
      .map((row) => {
        const keys = rowKeys(row, preset, mac).map((k) => keyWords(k, mac));
        return { label: row.label, keys: row.pair && keys.length > 1 ? [keys.join(" / ")] : keys };
      })
      .filter((row) => row.keys.length > 0),
  }));
}
