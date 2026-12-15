import type { Meta, StoryObj } from "@storybook/react";

import type { ReachReason, ReachRow } from "@/features/contacts/reach";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import {
  PeopleToReachBody,
  REACH_EMPTY,
  REACH_ERROR,
  REACH_NAME,
  type ReachActions,
} from "./people-to-reach-widget";

// HW-22 — People to reach at the two sizes it offers, with the studio's people
// (studio-group2.js `REACH`), in the order the shaper puts them.
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

function p(
  name: string,
  why: string,
  reason: ReachReason,
  company: string | null,
  about: string | null = null,
  email: string | null = "hello@example.com",
): ReachRow {
  return { contactId: name, name, why, reason, company, about, email };
}

const REACH: ReachRow[] = [
  p(
    "Paulina Zielińska",
    "Follow-up due today",
    "follow-up",
    "Zielińska Studio",
    "The workshop contract",
  ),
  p("Ewa Wójcik", "Lead quiet for 3 weeks", "lead-quiet", "Brightline"),
  p("Tomasz Lewandowski", "Last talked 2 months ago", "quiet", "Lumen"),
  p("Jonas Schmidt", "Last talked 6 weeks ago", "quiet", "Northwind"),
  p("Marek Kowalski", "Last talked 5 weeks ago", "quiet", "Kowalski & Co"),
];

/** The longest words a reason can say, a long name, no company, no address, and enough for "N more". */
const EDGES: ReachRow[] = [
  p(
    "Aleksandra Konstantynowicz-Wiśniewska",
    "Follow-up due 10 days ago",
    "follow-up",
    "Konstantynowicz Architecture and Interiors",
    "Signed contract for the second phase of the Warsaw office refit",
  ),
  p("Ben Carter", "Lead quiet for 11 months", "lead-quiet", null, null, null),
  p("Lea Novak", "Follow-up due yesterday", "follow-up", "Novak Studio", null),
  p("Ola Wrona", "Last talked 13 days ago", "quiet", "Wrona & Partners"),
  p("Kasia Mazur", "Last talked 2 years ago", "quiet", null),
  p("Piotr Zieliński", "Last talked 8 weeks ago", "quiet", "Zieliński Logistics"),
  p("Marta Kowalczyk", "Last talked 7 weeks ago", "quiet", "Kowalczyk Design"),
  p("Łukasz Wiśniewski", "Last talked 6 weeks ago", "quiet", "Lumen"),
  p("Ana Nowak", "Last talked 5 weeks ago", "quiet", "Northwind"),
  p("Ewa Wójcik", "Last talked 4 weeks ago", "quiet", "Brightline"),
  p("Jonas Schmidt", "Last talked 3 weeks ago", "quiet", "Northwind"),
  p("Paulina Zielińska", "Last talked 2 weeks ago", "quiet", "Zielińska Studio"),
];

const NOOP: ReachActions = { write: () => {}, later: () => {} };

const meta: Meta = {
  title: "Home fit/People to reach",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {() => <PeopleToReachBody rows={REACH} actions={NOOP} />}
      </FitMatrix>
    </FitPage>
  ),
});

/** 2×1: a list, two lines while everyone fits, else one. */
export const Medium = sizeStory("2x1");
/** 2×2: a list; from 860 px inside, the first person large on the left with Write. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

/** Hover on a row: Write and Later take the reason's place (the frame's hover picture). */
export const Hover: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <PeopleToReachBody rows={REACH} actions={NOOP} hoverRow={1} />}
      </FitMatrix>
    </FitPage>
  ),
};

/** Long names and companies, the longest reasons, no company, no address, "N more"; and view-only. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <PeopleToReachBody rows={EDGES} actions={NOOP} hoverRow={0} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <PeopleToReachBody rows={EDGES.slice(0, 2)} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <PeopleToReachBody rows={EDGES.slice(1, 2)} actions={NOOP} hoverRow={0} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** Nobody to reach, first failure, stale, stale and nobody, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <PeopleToReachBody rows={[]} />}</FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, rows: REACH },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: REACH,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: [],
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, rows: REACH },
        ] as const
      ).map(({ name, rows, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {() => (
            <SourceGate
              tile={{ name: REACH_NAME }}
              source={source}
              isEmpty={false}
              empty={{ title: REACH_EMPTY }}
              errorTitle={REACH_ERROR}
              now={NOW}
            >
              {(stale) => <PeopleToReachBody rows={[...rows]} stale={stale} actions={NOOP} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
