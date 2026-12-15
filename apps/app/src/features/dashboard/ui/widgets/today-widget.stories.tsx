import type { Meta, StoryObj } from "@storybook/react";

import type { DayItem } from "@/features/calendar/today";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { TodayBody } from "./today-widget";

// HW-12 — Today at the three sizes it offers, with the studio's day
// (studio-group1.js `DAY`) at 10:40. e2e/tests/visual/home-fit.spec.ts runs
// the fit check over every tile here (FIT_STORIES).

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();
const NOW = at(10, 40);

function item(
  key: string,
  [sh, sm]: [number, number],
  end: [number, number] | null,
  title: string,
  kind: DayItem["kind"],
  where: string,
  hue: DayItem["hue"],
  joinUrl: string | null = null,
): DayItem {
  return {
    key,
    kind,
    entityType: kind === "block" || kind === "task" ? "task" : "event",
    entityId: key,
    title,
    startMs: at(sh, sm),
    endMs: end ? at(end[0], end[1]) : null,
    where,
    hue,
    joinUrl,
  };
}

const MEET = "https://meet.google.com/abc-defg-hij";
const DAY: DayItem[] = [
  item("standup", [9, 30], [9, 45], "Standup", "meeting", "Google Meet", "blue", MEET),
  item(
    "scope",
    [10, 0],
    [11, 0],
    "Revised scope for Northwind",
    "block",
    "Task in Northwind",
    null,
  ),
  item(
    "checkin",
    [11, 30],
    [12, 0],
    "Northwind check-in",
    "meeting",
    "Google Meet, Jonas Schmidt and Ana Nowak",
    "blue",
    MEET,
  ),
  item("lunch", [13, 0], [14, 0], "Lunch with Tomasz", "personal", "Bar Mleczny, Hoża 54", "green"),
  item("send", [14, 0], null, "Send Northwind the revised scope", "task", "Due, Northwind", null),
  item(
    "review",
    [15, 30],
    [16, 15],
    "Design review: Home widgets",
    "meeting",
    "Google Meet, 6 people",
    "blue",
    MEET,
  ),
  item("ana", [17, 0], [17, 30], "1:1 with Ana", "meeting", "Room 2", "blue"),
  item("climbing", [18, 30], [20, 0], "Climbing", "personal", "Bloc 8", "green"),
];

const meta: Meta = {
  title: "Home fit/Today",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {(s) => <TodayBody size={s} items={DAY} connected nowMs={NOW} />}
      </FitMatrix>
    </FitPage>
  ),
});

/** 2×2: the list from now on. */
export const Large = sizeStory("2x2");
/** 4×2: a list, and from 860 px inside the next meeting on the left. */
export const ExtraLarge = sizeStory("4x2");
/** 8×2: one line through the day. */
export const Wide = sizeStory("8x2");

const ALL: WidgetSize[] = ["2x2", "4x2", "8x2"];

/** In a meeting now (11:35): the row that's on, with Join and the minutes left. */
export const Live: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => <TodayBody size={s} items={DAY} connected nowMs={at(11, 35)} />}
      </FitMatrix>
    </FitPage>
  ),
};

/** A quiet day: two things left. */
export const Quiet: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => <TodayBody size={s} items={[DAY[2], DAY[6]]} connected nowMs={at(10, 40)} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const SIZES: WidgetSize[] = ["2x2", "4x2", "8x2"];

/** No calendar and nothing planned, the day over, the day over and stale, first failure, stale, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={SIZES} densities={["comfortable"]}>
        {(size) => <TodayBody size={size} items={[]} connected={false} nowMs={NOW} />}
      </FitMatrix>
      <FitMatrix sizes={SIZES} densities={["comfortable"]}>
        {(size) => <TodayBody size={size} items={DAY} connected nowMs={at(20, 30)} />}
      </FitMatrix>
      {(
        [
          {
            name: "over-stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            nowMs: at(20, 30),
          },
          { name: "error", loading: false, error: true, updatedAt: null, reload, nowMs: NOW },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            nowMs: NOW,
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, nowMs: NOW },
        ] as const
      ).map(({ name, nowMs, ...source }) => (
        <FitMatrix key={name} sizes={SIZES} densities={["comfortable"]}>
          {(size) => (
            <SourceGate
              tile={{ name: "Today" }}
              source={source}
              isEmpty={false}
              empty={{ title: "Nothing else today" }}
              errorTitle="Couldn't load your calendar"
              now={new Date(NOW)}
            >
              {(stale) => (
                <TodayBody size={size} items={DAY} connected nowMs={nowMs} stale={stale} />
              )}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
