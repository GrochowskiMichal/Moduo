import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import type { HabitView } from "../../habits";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import {
  HABITS_EMPTY,
  HABITS_ERROR,
  HABITS_NAME,
  HABITS_NONE_DRAWING,
  type HabitsActions,
  HabitsView,
} from "./habits-parts";

// HW-44 — W47 Habits at the two sizes it offers, with the studio's habits
// (studio-group4.js `HAB`). e2e/tests/visual/home-fit.spec.ts runs the fit
// check over every tile here (FIT_STORIES).

const meta: Meta = {
  title: "Home fit/Habits",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

/** The studio's week: Tuesday to Sunday, then today (Monday). */
const LETTERS = ["T", "W", "T", "F", "S", "S"];

const habit = (name: string, streak: number, week: number[], i: number): HabitView => {
  const recent = week.slice(0, 6).map(Boolean);
  // Four weeks ending today: a steady pattern before the studio's last week.
  const before = Array.from({ length: 21 }, (_, d) => (d + i) % 3 !== 0);
  return {
    id: `h${i}`,
    name,
    done: Boolean(week[6]),
    streak,
    recent,
    weeks: [...before, ...week.map(Boolean)],
  };
};

const HABITS: HabitView[] = [
  habit("Stretch", 9, [1, 1, 1, 1, 1, 1, 1], 0),
  habit("Read 20 pages", 12, [1, 1, 1, 1, 1, 1, 0], 1),
  habit("Drink 2 litres of water", 4, [0, 0, 1, 1, 1, 1, 0], 2),
  habit("Walk 8,000 steps", 5, [0, 1, 1, 1, 1, 1, 0], 3),
  habit("No phone after 22:00", 0, [1, 0, 1, 0, 0, 1, 0], 4),
  habit("Journal", 2, [0, 0, 0, 0, 1, 1, 0], 5),
];

const ACTIONS: HabitsActions = {
  tick: () => {},
  add: () => Promise.resolve(true),
  remove: () => {},
};

const view = (habits: HabitView[], canWrite = true, hoverRow?: number) => (
  <HabitsView
    habits={habits}
    letters={LETTERS}
    canWrite={canWrite}
    actions={ACTIONS}
    hoverRow={hoverRow}
  />
);

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => view(HABITS)}</FitMatrix>
    </FitPage>
  ),
});

/** 2×1: the rows that fit and "N more"; the last six days from 320 px wide. */
export const Medium = sizeStory("2x1");
/** 2×2: every habit, the day letters in the title row, and "Add a habit". */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

/** Hover on a row; view only (no ticking, no Add); one habit; a long name. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view(HABITS, true, 1)}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view(HABITS, false)}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() =>
          view([
            habit(
              "Practise the cello for half an hour before anyone else is up",
              31,
              [1, 1, 1, 1, 1, 1, 0],
              7,
            ),
          ])
        }
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** None yet (writer and reader), first failure, stale, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => view([])}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view([], false)}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload },
          { name: "stale", loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload },
          { name: "loading", loading: true, error: false, updatedAt: null, reload },
        ] as const
      ).map(({ name, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {() => (
            <SourceGate
              tile={{ name: HABITS_NAME }}
              source={source}
              isEmpty={false}
              empty={{ title: HABITS_EMPTY, illustration: HABITS_NONE_DRAWING }}
              errorTitle={HABITS_ERROR}
              now={NOW}
            >
              {(stale) => (
                <HabitsView
                  habits={HABITS}
                  letters={LETTERS}
                  canWrite
                  actions={ACTIONS}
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
