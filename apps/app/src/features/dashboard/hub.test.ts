// HW-30 · W19 Hub (specs/home-widgets.md AC3–AC5): what a tile is about (its
// pick, else its page's scope), the shaper (a client's people, next meeting,
// open tasks and latest; a quiet client; Moduo on the web; a deleted subject
// never shows its old name; Pinned item), what the data context reads, and
// the fair split of stacked blocks (never "1 more").

import { describe, expect, it } from "@rstest/core";

import type { CalendarEventModel } from "@/features/calendar/events";
import type { Company, Contact, ContactsModuleBundle } from "@/features/contacts/model";
import { makeTask } from "@/features/tasks/helpers";
import type { Bucket, Task, TasksModuleBundle } from "@/features/tasks/model";
import type { EntityLink, EntityRecord, EntityRef } from "@/lib/entity-links";

import type { DashboardLayout } from "./engine/types";
import {
  BLOCK_LABEL_H,
  BLOCK_MORE_H,
  blockShows,
  fitBlock,
  fitStack,
  type HubInput,
  type HubReads,
  hubSubject,
  NO_HUB_READS,
  openLine,
  shapeHub,
  tasksLabel,
} from "./hub";
import { hubNeeds } from "./hub-subject";

const ME = "u-me";
// Monday, Dec 14 2026, 10:40 local.
const NOW = new Date(2026, 11, 14, 10, 40);
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();

const CO: EntityRef = { type: "company", id: "co1" };
const JONAS: EntityRef = { type: "contact", id: "c1" };

function contact(id: string, name: string, over: Partial<Contact> = {}): Contact {
  return {
    id,
    workspaceId: "w",
    ownerId: ME,
    name,
    email: null,
    emails: [],
    phone: null,
    phones: [],
    addresses: [],
    urls: [],
    dates: [],
    title: null,
    companyId: "co1",
    status: "active",
    custom: {},
    isFavorite: false,
    notesInline: "",
    avatarUrl: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    deletedAt: null,
    ...over,
  };
}

const company = (over: Partial<Company> = {}): Company => ({
  id: "co1",
  workspaceId: "w",
  ownerId: ME,
  name: "Northwind",
  domains: ["northwind.com"],
  website: null,
  custom: {},
  notesInline: "",
  avatarUrl: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  deletedAt: null,
  ...over,
});

const book = (over: Partial<ContactsModuleBundle> = {}): ContactsModuleBundle => ({
  contacts: [
    contact("c1", "Jonas Schmidt", { email: "jonas@northwind.com" }),
    contact("c2", "Ana Nowak"),
  ],
  companies: [company()],
  fieldDefs: [],
  truncated: [],
  ...over,
});

let seq = 0;
function link(source: EntityRef, target: EntityRef, createdAt: string): EntityLink {
  seq += 1;
  return {
    id: `l${seq}`,
    workspaceId: "w",
    sourceType: source.type,
    sourceId: source.id,
    targetType: target.type,
    targetId: target.id,
    relationKind: "references",
    origin: "manual",
    createdBy: ME,
    createdAt,
    deletedAt: null,
  };
}
const rec = (ref: EntityRef, label: string, deletedAt: string | null = null): EntityRecord => ({
  workspaceId: "w",
  type: ref.type,
  id: ref.id,
  label,
  icon: null,
  deletedAt,
});

const bucket = (id: string, name: string, over: Partial<Bucket> = {}): Bucket => ({
  id,
  workspaceId: "w",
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

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w", bucketId: "b-nw", title: id, position: id }),
    id,
    creatorId: ME,
    assigneeId: ME,
    statusCategory: "todo",
    ...over,
  };
}

const tasks = (
  list: Task[],
  buckets: Bucket[] = [bucket("b-nw", "Northwind", { clientCompanyId: "co1" })],
): TasksModuleBundle => ({
  buckets,
  tasks: list,
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
});

const event = (
  id: string,
  start: string,
  end: string,
  over: Partial<CalendarEventModel> = {},
): CalendarEventModel => ({
  id,
  workspaceId: "w",
  ownerId: ME,
  sourceAccountId: null,
  externalEventId: null,
  calendarId: "moduo",
  title: id,
  description: "",
  startsAt: start,
  endsAt: end,
  allDay: false,
  rrule: null,
  status: "confirmed",
  color: null,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
  deletedAt: null,
  ...over,
});

const checkIn = event("Northwind check-in", at(14, 11, 30), at(14, 12), {
  attendees: [
    { email: "me@moduo.app", name: "Me", status: "accepted", self: true },
    { email: "ana@northwind.com", name: "Ana Nowak", status: "accepted" },
  ],
});
const other = event("Dentist", at(14, 11), at(14, 11, 30));

const NOTE: EntityRef = { type: "note", id: "n1" };
const MAIL: EntityRef = { type: "email", id: "m1" };

const reads = (over: Partial<HubReads> = {}): HubReads => ({
  contacts: book(),
  covered: [],
  links: {
    "company:co1": [link(NOTE, CO, at(12, 9))],
    "contact:c1": [link(MAIL, JONAS, at(14, 9, 12))],
    "contact:c2": [],
  },
  records: {
    "note:n1": rec(NOTE, "Kickoff notes"),
    "email:m1": rec(MAIL, "Re: revised scope"),
  },
  ...over,
});

function input(over: Partial<HubInput> = {}): HubInput {
  return {
    subject: { kind: "client", id: "co1", entity: "company", label: "Northwind" },
    tasks: tasks([
      task("Send the revised scope", { dueDate: at(11, 17) }),
      task("Book the workshop room", { dueDate: at(18, 17) }),
      task("Done already", { statusCategory: "done", status: "done" }),
      task("Someone else's project", { bucketId: "b-other" }),
    ]),
    tasksSettled: true,
    events: [other, checkIn],
    accounts: [],
    shared: [],
    self: ME,
    members: [],
    reads: reads(),
    readsLoaded: true,
    web: false,
    now: NOW,
    ...over,
  };
}

describe("what a Hub is about", () => {
  const pick = (type: string) => ({ type, id: "x1", label: "Picked", icon: null });

  it("its pick first: a contact or company is a client, a project a project, anything else Pinned item", () => {
    expect(hubSubject(pick("company"), null)).toEqual({
      kind: "client",
      id: "x1",
      entity: "company",
      label: "Picked",
    });
    expect(hubSubject(pick("contact"), null)?.kind).toBe("client");
    expect(hubSubject(pick("project"), null)?.kind).toBe("project");
    expect(hubSubject(pick("note"), null)).toMatchObject({ kind: "item", type: "note" });
  });

  it("with no pick, its page's client, project or person; a tag page or Home asks for a pick", () => {
    expect(
      hubSubject(null, { kind: "client", id: "co1", label: "Northwind", entity: "company" }),
    ).toMatchObject({
      kind: "client",
      id: "co1",
    });
    expect(hubSubject(null, { kind: "person", id: "u-ola", label: "Ola" })?.kind).toBe("person");
    expect(hubSubject(null, { kind: "tag", id: "t1" })).toBeNull();
    expect(hubSubject(null, null)).toBeNull();
    expect(shapeHub(input({ subject: null }))).toEqual({ state: "pick" });
  });

  it("the data context reads only for placed Hubs, and contacts only for a client or project", () => {
    const layout = (
      scope?: DashboardLayout["pages"][number]["scope"],
      config = {},
    ): DashboardLayout => ({
      version: 2,
      pages: [
        {
          id: "p",
          scope,
          widgets: [{ id: "h", type: "hub", size: "2x2", x: 0, y: 0, config }],
        },
      ],
    });
    expect(hubNeeds({ version: 2, pages: [{ id: "p", widgets: [] }] }).any).toBe(false);
    const client = hubNeeds(layout({ kind: "client", id: "co1", entity: "company" }));
    expect(client).toMatchObject({ any: true, contacts: true, refs: [CO] });
    const item = hubNeeds(layout(undefined, { pinned: { type: "note", id: "n1", label: "N" } }));
    expect(item).toMatchObject({ any: true, contacts: false, refs: [NOTE] });
    expect(hubNeeds(layout()).refs).toEqual([]);
  });
});

describe("a client's Hub", () => {
  it("names the client, with its people, the next meeting with them, open tasks and latest", () => {
    const view = shapeHub(input());
    if (view.state !== "hub") throw new Error(view.state);
    expect(view.name).toBe("Northwind");
    expect(view.open).toEqual(CO);
    expect(view.people.map((p) => p.name).sort()).toEqual(["Ana Nowak", "Jonas Schmidt"]);
    // The dentist isn't with them; the check-in is (Ana's domain).
    expect(view.meeting).toMatchObject({ title: "Northwind check-in", people: ["Ana Nowak"] });
    // Open tasks of the client's projects, soonest due first; done and others' left out.
    expect(view.tasks.map((r) => r.task.title)).toEqual([
      "Send the revised scope",
      "Book the workshop room",
    ]);
    expect(view.late).toBe(1);
    // Latest across modules, newest first; people and work aren't "latest".
    expect(view.latest.map((l) => l.title)).toEqual(["Re: revised scope", "Kickoff notes"]);
    expect(view.lastTouchMs).toBe(Date.parse(at(14, 9, 12)));
    expect(view.mailLeftOut).toBe(false);
  });

  it("a quiet client has no meeting booked, and its last touch", () => {
    const view = shapeHub(input({ events: [other] }));
    if (view.state !== "hub") throw new Error(view.state);
    expect(view.meeting).toBeNull();
    expect(view.lastTouchMs).toBe(Date.parse(at(14, 9, 12)));
  });

  it("on the web, mail leaves Latest and the tile says where it is", () => {
    const view = shapeHub(input({ web: true }));
    if (view.state !== "hub") throw new Error(view.state);
    expect(view.latest.map((l) => l.title)).toEqual(["Kickoff notes"]);
    expect(view.mailLeftOut).toBe(true);
  });

  it("a deleted client shows a deleted state, never its old name", () => {
    const view = shapeHub(
      input({
        reads: reads({ contacts: book({ companies: [company({ deletedAt: at(13, 9) })] }) }),
      }),
    );
    expect(view).toEqual({ state: "deleted", title: "This client was deleted" });
    expect(JSON.stringify(view)).not.toContain("Northwind");
  });

  it("without its contacts row, the registry says whether it's gone or renamed", () => {
    const cut = book({ companies: [], truncated: [{ collection: "companies" }] as never });
    const gone = reads({
      contacts: cut,
      records: { "company:co1": rec(CO, "Northwind", at(13, 9)) },
    });
    expect(shapeHub(input({ reads: gone }))).toEqual({
      state: "deleted",
      title: "This client was deleted",
    });
    const renamed = reads({
      contacts: null,
      records: { "company:co1": rec(CO, "Northwind Group") },
    });
    expect(shapeHub(input({ reads: renamed }))).toMatchObject({
      state: "hub",
      name: "Northwind Group",
    });
  });

  it("waits for its read, and without Contacts keeps the picked name", () => {
    expect(shapeHub(input({ reads: NO_HUB_READS, readsLoaded: false }))).toEqual({
      state: "loading",
    });
    const view = shapeHub(input({ reads: NO_HUB_READS }));
    expect(view).toMatchObject({ state: "hub", name: "Northwind", people: [] });
  });

  it("a project's Hub is the project, its tasks and its client's meetings", () => {
    const view = shapeHub(
      input({
        subject: { kind: "project", id: "b-nw", label: "" },
        reads: reads({ links: {} }),
      }),
    );
    if (view.state !== "hub") throw new Error(view.state);
    expect(view.name).toBe("Northwind");
    expect(view.open).toEqual({ type: "project", id: "b-nw" });
    expect(view.tasks).toHaveLength(2);
    expect(view.meeting?.title).toBe("Northwind check-in");
    expect(shapeHub(input({ subject: { kind: "project", id: "gone", label: "Old" } }))).toEqual({
      state: "deleted",
      title: "This project was deleted",
    });
  });
});

describe("Pinned item (1×1, 2×1)", () => {
  it("a task is its ring, title and date", () => {
    const view = shapeHub(
      input({
        subject: {
          kind: "item",
          type: "task",
          id: "Send the revised scope",
          label: "x",
          icon: null,
        },
      }),
    );
    if (view.state !== "item") throw new Error(view.state);
    expect(view.item.title).toBe("Send the revised scope");
    expect(view.item.task?.late).toBe(true);
  });

  it("a deleted task or note says so, never its old name", () => {
    expect(
      shapeHub(
        input({
          subject: { kind: "item", type: "task", id: "gone", label: "Old task", icon: null },
        }),
      ),
    ).toEqual({ state: "deleted", title: "This task was deleted" });
    const reads2 = reads({ records: { "note:n1": rec(NOTE, "Kickoff notes", at(13, 9)) } });
    expect(
      shapeHub(
        input({
          subject: { kind: "item", type: "note", id: "n1", label: "Kickoff notes", icon: null },
          reads: reads2,
        }),
      ),
    ).toEqual({ state: "deleted", title: "This note was deleted" });
  });

  it("a note shows its current name from the registry", () => {
    const view = shapeHub(
      input({ subject: { kind: "item", type: "note", id: "n1", label: "Old name", icon: null } }),
    );
    expect(view).toMatchObject({ state: "item", item: { title: "Kickoff notes", fact: "Note" } });
  });
});

describe("fitting the blocks", () => {
  const ROW = 34;

  it("a block shows what fits under its label, with N more, never 1 more", () => {
    expect(fitBlock(3, BLOCK_LABEL_H + 3 * ROW, ROW)).toEqual({ shown: 3, more: 0 });
    // Two rows and a more line fit, not three: 2 shown, 2 more.
    expect(fitBlock(4, BLOCK_LABEL_H + 3 * ROW, ROW)).toEqual({ shown: 2, more: 2 });
  });

  it("stacked blocks share the height fairly and never say 1 more", () => {
    const height = 2 * BLOCK_LABEL_H + 6 * ROW + 2 * BLOCK_MORE_H + 6;
    const [a, b] = fitStack([8, 8], height, ROW, 6);
    expect(a!.shown).toBe(b!.shown);
    for (const counts of [
      [3, 5],
      [4, 1],
      [1, 4],
      [1, 1],
      [2, 1],
      [1, 2],
    ]) {
      for (let h = 0; h < 400; h += 3) {
        for (const f of fitStack(counts, h, ROW, 6)) {
          expect(f.shown).toBeGreaterThanOrEqual(0);
          // A block either draws (a row, or "N more" of two and up) or is left out whole.
          if (blockShows(f)) expect(f.more).not.toBe(1);
          else expect(f.shown).toBe(0);
        }
      }
    }
  });

  it("a one-row block shows its row or nothing, never a bare label (2×2 at 1024×700 on the web)", () => {
    const [tasks, latest] = fitStack([4, 1], 146, ROW, 6);
    expect(blockShows(tasks!)).toBe(true);
    expect(latest!.shown === 1 || !blockShows(latest!)).toBe(true);
    // With room, the one row shows.
    const [, roomy] = fitStack([4, 1], 2 * BLOCK_LABEL_H + 3 * ROW + BLOCK_MORE_H + 6, ROW, 6);
    expect(roomy).toEqual({ shown: 1, more: 0 });
  });

  it("words: the open line and the block label", () => {
    expect(openLine(4, 1)).toBe("4 open, 1 late");
    expect(openLine(1, 0, { word: true })).toBe("1 open task");
    expect(openLine(0, 0)).toBe("No open tasks");
    expect(tasksLabel(1)).toBe("Open tasks, 1 late");
    expect(tasksLabel(0)).toBe("Open tasks");
  });
});
