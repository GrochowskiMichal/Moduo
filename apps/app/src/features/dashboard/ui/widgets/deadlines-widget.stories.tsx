import type { Meta, StoryObj } from "@storybook/react";

import type { Deadline } from "@/features/tasks/home";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { DeadlinesBody } from "./deadlines-widget";

// HW-14 — Deadlines at the three sizes it offers, with the studio's
// deadlines (studio-group1.js `DL`, `DLOVER`). e2e/tests/visual/home-fit.spec.ts
// runs the fit check over every tile here (FIT_STORIES).

/** The studio's project hues (`PROJ`), as label colours. */
const HUE: Record<string, string> = {
  Acme: "pink",
  Northwind: "blue",
  Moduo: "violet",
  Workshops: "red",
  Operations: "green",
  Brand: "teal",
  Admin: "amber",
};

function d(daysLeft: number, title: string, project: string | null): Deadline {
  return {
    taskId: `${title}-${daysLeft}`,
    title,
    projectId: project ?? "hidden",
    project,
    projectColor: project ? (HUE[project] ?? null) : null,
    dueOn: "2026-12-14",
    daysLeft,
  };
}

const DL: Deadline[] = [
  d(3, "Acme launch", "Acme"),
  d(4, "Northwind revised scope", "Northwind"),
  d(6, "January newsletter", "Moduo"),
  d(9, "Workshop contract signed", "Workshops"),
  d(14, "Q1 hiring plan", "Operations"),
  d(21, "Brand deck, version two", "Brand"),
];
const LATE: Deadline[] = [d(-2, "Invoice to Łukasz Wiśniewski", "Admin"), ...DL];
/** The longest words a "when" can say, and the nearest a big number can be. */
const EDGES: Deadline[] = [
  d(-23, "Renew the studio insurance", "Admin"),
  d(-1, "Send the workshop deposit invoice", "Workshops"),
  d(0, "Pay the Stripe invoice", "Admin"),
  d(1, "Call Paulina about the workshop contract", "Workshops"),
  d(28, "Update the brand deck with the round-two logos", "A project with a long name"),
  d(30, "Reply to the podcast invite", null),
];

const meta: Meta = {
  title: "Home fit/Deadlines",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{(s) => <DeadlinesBody size={s} deadlines={DL} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1: the nearest as a big number. */
export const Small = sizeStory("1x1");
/** 2×1: a list; short and roomy, the nearest on the left. */
export const Medium = sizeStory("2x1");
/** 2×2: a list; from 860 px inside, the nearest on the left. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["1x1", "2x1", "2x2"];

/** One deadline passed: factual, with the alert, never a red wall. */
export const Late: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => <DeadlinesBody size={s} deadlines={LATE} />}
      </FitMatrix>
    </FitPage>
  ),
};

/** 23 days late, a day late, due today, tomorrow, a long project name, a hidden project. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{(s) => <DeadlinesBody size={s} deadlines={EDGES} />}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => <DeadlinesBody size={s} deadlines={EDGES.slice(1)} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => <DeadlinesBody size={s} deadlines={EDGES.slice(2)} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** Nothing due, first failure, stale, stale and nothing due, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(size) => <DeadlinesBody size={size} deadlines={[]} />}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, rows: DL },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: LATE,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: [],
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, rows: DL },
        ] as const
      ).map(({ name, rows, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {(size) => (
            <SourceGate
              tile={{ name: "Deadlines" }}
              source={source}
              isEmpty={false}
              empty={{ title: "Nothing due in the next month" }}
              errorTitle="Couldn't load your tasks"
              now={NOW}
            >
              {(stale) => <DeadlinesBody size={size} deadlines={[...rows]} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
