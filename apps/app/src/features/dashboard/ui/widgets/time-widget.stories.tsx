import type { Meta, StoryObj } from "@storybook/react";

import type { TimeDays, TimeProject } from "@/features/tasks/home";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { type ProjectColors, TimeBody } from "./time-widget";

// HW-43 — Time at the three sizes it offers, with the studio's week
// (studio-group4.js `TPROJ`, `TDAYS`: 31h 20m, Tuesday to Monday 14 December).
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const DAYS = [
  ["2026-12-08", "Tue"],
  ["2026-12-09", "Wed"],
  ["2026-12-10", "Thu"],
  ["2026-12-11", "Fri"],
  ["2026-12-12", "Sat"],
  ["2026-12-13", "Sun"],
  ["2026-12-14", "Mon"],
] as const;

/** A project from minutes per day (Tuesday first). */
function p(key: string, name: string | null, minutes: number[]): TimeProject {
  const days = minutes.map((m) => m * 60);
  return {
    key,
    projectId: name === null ? null : key,
    name,
    seconds: days.reduce((a, b) => a + b, 0),
    days,
  };
}

function week(projects: TimeProject[]): TimeDays {
  return {
    days: DAYS.map(([day, label], i) => ({
      day,
      label,
      seconds: projects.reduce((sum, x) => sum + x.days[i], 0),
    })),
    projects,
    totalSeconds: projects.reduce((sum, x) => sum + x.seconds, 0),
  };
}

/** The studio's projects and days: rows sum to `TPROJ`, columns to `TDAYS`. */
const WEEK = week([
  p("northwind", "Northwind", [200, 200, 180, 150, 0, 0, 30]),
  p("acme", "Acme", [120, 130, 120, 100, 0, 0, 20]),
  p("moduo", "Moduo", [60, 80, 90, 70, 0, 30, 0]),
  p("operations", "Operations", [30, 50, 40, 60, 0, 0, 20]),
  p("admin", "Admin", [10, 20, 20, 40, 0, 0, 10]),
]);

/** The studio's project hues (`PROJ`), as label colours. */
const COLORS: ProjectColors = new Map([
  ["northwind", "blue"],
  ["acme", "pink"],
  ["moduo", "violet"],
  ["operations", "green"],
  ["admin", "amber"],
]);

/** Three-digit hours, the longest a total can say: 112h 45m. */
const LONG = week([
  p("northwind", "Northwind", [1000, 1000, 1000, 1000, 900, 800, 960]),
  p("long", "A project with a much longer name than most", [60, 0, 0, 0, 0, 0, 0]),
  p("private", null, [0, 45, 0, 0, 0, 0, 0]),
]);
/** Under an hour, on one project, today only. */
const MINUTES = week([p("moduo", "Moduo", [0, 0, 0, 0, 0, 0, 45])]);
/** Exact hours, no minutes, one project you can't see. */
const HOURS = week([p("private", null, [0, 0, 240, 0, 180, 0, 0])]);
const NONE = week([]);

const RUNNING = { taskId: "t-scope", title: "Send Northwind the revised scope" };

const meta: Meta = {
  title: "Home fit/Time",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <TimeBody week={WEEK} colors={COLORS} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1: "Last 7 days" and the total (a tall window's 1×1 draws the days). */
export const Small = sizeStory("1x1");
/** 2×1: the total beside the projects; narrow, the projects as one bar. */
export const Medium = sizeStory("2x1");
/** 2×2: the total, the days as bars (today strong) and the projects. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["1x1", "2x1", "2x2"];

/** A timer running: its line at the top of the tall layout. */
export const Running: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <TimeBody week={WEEK} colors={COLORS} running={RUNNING} clock="0:42" />}
      </FitMatrix>
    </FitPage>
  ),
};

/** 112h 45m with a long project name and a private one, 45 minutes alone, exact hours. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <TimeBody week={LONG} colors={COLORS} />}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <TimeBody week={MINUTES} colors={COLORS} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <TimeBody week={HOURS} colors={COLORS} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** Nothing tracked, first failure, stale, stale and nothing tracked, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <TimeBody week={NONE} colors={COLORS} />}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, data: WEEK },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            data: WEEK,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            data: NONE,
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, data: WEEK },
        ] as const
      ).map(({ name, data, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {() => (
            <SourceGate
              tile={{ name: "Time" }}
              source={source}
              isEmpty={false}
              empty={{ title: "Nothing tracked yet" }}
              errorTitle="Couldn't load your time"
              now={NOW}
            >
              {(stale) => <TimeBody week={data} colors={COLORS} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
