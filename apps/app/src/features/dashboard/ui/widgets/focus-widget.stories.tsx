import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { SourceGate } from "../../kit/source-gate";
import { useTileBox } from "../../kit/tile-box";
import { FOCUS_NAME, focusEmptyTitle, focusIsEmpty, FocusView } from "./focus-parts";
import { FOCUS_ACTIONS_NOOP, FOCUS_SAMPLE, rowsOf, SAMPLE_LONG } from "./focus-sample";
import { FOCUS_ERROR_TITLE, TASKS_DONE_DRAWING } from "./focus-widget";

// HW-10 — W09 Focus at every size it offers (studio-group1.js `focusW`),
// with the studio's sample queue. The fit harness
// (e2e/tests/visual/home-fit.spec.ts) checks every tile of every story here.

const NOW = new Date(2026, 11, 14, 10, 40).getTime();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const reload = () => Promise.resolve();
const BUSY = rowsOf(FOCUS_SAMPLE);
const FRESH = { loading: false, error: false, updatedAt: NOW };

type Case = {
  rows: ReturnType<typeof rowsOf>;
  canWrite?: boolean;
  hoverRow?: number;
  source?: { loading: boolean; error: boolean; updatedAt: number | null };
};

/** The tile as the widget draws it: SourceGate over FocusView. */
function FocusTile({ size, c }: { size: WidgetSize; c: Case }) {
  const box = useTileBox();
  return (
    <SourceGate
      tile={{ name: FOCUS_NAME }}
      source={{ ...(c.source ?? FRESH), reload }}
      isEmpty={focusIsEmpty(c.rows, size)}
      empty={{ title: focusEmptyTitle(box.width), illustration: TASKS_DONE_DRAWING }}
      errorTitle={FOCUS_ERROR_TITLE}
      now={new Date(NOW)}
    >
      {(stale) => (
        <FocusView
          rows={c.rows}
          actions={FOCUS_ACTIONS_NOOP}
          canWrite={c.canWrite ?? true}
          size={size}
          stale={stale}
          hoverRow={c.hoverRow}
        />
      )}
    </SourceGate>
  );
}

const meta: Meta = {
  title: "Home fit/Focus",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{(s) => <FocusTile size={s} c={{ rows: BUSY }} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1: the next task only (Start from 240 px inside). */
export const Small = sizeStory("1x1");
/** 2×1. */
export const Medium = sizeStory("2x1");
/** 2×2. */
export const Large = sizeStory("2x2");
/** 4×2: the next task large on the left from 860 px inside. */
export const ExtraLarge = sizeStory("4x2");

const SIZES: readonly WidgetSize[] = ["1x1", "2x1", "2x2", "4x2"];
const STALE = { loading: false, error: true, updatedAt: NINE_MINUTES_AGO };

/** The studio's states (AC5), each at every size and window. */
const CASES: Record<string, Case> = {
  // A row checked off here: struck through, in its place (H27 a).
  checked: { rows: rowsOf(FOCUS_SAMPLE, [0]) },
  // Hover: the date gives way to "Focus on this" and Remove.
  hover: { rows: BUSY, hoverRow: 1 },
  quiet: { rows: rowsOf(FOCUS_SAMPLE.slice(0, 2)) },
  longTitles: { rows: rowsOf(SAMPLE_LONG) },
  // A "view" member: no check, Start or hover actions.
  viewOnly: { rows: BUSY, canWrite: false },
  // Offline, or a later read failed: the device copy, with "Updated 10:31".
  offline: { rows: BUSY, source: STALE },
  empty: { rows: [] },
  emptyOffline: { rows: [], source: STALE },
  // The first load failed with nothing on the device.
  firstFailure: { rows: [], source: { loading: false, error: true, updatedAt: null } },
  loading: { rows: [], source: { loading: true, error: false, updatedAt: null } },
};

/** Checked, hover, quiet, long titles, view only, offline, empty, first failure, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {Object.entries(CASES).map(([key, c]) => (
        <FitMatrix key={key} sizes={SIZES} densities={["comfortable"]}>
          {(size) => <FocusTile size={size} c={c} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
