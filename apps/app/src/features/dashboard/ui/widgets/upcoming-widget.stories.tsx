import type { Meta, StoryObj } from "@storybook/react";

import type { UpcomingDay } from "@/features/tasks/home-upcoming";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { SourceGate } from "../../kit/source-gate";
import { FOCUS_ACTIONS_NOOP } from "./focus-sample";
import { TASKS_DONE_DRAWING } from "./focus-widget";
import {
  UPCOMING_EMPTY,
  UPCOMING_ERROR,
  UPCOMING_NAME,
  type UpcomingScope,
  UpcomingScopeLabel,
  UpcomingView,
} from "./upcoming-parts";
import { upcomingLong, upcomingSample } from "./upcoming-sample";

// HW-50 — W48 Upcoming at every size it offers (studio-group5.js `upcomingW`),
// with the studio's sample days (Monday 14 December, 10:40). The fit harness
// (e2e/tests/visual/home-fit.spec.ts) checks every tile of every story here.

const NOW = new Date(2026, 11, 14, 10, 40).getTime();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const reload = () => Promise.resolve();
const FRESH = { loading: false, error: false, updatedAt: NOW };
const NORTHWIND: UpcomingScope = { label: "Northwind", color: "blue", project: true };

type Case = {
  days: UpcomingDay[];
  canWrite?: boolean;
  hoverId?: string;
  scope?: UpcomingScope;
  source?: { loading: boolean; error: boolean; updatedAt: number | null };
};

/** The tile as the widget draws it: SourceGate over UpcomingView. */
function UpcomingTile({ c }: { c: Case }) {
  return (
    <SourceGate
      tile={{
        name: UPCOMING_NAME,
        right: c.scope ? <UpcomingScopeLabel scope={c.scope} /> : undefined,
      }}
      source={{ ...(c.source ?? FRESH), reload }}
      isEmpty={c.days.length === 0}
      empty={{ title: UPCOMING_EMPTY, illustration: TASKS_DONE_DRAWING }}
      errorTitle={UPCOMING_ERROR}
      now={new Date(NOW)}
    >
      {(stale) => (
        <UpcomingView
          days={c.days}
          actions={FOCUS_ACTIONS_NOOP}
          canWrite={c.canWrite ?? true}
          stale={stale}
          scope={c.scope}
          hoverId={c.hoverId}
        />
      )}
    </SourceGate>
  );
}

const meta: Meta = {
  title: "Home fit/Upcoming",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <UpcomingTile c={{ days: upcomingSample() }} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×2: grouped by day, two lines a task when all fit, else one with "N more". */
export const Large = sizeStory("2x2");
/** 4×2: a column per day from 860 px inside (H80 a). */
export const ExtraLarge = sizeStory("4x2");
/** 4×4. */
export const Big = sizeStory("4x4");

const SIZES: readonly WidgetSize[] = ["2x2", "4x2", "4x4"];
const STALE = { loading: false, error: true, updatedAt: NINE_MINUTES_AGO };

/** The studio's states (AC5), each at every size and window. */
const CASES: Record<string, Case> = {
  // Hover on a work session: Start and Unschedule.
  hover: { days: upcomingSample(), hoverId: "u1" },
  // Just checked off: struck through until you leave Home (H27 a).
  done: { days: upcomingSample({ done: ["u1"] }) },
  // On Northwind's page (H6 b): only its tasks, the scope in the title row.
  scope: { days: upcomingSample({ scope: "Northwind" }), scope: NORTHWIND },
  longTitles: { days: upcomingLong() },
  // A "view" member: no check, Start or Unschedule.
  viewOnly: { days: upcomingSample(), canWrite: false },
  // Offline, or a later read failed: the device copy, with "Updated 10:31".
  offline: { days: upcomingSample(), source: STALE },
  empty: { days: [] },
  emptyOffline: { days: [], source: STALE },
  // The first load failed with nothing on the device.
  firstFailure: { days: [], source: { loading: false, error: true, updatedAt: null } },
  loading: { days: [], source: { loading: true, error: false, updatedAt: null } },
};

/** Hover, done, scoped, long titles, view only, offline, empty, first failure, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {Object.entries(CASES).map(([key, c]) => (
        <FitMatrix key={key} sizes={SIZES} densities={["comfortable"]}>
          {() => <UpcomingTile c={c} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
