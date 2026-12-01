// What the route hands the side panel (specs/mail-v3.md §10): a contact's open
// tasks, notes and meetings from their spine links, and a linked task's facts
// from the Tasks data. Pure, so the route hook stays a thin adapter.

import { taskCategoryOf, type TaskStatusCategory } from "@contracts/vocabularies";

import { taskDueDay } from "../../../lib/task-rows";
import { dayTime, shortDay } from "../reader/reader-format";
import type { SpineLinkRow } from "../ui/mail-page-wiring";
import type { MailContactDetail } from "./contact-view";
import type { MailTaskDetail } from "./task-view";

type PanelTask = {
  id: string;
  title: string;
  status: string;
  statusId?: string | null;
  statusCategory?: TaskStatusCategory | null;
  dueOn?: string | null;
  dueDate: string | null;
  bucketId: string;
  description: string;
  /** null: unassigned; "" on a task not saved yet: its creator (you). */
  assigneeId?: string | null;
};

const OPEN = (status: string) => status !== "done" && status !== "archived";

/** A task's due day as local noon ms (dueOn is the date itself since TV-D9). */
function dueMs(t: Pick<PanelTask, "dueOn" | "dueDate">): number | null {
  if (t.dueOn) {
    const ms = new Date(`${t.dueOn}T12:00:00`).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = t.dueDate ? Date.parse(t.dueDate) : Number.NaN;
  return Number.isNaN(ms) ? null : ms;
}

/** The other ends of a contact's links, by type. */
function othersOf(contactId: string, links: readonly SpineLinkRow[]) {
  return links.map((l) =>
    l.sourceType === "contact" && l.sourceId === contactId
      ? { type: l.targetType, id: l.targetId }
      : { type: l.sourceType, id: l.sourceId },
  );
}

/** The Contact view's lists: open tasks, notes and upcoming meetings linked to the contact. */
export function contactDetailFrom(input: {
  contactId: string;
  links: readonly SpineLinkRow[];
  tasks: readonly PanelTask[];
  /** Registry labels by `type:id` (note titles). */
  labels: ReadonlyMap<string, string>;
  events: readonly { id: string; title: string; startsAt: string }[];
  nowMs: number;
}): MailContactDetail {
  const others = othersOf(input.contactId, input.links);
  const ids = (types: string[]) =>
    new Set(others.filter((o) => types.includes(o.type)).map((o) => o.id));
  const taskIds = ids(["task"]);
  const eventIds = ids(["calendar_event", "event"]);
  return {
    tasks: input.tasks
      .filter((t) => taskIds.has(t.id) && OPEN(t.status))
      .map((t) => {
        const due = dueMs(t);
        return { id: t.id, title: t.title, due: due === null ? null : shortDay(due, input.nowMs) };
      }),
    notes: [...ids(["note"])].map((id) => ({
      id,
      title: input.labels.get(`note:${id}`) ?? "Note",
    })),
    meetings: input.events
      .filter((e) => eventIds.has(e.id) && Date.parse(e.startsAt) > input.nowMs)
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
      .map((e) => ({
        id: e.id,
        title: e.title || "(no title)",
        when: dayTime(Date.parse(e.startsAt), input.nowMs),
      })),
  };
}

const STATUS_WORD: Record<string, string> = {
  todo: "To do",
  in_progress: "In progress",
  done: "Done",
  archived: "Archived",
};

/** The Task view's facts for one task. */
export function taskDetailFrom(
  task: PanelTask,
  input: {
    projects: readonly { id: string; name: string; isSystem?: boolean }[];
    statuses: readonly { id: string; name: string }[];
    nowMs: number;
    /** Names the assignee: you, or a teammate by their workspace name. */
    people?: { selfId: string | null; nameOf: (userId: string) => string | null };
  },
): MailTaskDetail {
  const status =
    input.statuses.find((s) => s.id === task.statusId)?.name ??
    STATUS_WORD[task.status] ??
    task.status;
  const due = dueMs(task);
  return {
    id: task.id,
    title: task.title,
    status,
    due: due === null ? null : shortDay(due, input.nowMs),
    project: input.projects.find((p) => p.id === task.bucketId)?.name ?? null,
    notes: task.description.trim(),
    done: taskCategoryOf(task) === "done",
    assignee: assigneeOf(task.assigneeId, input.people),
  };
}

/** The Task view's assignee: you (a task not saved yet is its creator's, so yours), a
 *  teammate by name, or null when unassigned or unknown. */
function assigneeOf(
  id: string | null | undefined,
  people: { selfId: string | null; nameOf: (userId: string) => string | null } | undefined,
): MailTaskDetail["assignee"] {
  if (id === undefined || id === null || !people) return null;
  if (id === "" || id === people.selfId) return { name: "You", you: true };
  return { name: people.nameOf(id) ?? "Teammate", you: false };
}

/** Today's open tasks by their due date (dueOn since TV-D9; dueDate is an instant). */
export function isDueOn(task: Pick<PanelTask, "dueOn" | "dueDate" | "status">, date: string) {
  // The shared local-day reading (HV-15 509-4): never the instant's UTC day.
  return OPEN(task.status) && taskDueDay(task) === date;
}
