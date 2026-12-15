import { describe, expect, it } from "@rstest/core";

import type { CalendarModuleBundle } from "@/features/calendar/events";
import type { Bucket, Task, TaskQueueEntry, TasksModuleBundle } from "@/features/tasks/model";

import { meetingOn } from "../hooks/use-opening-context";
import { addPage, removePage, sanitizeLayout, setPageWidgets } from "./grid-engine";
import {
  captureTarget,
  FOLLOWS_SCOPE,
  goneLine,
  type KnownScope,
  resolveScope,
  scopeCalendar,
  type ScopeReads,
  scopeTaskIds,
  scopeTaskRows,
  scopeTasks,
} from "./page-scope";
import {
  describeWhen,
  openingPage,
  pageLabel,
  readWhen,
  updatePage,
  whenMatches,
  writeWhen,
  zonedClock,
} from "./pages";
import type { DashboardLayout, WidgetInstance } from "./types";

function widget(id: string, x: number, y: number): WidgetInstance {
  return { id, type: "clock", size: "2x2", x, y, config: {} };
}

function layout(pages: DashboardLayout["pages"]): DashboardLayout {
  return { version: 2, pages };
}

describe("addPage", () => {
  it("appends a fresh empty page with the given id", () => {
    const before = layout([{ id: "home", widgets: [widget("a", 0, 0)] }]);
    const after = addPage(before, "p2");
    expect(after.pages).toHaveLength(2);
    expect(after.pages[1]).toEqual({ id: "p2", widgets: [] });
    // The original page is preserved.
    expect(after.pages[0]).toEqual(before.pages[0]);
  });

  it("does not mutate the input", () => {
    const before = layout([{ id: "home", widgets: [] }]);
    addPage(before, "p2");
    expect(before.pages).toHaveLength(1);
  });
});

describe("removePage", () => {
  it("removes the named page", () => {
    const before = layout([
      { id: "home", widgets: [] },
      { id: "p2", widgets: [] },
    ]);
    const after = removePage(before, "home");
    expect(after.pages.map((p) => p.id)).toEqual(["p2"]);
  });

  it("never removes the last page (AC5 — a dashboard always keeps ≥1)", () => {
    const before = layout([{ id: "home", widgets: [widget("a", 0, 0)] }]);
    expect(removePage(before, "home")).toBe(before); // no-op, same reference
  });

  it("is a no-op for an unknown id", () => {
    const before = layout([
      { id: "home", widgets: [] },
      { id: "p2", widgets: [] },
    ]);
    expect(removePage(before, "nope")).toBe(before);
  });
});

describe("setPageWidgets", () => {
  it("replaces only the target page's widgets", () => {
    const before = layout([
      { id: "home", widgets: [widget("a", 0, 0)] },
      { id: "p2", widgets: [widget("b", 0, 0)] },
    ]);
    const next = [widget("a", 2, 0), widget("c", 4, 0)];
    const after = setPageWidgets(before, "home", next);
    expect(after.pages[0].widgets).toEqual(next);
    expect(after.pages[1]).toEqual(before.pages[1]); // p2 untouched
    expect(before.pages[0].widgets).toHaveLength(1); // input not mutated
  });
});

// ── HW-6: a page's name, scope and "when" (AC9) ────────────────────────────

describe("scope and when", () => {
  const MON_8 = { weekday: 1, minutes: 8 * 60, focusing: false, inMeeting: false };
  const SAT_8 = { ...MON_8, weekday: 6 };
  const mornings = { kind: "times", days: [1, 2, 3, 4, 5], from: "07:00", to: "12:00" };

  function scopedLayout(): DashboardLayout {
    return layout([
      { id: "home", widgets: [] },
      {
        id: "nw",
        scope: { kind: "client", id: "co-nw", label: "Northwind", entity: "company" },
        widgets: [],
      },
      { id: "plan", name: "Plan", when: mornings, widgets: [] },
      { id: "focus", name: "Deep", when: { kind: "status", status: "focusing" }, widgets: [] },
    ]);
  }

  describe("the when picks the opening page", () => {
    it("opens on the page whose when matches, with the reason", () => {
      expect(openingPage(scopedLayout(), MON_8, "home")).toEqual({
        pageId: "plan",
        reason: "weekday mornings",
      });
    });

    it("opens on the page you left when nothing matches", () => {
      expect(openingPage(scopedLayout(), SAT_8, "nw")).toEqual({ pageId: "nw", reason: null });
      // A remembered page that's gone: the first page.
      expect(openingPage(scopedLayout(), SAT_8, "gone").pageId).toBe("home");
    });

    it("first match wins when two rules match", () => {
      const ctx = { ...MON_8, focusing: true };
      expect(openingPage(scopedLayout(), ctx, null).pageId).toBe("plan");
      expect(openingPage(scopedLayout(), { ...SAT_8, focusing: true }, null)).toEqual({
        pageId: "focus",
        reason: "while focusing",
      });
    });

    it("a status rule follows what you're doing", () => {
      const meeting = { kind: "status", status: "meeting" } as const;
      expect(whenMatches(meeting, { ...SAT_8, inMeeting: true })).toBe(true);
      expect(whenMatches(meeting, SAT_8)).toBe(false);
    });

    it("a window past midnight counts for the day it starts", () => {
      const late = readWhen({ kind: "times", days: [5], from: "22:00", to: "02:00" })!;
      expect(whenMatches(late, { ...MON_8, weekday: 5, minutes: 23 * 60 })).toBe(true);
      expect(whenMatches(late, { ...MON_8, weekday: 6, minutes: 60 })).toBe(true);
      expect(whenMatches(late, { ...MON_8, weekday: 5, minutes: 60 })).toBe(false);
      expect(whenMatches(late, { ...MON_8, weekday: 6, minutes: 3 * 60 })).toBe(false);
    });

    it("the end of a window is not in it", () => {
      const rule = readWhen(mornings)!;
      expect(whenMatches(rule, { ...MON_8, minutes: 7 * 60 })).toBe(true);
      expect(whenMatches(rule, { ...MON_8, minutes: 12 * 60 })).toBe(false);
    });

    it("a rule this client can't read is kept and never matched", () => {
      const newer = { kind: "location", place: "office" };
      const l = layout([
        { id: "a", when: newer, widgets: [] },
        { id: "b", widgets: [] },
      ]);
      expect(readWhen(newer)).toBeNull();
      expect(openingPage(l, MON_8, "b").pageId).toBe("b");
      // Through load and save, untouched.
      expect(sanitizeLayout(JSON.parse(JSON.stringify(l))).pages[0].when).toEqual(newer);
    });

    it("rejects a broken window", () => {
      expect(readWhen({ kind: "times", days: [], from: "07:00", to: "12:00" })).toBeNull();
      expect(readWhen({ kind: "times", days: [1], from: "7am", to: "12:00" })).toBeNull();
      expect(readWhen({ kind: "times", days: [1], from: "09:00", to: "09:00" })).toBeNull();
      expect(readWhen({ kind: "status", status: "sleeping" })).toBeNull();
    });
  });

  describe("the rule in words", () => {
    it.each([
      [{ kind: "times", days: [1, 2, 3, 4, 5], from: "07:00", to: "12:00" }, "weekday mornings"],
      [{ kind: "times", days: [6, 7], from: "18:00", to: "23:00" }, "weekend evenings"],
      [
        { kind: "times", days: [1, 2, 3, 4, 5, 6, 7], from: "13:00", to: "17:00" },
        "every day, afternoons",
      ],
      [{ kind: "times", days: [1, 3], from: "09:00", to: "14:30" }, "Mon, Wed 09:00 to 14:30"],
      [{ kind: "status", status: "focusing" }, "while focusing"],
      [{ kind: "status", status: "meeting" }, "in a meeting"],
    ])("%j reads %s", (raw, words) => {
      expect(describeWhen(readWhen(raw)!)).toBe(words);
    });
  });

  describe("names on demand", () => {
    it("a page reads as its name, else its scope's name, else Page N", () => {
      const l = scopedLayout();
      expect(l.pages.map((p, i) => pageLabel(p, i))).toEqual([
        "Page 1",
        "Northwind",
        "Plan",
        "Deep",
      ]);
    });

    it("naming, scoping and a when keep the page's other fields", () => {
      const l = layout([{ id: "p", widgets: [widget("a", 0, 0)], extra: 1 } as never]);
      const named = updatePage(l, "p", { name: "  Acme  " });
      expect(named.pages[0]).toMatchObject({ id: "p", name: "Acme", extra: 1 });
      expect(named.pages[0].widgets).toEqual(l.pages[0].widgets);
      const scoped = updatePage(named, "p", {
        scope: { kind: "project", id: "b1", label: "Relaunch" },
        when: writeWhen({ kind: "status", status: "meeting" }),
      });
      expect(scoped.pages[0]).toMatchObject({
        name: "Acme",
        scope: { kind: "project", id: "b1", label: "Relaunch" },
        when: { kind: "status", status: "meeting" },
      });
      // Blank clears the name: the page reads as its scope's name again.
      const cleared = updatePage(scoped, "p", { name: " ", scope: null, when: null });
      expect(cleared.pages[0]).toEqual({ id: "p", widgets: l.pages[0].widgets, extra: 1 });
      expect(updatePage(l, "nope", { name: "x" })).toBe(l);
    });

    it("a scope's name, kind and entity survive load and save; a newer field too", () => {
      const raw = layout([
        {
          id: "p",
          scope: {
            kind: "client",
            id: "c1",
            label: "Northwind",
            entity: "company",
            hue: "blue",
          } as never,
          widgets: [],
        },
      ]);
      const back = sanitizeLayout(JSON.parse(JSON.stringify(raw)));
      expect(back.pages[0].scope).toEqual({
        kind: "client",
        id: "c1",
        label: "Northwind",
        entity: "company",
        hue: "blue",
      });
    });
  });

  describe("a scoped page filters its sources", () => {
    const bucket = (id: string, extra: Partial<Bucket> = {}) =>
      ({ id, name: id, isSystem: false, deletedAt: null, ...extra }) as Bucket;
    const task = (id: string, bucketId: string, assigneeId: string | null = null) =>
      ({ id, bucketId, assigneeId }) as Task;
    const bundle = {
      buckets: [
        bucket("inbox", { isSystem: true }),
        bucket("relaunch", { clientCompanyId: "co-nw" }),
        bucket("retainer", { clientContactId: "ct-jonas" }),
        bucket("brand"),
      ],
      tasks: [
        task("t1", "relaunch", "u-ana"),
        task("t2", "retainer"),
        task("t3", "brand", "u-ana"),
        task("t4", "inbox"),
      ],
      tags: [{ id: "tag-q1", name: "q1" }],
      tagLinks: [
        { tagId: "tag-q1", entityType: "task", entityId: "t3" },
        { tagId: "tag-q1", entityType: "note", entityId: "t4" },
      ],
      taskRelations: [],
      truncated: [],
    } as unknown as TasksModuleBundle;
    const ids = (scope: KnownScope) => [...scopeTaskIds(bundle, scope)].sort();

    it("by project, client, person and tag", () => {
      expect(ids({ kind: "project", id: "brand" })).toEqual(["t3"]);
      expect(ids({ kind: "client", id: "co-nw", entity: "company" })).toEqual(["t1"]);
      expect(ids({ kind: "client", id: "ct-jonas", entity: "contact" })).toEqual(["t2"]);
      expect(ids({ kind: "person", id: "u-ana" })).toEqual(["t1", "t3"]);
      expect(ids({ kind: "tag", id: "tag-q1" })).toEqual(["t3"]);
    });

    it("rows tied to a task follow it; the bundle keeps its projects", () => {
      const keep = scopeTaskIds(bundle, { kind: "project", id: "relaunch" });
      expect(scopeTasks(bundle, keep).tasks.map((t) => t.id)).toEqual(["t1"]);
      expect(scopeTasks(bundle, keep).buckets).toBe(bundle.buckets);
      const rows = [{ taskId: "t1" }, { taskId: "t3" }] as TaskQueueEntry[];
      expect(scopeTaskRows(rows, keep)).toEqual([{ taskId: "t1" }]);
    });

    it("events follow the scope's tasks and a client's people", () => {
      const ev = (id: string, extra: object) => ({ id, ...extra });
      const calendar = {
        events: [
          ev("focus-t1", { focusTaskId: "t1" }),
          ev("focus-t3", { focusTaskId: "t3" }),
          ev("with-jonas", { attendees: [{ email: "Jonas@Northwind.io", name: "", status: "" }] }),
          ev("with-me", {
            attendees: [{ email: "me@northwind.io", name: "", status: "", self: true }],
          }),
          ev("other", { attendees: [{ email: "a@elsewhere.com", name: "", status: "" }] }),
        ],
        accounts: [],
        degraded: false,
        truncated: [],
      } as unknown as CalendarModuleBundle;
      const keep = new Set(["t1"]);
      const people = { emails: [], domains: ["northwind.io"] };
      expect(scopeCalendar(calendar, keep, people).events.map((e) => e.id)).toEqual([
        "focus-t1",
        "with-jonas",
      ]);
      expect(scopeCalendar(calendar, keep, null).events.map((e) => e.id)).toEqual(["focus-t1"]);
    });

    it("only kinds that follow a scope are filtered", () => {
      expect(FOLLOWS_SCOPE.has("upcoming")).toBe(true);
      expect(FOLLOWS_SCOPE.has("focus-timer")).toBe(false);
      expect(FOLLOWS_SCOPE.has("clock")).toBe(false);
    });

    it("quick capture goes into the scope", () => {
      const buckets = bundle.buckets;
      expect(captureTarget(null, buckets)).toBeNull();
      expect(captureTarget({ kind: "project", id: "brand", label: "Brand" }, buckets)).toEqual({
        bucketId: "brand",
        tagId: null,
        label: "brand",
      });
      // A client with one open project: into it.
      expect(captureTarget({ kind: "client", id: "co-nw" }, buckets)?.bucketId).toBe("relaunch");
      // A tag: the Inbox, tagged. A person: the Inbox, as on a plain page.
      expect(captureTarget({ kind: "tag", id: "tag-q1", label: "q1" }, buckets)).toEqual({
        bucketId: null,
        tagId: "tag-q1",
        label: "q1",
      });
      expect(captureTarget({ kind: "person", id: "u-ana" }, buckets)).toBeNull();
      // An archived project takes nothing.
      const archived = [bucket("old", { archivedAt: "2026-01-01" })];
      expect(captureTarget({ kind: "project", id: "old" }, archived)).toBeNull();
    });
  });

  describe("a scope that's gone (H88 a)", () => {
    const tasks = (settled: boolean) => ({
      data: { buckets: [{ id: "b1", name: "Relaunch", deletedAt: null } as Bucket], tags: [] },
      settled,
    });
    const reads = (over: Partial<ScopeReads> = {}): ScopeReads => ({
      tasks: tasks(true),
      contacts: null,
      members: null,
      ...over,
    });

    it("a project that's there is followed, with its current name", () => {
      expect(resolveScope({ kind: "project", id: "b1", label: "Old name" }, reads())).toEqual({
        state: "ok",
        label: "Relaunch",
        people: null,
      });
    });

    it("is gone only once the read is whole", () => {
      const missing: KnownScope = { kind: "project", id: "zz", label: "Northwind" };
      expect(resolveScope(missing, reads()).state).toBe("gone");
      expect(resolveScope(missing, reads({ tasks: tasks(false) })).state).toBe("unknown");
      expect(resolveScope(missing, reads({ tasks: null })).state).toBe("unknown");
    });

    it("a deleted company says so; its people come from its contacts and domains", () => {
      const contacts = {
        data: {
          companies: [
            { id: "co-nw", name: "Northwind", domains: ["Northwind.io"], deletedAt: null },
            { id: "co-old", name: "Old Co", domains: [], deletedAt: "2026-12-01" },
          ],
          contacts: [
            {
              id: "ct-j",
              name: "Jonas",
              email: "jonas@nw.io",
              emails: [],
              companyId: "co-nw",
              deletedAt: null,
            },
          ],
        },
        settled: true,
      } as unknown as ScopeReads["contacts"];
      expect(
        resolveScope({ kind: "client", id: "co-nw", entity: "company" }, reads({ contacts })),
      ).toEqual({
        state: "ok",
        label: "Northwind",
        people: { emails: ["jonas@nw.io"], domains: ["northwind.io"] },
      });
      expect(
        resolveScope({ kind: "client", id: "co-old", entity: "company" }, reads({ contacts })),
      ).toEqual({
        state: "gone",
        deleted: true,
      });
      expect(goneLine("Northwind", true)).toBe(
        "Northwind was deleted, so this page shows everything now",
      );
      expect(goneLine("Ana", false)).toBe(
        "Ana isn't available any more, so this page shows everything now",
      );
    });

    it("a person who left the workspace is gone once the members are in", () => {
      const members = (list: object[], settled = true) =>
        ({ data: list, settled }) as unknown as ScopeReads["members"];
      const ana = { userId: "u-ana", displayName: "Ana", isActive: true, removedAt: null };
      expect(
        resolveScope({ kind: "person", id: "u-ana" }, reads({ members: members([ana]) })),
      ).toEqual({
        state: "ok",
        label: "Ana",
        people: null,
      });
      const left = { ...ana, removedAt: "2026-12-01" };
      expect(
        resolveScope({ kind: "person", id: "u-ana" }, reads({ members: members([left]) })).state,
      ).toBe("gone");
      expect(
        resolveScope({ kind: "person", id: "u-ana" }, reads({ members: members([], false) })).state,
      ).toBe("unknown");
    });
  });

  it("the clock reads in the saved zone", () => {
    // Monday 2026-12-14 23:30 UTC is Tuesday 00:30 in Warsaw.
    const at = new Date("2026-12-14T23:30:00Z");
    expect(zonedClock(at, "UTC")).toEqual({ weekday: 1, minutes: 23 * 60 + 30 });
    expect(zonedClock(at, "Europe/Warsaw")).toEqual({ weekday: 2, minutes: 30 });
  });
});

describe("scope and when: edges", () => {
  const read = (buckets: object[], archived: object[] = []) =>
    ({
      tasks: {
        data: { buckets, archivedBuckets: archived, tags: [] },
        settled: true,
      },
      contacts: null,
      members: null,
    }) as unknown as ScopeReads;

  it("an archived project is still followed", () => {
    const r = read([], [{ id: "b1", name: "Relaunch", deletedAt: null }]);
    expect(resolveScope({ kind: "project", id: "b1" }, r)).toEqual({
      state: "ok",
      label: "Relaunch",
      people: null,
    });
  });

  it("a project missing from a whole read reads as deleted (H88 a)", () => {
    expect(resolveScope({ kind: "project", id: "zz", label: "Northwind" }, read([]))).toEqual({
      state: "gone",
      deleted: true,
    });
  });

  describe("in a meeting", () => {
    const at = Date.parse("2026-12-15T10:30:00Z");
    const ev = (extra: object) =>
      ({
        id: "e",
        startsAt: "2026-12-15T10:00:00Z",
        endsAt: "2026-12-15T11:00:00Z",
        rrule: null,
        allDay: false,
        status: "confirmed",
        deletedAt: null,
        kind: "event",
        calendarId: "primary",
        ownerId: "me",
        ...extra,
      }) as never;

    it("a meeting of yours on now counts", () => {
      expect(meetingOn([ev({})], at, [], "me")).toBe(true);
    });

    it("a declined one, a Focus block, a teammate's or one on a shown calendar doesn't", () => {
      const declined = ev({
        attendees: [{ email: "me@x.io", name: "", status: "declined", self: true }],
      });
      expect(meetingOn([declined], at, [], "me")).toBe(false);
      expect(meetingOn([ev({ kind: "focus" })], at, [], "me")).toBe(false);
      expect(meetingOn([ev({ ownerId: "ana" })], at, [], "me")).toBe(false);
      const shown = ev({ calendarRef: "cal-ana", ownerId: null });
      expect(meetingOn([shown], at, [{ calendarId: "cal-ana" }], "me")).toBe(false);
    });
  });
});
