// HW-48 — W25 Project progress on Home (specs/home-widgets.md): one project's
// open work against its done work, what's due next, and the "time against
// done" face (the share of the project's time gone over the share of its work
// done). Pure: the Home tile, its expanded view and the tests read it.
//
// The counts are the project's own (`projectFacts`, as the project overview
// counts them): Backlog and Won't do stay out, subtasks count as tasks, so
// open plus done is the total. It's the project's work, not only yours.
//
// Split out of `home.ts`, whose test file is at the 32 KB ratchet.

import { isOpenTask } from "@contracts/vocabularies";

import { localDayOf } from "../../lib/task-rows";
import { type FocusRow, homeTaskRow } from "./home";
import type { Bucket, Task, TasksModuleBundle } from "./model";
import { projectFacts } from "./project-overview";

const bytewise = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** "2026-10-14" → days since the epoch, in calendar days (no clock or DST in it). */
function epochDay(key: string | null | undefined): number | null {
  const m = key ? /^(\d{4})-(\d{2})-(\d{2})/.exec(key) : null;
  if (!m) return null;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

/** Where a project's rows are: live, or archived (still shown, as HW-6 follows it). */
export type ProgressLookup =
  | { state: "found"; project: Bucket; tasks: readonly Task[]; archived: boolean }
  | { state: "missing" };

/** Find a project in the reader's copy: its live row, else its archived one. */
export function findProgressProject(bundle: TasksModuleBundle, projectId: string): ProgressLookup {
  const live = bundle.buckets.find((b) => b.id === projectId && !b.deletedAt);
  if (live) return { state: "found", project: live, tasks: bundle.tasks, archived: false };
  const archived = (bundle.archivedBuckets ?? []).find((b) => b.id === projectId && !b.deletedAt);
  if (archived) {
    return { state: "found", project: archived, tasks: bundle.archivedTasks ?? [], archived: true };
  }
  return { state: "missing" };
}

/** The time face's two shares, as whole per cents, and how far done runs from the time. */
export type TimeAgainstDone = {
  /** The share of the project's days gone, start to target. */
  timePct: number;
  /** The share of its work done. */
  donePct: number;
  /** Days done runs behind the time gone (negative: ahead). */
  lagDays: number;
  /** Today is past the target day. */
  past: boolean;
};

export type ProjectProgress = {
  projectId: string;
  name: string;
  /** The project's label hue for its dot, or null (neutral). */
  color: string | null;
  archived: boolean;
  open: number;
  done: number;
  total: number;
  /** Done over total, a whole per cent (0 with no work). */
  pct: number;
  /** Open tasks with a due date, soonest first (late ones first of all). */
  next: FocusRow[];
  /** The time face's numbers; null without a target date. */
  time: TimeAgainstDone | null;
};

/** Untimed after timed, then by time. */
function byDueTime(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return bytewise(a, b);
}

type Dated = { task: Task; day: number };

/** A project's open tasks with a due day, soonest first: day, time (untimed last), title. */
export function nextDue(tasks: readonly Task[], projectId: string): Task[] {
  const dated: Dated[] = [];
  for (const task of tasks) {
    if (task.deletedAt || task.bucketId !== projectId || !isOpenTask(task)) continue;
    const day = epochDay(task.dueOn ?? localDayOf(task.dueDate));
    if (day !== null) dated.push({ task, day });
  }
  return dated
    .sort(
      (a, b) =>
        a.day - b.day ||
        byDueTime(a.task.dueTime ?? null, b.task.dueTime ?? null) ||
        bytewise(a.task.title, b.task.title) ||
        bytewise(a.task.id, b.task.id),
    )
    .map((d) => d.task);
}

const clampPct = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

/**
 * The time face (H75 a, the studio's "time against done"): the days gone from
 * the project's start (its start date, else the day it was made) to its
 * target date, against the share of work done. Null without a target date.
 */
export function timeAgainstDone(
  project: Pick<Bucket, "startsOn" | "targetOn" | "createdAt">,
  donePct: number,
  today: string,
): TimeAgainstDone | null {
  const end = epochDay(project.targetOn);
  const start = epochDay(project.startsOn ?? localDayOf(project.createdAt));
  const now = epochDay(today);
  if (end === null || now === null) return null;
  const from = start === null || start > end ? end : start;
  const span = end - from;
  const timePct = span <= 0 ? (now >= end ? 100 : 0) : clampPct(((now - from) / span) * 100);
  const lagDays = Math.round(((timePct - donePct) / 100) * Math.max(span, 1));
  return { timePct, donePct, lagDays, past: now > end };
}

/** One project's progress, or null when the project isn't in the reader's copy. */
export function projectProgress(input: {
  bundle: TasksModuleBundle;
  projectId: string;
  /** The local day (`useToday`), for the time face. */
  today: string;
  now: Date;
}): ProjectProgress | null {
  const found = findProgressProject(input.bundle, input.projectId);
  if (found.state === "missing") return null;
  const { project, tasks } = found;
  const facts = projectFacts(tasks, project.id);
  const done = facts.done;
  const total = facts.total;
  const pct = total > 0 ? clampPct((done / total) * 100) : 0;
  const bucketOf = new Map([[project.id, project]]);
  return {
    projectId: project.id,
    name: project.name,
    color: project.color ?? null,
    archived: found.archived,
    open: total - done,
    done,
    total,
    pct,
    // "Next due" says the due date, even when the task is scheduled sooner.
    next: nextDue(tasks, project.id).map((t) => ({
      ...homeTaskRow({ ...t, scheduledAt: null }, bucketOf, input.now, false),
      task: t,
    })),
    time: timeAgainstDone(project, pct, input.today),
  };
}

/**
 * The project a tile shows: its own pick, else the page's project (HW-6).
 * A client's, person's or tag's page asks for a pick.
 */
export function progressProjectId(
  pick: string | null,
  scope: { kind: string; id: string } | null,
): string | null {
  if (pick) return pick;
  return scope?.kind === "project" ? scope.id : null;
}

/** The caption beside the open count: "open, 7 of 20 done"; at 1×1 "open, 7 done". */
export function openCaption(p: Pick<ProjectProgress, "done" | "total">, short: boolean): string {
  return short ? `open, ${p.done} done` : `open, ${p.done} of ${p.total} done`;
}

const NUMBER_WORDS = [
  "",
  "a",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

function counted(n: number, one: string, many: string): string {
  const word = NUMBER_WORDS[n] ?? String(n);
  return n === 1 ? `${word} ${one}` : `${word} ${many}`;
}

/** A gap in days as the studio says it: "a day", "three days", "two weeks", "four months". */
export function spokenGap(days: number): string {
  const d = Math.max(1, Math.round(Math.abs(days)));
  if (d < 7) return counted(d, "day", "days");
  if (d < 60) return counted(Math.round(d / 7), "week", "weeks");
  return counted(Math.round(d / 30), "month", "months");
}

/** Within this many points the two bars keep pace (agent's choice). */
export const PACE_POINTS = 5;

/**
 * The time face's line: "Done runs about two weeks behind the time gone"
 * (wide, from 300 px inside), "Done is behind the time" (narrow). The frames
 * drew only "behind"; ahead, on pace, past the target and all done are the
 * agent's words.
 */
export function timeDoneLine(time: TimeAgainstDone, open: number, wide: boolean): string {
  if (open === 0) return "All done";
  if (time.past) return wide ? "The target date has passed" : "Past the target";
  const gap = time.timePct - time.donePct;
  if (gap >= PACE_POINTS && time.lagDays >= 1) {
    return wide
      ? `Done runs about ${spokenGap(time.lagDays)} behind the time gone`
      : "Done is behind the time";
  }
  if (gap <= -PACE_POINTS && time.lagDays <= -1) {
    return wide
      ? `Done runs about ${spokenGap(time.lagDays)} ahead of the time gone`
      : "Done is ahead of the time";
  }
  return wide ? "Done keeps pace with the time gone" : "Done keeps pace";
}
