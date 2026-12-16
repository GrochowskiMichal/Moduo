import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import {
  CATCH_EMPTY,
  CATCH_ERROR,
  CATCH_NAME,
  type CatchUpActions,
  CatchUpView,
  CAUGHT_UP_DRAWING,
} from "./catch-up-parts";
import { CATCH_EDGES, CATCH_ROWS, countOf } from "./catch-up-sample";

// HW-25 — Catch up at the two sizes it offers, with the studio's rows
// (studio-group2.js `CATCH`). e2e/tests/visual/home-fit.spec.ts runs the fit
// check over every tile here (FIT_STORIES).

const NOOP: CatchUpActions = { reply: () => {}, later: () => {}, done: () => {} };
const open = () => {};

const meta: Meta = {
  title: "Home fit/Catch up",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {() => (
          <CatchUpView rows={CATCH_ROWS} count={countOf(CATCH_ROWS)} actions={NOOP} onOpen={open} />
        )}
      </FitMatrix>
    </FitPage>
  ),
});

/** 2×1: a list, two lines while every item fits, else one with the time on the right. */
export const Medium = sizeStory("2x1");
/** 2×2: a list; from 860 px inside, the count on the left. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

/** Hover on a row: Reply, Later and Done take the time's place (the frame's hover picture). */
export const Hover: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => (
          <CatchUpView
            rows={CATCH_ROWS}
            count={countOf(CATCH_ROWS)}
            actions={NOOP}
            hoverRow={0}
            onOpen={open}
          />
        )}
      </FitMatrix>
    </FitPage>
  ),
};

/** Long names and words, a line with no author, a quiet line on hover, "N more"; no controls. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => (
          <CatchUpView
            rows={CATCH_EDGES}
            count={countOf(CATCH_EDGES)}
            actions={NOOP}
            hoverRow={0}
            onOpen={open}
          />
        )}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => (
          <CatchUpView
            rows={CATCH_EDGES.slice(1, 3)}
            count={countOf(CATCH_EDGES.slice(1, 3))}
            actions={NOOP}
            hoverRow={1}
            onOpen={open}
          />
        )}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <CatchUpView rows={CATCH_EDGES.slice(0, 1)} count={1} onOpen={open} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** All caught up, first failure, stale, stale and empty, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {(
        [
          {
            name: "empty",
            loading: false,
            error: false,
            updatedAt: NOW.getTime(),
            reload,
            rows: [],
          },
          { name: "error", loading: false, error: true, updatedAt: null, reload, rows: CATCH_ROWS },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: CATCH_ROWS,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: [],
          },
          {
            name: "loading",
            loading: true,
            error: false,
            updatedAt: null,
            reload,
            rows: CATCH_ROWS,
          },
        ] as const
      ).map(({ name, rows, ...source }) => (
        <FitMatrix
          key={name}
          sizes={ALL}
          densities={name === "empty" ? undefined : ["comfortable"]}
        >
          {() => (
            <SourceGate
              tile={{ name: CATCH_NAME }}
              source={source}
              isEmpty={rows.length === 0}
              empty={{ title: CATCH_EMPTY, illustration: CAUGHT_UP_DRAWING }}
              errorTitle={CATCH_ERROR}
              now={NOW}
            >
              {(stale) => (
                <CatchUpView
                  rows={[...rows]}
                  count={countOf(rows)}
                  stale={stale}
                  actions={NOOP}
                  onOpen={open}
                />
              )}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
