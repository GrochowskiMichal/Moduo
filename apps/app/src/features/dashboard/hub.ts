// HW-30 — Hub (W19), pure: what a Hub tile is about and what it shows
// (specs/home-widgets.md, studio-group3.js `hubW`). The heart of a scoped page:
// the client as the title with its people, then the next meeting, open tasks
// and the latest across modules. At 1×1 and 2×1 it's Pinned item (H16): the
// thing and its one next fact (H73 a).
//
// What it's about: the tile's own pick (`config.pinned`, the old Pinned
// widget's shape, so a saved Pinned tile carries over unchanged), else the
// page's scope (HW-6) when that's a client, project or person, else nothing
// yet ("Pick what it's about"). A client is a contact or a company and reads
// through the Contacts rollup only (`buildCompanyRollup`, `rollupSections`), so
// Contacts v4 can change freely. A deleted subject shows a deleted state, never
// its old name.

import { isOpenTask } from "@contracts/vocabularies";

import { linkLines } from "@/features/calendar/event-view";
import {
  type CalendarAccountModel,
  type CalendarEventModel,
  eventChipsInRange,
} from "@/features/calendar/events";
import type { VisibleRange } from "@/features/calendar/lens";
import { oneChipPerMeeting } from "@/features/calendar/one-meeting";
import { splitTeammateEvents } from "@/features/calendar/teammates";
import { buildCompanyRollup } from "@/features/contacts/company";
import type { Company, Contact, ContactsModuleBundle } from "@/features/contacts/model";
import { entityRefKey, type HubRow, rollupSections } from "@/features/spine/rollup";
import { type FocusRow, homeTaskRow } from "@/features/tasks/home";
import type { Bucket, Task, TasksModuleBundle } from "@/features/tasks/model";
import type { EntityLink, EntityRecord, EntityRef } from "@/lib/entity-links";
import { formatDay, formatTime } from "@/lib/time-format";

import { scopeTaskIds } from "./engine/page-scope";
import type { HubReads, HubSubject } from "./hub-subject";
import { fitRows } from "./kit/fit";

export {
  type HubPick,
  type HubReads,
  type HubSubject,
  hubCovers,
  hubSubject,
  NO_HUB_READS,
  readHubPick,
} from "./hub-subject";

/** Link kinds whose other end is a person or the work list, not "Latest". */
const NOT_LATEST = new Set(["task", "project", "bucket", "contact", "company"]);

// ── What it shows ───────────────────────────────────────────────────────────

export interface HubPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface HubMeeting {
  key: string;
  eventId: string;
  title: string;
  startMs: number;
  endMs: number;
  /** Where: the place or the link's provider ("Google Meet"). */
  where: string;
  /** The other people's names. */
  people: string[];
  joinUrl: string | null;
}

export interface HubLatest {
  key: string;
  type: string;
  id: string;
  title: string;
  icon: string | null;
  atMs: number;
}

export interface HubTask {
  row: FocusRow;
}

/** A single item (Pinned item at any size): the thing and its one next fact. */
export interface HubItem {
  type: string;
  id: string;
  title: string;
  icon: string | null;
  /** A task's row (ring, when, project); null for anything else. */
  task: FocusRow | null;
  /** The one next fact: an event's time, else the kind ("Note"). */
  fact: string;
}

export interface HubFull {
  state: "hub";
  /** Where the title and ⌘-click go. */
  open: EntityRef | null;
  name: string;
  people: HubPerson[];
  meeting: HubMeeting | null;
  tasks: FocusRow[];
  late: number;
  latest: HubLatest[];
  lastTouchMs: number | null;
  /** On the web, mail is left out (K10): the tile says so. */
  mailLeftOut: boolean;
}

export type HubView =
  | { state: "pick" }
  | { state: "loading" }
  | { state: "deleted"; title: string }
  | { state: "item"; item: HubItem }
  | HubFull;

export interface HubInput {
  subject: HubSubject | null;
  tasks: TasksModuleBundle;
  /** Whether the task store has loaded whole (a missing project then is gone). */
  tasksSettled: boolean;
  events: readonly CalendarEventModel[];
  accounts: readonly CalendarAccountModel[];
  shared: readonly { calendarId: string }[];
  self: string | null;
  members: readonly {
    userId: string;
    displayName: string | null;
    avatarUrl: string | null;
    isActive: boolean;
    removedAt: string | null;
  }[];
  reads: HubReads;
  /** The Hub read has a value (it may still be refreshing). */
  readsLoaded: boolean;
  /** No mail engine here (the web): mail leaves Latest and the tile says so. */
  web: boolean;
  now: Date;
}

const DAY = 86_400_000;
/** How far ahead the next meeting is looked for. */
export const MEETING_HORIZON_DAYS = 60;

const KIND_WORD: Record<string, string> = {
  task: "Task",
  note: "Note",
  event: "Event",
  email: "Mail",
  file: "File",
  payment: "Payment",
  project: "Project",
  contact: "Contact",
  company: "Company",
  client: "Client",
};

export function kindWord(type: string): string {
  return KIND_WORD[type] ?? "Item";
}

const lower = (values: readonly string[]) =>
  values.map((v) => v.trim().toLowerCase()).filter((v) => v.length > 0);

interface People {
  emails: Set<string>;
  domains: Set<string>;
  names: Set<string>;
}

const nobody = (): People => ({ emails: new Set(), domains: new Set(), names: new Set() });

/** Someone's addresses, lowercased. */
const addressesOf = (c: { email: string | null; emails: { value: string }[] }) =>
  lower([c.email ?? "", ...c.emails.map((e) => e.value)]);

function matches(email: string, name: string | null | undefined, people: People): boolean {
  const e = email.trim().toLowerCase();
  if (e && people.emails.has(e)) return true;
  const at = e.lastIndexOf("@");
  if (at >= 0 && people.domains.has(e.slice(at + 1))) return true;
  return !!name && people.names.has(name.trim().toLowerCase());
}

/** A meeting with these people, or linked to the subject (focus time never is). */
function isWithThem(
  event: CalendarEventModel,
  people: People,
  linked: ReadonlySet<string>,
): boolean {
  if (event.kind === "focus") return false;
  if (linked.has(event.id)) return true;
  return (event.attendees ?? []).some((a) => !a.self && matches(a.email, a.name, people));
}

type Chip =
  ReturnType<typeof eventChipsInRange>["timed"] extends Map<string, (infer C)[]> ? C : never;

/** Where: the place, else the call's provider ("Google Meet"). */
function placeOf(event: CalendarEventModel): string {
  const location = event.location?.trim() ?? "";
  if (location && !/^https?:\/\//i.test(location)) return location;
  return linkLines(event)?.provider ?? "";
}

function meetingOf(chip: Chip, event: CalendarEventModel): HubMeeting {
  return {
    key: chip.occurrenceKey,
    eventId: event.id,
    title: chip.title || "Untitled",
    startMs: chip.startMs,
    endMs: chip.endMs,
    where: placeOf(event),
    people: (event.attendees ?? []).filter((a) => !a.self).map((a) => a.name || a.email),
    joinUrl: linkLines(event)?.url ?? null,
  };
}

/**
 * The next meeting with these people, or linked to the subject, from now on
 * (an ongoing one included): your own calendar only (a teammate's shown
 * calendar stays out), one chip per meeting, no offered holds, no focus time,
 * nothing cancelled, nothing all day. A series counts by its next occurrence.
 */
export function nextMeetingWith(input: {
  events: readonly CalendarEventModel[];
  accounts: readonly CalendarAccountModel[];
  shared: readonly { calendarId: string }[];
  self: string | null;
  people: People;
  linkedEventIds: ReadonlySet<string>;
  nowMs: number;
}): HubMeeting | null {
  const { mine } = splitTeammateEvents(input.events, input.shared, input.self);
  const own = oneChipPerMeeting(mine, input.accounts, input.self);
  const byId = new Map(own.map((e) => [e.id, e]));
  const range: VisibleRange = {
    view: "month",
    days: [],
    startMs: input.nowMs - DAY,
    endMs: input.nowMs + MEETING_HORIZON_DAYS * DAY,
  };
  const chips = [...eventChipsInRange(own, range, () => false).timed.values()]
    .flat()
    .filter((c) => !c.held && !c.focus && c.endMs > input.nowMs)
    .sort((a, b) => a.startMs - b.startMs);
  for (const chip of chips) {
    const event = byId.get(chip.eventId);
    if (event && isWithThem(event, input.people, input.linkedEventIds)) {
      return meetingOf(chip, event);
    }
  }
  return null;
}

/** Open tasks, soonest due first (no date last), then by title. */
function openTasks(tasks: readonly Task[], ids: ReadonlySet<string>): Task[] {
  const due = (t: Task) => t.dueDate ?? t.dueOn ?? "￿";
  return tasks
    .filter((t) => ids.has(t.id) && !t.deletedAt && isOpenTask(t))
    .sort((a, b) => due(a).localeCompare(due(b)) || a.title.localeCompare(b.title));
}

function recordsMap(reads: HubReads): Map<string, EntityRecord> {
  return new Map(Object.entries(reads.records));
}

/** Latest across modules from the rollup's rows: newest link first, people and work left out. */
function latestOf(rows: readonly HubRow[], web: boolean): HubLatest[] {
  const seen = new Set<string>();
  const out: HubLatest[] = [];
  for (const row of rows) {
    const key = entityRefKey(row.other);
    const skip =
      row.tombstoned ||
      NOT_LATEST.has(row.other.type) ||
      (web && row.other.type === "email") ||
      seen.has(key);
    if (skip) continue;
    seen.add(key);
    const atMs = Date.parse(row.link.createdAt);
    out.push({
      key,
      type: row.other.type,
      id: row.other.id,
      title: row.title,
      icon: row.icon,
      atMs: Number.isNaN(atMs) ? 0 : atMs,
    });
  }
  return out.sort((a, b) => b.atMs - a.atMs);
}

function newest(links: readonly EntityLink[]): number | null {
  const times = links.map((l) => Date.parse(l.createdAt)).filter((t) => !Number.isNaN(t));
  return times.length ? Math.max(...times) : null;
}

/** What a client, project or person Hub is made of, before its tasks and meeting. */
interface Core {
  name: string;
  open: EntityRef | null;
  people: HubPerson[];
  match: People;
  ids: Set<string>;
  rows: HubRow[];
  links: EntityLink[];
}

type CoreOr = Core | Extract<HubView, { state: "loading" | "deleted" }>;

const isCore = (c: CoreOr): c is Core => !("state" in c);

function companyCore(company: Company, book: ContactsModuleBundle, input: HubInput): Core {
  const { reads, now } = input;
  const ref: EntityRef = { type: "company", id: company.id };
  const members = book.contacts.filter((c) => c.companyId === company.id && !c.deletedAt);
  const companyLinks = reads.links[entityRefKey(ref)] ?? [];
  const memberLinks: Record<string, EntityLink[]> = {};
  for (const m of members) memberLinks[m.id] = reads.links[`contact:${m.id}`] ?? [];
  const records = recordsMap(reads);
  const rollup = buildCompanyRollup({
    company: ref,
    companyLinks,
    members,
    memberLinks,
    records,
    now,
  });
  const avatars = new Map(members.map((m) => [m.id, m.avatarUrl]));
  return {
    name: company.name,
    open: ref,
    people: rollup.people.map((p) => ({
      id: p.id,
      name: p.name,
      avatarUrl: avatars.get(p.id) ?? p.avatarUrl,
    })),
    match: {
      emails: new Set(members.flatMap(addressesOf)),
      domains: new Set(lower(company.domains)),
      names: new Set(),
    },
    ids: scopeTaskIds(input.tasks, { kind: "client", id: company.id }),
    rows: rollup.unionSections.flatMap((s) => s.rows),
    links: [companyLinks, ...Object.values(memberLinks)].flat(),
  };
}

function contactCore(contact: Contact, input: HubInput): Core {
  const ref: EntityRef = { type: "contact", id: contact.id };
  const links = input.reads.links[entityRefKey(ref)] ?? [];
  return {
    name: contact.name,
    open: ref,
    people: [{ id: contact.id, name: contact.name || "Unnamed", avatarUrl: contact.avatarUrl }],
    match: { emails: new Set(addressesOf(contact)), domains: new Set(), names: new Set() },
    ids: scopeTaskIds(input.tasks, { kind: "client", id: contact.id }),
    rows: rollupSections(ref, links, recordsMap(input.reads), { now: input.now }).flatMap(
      (s) => s.rows,
    ),
    links,
  };
}

/**
 * A client without its contacts row: Contacts not readable or cut short. The
 * registry row then says whether it's gone and what it's called now; with
 * neither, the picked name stays (no access to Contacts).
 */
function clientFallback(subject: ClientSubject, input: HubInput): CoreOr {
  const book = input.reads.contacts;
  if (book && book.truncated.length === 0)
    return { state: "deleted", title: deletedTitle("client") };
  const types = subject.entity ? [subject.entity] : ["company", "contact"];
  const record = types.map((t) => input.reads.records[`${t}:${subject.id}`]).find(Boolean);
  if (record?.deletedAt) return { state: "deleted", title: deletedTitle("client") };
  return {
    name: record?.label || subject.label,
    open: { type: record?.type ?? subject.entity ?? "contact", id: subject.id },
    people: [],
    match: nobody(),
    ids: scopeTaskIds(input.tasks, { kind: "client", id: subject.id }),
    rows: [],
    links: [],
  };
}

type ClientSubject = Extract<HubSubject, { kind: "client" }>;

/** A client's name, people and rolled-up rows, through the Contacts rollup. */
function clientCore(subject: ClientSubject, input: HubInput): CoreOr {
  if (!input.readsLoaded) return { state: "loading" };
  const book = input.reads.contacts;
  const company =
    subject.entity !== "contact"
      ? book?.companies.find((c) => c.id === subject.id && !c.deletedAt)
      : undefined;
  if (company && book) return companyCore(company, book, input);
  const contact =
    subject.entity !== "company"
      ? book?.contacts.find((c) => c.id === subject.id && !c.deletedAt)
      : undefined;
  if (contact) return contactCore(contact, input);
  return clientFallback(subject, input);
}

/** A project's client's people, to find its meetings (none when it has no client). */
function projectClientMatch(bucket: Bucket, reads: HubReads): People {
  const book = reads.contacts;
  if (!book) return nobody();
  if (bucket.clientCompanyId) {
    const company = book.companies.find((c) => c.id === bucket.clientCompanyId);
    const members = book.contacts.filter((c) => c.companyId === bucket.clientCompanyId);
    return {
      emails: new Set(members.flatMap(addressesOf)),
      domains: new Set(lower(company?.domains ?? [])),
      names: new Set(),
    };
  }
  const contact = book.contacts.find((c) => c.id === bucket.clientContactId);
  if (!contact) return nobody();
  return { emails: new Set(addressesOf(contact)), domains: new Set(), names: new Set() };
}

function projectCore(subject: Extract<HubSubject, { kind: "project" }>, input: HubInput): CoreOr {
  const bucket =
    input.tasks.buckets.find((b) => b.id === subject.id) ??
    input.tasks.archivedBuckets?.find((b) => b.id === subject.id);
  if (!bucket || bucket.deletedAt) {
    return input.tasksSettled
      ? { state: "deleted", title: deletedTitle("project") }
      : { state: "loading" };
  }
  const open: EntityRef = { type: "project", id: bucket.id };
  const links = input.reads.links[entityRefKey(open)] ?? [];
  return {
    name: bucket.name,
    open,
    people: [],
    match: projectClientMatch(bucket, input.reads),
    ids: scopeTaskIds(input.tasks, { kind: "project", id: bucket.id }),
    rows: rollupSections(open, links, recordsMap(input.reads), { now: input.now }).flatMap(
      (s) => s.rows,
    ),
    links,
  };
}

function personCore(subject: Extract<HubSubject, { kind: "person" }>, input: HubInput): CoreOr {
  const member = input.members.find((m) => m.userId === subject.id);
  if (!member || !member.isActive || member.removedAt) {
    return input.members.length
      ? { state: "deleted", title: "This person isn't here any more" }
      : { state: "loading" };
  }
  const name = member.displayName || subject.label;
  return {
    name,
    open: null,
    people: [{ id: member.userId, name, avatarUrl: member.avatarUrl }],
    match: { emails: new Set(), domains: new Set(), names: new Set(lower([name])) },
    ids: scopeTaskIds(input.tasks, { kind: "person", id: member.userId }),
    rows: [],
    links: [],
  };
}

function rowsOf(tasks: readonly Task[], bundle: TasksModuleBundle, now: Date): FocusRow[] {
  const bucketOf = new Map(bundle.buckets.map((b) => [b.id, b]));
  return tasks.map((t) => homeTaskRow(t, bucketOf, now, false));
}

function linkedEvents(links: readonly EntityLink[], focus: readonly EntityRef[]): Set<string> {
  const keys = new Set(focus.map(entityRefKey));
  const out = new Set<string>();
  for (const l of links) {
    if (l.sourceType === "event" && keys.has(`${l.targetType}:${l.targetId}`)) out.add(l.sourceId);
    if (l.targetType === "event" && keys.has(`${l.sourceType}:${l.sourceId}`)) out.add(l.targetId);
  }
  return out;
}

function deletedTitle(kind: string): string {
  return `This ${kindWord(kind).toLowerCase()} was deleted`;
}

type ItemSubject = Extract<HubSubject, { kind: "item" }>;

/** A task from the store; null to fall back to the registry (the store hasn't got it yet). */
function taskItem(subject: ItemSubject, input: HubInput): HubView | null {
  const task = input.tasks.tasks.find((t) => t.id === subject.id);
  if (task && !task.deletedAt) {
    const [row] = rowsOf([task], input.tasks, input.now);
    return {
      state: "item",
      item: {
        type: "task",
        id: task.id,
        title: task.title,
        icon: subject.icon,
        task: row ?? null,
        fact: row?.when ?? "",
      },
    };
  }
  return input.tasksSettled ? { state: "deleted", title: deletedTitle("task") } : null;
}

/** An event's next time, else the kind ("Note"). */
function itemFact(subject: ItemSubject, input: HubInput): string {
  if (subject.type !== "event") return kindWord(subject.type);
  const meeting = nextMeetingWith({
    events: input.events,
    accounts: input.accounts,
    shared: input.shared,
    self: input.self,
    people: nobody(),
    linkedEventIds: new Set([subject.id]),
    nowMs: input.now.getTime(),
  });
  return meeting ? meetingWhen(meeting.startMs, input.now) : kindWord(subject.type);
}

/** A single item: the thing and its one next fact. */
function shapeItem(subject: ItemSubject, input: HubInput): HubView {
  const fromStore = subject.type === "task" ? taskItem(subject, input) : null;
  if (fromStore) return fromStore;
  if (!input.readsLoaded) return { state: "loading" };
  const record = input.reads.records[`${subject.type}:${subject.id}`];
  if (!record || record.deletedAt) return { state: "deleted", title: deletedTitle(subject.type) };
  return {
    state: "item",
    item: {
      type: subject.type,
      id: subject.id,
      title: record.label || subject.label,
      icon: record.icon ?? subject.icon,
      task: null,
      fact: itemFact(subject, input),
    },
  };
}

/** "Today 3:00 PM", "Tomorrow 9:00 AM", "Thu 2:00 PM": a meeting's day and time (Time & region). */
export function meetingWhen(startMs: number, now: Date): string {
  return `${formatDay(startMs, now)} ${formatTime(startMs)}`;
}

function coreOf(subject: Exclude<HubSubject, ItemSubject>, input: HubInput): CoreOr {
  if (subject.kind === "client") return clientCore(subject, input);
  if (subject.kind === "project") return projectCore(subject, input);
  return personCore(subject, input);
}

/** Everything a Hub tile shows, from what it's about and what Home has read. */
export function shapeHub(input: HubInput): HubView {
  const { subject, now } = input;
  if (!subject) return { state: "pick" };
  if (subject.kind === "item") return shapeItem(subject, input);
  const core = coreOf(subject, input);
  if (!isCore(core)) return core;
  const focus = core.open
    ? [core.open, ...core.people.map((p) => ({ type: "contact", id: p.id }))]
    : [];
  const tasks = rowsOf(openTasks(input.tasks.tasks, core.ids), input.tasks, now);
  return {
    state: "hub",
    open: core.open,
    name: core.name || subject.label,
    people: core.people,
    meeting: nextMeetingWith({
      events: input.events,
      accounts: input.accounts,
      shared: input.shared,
      self: input.self,
      people: core.match,
      linkedEventIds: linkedEvents(core.links, focus),
      nowMs: now.getTime(),
    }),
    tasks,
    late: tasks.filter((t) => t.late).length,
    latest: latestOf(core.rows, input.web),
    lastTouchMs: newest(core.links),
    mailLeftOut: input.web,
  };
}

// ── Fitting the blocks ──────────────────────────────────────────────────────

/** A block's small label (`glab`, 28 px) and its "N more" line (24 px). */
export const BLOCK_LABEL_H = 28;
export const BLOCK_MORE_H = 24;

/** One block's rows: how many show and how many its "N more" counts (0, or 2 and up). */
export interface BlockFit {
  shown: number;
  more: number;
}

/** A block in its own column: its rows under its label, "N more" when not all fit. */
export function fitBlock(count: number, height: number, rowHeight: number): BlockFit {
  const f = fitRows(count, height - BLOCK_LABEL_H, [{ lines: 1, height: rowHeight }], {
    moreHeight: BLOCK_MORE_H,
  });
  return { shown: f.shown, more: f.more };
}

/**
 * Blocks stacked in one column share its height fairly (the studio's
 * `g3stack`): rows go one at a time to the block showing fewest; each block
 * costs its label, its rows and a "N more" line when it can't show all. Never
 * "1 more": a block's last two rows come together. A block of one row that
 * doesn't fit is left out whole (`blockShows`), never a bare label.
 */
export function fitStack(
  counts: readonly number[],
  height: number,
  rowHeight: number,
  gap: number,
): BlockFit[] {
  const n = counts.map(() => 0);
  const blockCost = (c: number, k: number) =>
    k === 0 && c < 2 ? 0 : BLOCK_LABEL_H + k * rowHeight + (k < c ? BLOCK_MORE_H : 0);
  const cost = () =>
    counts.reduce((t, c, i) => t + blockCost(c, n[i]!), 0) + gap * Math.max(0, counts.length - 1);
  const next = (c: number, k: number) => (k + 1 === c - 1 ? c : k + 1);
  for (let grew = true; grew;) {
    grew = false;
    const order = counts
      .map((_, i) => i)
      .filter((i) => n[i]! < counts[i]!)
      .sort((x, y) => n[x]! - n[y]!);
    for (const i of order) {
      const before = n[i]!;
      n[i] = next(counts[i]!, before);
      if (cost() <= height) {
        grew = true;
        break;
      }
      n[i] = before;
    }
  }
  return counts.map((c, i) => ({ shown: n[i]!, more: c - n[i]! }));
}

/** Whether a fitted block draws at all: a row, or a "N more" of two and up. */
export function blockShows(fit: BlockFit): boolean {
  return fit.shown > 0 || fit.more >= 2;
}

/** "4 open, 1 late", "1 open task", "No open tasks". */
export function openLine(open: number, late: number, opts: { word?: boolean } = {}): string {
  if (open === 0) return "No open tasks";
  const head = opts.word ? `${open} open task${open === 1 ? "" : "s"}` : `${open} open`;
  return late ? `${head}, ${late} late` : head;
}

/** "Open tasks, 1 late": the block's label. */
export function tasksLabel(late: number): string {
  return late ? `Open tasks, ${late} late` : "Open tasks";
}
