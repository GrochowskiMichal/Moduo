import type { Meta, StoryObj } from "@storybook/react";

import { canStepMonth, type MonthKey } from "@/features/calendar/month";

import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { MONTH_ERROR } from "./month-parts";
import {
  DECEMBER,
  JANUARY_2027,
  JANUARY_BUSY,
  MAY_2027,
  MAY_BUSY,
  SAMPLE_NOW,
  SAMPLE_TODAY,
  sampleByDay,
  sampleListFor,
  sampleWeeks,
} from "./month-sample";
import { MonthBody } from "./month-widget";

// HW-52 — W04 Month at 2×2, the one size it offers (studio-group5.js
// `monthW`), with the studio's December 2026 (today Monday 14, 10:40). Dots up
// to 2560 px windows, titles in the days at 3440, today's events beside the
// month at 5120. The fit harness (e2e/tests/visual/home-fit.spec.ts) checks
// every tile of every story here.

const reload = () => Promise.resolve();
const FRESH = { loading: false, error: false, updatedAt: SAMPLE_NOW };
const STALE = { loading: false, error: true, updatedAt: SAMPLE_NOW - 9 * 60_000 };
const noop = () => {};

type Case = {
  month?: MonthKey;
  busy?: Record<number, number>;
  hoverKey?: string;
  unconnected?: boolean;
  source?: { loading: boolean; error: boolean; updatedAt: number | null };
};

/** The tile as the widget draws it: SourceGate over MonthBody. */
function MonthTile({ c }: { c: Case }) {
  const month = c.month ?? DECEMBER;
  const today = SAMPLE_TODAY;
  return (
    <SourceGate
      tile={{ name: "December 2026" }}
      source={{ ...(c.source ?? FRESH), reload }}
      isEmpty={false}
      empty={{ title: "Nothing this month" }}
      errorTitle={MONTH_ERROR}
      now={new Date(SAMPLE_NOW)}
    >
      {(stale) => (
        <MonthBody
          unconnected={c.unconnected ?? false}
          month={month}
          weeks={sampleWeeks(month, today)}
          byDay={sampleByDay(month, c.busy)}
          todayKey={today}
          nowMs={SAMPLE_NOW}
          steps={{
            canBack: canStepMonth(month, DECEMBER, -1),
            canForward: canStepMonth(month, DECEMBER, 1),
            onStep: noop,
          }}
          listFor={sampleListFor}
          onDay={noop}
          onTitle={noop}
          onOpenEvent={noop}
          onConnect={noop}
          stale={stale}
          hoverKey={c.hoverKey}
        />
      )}
    </SourceGate>
  );
}

const meta: Meta = {
  title: "Home fit/Month",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const story = (c: Case): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={["2x2"]}>{() => <MonthTile c={c} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×2: December 2026, five weeks; dots, titles in the days at 3440, today beside it at 5120. */
export const Large = story({});
/** The tightest: a six-week month (May 2027). */
export const SixWeeks = story({ month: MAY_2027, busy: MAY_BUSY });
/** The pointer on Wednesday 16: its events beside the month on wide tiles. */
export const Hover = story({ hoverKey: "2026-12-16" });

/** The studio's states (AC5), each in every window. */
const CASES: Record<string, Case> = {
  // Moved on to January 2027.
  next: { month: JANUARY_2027, busy: JANUARY_BUSY },
  // Offline, or a later read failed: the device copy with "Updated 10:31", six weeks.
  stale: { month: MAY_2027, busy: MAY_BUSY, source: STALE },
  // No calendar connected yet.
  connect: { unconnected: true },
  // The first load failed with nothing on the device.
  firstFailure: { source: { loading: false, error: true, updatedAt: null } },
  loading: { source: { loading: true, error: false, updatedAt: null } },
};

/** Next month, stale, no calendar, first failure, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {Object.entries(CASES).map(([key, c]) => (
        <FitMatrix key={key} sizes={["2x2"]} densities={["comfortable"]}>
          {() => <MonthTile c={c} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
