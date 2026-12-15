// HW-20 — W14 Waiting on's pure rules (specs/home-widgets.md, studio-group2.js
// `waitingW`): where the ball is in someone else's court. Tasks that wait on
// someone or something (a Waiting on… entry, which Hand off writes too) and
// mail you asked to be reminded about when nobody replies, oldest first, each
// with its age. Its own file so the first-load bundle doesn't carry it (the
// widget's chunk does). Pure: no React, no IO.

import { isOpenTask } from "@contracts/vocabularies";

import type { Task, TaskWaitingEntry } from "./model";

/** One mail thread whose "Remind me if no reply" is armed (from the desktop mail engine). */
export type WaitingMail = {
  threadId: string;
  subject: string;
  /** Who you wrote to (the reply you're waiting for comes from them). */
  who: string;
  /** Their address: keys the avatar's colour. */
  whoEmail: string | null;
  /** When you wrote (the conversation's newest message), epoch ms. */
  sinceMs: number;
  /** When the reminder is due, epoch ms: Got it's Undo sets it again. */
  dueMs?: number;
};

export type WaitingOnKind = "task" | "mail";

/** One row of Waiting on. */
export type WaitingOnItem = {
  /** Unique across kinds: "task:<id>", "mail:<thread>". */
  key: string;
  kind: WaitingOnKind;
  /** The task's id or the mail thread's. */
  id: string;
  /** The task's title or the mail's subject. */
  what: string;
  /** Who or what it waits on, in words. */
  who: string;
  /** Keys the avatar's colour: the first person waited on, or the address; null for none. */
  whoId: string | null;
  /** Where it is: "Waiting on, Website relaunch", "Mail, sent by you". */
  where: string;
  /** When the wait began, epoch ms. */
  sinceMs: number;
  /** A task's Waiting on… entries, oldest first: Got it clears them. */
  entryIds: readonly string[];
};

/** What Waiting on shows (its settings). */
export type WaitingOnInclude = { tasks?: boolean; mail?: boolean };

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

const bytewise = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A wait in words: the person, the text, or what kind of thing it is. */
function waitName(entry: TaskWaitingEntry, personName: (id: string) => string | null): string {
  if (entry.kind === "person") return (entry.ref && personName(entry.ref)) || "A former member";
  if (entry.kind === "text") return entry.label?.trim() || "Something";
  return entry.kind === "email" ? "An email" : "An agent";
}

type WaitingInput = {
  tasks: readonly Task[];
  waiting: readonly TaskWaitingEntry[];
  me: string | null;
  personName: (id: string) => string | null;
  /** Project id → name, for the projects the reader can see. */
  projectNames: ReadonlyMap<string, string>;
  mail?: readonly WaitingMail[];
  include?: WaitingOnInclude;
  minDays?: number;
  nowMs: number;
};

function groupByTask(waiting: readonly TaskWaitingEntry[]): Map<string, TaskWaitingEntry[]> {
  const byTask = new Map<string, TaskWaitingEntry[]>();
  for (const w of waiting) {
    const list = byTask.get(w.taskId);
    if (list) list.push(w);
    else byTask.set(w.taskId, [w]);
  }
  return byTask;
}

/** A task's row when it waits and it's mine (assigned to me, or I put a wait on it). */
function taskRow(
  task: Task,
  waits: readonly TaskWaitingEntry[] | undefined,
  input: WaitingInput & { me: string },
): WaitingOnItem | null {
  if (!waits || task.deletedAt || !isOpenTask(task) || task.id.startsWith("tmp-")) return null;
  if (task.assigneeId !== input.me && !waits.some((w) => w.createdBy === input.me)) return null;
  const sorted = [...waits].sort((a, b) => bytewise(a.since, b.since) || bytewise(a.id, b.id));
  const since = Date.parse(sorted[0].since);
  const project = input.projectNames.get(task.bucketId);
  return {
    key: `task:${task.id}`,
    kind: "task",
    id: task.id,
    what: task.title,
    who: sorted.map((w) => waitName(w, input.personName)).join(", "),
    whoId: sorted.find((w) => w.kind === "person")?.ref ?? null,
    where: project ? `Waiting on, ${project}` : "Waiting on",
    sinceMs: Number.isNaN(since) ? input.nowMs : since,
    entryIds: sorted.map((w) => w.id),
  };
}

function mailRow(m: WaitingMail): WaitingOnItem {
  return {
    key: `mail:${m.threadId}`,
    kind: "mail",
    id: m.threadId,
    what: m.subject,
    who: m.who,
    whoId: m.whoEmail,
    where: "Mail, sent by you",
    sinceMs: m.sinceMs,
    entryIds: [],
  };
}

/**
 * Waiting on's rows, oldest first:
 * - an open task (saved, not deleted) with a Waiting on… entry, when I put a
 *   wait on it or it's assigned to me; one row per task, naming every wait in
 *   order, aged from the oldest;
 * - each mail thread waiting for a reply (desktop only: the caller passes none
 *   on the web).
 * `include` leaves tasks or mail out; `minDays` keeps only what has waited at
 * least that many days.
 */
export function waitingOnForHome(input: WaitingInput): WaitingOnItem[] {
  const { me, nowMs } = input;
  if (!me) return [];
  const rows: WaitingOnItem[] = [];
  if (input.include?.tasks !== false) {
    const byTask = groupByTask(input.waiting);
    for (const task of input.tasks) {
      const row = taskRow(task, byTask.get(task.id), { ...input, me });
      if (row) rows.push(row);
    }
  }
  if (input.include?.mail !== false) rows.push(...(input.mail ?? []).map(mailRow));
  const minMs = Math.max(0, input.minDays ?? 0) * DAY_MS;
  return (
    rows
      // "Any time" keeps everything, a wait from a clock a little ahead of ours too.
      .filter((r) => minMs === 0 || nowMs - r.sinceMs >= minMs)
      .sort((a, b) => a.sinceMs - b.sinceMs || bytewise(a.what, b.what) || bytewise(a.key, b.key))
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** How long it has waited: "Just now", "20 min", "4 hours", "1 day", "8 days". */
export function waitingAge(sinceMs: number, nowMs: number): string {
  const ms = Math.max(0, nowMs - sinceMs);
  if (ms < MINUTE_MS) return "Just now";
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min`;
  if (ms < DAY_MS) return plural(Math.floor(ms / HOUR_MS), "hour", "hours");
  return plural(Math.floor(ms / DAY_MS), "day", "days");
}

/** A row and whether it was got this visit (drawn struck through). */
export type WaitingOnRow = { item: WaitingOnItem; done: boolean };

/**
 * Got it keeps a row in its place, struck through, until you leave Home (H27
 * a). A got row leaves the list once its wait is cleared, so its copy is held
 * (`held`) and put back at the row it was got at (`got`: key → row index);
 * one still in the list is marked where it is. A key with no held copy draws
 * nothing.
 */
export function keepGotIt(
  items: readonly WaitingOnItem[],
  got: ReadonlyMap<string, number>,
  held: ReadonlyMap<string, WaitingOnItem>,
): WaitingOnRow[] {
  const rows: WaitingOnRow[] = items.map((item) => ({ item, done: got.has(item.key) }));
  const present = new Set(items.map((i) => i.key));
  const back = [...got]
    .filter(([key]) => !present.has(key) && held.has(key))
    .sort((a, b) => a[1] - b[1]);
  for (const [key, index] of back) {
    const item = held.get(key) as WaitingOnItem;
    rows.splice(Math.min(index, rows.length), 0, { item, done: true });
  }
  return rows;
}
