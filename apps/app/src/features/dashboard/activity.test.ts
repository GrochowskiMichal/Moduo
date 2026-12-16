// HW-35 — Activity's rows (notices and links as one list) and its fit (day
// labels count; never "1 more"; two lines while that shows three).
import { describe, expect, it } from "@rstest/core";

import { groupNotifications, type NotificationItem } from "@/features/spine/notifications";
import type { RecentLinkItem } from "@/features/spine/recent";

import {
  activityAgo,
  activityDay,
  fitActivity,
  foldLinkNotices,
  shapeActivity,
  withoutDots,
} from "./activity";
import { activityOnScopedPage } from "./context/activity-data";
import { type KnownScope, scopeNotifications, scopeRecentLinks } from "./engine/page-scope";
import { copyProblems } from "./kit/copy";

const NOW = new Date(2026, 11, 14, 10, 40);
const minsAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const daysAgo = (d: number) => {
  const t = new Date(NOW);
  t.setDate(t.getDate() - d);
  return t.toISOString();
};

function notice(over: Partial<NotificationItem>): NotificationItem {
  return {
    id: "n1",
    source: "spine",
    workspaceId: "ws",
    targetType: "task",
    targetId: "t1",
    op: "tasks.completed",
    payload: { title: "Homepage illustrations" },
    createdAt: minsAgo(22),
    readAt: null,
    dismissedAt: null,
    actorType: "user",
    actorId: "u-ana",
    actorLabel: "Ana Nowak",
    ...over,
  };
}

function link(over: Partial<RecentLinkItem>): RecentLinkItem {
  return {
    id: "l1",
    relationKind: "references",
    origin: "manual",
    createdAt: daysAgo(1),
    createdBy: "u-jonas",
    source: { type: "note", id: "n-risks", label: "Phase 2 risks", icon: null, tombstoned: false },
    target: { type: "company", id: "c-nw", label: "Northwind", icon: null, tombstoned: false },
    ...over,
  };
}

const NAMES = new Map([["u-jonas", "Jonas Schmidt"]]);
const memberName = (id: string) => NAMES.get(id) ?? null;

describe("Activity's rows", () => {
  it("draws a notice as who and the rest of the sentence, unread, with its module", () => {
    const [row] = shapeActivity({
      groups: groupNotifications([notice({})]),
      links: [],
      selfId: "me",
      now: NOW,
    });
    expect(row).toMatchObject({
      who: "Ana Nowak",
      line: "completed “Homepage illustrations”",
      unread: true,
      where: "Tasks",
      ago: "22 min",
      day: "Today",
      open: { type: "task", id: "t1" },
    });
  });

  it("folds a recent link in as a sentence, named by the member who made it", () => {
    const [row] = shapeActivity({
      groups: [],
      links: [link({})],
      selfId: "me",
      memberName,
      now: NOW,
    });
    expect(row).toMatchObject({
      id: "link:l1",
      who: "Jonas Schmidt",
      line: "linked Phase 2 risks to Northwind",
      unread: false,
      where: "Notes",
      day: "Yesterday",
      open: { type: "note", id: "n-risks" },
    });
  });

  it("says when a link's end is deleted, and opens the end that's left", () => {
    const [row] = shapeActivity({
      groups: [],
      links: [
        link({
          createdBy: "me",
          source: { type: "task", id: "t-x", label: "Old", icon: null, tombstoned: true },
        }),
      ],
      selfId: "me",
      now: NOW,
    });
    expect(row?.who).toBe("You");
    expect(row?.line).toBe("linked a deleted task to Northwind");
    expect(row?.open).toEqual({ type: "company", id: "c-nw" });
  });

  it("names nobody it can't: a link with no maker is Someone", () => {
    const [row] = shapeActivity({
      groups: [],
      links: [link({ createdBy: null })],
      selfId: "me",
      now: NOW,
    });
    expect(row?.who).toBe("Someone");
  });

  it("shows a link once: its notice folds into it, unread while the notice is", () => {
    const items = [
      notice({
        id: "n-link",
        op: "links.create",
        targetType: "note",
        targetId: "n-risks",
        payload: { link_id: "l1", relation_kind: "references" },
      }),
      notice({ id: "n-other" }),
    ];
    const folded = foldLinkNotices(items, [link({})]);
    expect(folded.items.map((i) => i.id)).toEqual(["n-other"]);
    expect([...folded.unreadLinks]).toEqual(["l1"]);
    const rows = shapeActivity({
      groups: groupNotifications(folded.items),
      links: [link({})],
      unreadLinks: folded.unreadLinks,
      selfId: "me",
      memberName,
      now: NOW,
    });
    expect(rows.map((r) => r.id)).toEqual(["task:t1#tasks.completed", "link:l1"]);
    expect(rows.find((r) => r.id === "link:l1")?.unread).toBe(true);
  });

  it("keeps a link notice whose link isn't listed", () => {
    const items = [notice({ op: "links.create", payload: { link_id: "gone" } })];
    expect(foldLinkNotices(items, []).items).toHaveLength(1);
  });

  it("lists everything newest first", () => {
    const rows = shapeActivity({
      groups: groupNotifications([
        notice({ id: "a", targetId: "ta", createdAt: minsAgo(5) }),
        notice({ id: "b", targetId: "tb", createdAt: daysAgo(3) }),
      ]),
      links: [link({ createdAt: minsAgo(40) })],
      selfId: "me",
      memberName,
      now: NOW,
    });
    expect(rows.map((r) => r.ago)).toEqual(["5 min", "40 min", activityAgo(daysAgo(3), NOW)]);
    expect(rows.map((r) => r.day)).toEqual(["Today", "Today", "Earlier"]);
  });

  it("never shows a middle dot", () => {
    const [row] = shapeActivity({
      groups: groupNotifications([
        notice({
          op: "calendar.booking_create",
          targetType: "event",
          payload: { title: "Intro call", guest_name: "Ewa Wójcik", start: daysAgo(-2) },
        }),
      ]),
      links: [],
      selfId: "me",
      now: NOW,
    });
    expect(row?.line).not.toContain("·");
    expect(copyProblems(`${row?.who} ${row?.line}`)).toEqual([]);
    expect(withoutDots("got a reply on this · no longer waiting")).toBe(
      "got a reply on this, no longer waiting",
    );
  });

  it("reads its time as Now, minutes, hours, then the day", () => {
    expect(activityAgo(minsAgo(0), NOW)).toBe("Now");
    expect(activityAgo(minsAgo(5), NOW)).toBe("5 min");
    expect(activityAgo(minsAgo(150), NOW)).toBe("2 h");
    expect(activityAgo(daysAgo(1), NOW)).toBe("Yesterday");
    expect(activityDay(daysAgo(1), NOW)).toBe("Yesterday");
    expect(activityDay(daysAgo(4), NOW)).toBe("Earlier");
  });
});

describe("Activity's fit", () => {
  const H = { one: 34, two: 54 };
  const days = (...counts: number[]) =>
    counts.flatMap((n, i) =>
      Array.from({ length: n }, () => ["Today", "Yesterday", "Earlier"][i]!),
    );

  it("shows every row with its day labels when they fit", () => {
    // 3 two-line rows (162) + one label (28) = 190.
    expect(fitActivity(days(3), { width: 300, height: 190 }, H)).toEqual({
      lines: 2,
      rowHeight: 54,
      shown: 3,
      more: 0,
    });
  });

  it("counts a label for each day it shows", () => {
    // Two days: 2 × 54 + 2 × 28 = 164 > 160, so one line: 2 × 34 + 56 = 124.
    expect(fitActivity(days(1, 1), { width: 300, height: 160 }, H).lines).toBe(1);
    expect(fitActivity(days(1, 1), { width: 300, height: 164 }, H).lines).toBe(2);
  });

  it("goes to one line when two lines would show fewer than three", () => {
    const fit = fitActivity(days(14), { width: 300, height: 200 }, H);
    expect(fit.lines).toBe(1);
    // 28 + n × 34 + 32 ≤ 200 → 4 rows, 10 more.
    expect(fit).toMatchObject({ shown: 4, more: 10 });
  });

  it("is one line from 560 px inside", () => {
    expect(fitActivity(days(3), { width: 560, height: 400 }, H).lines).toBe(1);
  });

  it("never says 1 more", () => {
    // Five rows under one label need 198; 28 + 4 × 34 + 32 = 196 fits four, leaving 1: show three.
    const fit = fitActivity(days(5), { width: 600, height: 196 }, H);
    expect(fit).toMatchObject({ shown: 3, more: 2 });
  });

  it("shows nothing when not even one row fits", () => {
    expect(fitActivity(days(4), { width: 600, height: 40 }, H)).toMatchObject({
      shown: 0,
      more: 0,
    });
  });
});

describe("Activity on a scoped page", () => {
  const project: KnownScope = { kind: "project", id: "b-nw", label: "Northwind" };
  const client: KnownScope = { kind: "client", id: "c-nw", label: "Northwind", entity: "company" };
  const ids = new Set(["t-in"]);

  it("keeps notices about a task in scope, or the scope itself", () => {
    const items = [
      notice({ id: "in", targetId: "t-in" }),
      notice({ id: "out", targetId: "t-out" }),
      notice({
        id: "inbox",
        targetType: "bucket",
        targetId: "inbox",
        payload: { task_id: "t-in" },
      }),
      notice({ id: "client", targetType: "company", targetId: "c-nw" }),
      notice({ id: "chat", targetType: "chat_channel", targetId: "ch" }),
    ];
    expect(scopeNotifications(items, ids, project).map((n) => n.id)).toEqual(["in", "inbox"]);
    expect(scopeNotifications(items, ids, client).map((n) => n.id)).toEqual([
      "in",
      "inbox",
      "client",
    ]);
  });

  it("keeps links with either end in scope", () => {
    const links = [
      link({ id: "to-client" }),
      link({
        id: "to-task",
        target: { type: "task", id: "t-in", label: "In", icon: null, tombstoned: false },
      }),
      link({
        id: "elsewhere",
        target: { type: "task", id: "t-out", label: "Out", icon: null, tombstoned: false },
      }),
    ];
    expect(scopeRecentLinks(links, ids, client).map((l) => l.id)).toEqual(["to-client", "to-task"]);
    expect(scopeRecentLinks(links, ids, project).map((l) => l.id)).toEqual(["to-task"]);
  });

  it("holds the task store only for an Activity tile on a scoped page", () => {
    const tile = {
      id: "a",
      type: "activity" as const,
      size: "2x2" as const,
      x: 0,
      y: 0,
      config: {},
    };
    expect(activityOnScopedPage({ version: 2, pages: [{ id: "p", widgets: [tile] }] })).toBe(false);
    expect(
      activityOnScopedPage({
        version: 2,
        pages: [{ id: "p", scope: { kind: "project", id: "b" }, widgets: [tile] }],
      }),
    ).toBe(true);
  });
});
