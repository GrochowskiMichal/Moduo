import { SEARCH_FILTER_KEYS, type SearchAllRow } from "@contracts/search";
import { describe, expect, it } from "@rstest/core";

import { baseModulesNavItems } from "../../app-chrome-constants";
import { barTabs } from "../scope";
import { buildFindView, keepAboveHighlight, moduleOfRow, rowKey, viewRows } from "./find-view";
import {
  applyLensChip,
  applyTaskLens,
  LENS,
  lensChipOn,
  NO_STATUS,
  serverFilters,
  type TaskFacts,
} from "./lens";

const tabs = barTabs(baseModulesNavItems, []);

function hit(type: string, id: string, extra: Partial<SearchAllRow> = {}): SearchAllRow {
  return {
    entity_type: type,
    entity_id: id,
    title: id,
    context: null,
    snippet: null,
    icon: null,
    match: "title",
    rank: 1,
    updated_at: "",
    archived: false,
    score: 0.5,
    type_total: 1,
    top: false,
    ...extra,
  };
}

describe("scoped lens, everywhere groups, nothing here", () => {
  it("each module has its own filter chips; Mail and Chat write their operators", () => {
    expect(LENS.tasks?.map((c) => c.label)).toEqual(["Status", "Assignee", "Project", "Due"]);
    expect(LENS.email?.map((c) => c.label)).toEqual(["From", "Has attachment", "Date", "Unread"]);
    expect(LENS.chat?.map((c) => c.label)).toEqual(["From", "In", "Date"]);
    const [from, attachment] = LENS.email ?? [];
    if (!from || !attachment) throw new Error("no Mail lens");
    expect(applyLensChip(from, "acme")).toBe("acme from:");
    expect(lensChipOn(from, "acme from:")).toBe(false);
    expect(lensChipOn(from, "acme from:anna")).toBe(true);
    expect(applyLensChip(from, "acme from:anna")).toBe("acme from:anna");
    const on = applyLensChip(attachment, "acme");
    expect(on).toBe("acme has:attachment");
    expect(lensChipOn(attachment, on)).toBe(true);
    expect(applyLensChip(attachment, "acme has:attachment invoice")).toBe("acme invoice");
  });

  it("Notes, Calendar and Contacts have their own chips, filtered on the server (SN-15)", () => {
    expect(LENS.notes?.map((c) => c.label)).toEqual(["Folder", "Tags", "Edited"]);
    expect(LENS.calendar?.map((c) => c.label)).toEqual(["Calendar", "Date"]);
    expect(LENS.contacts?.map((c) => c.label)).toEqual(["Company", "Tag", "Status"]);
    for (const module of ["notes", "calendar", "contacts"] as const) {
      expect(LENS[module]?.every((c) => c.kind === "server")).toBe(true);
    }

    // Every chip reaches the key the server reads, and only the scoped module's.
    const now = new Date(2026, 11, 15, 14, 30);
    const midnight = (days: number) => new Date(2026, 11, 15 + days).toISOString();
    const picks = {
      folder: "f1",
      tag: "t1",
      edited: "week",
      calendar: "c1",
      date: "today",
      company: "co1",
      contactStatus: "lead",
    };
    expect(serverFilters("notes", picks, now)).toEqual({
      notes: { folder: "f1", tag: "t1", edited: { from: midnight(-7) } },
    });
    expect(serverFilters("calendar", picks, now)).toEqual({
      calendar: { calendar: "c1", date: { from: midnight(0), to: midnight(1) } },
    });
    expect(serverFilters("contacts", picks, now)).toEqual({
      contacts: { company: "co1", tag: "t1", status: "lead" },
    });
    for (const module of ["notes", "calendar", "contacts"] as const) {
      const sent = serverFilters(module, picks, now)?.[module] ?? {};
      expect(Object.keys(sent).sort()).toEqual([...SEARCH_FILTER_KEYS[module]].sort());
    }

    // Nothing picked sends nothing; Tasks' picks never reach the server.
    expect(serverFilters("notes", {}, now)).toBeNull();
    expect(serverFilters("tasks", { status: "todo", ...picks }, now)).toBeNull();
    expect(serverFilters("home", picks, now)).toBeNull();

    // The other spans, and Contacts' "No status".
    expect(serverFilters("notes", { edited: "older" }, now)).toEqual({
      notes: { edited: { to: midnight(-30) } },
    });
    expect(serverFilters("notes", { folder: "inbox", edited: "today" }, now)).toEqual({
      notes: { folder: "inbox", edited: { from: midnight(0) } },
    });
    expect(serverFilters("calendar", { date: "week" }, now)).toEqual({
      calendar: { date: { from: midnight(0), to: midnight(8) } },
    });
    expect(serverFilters("calendar", { date: "upcoming" }, now)).toEqual({
      calendar: { date: { from: now.toISOString() } },
    });
    expect(serverFilters("calendar", { date: "past" }, now)).toEqual({
      calendar: { date: { to: now.toISOString() } },
    });
    expect(serverFilters("contacts", { contactStatus: NO_STATUS }, now)).toEqual({
      contacts: { status: "" },
    });
  });

  it("the Tasks lens filters through this computer's copy", () => {
    const rows = [hit("task", "t1"), hit("task", "t2"), hit("task", "t3"), hit("bucket", "p1")];
    const facts = new Map<string, TaskFacts>([
      ["t1", { category: "done", assigneeId: "ana", projectId: "p1", dueOn: "2026-12-10" }],
      ["t2", { category: "todo", assigneeId: null, projectId: "p1", dueOn: "2026-12-14" }],
      ["t3", { category: "todo", assigneeId: "ana", projectId: "p2", dueOn: null }],
    ]);
    const today = "2026-12-14";
    const ids = (lens: Parameters<typeof applyTaskLens>[1]) =>
      applyTaskLens(rows, lens, facts, today).map((r) => r.entity_id);
    expect(ids({})).toEqual(["t1", "t2", "t3", "p1"]);
    expect(ids({ status: "todo" })).toEqual(["t2", "t3"]);
    expect(ids({ assignee: "none" })).toEqual(["t2"]);
    expect(ids({ project: "p1" })).toEqual(["t1", "t2", "p1"]);
    expect(ids({ due: "overdue" })).toEqual(["t1"]);
    expect(ids({ due: "today" })).toEqual(["t2"]);
    expect(ids({ due: "none" })).toEqual(["t3"]);
    expect(ids({ status: "todo", assignee: "ana" })).toEqual(["t3"]);
  });

  it("everywhere: a Top result, then the modules in tab order with their numbers and Show all", () => {
    const hits = [
      hit("chat_message", "m1", { score: 0.9 }),
      hit("task", "t1", { top: true, type_total: 5 }),
      hit("task", "t2", { type_total: 5 }),
      hit("bucket", "p1", { type_total: 1 }),
      hit("task", "t3", { type_total: 5 }),
      hit("note", "n1"),
      hit("email_thread", "e1"),
    ];
    const view = buildFindView({ hits, scope: "home", tabs });
    if (view.kind !== "everywhere") throw new Error(view.kind);
    expect(view.top?.entity_id).toBe("t1");
    expect(view.groups.map((g) => [g.heading, g.n])).toEqual([
      ["Notes", 2],
      ["Tasks", 3],
      ["Email", 5],
      ["Chat", 7],
    ]);
    const tasks = view.groups.find((g) => g.module === "tasks");
    expect(tasks?.rows.map((r) => r.entity_id)).toEqual(["t2", "p1", "t3"]);
    expect(tasks?.total).toBe(6);
    expect(tasks?.more).toBe(true);
    expect(view.groups.find((g) => g.module === "notes")?.more).toBe(false);
  });

  it("everywhere follows the tab order and leaves out modules you can't use", () => {
    const noChat = barTabs(
      baseModulesNavItems.filter((t) => t.module !== "chat" && t.module !== "notes"),
      ["contacts"],
    );
    expect(noChat.map((t) => [t.id, t.n, t.hidden])).toEqual([
      ["home", 1, false],
      ["tasks", 2, false],
      ["calendar", 3, false],
      ["email", 4, false],
      ["contacts", 5, true],
    ]);
    const view = buildFindView({
      hits: [hit("chat_message", "m1"), hit("contact", "c1"), hit("note", "n1")],
      scope: "home",
      tabs: noChat,
    });
    if (view.kind !== "everywhere") throw new Error(view.kind);
    expect(view.top?.entity_id).toBe("c1");
    expect(view.groups).toEqual([]);
  });

  it("scoped: that module's rows flat, in the server's order; a task found by its ID leads", () => {
    const hits = [
      hit("bucket", "p1", { score: 0.8 }),
      hit("note", "n1", { score: 0.99 }),
      hit("task", "t2", { score: 0.5 }),
      hit("task", "t1", { score: 0.2 }),
    ];
    const view = buildFindView({ hits, scope: "tasks", tabs, lead: hit("task", "t9") });
    if (view.kind !== "scoped") throw new Error(view.kind);
    expect(view.rows.map((r) => r.entity_id)).toEqual(["t9", "p1", "t2", "t1"]);
    expect(view.seeAll).toBeNull();
  });

  it("scoped: what you picked for these letters stays where search_all put it (SN-12)", () => {
    // search_all's bands: the exact title, then your pick (an older note, lower score),
    // then the other exact hits. Sorting by score alone would drop the pick to last.
    const hits = [
      hit("note", "exact", { title: "Wombat", score: 0.7 }),
      hit("note", "picked", { title: "Wombat budget", score: 0.3 }),
      hit("note", "fresh", { title: "Wombat plan", score: 0.8 }),
    ];
    const view = buildFindView({ hits, scope: "notes", tabs });
    if (view.kind !== "scoped") throw new Error(view.kind);
    expect(view.rows.map((r) => r.entity_id)).toEqual(["exact", "picked", "fresh"]);
  });

  it("scoped Mail sorts by score once this computer's threads joined; the server's alone keep its order", () => {
    const hits = [
      hit("email_thread", "e1", { score: 0.2 }),
      hit("email_thread", "e2", { score: 0.9 }),
    ];
    const merged = buildFindView({ hits, scope: "email", tabs, localMail: true });
    if (merged.kind !== "scoped") throw new Error(merged.kind);
    expect(merged.rows.map((r) => r.entity_id)).toEqual(["e2", "e1"]);
    const web = buildFindView({ hits, scope: "email", tabs });
    if (web.kind !== "scoped") throw new Error(web.kind);
    expect(web.rows.map((r) => r.entity_id)).toEqual(["e1", "e2"]);
  });

  it("Email and Chat end with See all", () => {
    const mail = buildFindView({ hits: [hit("email_thread", "e1")], scope: "email", tabs });
    expect(mail.kind === "scoped" && mail.seeAll).toBe("email");
    const chat = buildFindView({ hits: [hit("chat_channel", "c1")], scope: "chat", tabs });
    expect(chat.kind === "scoped" && chat.seeAll).toBe("chat");
  });

  it("nothing here: the first three from everywhere, never this module's", () => {
    const fallback = [
      hit("task", "t1"),
      hit("email_thread", "e1"),
      hit("note", "n9"),
      hit("contact", "c1"),
      hit("event", "v1"),
    ];
    const view = buildFindView({ hits: [], scope: "notes", tabs, fallback });
    if (view.kind !== "nothing") throw new Error(view.kind);
    expect(view.module).toBe("notes");
    expect(view.everywhere.map((r) => r.entity_id)).toEqual(["t1", "e1", "c1"]);
    expect(viewRows(view).map(rowKey)).toEqual([
      "entity:task:t1",
      "entity:email_thread:e1",
      "entity:contact:c1",
    ]);
  });

  it("knows each row's module", () => {
    expect(moduleOfRow({ entity_type: "event" })).toBe("calendar");
    expect(moduleOfRow({ entity_type: "chat_channel" })).toBe("chat");
    expect(moduleOfRow({ entity_type: "bucket" })).toBe("tasks");
    expect(moduleOfRow({ entity_type: "nope" })).toBeNull();
  });
});

describe("late results never move the highlighted row", () => {
  const key = (r: string) => r;
  it("keeps the rows down to the highlight and puts new ones below", () => {
    expect(keepAboveHighlight(["a", "b", "c"], ["x", "c", "b", "a"], key, "b")).toEqual([
      "a",
      "b",
      "x",
      "c",
    ]);
  });
  it("shows the new answer as it came with the first row or nothing highlighted", () => {
    expect(keepAboveHighlight(["a", "b"], ["x", "a"], key, "a")).toEqual(["x", "a"]);
    expect(keepAboveHighlight(["a", "b"], ["x", "a"], key, null)).toEqual(["x", "a"]);
    expect(keepAboveHighlight(["a", "b"], ["x"], key, "zz")).toEqual(["x"]);
  });
});
