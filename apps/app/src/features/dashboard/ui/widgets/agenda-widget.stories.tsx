import type { Meta, StoryObj } from "@storybook/react";

import type { DayLineDay } from "@/features/calendar/today";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { AGENDA_NOW, agendaSample, emptyWeek, northwindOnly } from "./agenda-sample";
import { AGENDA_EMPTY, AGENDA_ERROR, AGENDA_NAME, AgendaBody } from "./agenda-widget";
import { type UpcomingScope, UpcomingScopeLabel } from "./upcoming-parts";

// HW-51 — Agenda at the two sizes it offers (studio-group5.js `agendaW`), with
// the studio's week from Monday 14 December, 10:40. The fit harness
// (e2e/tests/visual/home-fit.spec.ts) checks every tile of every story here.

const reload = () => Promise.resolve();
const FRESH = { loading: false, error: false, updatedAt: AGENDA_NOW };
const STALE = { loading: false, error: true, updatedAt: AGENDA_NOW - 9 * 60_000 };
const NORTHWIND: UpcomingScope = { label: "Northwind", color: "blue", project: false };

type Case = {
  lines: DayLineDay[];
  connected?: boolean;
  nowMs?: number;
  scope?: UpcomingScope;
  source?: { loading: boolean; error: boolean; updatedAt: number | null };
};

/** The tile as the widget draws it: SourceGate over AgendaBody. */
function AgendaTile({ c }: { c: Case }) {
  const nowMs = c.nowMs ?? AGENDA_NOW;
  return (
    <SourceGate
      tile={{
        name: AGENDA_NAME,
        right: c.scope ? <UpcomingScopeLabel scope={c.scope} /> : undefined,
      }}
      source={{ ...(c.source ?? FRESH), reload }}
      isEmpty={false}
      empty={{ title: AGENDA_EMPTY }}
      errorTitle={AGENDA_ERROR}
      now={new Date(nowMs)}
    >
      {(stale) => (
        <AgendaBody
          lines={c.lines}
          connected={c.connected ?? true}
          nowMs={nowMs}
          stale={stale}
          scope={c.scope}
        />
      )}
    </SourceGate>
  );
}

const meta: Meta = {
  title: "Home fit/Agenda",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <AgendaTile c={{ lines: agendaSample() }} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×2: the days from now, two lines an event when all fit, else one with "N more". */
export const Large = sizeStory("2x2");
/** 4×4: the same list, and from 860 px inside the next meeting on the left. */
export const Big = sizeStory("4x4");

const SIZES: readonly WidgetSize[] = ["2x2", "4x4"];
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

/** The studio's states (AC5), each at every size and window. */
const CASES: Record<string, Case> = {
  // A meeting on now: its row says the minutes left, with Join.
  live: { lines: agendaSample(), nowMs: at(14, 11, 42) },
  // Today is done: Tomorrow leads, and the wide tile names it on the left.
  tomorrow: { lines: agendaSample(), nowMs: at(14, 21) },
  // On Northwind's page (H6 b): its events only, the scope in the title row.
  scope: { lines: agendaSample({ only: northwindOnly }), scope: NORTHWIND },
  longTitles: { lines: agendaSample({ long: true }) },
  // Offline, or a later read failed: the device copy, with "Updated 10:31".
  offline: { lines: agendaSample(), source: STALE },
  connect: { lines: emptyWeek(), connected: false },
  empty: { lines: emptyWeek() },
  emptyOffline: { lines: emptyWeek(), source: STALE },
  // The first load failed with nothing on the device.
  firstFailure: { lines: emptyWeek(), source: { loading: false, error: true, updatedAt: null } },
  loading: { lines: emptyWeek(), source: { loading: true, error: false, updatedAt: null } },
};

/** Live, tomorrow, scoped, long titles, offline, connect, empty, first failure, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {Object.entries(CASES).map(([key, c]) => (
        <FitMatrix key={key} sizes={SIZES} densities={["comfortable"]}>
          {() => <AgendaTile c={c} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
