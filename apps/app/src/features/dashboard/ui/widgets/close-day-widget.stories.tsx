import type { Meta, StoryObj } from "@storybook/react";

import type { CloseDayItem } from "../../close-day";
import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { CLOSE_DAY_CLEAR, CLOSE_DAY_ERROR, CLOSE_DAY_NAME, CloseDayView } from "./close-day-parts";
import { ACTIONS, CLOSE, CLOSE_EDGES as EDGES, CLOSE_NOW as NOW } from "./close-day-sample";

// HW-16 — Close the day at the two sizes it offers, with the studio's open
// things (studio-group1.js `CLOSE`). e2e/tests/visual/home-fit.spec.ts runs
// the fit check over every tile here (FIT_STORIES).

const meta: Meta = {
  title: "Home fit/Close the day",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const view = (
  items: CloseDayItem[],
  more: { hoverRow?: number; canWrite?: boolean; closedAt?: string | null } = {},
) => (
  <CloseDayView
    items={items}
    actions={ACTIONS}
    closedAt={more.closedAt ?? null}
    canWrite={more.canWrite ?? true}
    canAddNotes
    hoverRow={more.hoverRow}
  />
);

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => view(CLOSE)}</FitMatrix>
    </FitPage>
  ),
});

/** 2×1: what's open, one line each where they all fit that way; the button under them. */
export const Medium = sizeStory("2x1");
/** 2×2: two lines each while they fit, each with its one step. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

/** The longest words, a view-only member (no Tomorrow, the button only closes), one item. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => view(EDGES)}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view(CLOSE, { canWrite: false })}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view(CLOSE.slice(0, 1))}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;

/** Hover, nothing left open, the closed day, first failure, stale, loading, expanded. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view(CLOSE, { hoverRow: 0 })}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view([])}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => view(CLOSE, { closedAt: "18:12" })}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, items: CLOSE },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            items: CLOSE,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            items: [],
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, items: CLOSE },
        ] as const
      ).map(({ name, items, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {() => (
            <SourceGate
              tile={{ name: CLOSE_DAY_NAME }}
              source={source}
              isEmpty={false}
              empty={{ title: CLOSE_DAY_CLEAR }}
              errorTitle={CLOSE_DAY_ERROR}
              now={new Date(NOW)}
            >
              {(stale) => (
                <CloseDayView
                  items={[...items]}
                  actions={ACTIONS}
                  closedAt={null}
                  canWrite
                  canAddNotes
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
