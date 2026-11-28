// What the v4 reader shows beside the mail that the mail engine doesn't hold: the
// work the email is joined to (the summary line), a teammate who finished its task
// (58 a), a newsletter's open rate, and Calendar's day for an invite (its clash and
// the right panel's Today). Tasks and Calendar will feed these; until then the `v4`
// fixture world stands in (`testing/v4-fixture.ts`, loaded on demand), as the list's
// row extras do (use-row-extras.ts). Anywhere else the reader shows the engine's
// facts and the spine's links only.

import { useEffect, useState } from "react";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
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

export type V4ReaderWorld = {
  extras(threadId: string): V4ReaderExtras | null;
  /** Calendar: whether a calendar that answers invites is connected, and a day's events. */
  calendar: { connected: boolean; eventsOn(dayMs: number): V4CalendarEvent[] };
};

const REAL: V4ReaderWorld = {
  extras: () => null,
  calendar: { connected: true, eventsOn: () => [] },
};

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

async function fixtureWorld(nowMs: number, scenario: readonly string[]): Promise<V4ReaderWorld> {
  const { v4Extras, v4Calendar, V4_PEOPLE } = await import("../testing/v4-fixture");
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
      eventsOn: (dayMs) => events.filter((e) => sameDay(e.startMs, dayMs)),
    },
  };
}

/** The reader's world: the fixture's stand-ins on the v4 fixture, else the real one. */
export function useReaderWorld(nowMs: number, enabled: boolean): V4ReaderWorld {
  const [world, setWorld] = useState(REAL);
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
  return world;
}
