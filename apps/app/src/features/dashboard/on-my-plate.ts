// HW-21 — On my plate (W15, specs/home-widgets.md, studio-group2.js `plateW`):
// what waits on you, oldest first. An item stays only until you answer it
// (REPLAN §13.3); Activity is what happened. It ships from the data that
// exists (assumption 17); mail that needs your reply is later work in Mail.
// Pure: the widget passes what the dashboard's sources hold.
//
// What counts, and when it leaves (agent's choices, deferred):
// - Handed to you: a task's "waiting on" entry naming you, put there by
//   someone else (`tasks_handoff`). It clears itself when you comment, so it
//   leaves when you answer; it also leaves when the task closes.
// - Assigned to you: someone's `tasks.assigned` notice, for each task it names
//   (a grouped notice names several in `task_ids`) that's open and still
//   yours. It leaves once you take the task in (your Focus, planned for today
//   or later, started), or clear the notice from the bell. Reading the bell
//   isn't answering: a read notice stays. A calendar time doesn't count: the
//   assigner may have set it.
// - Mentioned you in a task, a comment on a task you're on: their notices,
//   until you clear them from the bell or the task closes. A comment asks for
//   a reply; "your task" when you made it or it's yours.
// - Chat waiting for you: your open Catch up items that ask something of you
//   (a direct message, a mention of you or your team, a reply in your chain),
//   in Catch up's words. They leave as they do in Catch up (Done, reading the
//   chain). Broadcasts (everyone, announcements, every message) and quiet
//   lines stay in Catch up.
// One row per task (its oldest reason). Ages come from when the item started
// waiting on you.

import { isOpenTask, taskCategoryOf } from "@contracts/vocabularies";

import { channelLabel } from "@/features/chat/home/view";
import { messageTree } from "@/features/chat/markup-v2/cache";
import { toExcerptText } from "@/features/chat/markup-v2/text";
import { DI_TYPE } from "@/features/chat/markup-v2/types";
import type { ChatCatchupItem } from "@/features/chat/model";
import { authorName } from "@/features/chat/stream/author";
import type { NotificationItem } from "@/features/spine/notifications";
import {
  isUnsavedTaskId,
  type Task,
  type TaskQueueEntry,
  type TaskWaitingEntry,
} from "@/features/tasks/model";

import { PLATE_CHAT_REASONS, type PlateChatData } from "./plate-source";

export type { PlateChatData } from "./plate-source";

export type PlateKind = "task" | "comment" | "chat";

/** Where a row goes: its task, or the message in its conversation. */
export type PlateTarget =
  { type: "task"; id: string } | { type: "chat"; channelId: string; messageId: string | null };

export type PlateItem = {
  /** "task:<id>" or "chat:<Catch up item id>". */
  key: string;
  kind: PlateKind;
  /** The task's title or the message's words. */
  what: string;
  /** Who it's from. */
  who: string;
  /** Their user id, for the avatar (null: an app or someone we can't name). */
  whoId: string | null;
  /** Why it's yours: "Handed to you, Website relaunch", "Mentioned you, #design". */
  why: string;
  /** When it started waiting on you (ms). */
  sinceMs: number;
  /** Its one action. */
  action: "Reply" | "Open";
  target: PlateTarget;
};

/** The parts of a bell notice the plate reads. */
export type PlateNotice = Pick<
  NotificationItem,
  | "id"
  | "op"
  | "targetType"
  | "targetId"
  | "actorType"
  | "actorId"
  | "actorLabel"
  | "payload"
  | "createdAt"
  | "readAt"
  | "dismissedAt"
>;

/** How the plate says the Catch up reasons it reads (`PLATE_CHAT_REASONS`). */
const CHAT_WHY: Partial<Record<ChatCatchupItem["reason"], string>> = {
  dm: "Sent you a message",
  mention: "Mentioned you",
  team_mention: "Mentioned your team",
  reply: "Replied in your chain",
};

const FORMER = "A former member";

const at = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
};

const withProject = (reason: string, project: string | null | undefined) =>
  project ? `${reason}, ${project}` : reason;

/** A task you can still act on: saved, live, open. */
const liveOpen = (t: Task | undefined): t is Task =>
  !!t && !t.deletedAt && !isUnsavedTaskId(t.id) && isOpenTask(t);

/** You've taken it in: it's in your Focus, planned for today or later, or started. */
function takenIn(t: Task, mineQueued: ReadonlySet<string>, today: string): boolean {
  return (
    mineQueued.has(t.id) ||
    (!!t.committedFor && t.committedFor >= today) ||
    taskCategoryOf(t) === "in_progress"
  );
}

/** The tasks an assignment notice names: its `task_ids`, else its target. */
function assignedIds(n: PlateNotice): string[] {
  const ids = n.payload.task_ids;
  if (Array.isArray(ids)) {
    const named = ids.filter((id): id is string => typeof id === "string" && id.length > 0);
    if (named.length > 0) return named;
  }
  return n.targetId ? [n.targetId] : [];
}

function noticeWho(
  n: PlateNotice,
  personName: (id: string) => string | null,
): { who: string; whoId: string | null } {
  if (n.actorId) {
    const name = personName(n.actorId);
    if (name) return { who: name, whoId: n.actorId };
  }
  if (n.actorLabel?.trim()) return { who: n.actorLabel.trim(), whoId: n.actorId ?? null };
  return { who: n.actorId ? FORMER : "Someone", whoId: n.actorId ?? null };
}

type RowBits = Pick<PlateItem, "who" | "whoId" | "why" | "sinceMs" | "action" | "kind">;

/** What the task rows read, gathered once. */
type TaskContext = {
  me: string;
  today: string;
  tasks: ReadonlyMap<string, Task>;
  mineQueued: ReadonlySet<string>;
  personName: (id: string) => string | null;
  project: (t: Task) => string | null;
  /** Keep a row if it's the task's oldest reason so far. */
  offer: (t: Task, bits: RowBits) => void;
};

/** Handed to you: a person wait naming you, put there by someone else. */
function handedRows(waiting: readonly TaskWaitingEntry[], cx: TaskContext): void {
  for (const w of waiting) {
    if (w.kind !== "person" || w.ref !== cx.me || !w.createdBy || w.createdBy === cx.me) continue;
    const t = cx.tasks.get(w.taskId);
    if (!liveOpen(t)) continue;
    cx.offer(t, {
      kind: "task",
      who: cx.personName(w.createdBy) ?? FORMER,
      whoId: w.createdBy,
      why: withProject("Handed to you", cx.project(t)),
      sinceMs: at(w.since),
      action: "Open",
    });
  }
}

/** Assigned to you: each task the notice names that's still yours and not taken in. */
function assignedRows(n: PlateNotice, cx: TaskContext): void {
  const from = noticeWho(n, cx.personName);
  for (const id of assignedIds(n)) {
    const t = cx.tasks.get(id);
    if (!liveOpen(t) || t.assigneeId !== cx.me || takenIn(t, cx.mineQueued, cx.today)) continue;
    cx.offer(t, {
      kind: "task",
      ...from,
      why: withProject("Assigned to you", cx.project(t)),
      sinceMs: at(n.createdAt),
      action: "Open",
    });
  }
}

/** How a comment or a mention on a task says why it's yours. */
function noticeWhy(
  n: PlateNotice,
  t: Task,
  cx: TaskContext,
): Omit<RowBits, "who" | "whoId" | "sinceMs"> | null {
  if (n.op === "tasks.mentioned") {
    return { kind: "task", why: withProject("Mentioned you", cx.project(t)), action: "Open" };
  }
  if (n.op === "comments.team_mention") {
    return {
      kind: "comment",
      why: withProject("Mentioned your team", cx.project(t)),
      action: "Reply",
    };
  }
  if (n.op !== "comments.add") return null;
  const yours = t.assigneeId === cx.me || t.creatorId === cx.me;
  const why = yours ? "Commented on your task" : withProject("Commented", cx.project(t));
  return { kind: "comment", why, action: "Reply" };
}

/** A mention or a comment on a task you can still act on. */
function talkRows(n: PlateNotice, cx: TaskContext): void {
  const t = n.targetId ? cx.tasks.get(n.targetId) : undefined;
  if (!liveOpen(t)) return;
  const bits = noticeWhy(n, t, cx);
  if (bits) cx.offer(t, { ...bits, ...noticeWho(n, cx.personName), sinceMs: at(n.createdAt) });
}

/** The task rows: handed, assigned, mentioned, commented; one per task, its oldest reason. */
function taskRows(input: PlateInput, me: string): PlateItem[] {
  const best = new Map<string, PlateItem>();
  const cx: TaskContext = {
    me,
    today: input.today,
    tasks: new Map(input.tasks.map((t) => [t.id, t])),
    mineQueued: new Set(input.queue.filter((q) => q.userId === me).map((q) => q.taskId)),
    personName: input.personName,
    project: (t) => input.projectNames.get(t.bucketId) ?? null,
    offer: (t, bits) => {
      const row: PlateItem = {
        key: `task:${t.id}`,
        what: t.title,
        target: { type: "task", id: t.id },
        ...bits,
      };
      const held = best.get(row.key);
      // A tie keeps the first found.
      if (!held || row.sinceMs < held.sinceMs) best.set(row.key, row);
    },
  };
  handedRows(input.waiting, cx);
  for (const n of input.notices) {
    if (n.dismissedAt || n.targetType !== "task" || (n.actorId && n.actorId === me)) continue;
    if (n.op === "tasks.assigned") assignedRows(n, cx);
    else talkRows(n, cx);
  }
  return [...best.values()];
}

/** The chat rows: your open Catch up items that ask something of you. */
function chatRows(chat: PlateChatData, anwOn: boolean): PlateItem[] {
  const people = new Map(chat.people.map((p) => [p.userId, p]));
  const channels = new Map(chat.channels.map((c) => [c.id, c]));
  const nameOf = (type: string, id: string) =>
    type === "person"
      ? `@${people.get(id)?.name ?? "former member"}`
      : type === "team"
        ? "@team"
        : type === DI_TYPE
          ? "@D.I."
          : "a linked item";
  const rowOf = (item: ChatCatchupItem): PlateItem | null => {
    const reason = CHAT_WHY[item.reason];
    if (!reason || !PLATE_CHAT_REASONS.has(item.reason) || !item.messageId) return null;
    const channel = channels.get(item.channelId);
    if (channel?.anwRoom && !anwOn) return null;
    const m = chat.messages[item.messageId];
    if (!m || m.deletedAt) return null;
    const person = m.authorId ? people.get(m.authorId) : undefined;
    const where =
      item.reason !== "dm" && channel?.kind === "channel" ? channelLabel(channel) : null;
    return {
      key: `chat:${item.id}`,
      kind: "chat",
      what: toExcerptText(messageTree(m.id, m.updatedAt, m.body), nameOf) || "Message",
      who: authorName(m, person),
      whoId: m.authorId,
      why: withProject(reason, where),
      sinceMs: at(item.createdAt),
      action: "Reply",
      target: { type: "chat", channelId: item.channelId, messageId: item.messageId },
    };
  };
  return chat.items.map(rowOf).filter((r): r is PlateItem => r !== null);
}

export type PlateInput = {
  /** The signed-in person (null: nobody, nothing to show). */
  me: string | null;
  /** Today in the reader's zone (YYYY-MM-DD): a task planned for today or later is taken in. */
  today: string;
  tasks: readonly Task[];
  /** Focus line-ups (yours says what you've taken in). */
  queue: readonly TaskQueueEntry[];
  /** "Waiting on" entries on tasks you can see. */
  waiting: readonly TaskWaitingEntry[];
  /** Your bell's notices. */
  notices: readonly PlateNotice[];
  /** Chat waiting for you (null: no Chat for this reader). */
  chat: PlateChatData | null;
  /** Agents on: the D.I. room's items count. */
  anwOn: boolean;
  personName: (id: string) => string | null;
  /** Projects you can see, by id. */
  projectNames: ReadonlyMap<string, string>;
};

/** Everything waiting on you, oldest first. */
export function onMyPlateForHome(input: PlateInput): PlateItem[] {
  const me = input.me;
  if (!me) return [];
  const rows = [...taskRows(input, me), ...(input.chat ? chatRows(input.chat, input.anwOn) : [])];
  return rows.sort((a, b) => a.sinceMs - b.sinceMs || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A source's state, as the kit's gate reads it. */
export type PlateSignal = { loading: boolean; error: boolean; updatedAt?: number | null };

/**
 * The parts' states as one (AC5): loading while any part is. The tile is a
 * first failure when every part failed with nothing kept, or when a part
 * failed with nothing kept and the rest show no rows: the tray must never
 * stand in for a failure. Otherwise rows show with "Updated" at the oldest
 * kept value of a failed part (now, when one never loaded).
 */
export function mergePlateSignals(
  parts: readonly PlateSignal[],
  shown: number,
  nowMs: number,
): PlateSignal {
  const loading = parts.some((p) => p.loading);
  const failed = parts.filter((p) => p.error);
  if (failed.length === 0) return { loading, error: false, updatedAt: null };
  const stamps = failed.map((p) => p.updatedAt).filter((n): n is number => typeof n === "number");
  const blind = stamps.length < failed.length;
  const nothingKept = stamps.length === 0 && failed.length === parts.length;
  if (nothingKept || (blind && shown === 0)) return { loading, error: true, updatedAt: null };
  return {
    loading,
    error: true,
    updatedAt: blind ? Math.min(nowMs, ...stamps) : Math.min(...stamps),
  };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long it has waited: "Just now", "20 min", "3 hours", "2 days". */
export function plateAge(sinceMs: number, nowMs: number): string {
  const ms = Math.max(0, nowMs - sinceMs);
  if (ms < MINUTE) return "Just now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    return `${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const d = Math.floor(ms / DAY);
  return `${d} ${d === 1 ? "day" : "days"}`;
}
