// What the v4 reader shows beside the mail that the mail engine doesn't hold: the
// work the email is joined to (the summary line), a teammate who finished its task
// (58 a), a newsletter's open rate, and Calendar's day for an invite (its clash and
// the right panel's Today). Tasks and Calendar will feed these; until then the `v4`
// fixture world stands in (`testing/v4-fixture.ts`, loaded on demand), as the list's
// row extras do (use-row-extras.ts). Anywhere else the reader shows the engine's
// facts and the spine's links only.

import { useEffect, useMemo, useState } from "react";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import {
  type ProjectFacts,
  type ProjectHint,
  type ProjectSources,
  suggestProject,
} from "./link-suggest";
import {
  clockOf,
  dateLong,
  dayLabel,
  NO_FACTS,
  type V4PanelFacts,
  type V4PanelPerson,
  type V4PanelTask,
} from "./panel-model";
import type { V4ReaderWork } from "./reader-model";

export type V4CalendarEvent = {
  title: string;
  startMs: number;
  endMs: number;
  kind?: "focus" | "invite";
};

export type V4ReaderExtras = {
  work: V4ReaderWork | null;
  /** "Tomasz finished this at 14:20: “Answer Dana's two questions”". */
  finished: { by: string; atMs: number; task: string } | null;
  /** "Field Notes, weekly. You opened 2 of the last 10." */
  newsletter: { cadence: string; opened: number; of: number } | null;
};

/** The right panel's stand-ins (MV4-5): Contacts' facts and the email's work. */
export type V4PanelWorld = {
  /** True on the v4 fixture: its people and work stand in for Contacts and Tasks. */
  fixture: boolean;
  person(address: string): V4PanelPerson | null;
  facts(threadId: string): V4PanelFacts | null;
  /** Lab states: Contact still loading or failing (2a:panel-loading, -error), `t`
   *  failing (2a:panel-taskfail). */
  contactState: "loading" | "error" | null;
  taskFails: boolean;
  /** "Link to {project}" (call 169): the fixture's linked emails stand in. */
  suggestProject?: (address: string) => ProjectHint | null;
};

export type V4ReaderWorld = {
  extras(threadId: string): V4ReaderExtras | null;
  /** Calendar: whether a calendar that answers invites is connected, and a day's events.
   *  `eventsKnown` false: nothing read Calendar, so no clash and no free time is claimed
   *  (E6); the day shows the invite alone. */
  calendar: {
    connected: boolean;
    eventsKnown: boolean;
    eventsOn(dayMs: number): V4CalendarEvent[];
  };
  panel: V4PanelWorld;
};

const REAL: V4ReaderWorld = {
  extras: () => null,
  calendar: { connected: true, eventsKnown: false, eventsOn: () => [] },
  panel: {
    fixture: false,
    person: () => null,
    facts: () => null,
    contactState: null,
    taskFails: false,
  },
};

const STATUS: Record<string, string> = { todo: "To do", done: "Done" };

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

async function fixtureWorld(nowMs: number, scenario: readonly string[]): Promise<V4ReaderWorld> {
  const { v4Extras, v4Calendar, v4ContactWorld, V4_PEOPLE, v4ThreadSenders } =
    await import("../testing/v4-fixture");
  const all = v4Extras(nowMs);
  const cal = v4Calendar(nowMs);
  const first = (key: keyof typeof V4_PEOPLE) => V4_PEOPLE[key].name.split(" ")[0] ?? "";
  const extras = (threadId: string): V4ReaderExtras | null => {
    const x = all[threadId];
    if (!x) return null;
    const links = x.links ?? {};
    const more = [links.project, links.event, links.note, links.chat].filter(Boolean).length;
    const assigned = x.assignedTo ? first(x.assignedTo) : undefined;
    const work: V4ReaderWork | null =
      x.task || assigned
        ? {
            task: x.task ? { title: x.task.title } : undefined,
            assignedTo: assigned,
            more,
          }
        : null;
    const t = x.task;
    const finished =
      t?.status === "done" && t.doneBy && t.doneBy !== "me" && t.doneAtMs
        ? { by: first(t.doneBy), atMs: t.doneAtMs, task: t.title }
        : null;
    return { work, finished, newsletter: x.newsletter ?? null };
  };
  const events = [...cal.today, ...cal.inviteDay];
  return {
    extras,
    calendar: {
      connected: !scenario.includes("inviteNoCal"),
      eventsKnown: true,
      eventsOn: (dayMs) => events.filter((e) => sameDay(e.startMs, dayMs)),
    },
    panel: {
      ...fixturePanel(nowMs, scenario, { all, people: V4_PEOPLE, contacts: v4ContactWorld }),
      suggestProject: fixtureSuggest(all, v4ThreadSenders()),
    },
  };
}

type FixtureMod = typeof import("../testing/v4-fixture");

/** The v4 fixture's people and work as the right panel reads them. */
function fixturePanel(
  nowMs: number,
  scenario: readonly string[],
  src: {
    all: ReturnType<FixtureMod["v4Extras"]>;
    people: FixtureMod["V4_PEOPLE"];
    contacts: FixtureMod["v4ContactWorld"];
  },
): V4PanelWorld {
  type Key = keyof FixtureMod["V4_PEOPLE"];
  const contacts = src.contacts(scenario.includes("panelLong"));
  const byEmail = new Map(
    (Object.entries(src.people) as [Key, FixtureMod["V4_PEOPLE"][Key]][]).map(([k, p]) => [
      p.email.toLowerCase(),
      k,
    ]),
  );
  const when = (ms: number) => dayLabel(ms, nowMs);
  const clock = clockOf;
  const noon = (day: string) => new Date(`${day}T12:00:00`).getTime();
  const person = (address: string): V4PanelPerson | null => {
    const key = byEmail.get(address.toLowerCase());
    if (!key || key === "me") return null;
    const p = src.people[key] as {
      name: string;
      email: string;
      company?: string;
      role?: string;
      automated?: boolean;
    };
    const c = contacts[key];
    const team = p.company === "Northwind Studio";
    return {
      name: p.name,
      email: p.email,
      role: p.role ?? null,
      company: p.company ?? null,
      companyKind: p.company ? (team ? "team" : "client") : null,
      contact: !!c?.contact,
      automated: !!p.automated,
      contactId: c?.contact ? `fixture:${key}` : null,
      openWork: (c?.openWork ?? []).map((w, i) => ({ id: `${key}:${i}`, ...w })),
      openCount: c?.openCount ?? c?.openWork.length ?? 0,
      nextMeeting: c?.nextMeeting ? { id: null, ...c.nextMeeting } : null,
      companyPeople: c?.companyPeople ?? null,
    };
  };
  type Extras = ReturnType<FixtureMod["v4Extras"]>[string];
  const name = (k: Key) => src.people[k].name;
  const offline = scenario.includes("taskOffline");
  const fixtureTask = (threadId: string, t: NonNullable<Extras["task"]>): V4PanelTask => ({
    id: `fixture:${threadId}`,
    title: t.title,
    done: t.status === "done",
    status: STATUS[t.status] ?? t.status,
    due: t.due ? dateLong(noon(t.due)) : null,
    dueShort: t.due ? when(noon(t.due)) : null,
    assignee: { name: t.assignee === "me" ? "You" : name(t.assignee), you: t.assignee === "me" },
    project: t.project,
    newReplyAtMs: t.newReplyAtMs ?? null,
    offline,
  });
  const linked = (links: NonNullable<Extras["links"]>): Partial<V4PanelFacts> => ({
    project: links.project ?? null,
    people: (links.people ?? []).map((k) => ({
      name: name(k),
      email: src.people[k].email,
      kind:
        (src.people[k] as { company?: string }).company === "Northwind Studio"
          ? ("Teammate" as const)
          : ("Contact" as const),
    })),
    event: links.event
      ? {
          title: links.event.title,
          when: `${when(links.event.startMs)} ${clock(links.event.startMs)}`,
        }
      : null,
    note: links.note ? { id: null, title: links.note.title } : null,
    chat: links.chat
      ? { channel: links.chat.channel, excerpt: links.chat.excerpt, when: when(links.chat.atMs) }
      : null,
  });
  const facts = (threadId: string): V4PanelFacts | null => {
    const x = src.all[threadId];
    if (!x) return null;
    return {
      ...NO_FACTS,
      ...linked(x.links ?? {}),
      task: x.task ? fixtureTask(threadId, x.task) : null,
    };
  };
  return {
    fixture: true,
    person,
    facts,
    contactState: scenario.includes("panelLoading")
      ? "loading"
      : scenario.includes("panelError")
        ? "error"
        : null,
    taskFails: scenario.includes("taskFails"),
  };
}

/** The fixture's "Link to {project}": its emails linked to a project, by sender (Ana's
 *  Spring campaign makes Jonas's email, also from fjordline.example, offer it). */
function fixtureSuggest(
  all: ReturnType<FixtureMod["v4Extras"]>,
  senders: Record<string, string>,
): (address: string) => ProjectHint | null {
  const linked: ProjectSources["linked"][number][] = [];
  const projects = new Map<string, ProjectFacts>();
  for (const [threadId, x] of Object.entries(all)) {
    const name = x.links?.project?.name;
    const from = senders[threadId];
    if (!name || !from) continue;
    const id = `fixture:project:${name}`;
    projects.set(id, { label: name, atMs: 0, open: true });
    linked.push({ from, projects: [{ id, atMs: 0 }] });
  }
  return (address) => suggestProject(address, { linked, projects, contacts: [] });
}

const sameDayEvents = (events: readonly V4CalendarEvent[]) => (dayMs: number) =>
  events.filter((e) => sameDay(e.startMs, dayMs));

/**
 * The reader's world: the fixture's stand-ins on the v4 fixture, else the real one. With
 * `events` (Calendar's events, when the page has them) an invite's day is that day's
 * events; without, nothing is claimed about the day.
 */
export function useReaderWorld(
  nowMs: number,
  enabled: boolean,
  events?: readonly V4CalendarEvent[],
): V4ReaderWorld {
  const [fixture, setWorld] = useState<V4ReaderWorld | null>(null);
  const day = new Date(nowMs).toDateString();
  useEffect(() => {
    const scenario = mailFixtureScenario();
    if (!enabled || mailEngineMode() !== "fixture" || !scenario.includes("v4")) return;
    let live = true;
    void fixtureWorld(new Date(day).getTime() + 12 * 3_600_000, scenario).then(
      (w) => {
        if (live) setWorld(w);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [day, enabled]);
  const real = useMemo(
    () =>
      events
        ? {
            ...REAL,
            calendar: { connected: true, eventsKnown: true, eventsOn: sameDayEvents(events) },
          }
        : REAL,
    [events],
  );
  return fixture ?? real;
}
