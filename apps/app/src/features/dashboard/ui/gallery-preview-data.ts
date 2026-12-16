// HW-5 — the sample data behind the gallery's live previews (spec trap: live
// previews use fixture data, not live sources). In the gallery's chunk, out of
// Home's first load. Dates are relative to now, so a preview always shows
// a coming day.
//
// It fills the sources most widgets read; a widget whose source isn't here
// draws its quiet empty state in the preview. Each widget block may add rows
// for its own source here.

import { boardSample } from "@/features/anw/home/board-sample";
import type { NotificationItem } from "@/features/spine/notifications";
import type { Bucket, Task, TaskQueueEntry } from "@/features/tasks/model";
import type { HabitRow } from "@/lib/runtime.types";

import {
  type DashboardData,
  loadedSource,
  makeMockDashboardData,
} from "../context/dashboard-data-context";
import { inboxSample } from "./widgets/inbox-sample";

const WS = "ws-gallery";
const PROJECT = "b-gallery";

function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function task(id: string, title: string, dueIn: number | null, position: string): Task {
  const now = new Date().toISOString();
  const due = dueIn === null ? null : day(dueIn);
  return {
    id,
    workspaceId: WS,
    creatorId: "",
    creatorUnknown: false,
    assigneeId: "",
    bucketId: PROJECT,
    parentId: null,
    title,
    description: "",
    dueDate: due,
    dueOn: due,
    scheduledAt: null,
    durationMinutes: null,
    timeSpentSeconds: 0,
    recurrence: null,
    energyLevel: null,
    priority: null,
    status: "todo",
    committedFor: null,
    commitOrder: null,
    rescheduleCount: 0,
    position,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

const BUCKET: Bucket = {
  id: PROJECT,
  workspaceId: WS,
  ownerId: "",
  name: "Website relaunch",
  isSystem: false,
  group: null,
  position: "a",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  deletedAt: null,
};

const TASKS: Task[] = [
  task("t1", "Draft the launch post", 0, "a"),
  task("t2", "Review the pricing page", 1, "b"),
  task("t3", "Send the client the timeline", 1, "c"),
  task("t4", "Book the photographer", 3, "d"),
  task("t5", "Plan the newsletter", 5, "e"),
];

function queued(taskId: string, position: string): TaskQueueEntry {
  const now = new Date().toISOString();
  return {
    id: `q-${taskId}`,
    workspaceId: WS,
    userId: "",
    taskId,
    position,
    queuedAt: now,
    updatedAt: now,
  };
}

function habit(id: string, name: string, position: string, doneDays: number[]): HabitRow {
  const now = new Date().toISOString();
  return {
    id,
    workspaceId: WS,
    name,
    emoji: "",
    position,
    checks: doneDays.map((d) => day(-d)),
    createdAt: now,
    updatedAt: now,
  };
}

function note(id: string, title: string, bodyText: string, hoursAgo: number) {
  return {
    id,
    title,
    bodyText,
    updatedAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    isArchived: false,
    publishedAt: null,
  };
}

/** HW-35: Activity's preview, a few things that happened today. */
function notice(
  id: string,
  op: string,
  who: string,
  title: string,
  minutesAgo: number,
  unread: boolean,
): NotificationItem {
  return {
    id,
    source: "spine",
    workspaceId: WS,
    targetType: "task",
    targetId: `t-${id}`,
    op,
    payload: { title },
    createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
    readAt: unread ? null : new Date().toISOString(),
    dismissedAt: null,
    actorType: "user",
    actorId: `u-${id}`,
    actorLabel: who,
  };
}

/** The sample sources every gallery preview reads. */
export function galleryPreviewData(): DashboardData {
  return makeMockDashboardData({
    workspaceId: WS,
    tasks: loadedSource({
      buckets: [BUCKET],
      tasks: TASKS,
      tags: [],
      tagLinks: [],
      taskRelations: [],
      truncated: [],
    }),
    taskQueue: loadedSource([queued("t1", "a"), queued("t2", "b"), queued("t3", "c")]),
    recentNotes: loadedSource([
      note("n1", "Launch checklist", "Copy, images, redirects and the announcement.", 1),
      note("n2", "Client call notes", "Timeline agreed; next review on Thursday.", 5),
      note("n3", "Pricing ideas", "Three plans, yearly discount, founding offer.", 26),
      note("n4", "Reading list", "Articles to read before the planning week.", 50),
    ]),
    habits: loadedSource([
      habit("h1", "Read", "a", [0, 1, 2, 4]),
      habit("h2", "Walk", "b", [1, 2, 3]),
      habit("h3", "Write", "c", [0, 2]),
    ]),
    // HW-18: Inbox's preview, a few unread and one of each other part.
    mailHome: loadedSource(inboxSample({ nowMs: Date.now(), unread: 4, back: 1, wait: 1 })),
    // HW-24: Board's preview, the studio's three agents (offered only while agents are on).
    anwBoard: loadedSource(boardSample(Date.now())),
    notifications: loadedSource([
      notice("a1", "tasks.completed", "Ana Nowak", "Homepage illustrations", 22, true),
      notice("a2", "tasks.assigned", "Kasia Mazur", "Approve the workshop agenda", 60, true),
      notice("a3", "tasks.mentioned", "Jonas Schmidt", "Send the revised scope", 180, false),
    ]),
  });
}
