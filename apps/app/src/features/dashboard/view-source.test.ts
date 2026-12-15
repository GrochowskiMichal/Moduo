// HW-15 · W37 View (specs/home-widgets.md): the widget's source in its config,
// what the data context reads for it, where its title and ⌘-click go, and the
// rows each source shapes: a Tasks view or place drawn with Tasks' row, the
// "by urgency" face's four boxes, and a Chat channel's newest messages.

import { describe, expect, it } from "@rstest/core";

import { chatViewRows } from "@/features/chat/home/view";
import type { ChatMessage, ChatPerson } from "@/features/chat/model";
import { makeTask } from "@/features/tasks/helpers";
import { urgencyBoxes, viewTaskRows } from "@/features/tasks/home-view";
import type {
  Bucket,
  Task,
  TaskQueueEntry,
  TasksModuleBundle,
  TaskWaitingEntry,
} from "@/features/tasks/model";
import type { TaskView } from "@/features/tasks/views";

import type { DashboardLayout, WidgetInstance } from "./engine/types";
import {
  decodeViewSource,
  encodeViewSource,
  readViewSource,
  viewFaceOf,
  viewModuleLink,
  viewNeeds,
  viewSourcePatch,
} from "./view-source";

const ME = "u-me";
const OLA = "u-ola";
// Wednesday, Oct 14 2026, 10:00 local.
const NOW = new Date(2026, 9, 14, 10, 0, 0);
const day = (d: number) => new Date(2026, 9, d).toISOString();

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "b1", title: id, position: id }),
    id,
    creatorId: ME,
    assigneeId: ME,
    statusCategory: "todo",
    ...over,
  };
}

const bucket = (id: string, name: string, over: Partial<Bucket> = {}): Bucket => ({
  id,
  workspaceId: "w1",
  ownerId: ME,
  name,
  isSystem: false,
  group: null,
  position: id,
  color: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  deletedAt: null,
  ...over,
});

const view = (id: string, over: Partial<TaskView> = {}): TaskView => ({
  id,
  workspaceId: "w1",
  ownerId: ME,
  name: "Invoices to send",
  scope: "all",
  projectId: null,
  filters: [],
  display: {},
  shared: false,
  position: 1,
  seed: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  deletedAt: null,
  ...over,
});

function bundle(tasks: Task[], buckets: Bucket[] = BUCKETS): TasksModuleBundle {
  return { buckets, tasks, tags: [], tagLinks: [], taskRelations: [], truncated: [] };
}

const INBOX = bucket("inbox", "Inbox", { isSystem: true });
const BUCKETS = [INBOX, bucket("b1", "Northwind"), bucket("b2", "Admin")];

function widget(id: string, config: Record<string, unknown>, type = "view"): WidgetInstance {
  return { id, type: type as WidgetInstance["type"], size: "2x2", x: 0, y: 0, config };
}

function layoutOf(widgets: WidgetInstance[]): DashboardLayout {
  return { version: 2, pages: [{ id: "p1", widgets }] } as unknown as DashboardLayout;
}

describe("tasks and chat sources: the config", () => {
  it("reads an unset widget, each known source, and keeps a kind it doesn't know", () => {
    expect(readViewSource({})).toEqual({ state: "unset" });
    expect(readViewSource({ source: { kind: "tasks-view" } })).toEqual({ state: "unset" });
    expect(readViewSource({ source: { kind: "tasks-view", viewId: "v1" } })).toEqual({
      state: "known",
      source: { kind: "tasks-view", viewId: "v1" },
    });
    expect(readViewSource({ source: { kind: "tasks-place", place: "mine" } })).toEqual({
      state: "known",
      source: { kind: "tasks-place", place: "mine" },
    });
    expect(readViewSource({ source: { kind: "chat-channel", channelId: "c1" } })).toEqual({
      state: "known",
      source: { kind: "chat-channel", channelId: "c1" },
    });
    // A newer client's source (HW-15b's Notes folder, say): kept, never "unset".
    expect(readViewSource({ source: { kind: "notes-folder", folderId: "f1" } })).toEqual({
      state: "unknown",
    });
  });

  it("writes a source as one config patch and round-trips the picker's value", () => {
    const sources = [
      { kind: "tasks-view", viewId: "v1" },
      { kind: "tasks-place", place: "b1" },
      { kind: "chat-channel", channelId: "c1" },
    ] as const;
    for (const s of sources) {
      expect(viewSourcePatch(s)).toEqual({ source: s });
      expect(decodeViewSource(encodeViewSource(s))).toEqual(s);
    }
    expect(decodeViewSource("nonsense")).toBeNull();
  });

  it("draws by urgency only for a Tasks source at 2×2 and 4×2", () => {
    const tasks = { kind: "tasks-view", viewId: "v1" } as const;
    const chat = { kind: "chat-channel", channelId: "c1" } as const;
    expect(viewFaceOf({ face: "urgency" }, tasks, "2x2")).toBe("urgency");
    expect(viewFaceOf({ face: "urgency" }, tasks, "4x2")).toBe("urgency");
    expect(viewFaceOf({ face: "urgency" }, tasks, "2x1")).toBe("list");
    expect(viewFaceOf({ face: "urgency" }, tasks, "4x4")).toBe("list");
    expect(viewFaceOf({ face: "urgency" }, chat, "2x2")).toBe("list");
    expect(viewFaceOf({}, tasks, "2x2")).toBe("list");
  });

  it("reads only what the placed View widgets' sources need", () => {
    const none = viewNeeds(layoutOf([widget("f", {}, "focus")]));
    expect(none).toEqual({ any: false, tasks: false, chatChannelIds: [] });
    const unset = viewNeeds(layoutOf([widget("v", {})]));
    expect(unset).toEqual({ any: true, tasks: false, chatChannelIds: [] });
    const both = viewNeeds(
      layoutOf([
        widget("a", { source: { kind: "chat-channel", channelId: "c2" } }),
        widget("b", { source: { kind: "tasks-place", place: "mine" } }),
        widget("c", { source: { kind: "chat-channel", channelId: "c1" } }),
        widget("d", { source: { kind: "chat-channel", channelId: "c2" } }),
      ]),
    );
    expect(both).toEqual({ any: true, tasks: true, chatChannelIds: ["c1", "c2"] });
  });

  it("sends the title and ⌘-click to the source's own module", () => {
    expect(viewModuleLink({ source: { kind: "tasks-view", viewId: "v1" } })).toEqual({
      route: "/tasks",
      search: { place: "view:v1" },
      module: "Tasks",
    });
    expect(viewModuleLink({ source: { kind: "tasks-place", place: "b1" } })).toEqual({
      route: "/tasks",
      search: { place: "b1" },
      module: "Tasks",
    });
    expect(viewModuleLink({ source: { kind: "chat-channel", channelId: "c1" } })).toEqual({
      route: "/chat",
      search: { c: "c1" },
      module: "Chat",
    });
    expect(viewModuleLink({})).toBeNull();
  });
});

describe("tasks and chat sources: a Tasks view or place", () => {
  const base = {
    queue: [] as TaskQueueEntry[],
    waiting: [] as TaskWaitingEntry[],
    userId: ME,
    now: NOW,
  };

  it("draws a saved view's tasks with its name, through its Filter", () => {
    const tasks = [
      task("due-today", { dueDate: day(14) }),
      task("due-later", { dueDate: day(30) }),
      task("theirs", { dueDate: day(14), assigneeId: OLA }),
    ];
    const v = view("v1", {
      name: "Today",
      scope: "mine",
      filters: [{ dimension: "due", operator: "any_of", values: ["today", "earlier"] }],
    });
    const out = viewTaskRows({
      ...base,
      source: { kind: "tasks-view", viewId: "v1" },
      bundle: bundle(tasks),
      views: [v],
    });
    expect(out?.name).toBe("Today");
    expect(out?.rows.map((r) => r.task.id)).toEqual(["due-today"]);
    expect(out?.rows[0]).toMatchObject({ project: "Northwind", done: false, when: "Today" });
  });

  it("leaves out done, Won't do, the Inbox and listed subtasks, as Tasks' All does", () => {
    const tasks = [
      task("open", { position: "1" }),
      task("done", { position: "2", status: "done", statusCategory: "done" }),
      task("wont", { position: "3", status: "archived", statusCategory: "wont_do" }),
      task("inboxed", { position: "4", bucketId: "inbox" }),
      task("child", { position: "5", parentId: "open" }),
      task("admin", { position: "6", bucketId: "b2" }),
    ];
    const out = viewTaskRows({
      ...base,
      source: { kind: "tasks-place", place: "all" },
      bundle: bundle(tasks),
      views: [],
    });
    expect(out?.name).toBe("All");
    expect(out?.rows.map((r) => r.task.id)).toEqual(["open", "admin"]);
  });

  it("lets a project's own Done status through when the view filters on it (MOD-240)", () => {
    const shipped = {
      id: "st-shipped",
      workspaceId: "w1",
      projectId: "b1",
      category: "done" as const,
      name: "Shipped",
      position: 1,
      hidden: false,
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
    };
    const tasks = [
      task("open"),
      task("shipped", { status: "done", statusCategory: "done", statusId: "st-shipped" }),
    ];
    const v = view("v1", {
      scope: "project",
      projectId: "b1",
      filters: [{ dimension: "status", operator: "any_of", values: ["st-shipped"] }],
    });
    const out = viewTaskRows({
      ...base,
      source: { kind: "tasks-view", viewId: "v1" },
      bundle: { ...bundle(tasks), statuses: [shipped] },
      views: [v],
    });
    expect(out?.rows.map((r) => r.task.id)).toEqual(["shipped"]);
  });

  it("names a project place by its project and lists only its tasks", () => {
    const tasks = [task("a"), task("b", { bucketId: "b2" })];
    const out = viewTaskRows({
      ...base,
      source: { kind: "tasks-place", place: "b2" },
      bundle: bundle(tasks),
      views: [],
    });
    expect(out?.name).toBe("Admin");
    expect(out?.rows.map((r) => r.task.id)).toEqual(["b"]);
  });

  it("reads a Waiting view through the Waiting on entries", () => {
    const tasks = [task("waits"), task("free")];
    const waiting: TaskWaitingEntry[] = [
      {
        id: "w1",
        workspaceId: "w1",
        taskId: "waits",
        kind: "person",
        ref: OLA,
        label: null,
        since: day(10),
        createdBy: ME,
        updatedAt: day(10),
      },
    ];
    const v = view("v2", {
      name: "Waiting",
      filters: [{ dimension: "waiting", operator: "is", values: ["any"] }],
    });
    const out = viewTaskRows({
      ...base,
      waiting,
      source: { kind: "tasks-view", viewId: "v2" },
      bundle: bundle(tasks),
      views: [v],
    });
    expect(out?.rows.map((r) => r.task.id)).toEqual(["waits"]);
  });

  it("follows the view's order", () => {
    const tasks = [
      task("late", { position: "1", dueDate: day(20) }),
      task("soon", { position: "2", dueDate: day(15) }),
      task("none", { position: "3" }),
    ];
    const v = view("v3", { display: { order: "due" } });
    const out = viewTaskRows({
      ...base,
      source: { kind: "tasks-view", viewId: "v3" },
      bundle: bundle(tasks),
      views: [v],
    });
    expect(out?.rows.map((r) => r.task.id)).toEqual(["soon", "late", "none"]);
  });

  it("keeps a task checked here in its place, struck through (H27 a)", () => {
    const tasks = [
      task("a", { position: "1" }),
      task("b", { position: "2", status: "done", statusCategory: "done" }),
      task("c", { position: "3" }),
    ];
    const out = viewTaskRows({
      ...base,
      source: { kind: "tasks-place", place: "all" },
      bundle: bundle(tasks),
      views: [],
      checked: new Map([["b", 1]]),
    });
    expect(out?.rows.map((r) => [r.task.id, r.done])).toEqual([
      ["a", false],
      ["b", true],
      ["c", false],
    ]);
  });

  it("is null when the saved view or the project is gone", () => {
    const common = { ...base, bundle: bundle([task("a")]) };
    expect(
      viewTaskRows({ ...common, source: { kind: "tasks-view", viewId: "gone" }, views: [] }),
    ).toBeNull();
    expect(
      viewTaskRows({
        ...common,
        source: { kind: "tasks-view", viewId: "v1" },
        views: [view("v1", { deletedAt: day(13) })],
      }),
    ).toBeNull();
    expect(
      viewTaskRows({ ...common, source: { kind: "tasks-place", place: "b9" }, views: [] }),
    ).toBeNull();
  });
});

describe("tasks and chat sources: by urgency", () => {
  it("sorts the list into Now, Schedule, Hand off and Later, in the list's order", () => {
    const tasks = [
      task("urgent-important", { position: "1", priority: "high", dueDate: day(14) }),
      task("important", { position: "2", priority: "medium", dueDate: day(20) }),
      task("urgent", { position: "3", priority: "low", dueDate: day(15) }),
      task("late", { position: "4", dueDate: day(10) }),
      task("neither", { position: "5" }),
      task("high-undated", { position: "6", priority: "high" }),
    ];
    const out = viewTaskRows({
      queue: [],
      waiting: [],
      userId: ME,
      now: NOW,
      source: { kind: "tasks-place", place: "all" },
      bundle: bundle(tasks),
      views: [],
    });
    const boxes = urgencyBoxes(out?.rows ?? [], NOW);
    expect(boxes.map((b) => [b.key, b.name, b.rows.map((r) => r.task.id)])).toEqual([
      ["now", "Now", ["urgent-important"]],
      ["schedule", "Schedule", ["important", "high-undated"]],
      ["handoff", "Hand off", ["urgent", "late"]],
      ["later", "Later", ["neither"]],
    ]);
  });
});

describe("tasks and chat sources: a Chat channel", () => {
  const person = (userId: string, name: string): ChatPerson => ({
    userId,
    name,
    avatarUrl: null,
    role: null,
  });
  const people = [person("u-jonas", "Jonas Schmidt"), person("u-ana", "Ana Nowak")];
  const message = (id: string, over: Partial<ChatMessage> = {}): ChatMessage =>
    ({
      id,
      workspaceId: "w1",
      channelId: "c1",
      parentId: null,
      replyToId: null,
      kind: "message",
      event: null,
      formatVersion: 2,
      authorId: "u-jonas",
      authorKind: "user",
      authorLabel: null,
      body: `Message ${id}`,
      mentionedUserIds: [],
      mentionedTeamIds: [],
      mentionsEveryone: false,
      reactions: {},
      replyCount: 0,
      lastReplyAt: null,
      replyUserIds: [],
      wrappedAt: null,
      wrappedBy: null,
      settledId: null,
      reopenedAt: null,
      reopenedBy: null,
      pinnedAt: null,
      pinnedBy: null,
      decisionAt: null,
      decisionBy: null,
      editedAt: null,
      deletedAt: null,
      clientId: null,
      createdAt: "2026-10-14T08:00:00Z",
      updatedAt: "2026-10-14T08:00:00Z",
      ...over,
    }) as ChatMessage;

  it("lists the newest messages first, with who wrote them and their words", () => {
    // `page()` answers oldest first.
    const messages = [
      message("m1", { createdAt: "2026-10-14T08:00:00Z", authorId: "u-ana" }),
      message("m2", { createdAt: "2026-10-14T09:00:00Z" }),
    ];
    const rows = chatViewRows({ messages, people });
    expect(rows.map((r) => [r.id, r.who, r.whoId, r.text, r.at])).toEqual([
      ["m2", "Jonas Schmidt", "u-jonas", "Message m2", "2026-10-14T09:00:00Z"],
      ["m1", "Ana Nowak", "u-ana", "Message m1", "2026-10-14T08:00:00Z"],
    ]);
  });

  it("leaves out server lines, deleted messages and a wrapped chain's replies", () => {
    const messages = [
      message("root", { createdAt: "2026-10-14T08:00:00Z", wrappedAt: "2026-10-14T09:30:00Z" }),
      message("reply", { createdAt: "2026-10-14T08:30:00Z", parentId: "root" }),
      message("moved", { createdAt: "2026-10-14T08:40:00Z", kind: "event" }),
      message("gone", { createdAt: "2026-10-14T08:50:00Z", deletedAt: "2026-10-14T09:00:00Z" }),
      message("last", { createdAt: "2026-10-14T09:00:00Z" }),
    ];
    expect(chatViewRows({ messages, people }).map((r) => r.id)).toEqual(["last", "root"]);
  });

  it("keeps a reply posted after the wrap-up, as Chat does (CH54)", () => {
    const messages = [
      message("root", { createdAt: "2026-10-14T08:00:00Z", wrappedAt: "2026-10-14T09:00:00Z" }),
      message("before", { createdAt: "2026-10-14T08:30:00Z", parentId: "root" }),
      message("after", { createdAt: "2026-10-14T09:30:00Z", parentId: "root" }),
    ];
    expect(chatViewRows({ messages, people }).map((r) => r.id)).toEqual(["after", "root"]);
  });

  it("names someone no longer in the workspace as a former member", () => {
    const rows = chatViewRows({ messages: [message("m1", { authorId: "u-left" })], people });
    expect(rows[0]?.who).toBe("Former member");
  });
});
