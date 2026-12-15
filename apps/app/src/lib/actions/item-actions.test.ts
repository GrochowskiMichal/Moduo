// SN-5, AC36: every kind's actions are defined once, with one name and one key, and the keys
// come from the key table, so the bar shows what the table (and a person's own keys) say.

// SN-11, AC36: the modules' menus and mode rows read the same list, so every id they draw
// must be in it (a test may import features: lint:boundaries exempts tests).

import { describe, expect, it } from "@rstest/core";

import { EVENT_MENU_ACTIONS } from "../../features/calendar/event-menu";
import { MESSAGE_MENU_ACTIONS } from "../../features/chat/stream/message-actions";
import { MAIL_SELECTION_ACTIONS } from "../../features/email/v4/selection";
import { SET_ASIDE_ROW_ACTIONS } from "../../features/email/v4/use-set-aside-page";
import { ROW_MENU_ACTIONS } from "../../features/notes/shell/row-menu";
import { TRIAGE_ACTIONS } from "../../features/tasks/inbox-triage";
import { SELECTION_MENU_ACTIONS } from "../../features/tasks/ui/selection-menu";
import { TASK_MENU_ACTIONS } from "../../features/tasks/ui/task-context-menu";
import { BULK_ROW_ACTIONS } from "../../features/tasks/ui/use-bulk-actions";
import { command } from "../keymap/table";
import {
  actionsForType,
  COMMON_ACTIONS,
  findItemAction,
  ITEM_ACTIONS,
  ITEM_KINDS,
  itemAction,
  type ItemActionContext,
  type ItemActionId,
  itemActionKeyLabel,
  itemActionName,
  type ItemKind,
  itemKindOf,
  itemLink,
  runnableActions,
} from "./item-actions";

const ctx = (over: Partial<ItemActionContext> = {}): ItemActionContext => ({
  permission: () => "edit",
  open: () => {},
  canOpenInPanel: true,
  completeTask: async () => {},
  ...over,
});

describe("item actions", () => {
  it("one name and key per action per kind", () => {
    for (const kind of ITEM_KINDS) {
      const all = [...COMMON_ACTIONS, ...ITEM_ACTIONS[kind]];
      const ids = all.map((a) => a.id);
      const labels = all.map((a) => a.label);
      const keys = all.map((a) => itemActionKeyLabel(a, true)).filter((k) => k !== null);
      expect(new Set(ids).size).toBe(ids.length);
      expect(new Set(labels).size).toBe(labels.length);
      expect(new Set(keys).size).toBe(keys.length);
      // A key names a command that exists in the table (command() throws otherwise).
      for (const a of all)
        if (a.key && "command" in a.key) expect(command(a.key.command)).toBeTruthy();
    }
  });

  it("Snooze is H for every kind that snoozes", () => {
    const snoozes = ITEM_KINDS.flatMap((k) => ITEM_ACTIONS[k].filter((a) => a.id === "snooze"));
    expect(snoozes.length).toBeGreaterThan(0);
    for (const a of snoozes) {
      expect(a.label).toBe("Snooze");
      expect(itemActionKeyLabel(a, true)).toBe("H");
    }
  });

  it("reads each key from the table, and the bar's own keys as fixed", () => {
    const email = actionsForType("email_thread");
    expect(email.map((a) => a.label).slice(0, 3)).toEqual([
      "Open",
      "Open in the right panel",
      "Copy link",
    ]);
    expect(itemActionKeyLabel(email[0], true)).toBe("↵");
    expect(itemActionKeyLabel(email[1], true)).toBe("⌘↵");
    const done = email.find((a) => a.id === "done");
    expect(done && itemActionKeyLabel(done, true)).toBe("E");
  });

  it("maps the spine's types to kinds", () => {
    expect(itemKindOf("bucket")).toBe("project");
    expect(itemKindOf("email_thread")).toBe("email");
    expect(itemKindOf("contact")).toBe("person");
    expect(itemKindOf("chat_message")).toBe("message");
    expect(itemKindOf("constructor")).toBeNull();
  });

  it("offers a task's edits only to someone who may edit Tasks, as its menu does", () => {
    const task = { type: "task", id: "t1", title: "Send Acme the invoice" };
    const editor = runnableActions(task, ctx()).map((a) => a.id);
    expect(editor).toEqual(["open", "open-panel", "copy-link", "mark-done"]);
    const viewer = runnableActions(task, ctx({ permission: () => "view" })).map((a) => a.id);
    expect(viewer).toEqual(["open", "open-panel", "copy-link"]);
    const archived = runnableActions({ ...task, archived: true }, ctx()).map((a) => a.id);
    expect(archived).not.toContain("mark-done");
    // Done or closed already: Tasks' menu offers Mark not done or Reopen, not Mark done.
    const closed = runnableActions({ ...task, closed: true }, ctx()).map((a) => a.id);
    expect(closed).not.toContain("mark-done");
  });

  it("leaves Open in the right panel out where there is no panel", () => {
    const note = { type: "note", id: "n1", title: "Launch plan" };
    const ids = runnableActions(note, ctx({ canOpenInPanel: false })).map((a) => a.id);
    expect(ids).toEqual(["open", "copy-link"]);
  });

  it("links a task by its handle and anything else by its deep link", () => {
    expect(itemLink({ type: "task", id: "t1", title: "x", handle: "MOD-12" })).toMatch(
      /\/tasks\?id=MOD-12$/,
    );
    expect(itemLink({ type: "contact", id: "c1", title: "Anna" })).toMatch(
      /\/contacts\?type=contact&id=c1$/,
    );
    expect(itemLink({ type: "chat_message", id: "m1", title: "hi" })).toBeNull();
    // Mail lives on this computer: a thread's link would open for nobody else.
    expect(itemLink({ type: "email_thread", id: "e1", title: "Re: brief" })).toBeNull();
  });
});

describe("the modules' menus read the list (SN-11)", () => {
  // Every menu and mode row that names an item's actions, by the kind it acts on.
  const MENUS: ReadonlyArray<[string, ItemKind, readonly ItemActionId[]]> = [
    ["Tasks' context menu", "task", TASK_MENU_ACTIONS],
    ["Tasks' selection menu", "task", SELECTION_MENU_ACTIONS],
    ["Tasks' selection row", "task", BULK_ROW_ACTIONS],
    ["Tasks' triage row", "task", TRIAGE_ACTIONS.map((t) => t.item)],
    ["Notes' row menu", "note", Object.values(ROW_MENU_ACTIONS)],
    ["Calendar's event menu", "event", Object.values(EVENT_MENU_ACTIONS)],
    ["Mail's selection row", "email", MAIL_SELECTION_ACTIONS],
    ["Mail's Set aside row", "email", SET_ASIDE_ROW_ACTIONS],
    ["Contacts' person menu", "person", ["start-conversation", "share-vcard", "delete"]],
    ["Contacts' company menu", "company", ["start-conversation", "delete"]],
    ["Chat's message menu", "message", MESSAGE_MENU_ACTIONS],
    ["Chat's selection row", "message", ["move-to", "make-task", "make-note", "delete"]],
  ];

  it("each module's menu ids exist in the list", () => {
    for (const [, kind, ids] of MENUS) {
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) expect(findItemAction(kind, id)?.id).toBe(id);
    }
    expect(findItemAction("project", "mark-done")).toBeNull();
  });

  const drawn = (kind: ItemKind, ids: readonly ItemActionId[], on?: "row" | "selection") =>
    ids.map((id) => {
      const def = itemAction(kind, id);
      return [itemActionName(def, { on }), itemActionKeyLabel(def, true, on)];
    });

  it("keeps the names and keys each surface drew before (Mac)", () => {
    expect(drawn("task", BULK_ROW_ACTIONS, "row")).toEqual([
      ["Complete", "Space"],
      ["Focus", "Q"],
      ["Assign", "@"],
      ["Tag", "#"],
      ["Date", "D"],
      ["Delete", "⌫"],
      ["Move", "B"],
      ["Status", "⇧S"],
      ["Section", null],
      ["Priority", "P"],
      ["Waiting", null],
      ["Team", null],
    ]);
    expect(drawn("task", SELECTION_MENU_ACTIONS, "selection").map(([n]) => n)).toEqual([
      "Complete",
      "Focus",
      "Assign…",
      "Tag…",
      "Date…",
      "Move…",
      "Status…",
      "Section…",
      "Priority…",
      "Waiting on…",
      "Team…",
      "Delete",
    ]);
    expect(
      drawn(
        "task",
        TRIAGE_ACTIONS.map((t) => t.item),
      ),
    ).toEqual([
      ["Accept", "1"],
      ["Decline", "2"],
      ["Duplicate", "3"],
      ["Snooze", "H"],
    ]);
    expect(drawn("task", ["focus-on", "add-to-focus"])).toEqual([
      ["Focus on this", "⇧F"],
      ["Add to Focus", "Q"],
    ]);
    expect(drawn("message", ["move-to", "make-task", "make-note", "delete"], "row")).toEqual([
      ["Move", "M"],
      ["Task", "T"],
      ["Note", null],
      ["Delete", "⌫"],
    ]);
    expect(itemActionKeyLabel(itemAction("message", "delete"), true)).toBe("⌘⌫");
    expect(drawn("email", MAIL_SELECTION_ACTIONS, "row").map(([n]) => n)).toEqual([
      "Done",
      "Snooze",
      "Set aside",
      "Make tasks",
      "Move",
      "Mark read or unread",
      "Pin",
      "Delete",
      "Spam",
    ]);
    // Delete's ⌫ over the table's first key (#), as Mail's rows and Calendar's menu write it.
    expect(itemActionKeyLabel(itemAction("email", "delete"), true)).toBe("⌫");
    expect(itemActionKeyLabel(itemAction("event", "delete"), true)).toBe("⌫");
    expect(drawn("event", ["copy", "duplicate", "add-meet", "private", "link", "delete"])).toEqual([
      ["Copy", "⌘C"],
      ["Duplicate", "⌘D"],
      ["Add a Meet link", "V"],
      ["Make private", "P"],
      ["Link a person, note or task", "L"],
      ["Delete", "⌫"],
    ]);
  });

  it("names an action by the item's state", () => {
    const done = itemAction("task", "mark-done");
    expect(itemActionName(done)).toBe("Mark done");
    expect(itemActionName(done, { state: "done" })).toBe("Mark not done");
    expect(itemActionName(done, { state: "closed" })).toBe("Reopen");
    expect(itemActionName(done, { on: "row", state: "closed" })).toBe("Reopen");
    expect(itemActionName(itemAction("message", "pin"), { state: "on" })).toBe("Unpin");
    expect(itemActionName(itemAction("event", "private"), { state: "on" })).toBe("Make public");
    expect(itemActionName(itemAction("email", "set-aside"), { state: "on" })).toBe("Back to Inbox");
  });
});
