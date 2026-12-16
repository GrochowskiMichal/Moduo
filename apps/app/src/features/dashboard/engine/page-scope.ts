// HW-6 — a scoped page's filter (H6 b): which tasks, queue rows, sessions, time
// and events belong to what the page is about. Pure; `context/page-scope.tsx`
// applies it to the sources a widget reads, so a widget body never knows.
//
// What "belongs" means, per scope kind:
// - project: the project's tasks;
// - client (a contact or a company): the tasks of the projects whose client it is;
// - person (a workspace member): the tasks assigned to them;
// - tag: the tasks carrying the tag.
// Events follow the tasks (a Focus block for a task in scope) and, for a client,
// the client's people: an event they're invited to, by email or company domain.
// A scope kind this client doesn't know is never followed (the page shows everything).

import type { CalendarModuleBundle } from "@/features/calendar/events";
import type { Contact, ContactsModuleBundle } from "@/features/contacts/model";
import type {
  Bucket,
  TaskQueueEntry,
  TaskSession,
  TasksModuleBundle,
  TaskWaitingEntry,
  TimeReportRow,
} from "@/features/tasks/model";
import type { WorkspaceMember } from "@/features/workspaces/types";

import type { PageScope, PageScopeKind, WidgetType } from "./types";

/**
 * The kinds that follow a page's scope (round-2 catalogue, the Scope column),
 * of those whose sources can be filtered today. A kind not here shows
 * everything on any page (Focus timer, Clock, Weather, Habits, Inbox…). A widget
 * block whose body reads a source this file filters adds its kind here.
 */
export const FOLLOWS_SCOPE: ReadonlySet<WidgetType> = new Set<WidgetType>([
  "focus",
  "today",
  "upcoming",
  "team",
  "timetracking",
  "calendar",
  "quick-capture",
  "deadlines",
  "view",
  // HW-13:
  "up-next",
  // HW-20: its tasks follow the scope; its mail follows a client's people.
  "waiting-on",
  // HW-35: notices and links about a task in scope, or the scope itself.
  "activity",
  // HW-43: the time tracked on the scope's tasks.
  "time",
  // HW-51: the events of the scope's tasks and a client's people, and its work sessions.
  "agenda",
]);

/** A scope this client follows: a known kind. */
export interface KnownScope extends PageScope {
  kind: PageScopeKind;
}

/** The client's people, for events: their emails and their company's domains (lower case). */
export interface ScopePeople {
  emails: readonly string[];
  domains: readonly string[];
}

/** The projects a scope covers: the project itself, or every project of a client. */
function scopeProjects(buckets: readonly Bucket[], scope: KnownScope): Set<string> {
  if (scope.kind === "project") return new Set([scope.id]);
  if (scope.kind !== "client") return new Set();
  return new Set(
    buckets
      .filter(
        (b) => !b.deletedAt && (b.clientContactId === scope.id || b.clientCompanyId === scope.id),
      )
      .map((b) => b.id),
  );
}

/** The ids of the tasks a scope covers. A subtask follows its own fields, like its parent. */
export function scopeTaskIds(bundle: TasksModuleBundle, scope: KnownScope): Set<string> {
  if (scope.kind === "person") {
    return new Set(bundle.tasks.filter((t) => t.assigneeId === scope.id).map((t) => t.id));
  }
  if (scope.kind === "tag") {
    return new Set(
      bundle.tagLinks
        .filter((l) => l.tagId === scope.id && l.entityType === "task")
        .map((l) => l.entityId),
    );
  }
  const projects = scopeProjects(bundle.buckets, scope);
  return new Set(bundle.tasks.filter((t) => projects.has(t.bucketId)).map((t) => t.id));
}

/** The tasks bundle with only the scope's tasks (projects, tags and the rest stay). */
export function scopeTasks(bundle: TasksModuleBundle, ids: ReadonlySet<string>): TasksModuleBundle {
  return { ...bundle, tasks: bundle.tasks.filter((t) => ids.has(t.id)) };
}

/** Rows tied to a task (the queue, Waiting on, sessions, time), kept when their task is in scope. */
export function scopeTaskRows<
  T extends TaskQueueEntry | TaskWaitingEntry | TaskSession | TimeReportRow,
>(rows: readonly T[], ids: ReadonlySet<string>): T[] {
  return rows.filter((r) => ids.has(r.taskId));
}

function emailMatches(email: string, people: ScopePeople): boolean {
  const lower = email.trim().toLowerCase();
  if (!lower) return false;
  if (people.emails.includes(lower)) return true;
  const at = lower.lastIndexOf("@");
  return at >= 0 && people.domains.includes(lower.slice(at + 1));
}

/**
 * The events a scope covers: a Focus block for a task in scope, and, for a
 * client, an event one of the client's people is invited to.
 */
export function scopeCalendar(
  bundle: CalendarModuleBundle,
  ids: ReadonlySet<string>,
  people: ScopePeople | null,
): CalendarModuleBundle {
  return {
    ...bundle,
    events: bundle.events.filter((e) => {
      if (e.focusTaskId && ids.has(e.focusTaskId)) return true;
      if (!people) return false;
      return (e.attendees ?? []).some((a) => !a.self && emailMatches(a.email, people));
    }),
  };
}

/**
 * Waiting on's mail on a scoped page (HW-20): on a client's page, the threads
 * written to the client's people; on any other scope, none (a mail thread
 * belongs to no project or tag).
 */
export function scopeWaitingMail<T extends { whoEmail: string | null }>(
  rows: readonly T[],
  people: ScopePeople | null,
): T[] {
  if (!people) return [];
  return rows.filter((r) => r.whoEmail !== null && emailMatches(r.whoEmail, people));
}

/** Whether an item (by type and id) belongs to the scope: a task in it, or the scope itself. */
function itemInScope(
  type: string | null,
  id: string | null,
  ids: ReadonlySet<string>,
  scope: KnownScope,
): boolean {
  if (!type || !id) return false;
  if (type === "task") return ids.has(id);
  if (scope.kind === "project") return type === "bucket" && id === scope.id;
  if (scope.kind === "client") return (type === "contact" || type === "company") && id === scope.id;
  return false;
}

/**
 * Activity's notices on a scoped page (HW-35): those about a task in scope
 * (an Inbox notice by the task it names), or about the scope itself (a
 * client's or a project's own notices). Mail, chat and the rest belong to no
 * scope, so they leave.
 */
export function scopeNotifications<
  T extends {
    targetType: string | null;
    targetId: string | null;
    payload: Record<string, unknown>;
  },
>(items: readonly T[], ids: ReadonlySet<string>, scope: KnownScope): T[] {
  return items.filter((n) => {
    const taskId = n.payload.task_id;
    if (typeof taskId === "string" && ids.has(taskId)) return true;
    return itemInScope(n.targetType, n.targetId, ids, scope);
  });
}

/** Activity's links on a scoped page (HW-35): a link with either end in scope. */
export function scopeRecentLinks<
  T extends { source: { type: string; id: string }; target: { type: string; id: string } },
>(links: readonly T[], ids: ReadonlySet<string>, scope: KnownScope): T[] {
  return links.filter(
    (l) =>
      itemInScope(l.source.type, l.source.id, ids, scope) ||
      itemInScope(l.target.type, l.target.id, ids, scope),
  );
}

/** Where Quick capture puts a task on a scoped page (H6 b: it adds there). */
export interface CaptureTarget {
  /** The project it lands in; null keeps your Inbox. */
  bucketId: string | null;
  /** Tagged with it (a tag's page). */
  tagId: string | null;
  /** Where it went, for the line under the field and the toast ("Northwind"). */
  label: string;
}

/**
 * Where a capture on a scoped page goes:
 * - a project's page: into the project;
 * - a client's page: into the client's project when they have exactly one open
 *   one, else your Inbox (a task carries no client of its own);
 * - a tag's page: your Inbox, tagged;
 * - a person's page: your Inbox, as on a plain page. Assigning it to them from
 *   your Inbox could hand them a task in a list they can't see.
 * Null means your Inbox, as on a plain page (or one whose scope is gone).
 */
export function captureTarget(
  scope: KnownScope | null,
  buckets: readonly Bucket[],
): CaptureTarget | null {
  if (!scope) return null;
  const label = scope.label ?? "";
  const open = (b: Bucket) => !b.deletedAt && !b.archivedAt && !b.isSystem;
  if (scope.kind === "project") {
    const project = buckets.find((b) => b.id === scope.id && open(b));
    if (!project) return null;
    return { bucketId: project.id, tagId: null, label: project.name || label };
  }
  if (scope.kind === "client") {
    const projects = buckets.filter(
      (b) => open(b) && (b.clientContactId === scope.id || b.clientCompanyId === scope.id),
    );
    if (projects.length !== 1) return null;
    return { bucketId: projects[0]!.id, tagId: null, label: projects[0]!.name || label };
  }
  if (scope.kind === "tag") return { bucketId: null, tagId: scope.id, label };
  return null;
}

// ── Is the scope still there? (H88 a) ───────────────────────────────────────

/** What a scope's lookup says. */
export type ScopeLookup =
  /** Still reading, the read failed, you're offline or it was cut: follow it, never call it gone. */
  | { state: "unknown" }
  | { state: "ok"; label: string; people: ScopePeople | null }
  /** Deleted (`deleted`), or no longer yours to see. */
  | { state: "gone"; deleted: boolean };

/** A read the lookup uses; `settled` only when it loaded whole, with no error and nothing cut. */
export interface Settled<T> {
  data: T;
  settled: boolean;
}

export interface ScopeReads {
  tasks: Settled<Pick<TasksModuleBundle, "buckets" | "tags" | "archivedBuckets">> | null;
  contacts: Settled<Pick<ContactsModuleBundle, "contacts" | "companies">> | null;
  members: Settled<
    readonly Pick<WorkspaceMember, "userId" | "displayName" | "isActive" | "removedAt">[]
  > | null;
}

const lower = (values: readonly string[]) =>
  values.map((v) => v.trim().toLowerCase()).filter((v) => v.length > 0);

function contactEmails(contact: Pick<Contact, "email" | "emails">): string[] {
  return lower([contact.email ?? "", ...contact.emails.map((e) => e.value)]);
}

const UNKNOWN: ScopeLookup = { state: "unknown" };

/**
 * Not found: gone only once the read is whole. The reads drop deleted rows, so
 * a project, tag or client missing from a whole read reads as deleted (H88 a's
 * line); a member who left the workspace isn't (`deleted` false).
 */
function missing(settled: boolean, deleted: boolean): ScopeLookup {
  return settled ? { state: "gone", deleted } : UNKNOWN;
}

function resolveProjectOrTag(scope: KnownScope, read: ScopeReads["tasks"]): ScopeLookup {
  if (!read) return UNKNOWN;
  if (scope.kind === "tag") {
    const tag = read.data.tags.find((t) => t.id === scope.id);
    return tag ? { state: "ok", label: tag.name, people: null } : missing(read.settled, true);
  }
  // An archived project is still there: its page keeps following it.
  const project =
    read.data.buckets.find((b) => b.id === scope.id) ??
    read.data.archivedBuckets?.find((b) => b.id === scope.id);
  if (project && !project.deletedAt) return { state: "ok", label: project.name, people: null };
  return missing(read.settled, true);
}

function resolvePerson(scope: KnownScope, read: ScopeReads["members"]): ScopeLookup {
  if (!read) return UNKNOWN;
  const member = read.data.find((m) => m.userId === scope.id);
  if (member && member.isActive && !member.removedAt) {
    return { state: "ok", label: member.displayName ?? scope.label ?? "", people: null };
  }
  return missing(read.settled, false);
}

function resolveCompany(
  scope: KnownScope,
  read: NonNullable<ScopeReads["contacts"]>,
): ScopeLookup | null {
  const company = read.data.companies.find((c) => c.id === scope.id);
  if (company && !company.deletedAt) {
    const emails = read.data.contacts
      .filter((c) => c.companyId === company.id && !c.deletedAt)
      .flatMap(contactEmails);
    return {
      state: "ok",
      label: company.name,
      people: { emails, domains: lower(company.domains) },
    };
  }
  // A saved client with no entity may be a contact: look there next.
  if (company || scope.entity === "company") return missing(read.settled, true);
  return null;
}

function resolveClient(scope: KnownScope, read: ScopeReads["contacts"]): ScopeLookup {
  if (!read) return UNKNOWN;
  if (scope.entity !== "contact") {
    const company = resolveCompany(scope, read);
    if (company) return company;
  }
  const contact = read.data.contacts.find((c) => c.id === scope.id);
  if (contact && !contact.deletedAt) {
    return {
      state: "ok",
      label: contact.name,
      people: { emails: contactEmails(contact), domains: [] },
    };
  }
  return missing(read.settled, true);
}

/** Whether a page's scope is still there, its current name, and a client's people. */
export function resolveScope(scope: KnownScope, reads: ScopeReads): ScopeLookup {
  if (scope.kind === "project" || scope.kind === "tag")
    return resolveProjectOrTag(scope, reads.tasks);
  if (scope.kind === "person") return resolvePerson(scope, reads.members);
  return resolveClient(scope, reads.contacts);
}

/** The line by the dots when a page's scope is gone (H88 a), said once. */
export function goneLine(label: string, deleted: boolean): string {
  const name = label.trim() || "What this page was about";
  return deleted
    ? `${name} was deleted, so this page shows everything now`
    : `${name} isn't available any more, so this page shows everything now`;
}
