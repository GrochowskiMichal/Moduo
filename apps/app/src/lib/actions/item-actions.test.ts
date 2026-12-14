// SN-5, AC36: every kind's actions are defined once, with one name and one key, and the keys
// come from the key table, so the bar shows what the table (and a person's own keys) say.

import { describe, expect, it } from "@rstest/core";

import { command } from "../keymap/table";
import {
  actionsForType,
  COMMON_ACTIONS,
  ITEM_ACTIONS,
  ITEM_KINDS,
  type ItemActionContext,
  itemActionKeyLabel,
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
