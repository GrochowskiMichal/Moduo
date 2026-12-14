// The task activity trail's rendering vocabulary: one quiet, factual sentence
// per intent op (docs/moduo-module-contract.md, Pillar 3). Mirrors, never
// walls — no alarm, no judgment, newest first in the detail panel.

import { formatDate } from "../../lib/time-format";
import type { Crew } from "../anw/crew-label";
import { diActorName, isDiActor } from "../spine/activity";
import { formatScheduled, PRIORITY_LABELS, STATUS_LABELS } from "./helpers";
import type { ActivityEntry, PriorityLevel, TaskStatus } from "./model";

/** Who did it — "You", the recorded display name, or a quiet fallback. */
export function activityActorName(
  entry: Pick<ActivityEntry, "actorType" | "actorId" | "actorLabel">,
  currentUserId: string | null,
  crew?: Crew,
): string {
  // A D.I.'s change (ANW-3) reads "Kestrel · Mike" (CREW-3), never "You": its id is the D.I.'s.
  if (isDiActor(entry)) return diActorName(entry, crew);
  if (entry.actorId && currentUserId && entry.actorId === currentUserId) return "You";
  if (entry.actorLabel) return entry.actorLabel;
  // Every "agent" row is Moduo's own work (MOD-149 follow-up): the mark beside it is Moduo's.
  if (entry.actorType === "agent") return "Moduo";
  if (entry.actorType === "api_key") return "An API client";
  return "Someone";
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "Jun 12" from a queue date (YYYY-MM-DD), in the one grammar. */
function formatQueueDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return formatDate(d);
}

/** How a field reads in a trail line ("edited the title and the due date"). */
const FIELD_NAMES: Record<string, string> = {
  title: "the title",
  description: "the description",
  bucket_id: "the project",
  parent_id: "the parent task",
  due_date: "the due date",
  scheduled_at: "the scheduled time",
  duration_minutes: "the estimate",
  recurrence: "the repeat",
  energy_level: "the energy",
  priority: "the priority",
  // TV-D10
  section_id: "the section",
  team_id: "the team",
  estimate_minutes: "the estimate",
};

/** `{from, to}` of one field in a tasks.update payload. */
function change(p: Record<string, unknown>, field: string): { from: unknown; to: unknown } {
  const v = p[field];
  if (v && typeof v === "object") {
    const c = v as Record<string, unknown>;
    return { from: c.from ?? null, to: c.to ?? null };
  }
  return { from: null, to: null };
}

/** One field edit (TV-D8's tasks_op_update), in plain words. */
function updateLine(p: Record<string, unknown>): string {
  const fields = Array.isArray(p.fields)
    ? p.fields.filter((f): f is string => typeof f === "string")
    : [];
  if (fields.length === 1) {
    const field = fields[0]!;
    const { to } = change(p, field);
    switch (field) {
      case "title":
        return str(to) ? `renamed this to “${str(to)}”` : "cleared the title";
      case "description":
        return "edited the description";
      case "due_date": {
        const day = str(to) ? formatDate(new Date(str(to)!)) : null;
        return day ? `set the due date to ${day}` : "cleared the due date";
      }
      case "scheduled_at": {
        const at = formatScheduled(str(to));
        return at ? `scheduled this for ${at}` : "cleared the scheduled time";
      }
      case "bucket_id": {
        const n = typeof p.subtasks_moved === "number" ? p.subtasks_moved : 0;
        // TV-U6: the project was deleted, and its open work went to an Inbox.
        if (p.reason === "project_deleted") {
          return n > 0
            ? "deleted this task's project · it moved to an Inbox with its subtasks"
            : "deleted this task's project · it moved to an Inbox";
        }
        if (n === 1) return "moved this and its subtask to another project";
        return n > 1
          ? `moved this and its ${n} subtasks to another project`
          : "moved this to another project";
      }
      case "parent_id":
        return to ? "made this a subtask" : "made this a top-level task";
      case "priority": {
        const label = PRIORITY_LABELS[str(to) as PriorityLevel];
        return label ? `set ${label.toLowerCase()}` : "cleared the priority";
      }
      case "recurrence":
        return to ? "changed how this repeats" : "stopped this repeating";
      // TV-D10
      case "section_id":
        return to ? "moved this to a section" : "moved this to No section";
      case "team_id":
        return to ? "routed this to a team" : "took this off its team";
    }
  }
  const names = fields.map((f) => FIELD_NAMES[f] ?? f);
  if (names.length === 0) return "edited this";
  if (names.length === 1) return `changed ${names[0]}`;
  return `changed ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * A Waiting on… line (TV-D10). The trail doesn't name who or what: the panel's
 * Waiting on list does, through references, so an email's subject stays with
 * whoever can open it. Only a typed note is quoted.
 */
function waitingLine(verb: string, p: Record<string, unknown>): string {
  const kind = str(p.kind);
  if (kind === "text") {
    const label = str(p.label);
    return label ? `${verb} “${label}”` : `${verb} something`;
  }
  if (kind === "email") return `${verb} an email`;
  if (kind === "agent") return `${verb} an agent`;
  if (kind === "person") return `${verb} someone`;
  return `${verb} something`;
}

/**
 * Ops that are notifications rather than trail entries. `tasks.completed`
 * (TV-D1) tells a task's creator that a teammate finished it; the trail
 * already says so through `tasks.set_status`.
 */
const NOTIFICATION_ONLY_OPS = new Set([
  "tasks.completed",
  "tasks.reminder",
  // TV-D13: the team's notices (the op's own trail line says it was routed).
  "tasks.routed",
  "tasks.team_check_back",
  "tasks.handed_back",
  // TV-D16: an agent's state, to whoever started it (on their Inbox).
  "tasks.agent_status",
]);

export function isTrailEntry(entry: Pick<ActivityEntry, "op">): boolean {
  return !NOTIFICATION_ONLY_OPS.has(entry.op);
}

/** "tagged this “exam”" · "untagged “week1”" · both. */
function tagLine(p: Record<string, unknown>): string {
  const names = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  const quote = (list: string[]) => list.map((n) => `“${n}”`).join(", ");
  const added = names(p.added);
  const removed = names(p.removed);
  const parts: string[] = [];
  if (added.length) parts.push(`tagged this ${quote(added)}`);
  if (removed.length) parts.push(`untagged ${quote(removed)}`);
  return parts.length ? parts.join(" and ") : "changed the tags";
}

/**
 * The action sentence (lowercase start — rendered after the actor name).
 * Unknown ops fall back to the raw op name so the trail never lies by
 * omission when a newer client adds ops.
 */
export function activityLine(entry: Pick<ActivityEntry, "op" | "payload">): string {
  const p = entry.payload ?? {};
  switch (entry.op) {
    // TV-D8: every create and edit is an op.
    case "tasks.create":
      return "created this";
    case "tasks.update":
      return updateLine(p);
    case "tasks.delete":
      return "deleted this";
    case "tasks.restore":
      return "restored this";
    case "tasks.commit": {
      const day = formatQueueDate(p.for);
      if (p.reordered) return "sent this to the end of the queue";
      return day ? `committed this for ${day}` : "committed this";
    }
    case "tasks.uncommit":
      return "removed this from the queue";
    case "tasks.skip_today":
      return "skipped this for the day";
    // TV-D2: personal queues; the queue is always the actor's own, so the
    // line reads right after "You" and after a name alike.
    case "tasks.queue_add":
      return p.at === "top" ? "queued this first" : "queued this";
    case "tasks.queue_remove":
      return "removed this from the queue";
    case "tasks.set_status": {
      const from = str(p.from) as TaskStatus | null;
      const to = str(p.to) as TaskStatus | null;
      // TV-D9: lines name the project's own status and carry its category;
      // older lines have only the legacy values.
      const toCategory = str(p.to_category) ?? (to === "archived" ? "wont_do" : to);
      const fromCategory = str(p.from_category) ?? (from === "archived" ? "wont_do" : from);
      const toName = str(p.to_name);
      if (toCategory === "done") return "completed this";
      // "archived" reads "Won't do" everywhere (calls 21, 23).
      if (toCategory === "wont_do") return "marked this Won’t do";
      if (p.reason === "scheduled") return `scheduled this, so it moved to ${toName ?? "To do"}`;
      if ((fromCategory === "done" || fromCategory === "wont_do") && toCategory === "todo")
        return "reopened this";
      if (toCategory === "in_progress" && (!toName || toName === "In progress"))
        return "started this";
      if (toName) return `set this to ${toName}`;
      return to ? `set this to ${STATUS_LABELS[to] ?? to}` : "changed the status";
    }
    case "tasks.reschedule": {
      const to = formatScheduled(str(p.to));
      return to ? `rescheduled this to ${to}` : "rescheduled this";
    }
    case "tasks.unschedule":
      return "cleared the scheduled time";
    // TV-D10: several work sessions per task; Waiting on… is a list.
    case "tasks.session_add": {
      const at = formatScheduled(str(p.starts_at));
      return at ? `scheduled a session for ${at}` : "scheduled a session";
    }
    case "tasks.session_move": {
      const at = formatScheduled(str(p.to));
      return at ? `moved a session to ${at}` : "moved a session";
    }
    case "tasks.session_remove":
      return "removed a session";
    // TV-D16: tags by name (an agent's tasks_create / tasks_update).
    case "tasks.tag":
      return tagLine(p);
    case "tasks.waiting_add":
      return waitingLine("is waiting on", p);
    case "tasks.waiting_remove":
      return waitingLine("stopped waiting on", p);
    case "tasks.skip_occurrence": {
      const to = formatScheduled(str(p.to));
      return to ? `skipped an occurrence — next ${to}` : "skipped an occurrence";
    }
    case "tasks.catch_up": {
      const to = formatScheduled(str(p.to));
      const kind = str(p.kind);
      // TV-D12: finished subtasks reset when a repeat comes back.
      const reset = num(p.subtasks_reset) ?? 0;
      const resetTail =
        reset > 0 ? ` · ${reset} ${reset === 1 ? "subtask" : "subtasks"} to do again` : "";
      if (kind === "reopen")
        return `${to ? `reopened this for ${to}` : "reopened this"} (recurrence)${resetTail}`;
      if (kind === "adopt")
        return to
          ? `dated its occurrence, ${to} (recurrence)`
          : "dated its occurrence (recurrence)";
      return to ? `caught this up to ${to} (recurrence)` : "caught this up (recurrence)";
    }
    // TV-D12: "move just this one" — the pattern stays.
    case "tasks.move_occurrence":
      return "moved just this occurrence";
    case "tasks.mentioned":
      return "mentioned someone in the description";
    // The actor is whoever answered (a comment) or the mailbox's owner (an email).
    case "tasks.waiting_resolved":
      return str(p.reason) === "email"
        ? "got the reply this was waiting on"
        : "answered · no longer waited on";
    // ── DF-9 spine-generated task notifications, seen in the trail too ─────────
    // Logged by the tasks_notify_spine trigger (module='tasks'), so they surface
    // in this entity trail — render a neutral, third-person sentence here (the
    // notification-card voice "…to you" would be wrong in a trail anyone reads).
    case "tasks.assigned":
      // TV-D1 rows say where it went: unassigned, taken by the actor, or handed on.
      if ("to" in p && p.to === null) return "unassigned this";
      if (p.self === true) return "took this";
      return "assigned this";
    case "tasks.completed":
      return "completed this";
    case "tasks.unblocked": {
      const blocker = str(p.blocker_title);
      return blocker ? `finished “${blocker}”, unblocking this` : "unblocked this";
    }
    default:
      return entry.op;
  }
}
