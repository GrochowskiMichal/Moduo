import type { Meta, StoryObj } from "@storybook/react";

import type { DayItem } from "@/features/calendar/today";
import { type UpNextThing, upNextThing } from "@/features/calendar/up-next";
import type { FocusRow } from "@/features/tasks/home";
import type { Task as TaskModel } from "@/features/tasks/model";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { UP_NEXT_EMPTY_TITLE, UpNextBody } from "./up-next-widget";

// HW-13 — Up next at the two sizes it offers, with the studio's day
// (studio-group1.js `DAY`, `QUEUE`; Monday 14 December, 10:40).
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();

function ev(
  id: string,
  title: string,
  [sh, sm]: [number, number],
  [eh, em]: [number, number],
  over: Partial<DayItem> = {},
): DayItem {
  return {
    key: id,
    kind: "meeting",
    entityType: "event",
    entityId: id,
    title,
    startMs: at(sh, sm),
    endMs: at(eh, em),
    where: "Google Meet",
    hue: "blue",
    joinUrl: `https://meet.google.com/${id}`,
    ...over,
  };
}

const DAY: DayItem[] = [
  ev("standup", "Standup", [9, 30], [9, 45]),
  ev("scope", "Revised scope for Northwind", [10, 0], [11, 0], {
    kind: "block",
    entityType: "task",
    where: "Task in Northwind",
    hue: null,
    joinUrl: null,
  }),
  ev("checkin", "Northwind check-in", [11, 30], [12, 0], {
    where: "Google Meet, Jonas Schmidt and Ana Nowak",
  }),
  ev("lunch", "Lunch with Tomasz", [13, 0], [14, 0], {
    kind: "personal",
    where: "Bar Mleczny, Hoża 54",
    hue: "green",
    joinUrl: null,
  }),
  ev("due", "Send Northwind the revised scope", [14, 0], [14, 0], {
    kind: "task",
    entityType: "task",
    endMs: null,
    where: "Due, Northwind",
    hue: null,
    joinUrl: null,
  }),
  ev("review", "Design review: Home widgets", [15, 30], [16, 15], {
    where: "Google Meet, 6 people",
  }),
  ev("ana", "1:1 with Ana", [17, 0], [17, 30], { where: "Room 2", joinUrl: null }),
  ev("climbing", "Climbing", [18, 30], [20, 0], {
    kind: "personal",
    where: "Bloc 8",
    hue: "green",
    joinUrl: null,
  }),
];

function row(title: string, project: string, when: string | null, color = "blue"): FocusRow {
  return {
    task: { id: title, title } as TaskModel,
    done: false,
    project,
    projectColor: color,
    when,
    late: false,
    estimate: null,
  };
}

const QUEUE: FocusRow[] = [
  row("Send Northwind the revised scope", "Northwind", "14:00"),
  row("Review the Q1 hiring plan comments", "Operations", "Today", "green"),
];

const NOW = at(10, 40);
const thingAt = (nowMs: number, items = DAY, tasks = QUEUE): UpNextThing =>
  upNextThing({ items, tasks, nowMs });

const meta: Meta = {
  title: "Home fit/Up next",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const ALL: WidgetSize[] = ["1x1", "2x1"];

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {(s) => <UpNextBody size={s} thing={thingAt(NOW)} nowMs={NOW} canWrite />}
      </FitMatrix>
    </FitPage>
  ),
});

/** 1×1: "In 50 min", the time on the display steps, the meeting. */
export const Small = sizeStory("1x1");
/** 2×1: the time on the left, the meeting beside it; from 860 px inside, "Later". */
export const Medium = sizeStory("2x1");

/** Starts in 8 minutes (Join), and in the meeting now. */
export const Live: Story = {
  render: () => (
    <FitPage>
      {[at(11, 22), at(11, 42)].map((nowMs) => (
        <FitMatrix key={nowMs} sizes={ALL}>
          {(s) => <UpNextBody size={s} thing={thingAt(nowMs)} nowMs={nowMs} canWrite />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};

/** No meeting left: the next task with Start; a view-only member sees no Start. */
export const Task: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(s) => <UpNextBody size={s} thing={thingAt(at(17, 40))} nowMs={at(17, 40)} canWrite />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => (
          <UpNextBody size={s} thing={thingAt(at(17, 40))} nowMs={at(17, 40)} canWrite={false} />
        )}
      </FitMatrix>
    </FitPage>
  ),
};

const LONG_MEETING = ev(
  "offsite",
  "Quarterly planning offsite with the whole Northwind team and the agency",
  [9, 0],
  [17, 0],
  { where: "Hotel Bristol, Krakowskie Przedmieście 42/44, Warsaw, 14 people" },
);
const LATE_MEETING = ev(
  "late",
  "Review the brand deck with the round-two logos and the new type",
  [16, 0],
  [17, 30],
);
const LONG_TASK = row(
  "Update the brand deck with the round-two logos, and the follow-up from last week's call",
  "A project with a very long name indeed",
  null,
);

/** Long titles, "In 5 h 20 min", "Now, 1 h 57 min left", a task with no date. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(s) => (
          <UpNextBody
            size={s}
            thing={thingAt(at(10, 40), [LATE_MEETING])}
            nowMs={at(10, 40)}
            canWrite
          />
        )}
      </FitMatrix>
      <FitMatrix sizes={ALL}>
        {(s) => (
          <UpNextBody
            size={s}
            thing={thingAt(at(15, 3), [LONG_MEETING, ...DAY.slice(5)])}
            nowMs={at(15, 3)}
            canWrite
          />
        )}
      </FitMatrix>
      <FitMatrix sizes={ALL}>
        {(s) => (
          <UpNextBody size={s} thing={thingAt(at(21), DAY, [LONG_TASK])} nowMs={at(21)} canWrite />
        )}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;

/** Nothing left, first failure, stale (a meeting, a task), loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(size) => <UpNextBody size={size} thing={{ kind: "none" }} nowMs={NOW} canWrite />}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, nowMs: NOW },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            nowMs: at(11, 22),
          },
          {
            name: "stale-task",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            nowMs: at(17, 40),
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, nowMs: NOW },
        ] as const
      ).map(({ name, nowMs, ...source }) => (
        <FitMatrix key={name} sizes={ALL}>
          {(size) => (
            <SourceGate
              tile={{ name: "Up next" }}
              source={source}
              isEmpty={false}
              empty={{ title: UP_NEXT_EMPTY_TITLE }}
              errorTitle="Couldn't load what's next"
              now={new Date(NOW)}
            >
              {(stale) => (
                <UpNextBody
                  size={size}
                  thing={thingAt(nowMs)}
                  nowMs={nowMs}
                  canWrite
                  stale={stale}
                />
              )}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
