import type { Meta, StoryObj } from "@storybook/react";

import type { FocusRow } from "@/features/tasks/home";
import type { Task as TaskModel } from "@/features/tasks/model";

import type { WidgetSize } from "../../engine/types";
import type { HubFull, HubLatest, HubView } from "../../hub";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { HubBody } from "./hub-widget";

// HW-30 — Hub (W19) at every size it offers, with the studio's Northwind
// (studio-group3.js `hubW`; Monday 14 December, 10:40): a client with a
// meeting, a quiet client, Moduo on the web, Pinned item (a task, a note) and
// the states. e2e/tests/visual/home-fit.spec.ts runs the fit check over every
// tile here (FIT_STORIES).

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(14, 10, 40);

function row(title: string, when: string | null, late = false): FocusRow {
  return {
    task: { id: title, title } as TaskModel,
    done: false,
    project: "Northwind",
    projectColor: "blue",
    when,
    late,
    estimate: null,
  };
}

const TASKS: FocusRow[] = [
  row("Send Northwind the revised scope", "Thu", true),
  row("Book the workshop room", "Tomorrow"),
  row("Draft the Q1 retainer", "Dec 21"),
  row("Collect brand assets from Ana", null),
];

const latest = (key: string, type: string, title: string, atMs: number): HubLatest => ({
  key,
  type,
  id: key,
  title,
  icon: null,
  atMs,
});

const LATEST: HubLatest[] = [
  latest("m1", "email", "Re: revised scope", at(14, 9, 12)),
  latest("n1", "note", "Kickoff notes", at(12, 16)),
  latest("f1", "file", "Northwind brand guide.pdf", at(11, 11)),
  latest("ch1", "chat", "#northwind: Ana shared the deck", at(10, 15)),
];

const PEOPLE = [
  { id: "c1", name: "Jonas Schmidt", avatarUrl: null },
  { id: "c2", name: "Ana Nowak", avatarUrl: null },
  { id: "c3", name: "Tomasz Wrona", avatarUrl: null },
];

const CLIENT: HubFull = {
  state: "hub",
  open: { type: "company", id: "co1" },
  name: "Northwind",
  people: PEOPLE,
  meeting: {
    key: "checkin",
    eventId: "checkin",
    title: "Northwind check-in",
    startMs: at(14, 11, 30),
    endMs: at(14, 12),
    where: "Google Meet",
    people: ["Jonas Schmidt", "Ana Nowak"],
    joinUrl: "https://meet.google.com/checkin",
  },
  tasks: TASKS,
  late: 1,
  latest: LATEST,
  lastTouchMs: at(14, 9, 12),
  mailLeftOut: false,
};

const QUIET: HubFull = {
  ...CLIENT,
  name: "Fjord Studio",
  people: PEOPLE.slice(0, 1),
  meeting: null,
  tasks: TASKS.slice(1, 2),
  late: 0,
  latest: LATEST.slice(1, 3),
  lastTouchMs: at(12, 16),
};

const WEB: HubFull = {
  ...CLIENT,
  latest: LATEST.filter((l) => l.type !== "email"),
  mailLeftOut: true,
};

const TASK_ITEM: HubView = {
  state: "item",
  item: {
    type: "task",
    id: "scope",
    title: "Send Northwind the revised scope",
    icon: null,
    task: TASKS[0]!,
    fact: "Thu",
  },
};

const NOTE_ITEM: HubView = {
  state: "item",
  item: { type: "note", id: "n1", title: "Kickoff notes", icon: null, task: null, fact: "Note" },
};

const meta: Meta = {
  title: "Home fit/Hub",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const ALL: WidgetSize[] = ["1x1", "2x1", "2x2", "4x2", "4x4"];

const matrix = (sizes: WidgetSize[], view: HubView): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={sizes}>{(s) => <HubBody view={view} size={s} nowMs={NOW} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1, Pinned item for a client: the name, "Next meeting", its title, when. */
export const Small = matrix(["1x1"], CLIENT);
/** 2×1: the client with "4 open, 1 late", its people from 300 px, the meeting and tasks as rows. */
export const Medium = matrix(["2x1"], CLIENT);
/** 2×2: the meeting line, Open tasks and Latest stacked (two columns from 420 px inside). */
export const Large = matrix(["2x2"], CLIENT);
/** 4×2 and 4×4: from 860 px inside, the meeting large on the left with Join, the blocks as columns. */
export const ExtraLarge = matrix(["4x2", "4x4"], CLIENT);
/** A quiet client: no meeting booked, Book, its last touch. */
export const Quiet = matrix(ALL, QUIET);
/** On the web: mail leaves Latest, and the tile says where it is. */
export const Web = matrix(ALL, WEB);
/** Pinned item: a task (its ring and date) and a note (its kind). */
export const Item: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{(s) => <HubBody view={TASK_ITEM} size={s} nowMs={NOW} />}</FitMatrix>
      <FitMatrix sizes={ALL}>{(s) => <HubBody view={NOTE_ITEM} size={s} nowMs={NOW} />}</FitMatrix>
    </FitPage>
  ),
};
/** One task and one latest, and a client with nothing yet: no block is a bare label. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(s) => (
          <HubBody
            view={{ ...CLIENT, tasks: TASKS.slice(0, 1), latest: LATEST.slice(0, 1) }}
            size={s}
            nowMs={NOW}
          />
        )}
      </FitMatrix>
      <FitMatrix sizes={ALL}>
        {(s) => (
          <HubBody
            view={{ ...QUIET, tasks: [], late: 0, latest: [], lastTouchMs: null }}
            size={s}
            nowMs={NOW}
          />
        )}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;

/** Nothing picked yet, loading, a deleted client (never its old name), a first failure and a stale read. */
export const States: Story = {
  render: () => (
    <FitPage>
      {(
        [
          { state: "pick" },
          { state: "loading" },
          { state: "deleted", title: "This client was deleted" },
        ] as HubView[]
      ).map((view) => (
        <FitMatrix key={view.state} sizes={ALL}>
          {(s) => <HubBody view={view} size={s} nowMs={NOW} />}
        </FitMatrix>
      ))}
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload },
          { name: "stale", loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload },
        ] as const
      ).map(({ name, ...source }) => (
        <FitMatrix key={name} sizes={ALL}>
          {(s) => (
            <SourceGate
              tile={{ name: CLIENT.name }}
              source={source}
              isEmpty={false}
              empty={{ title: "Nothing here yet" }}
              errorTitle="Couldn't load this hub"
              now={new Date(NOW)}
            >
              {(stale) => <HubBody view={CLIENT} size={s} nowMs={NOW} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
