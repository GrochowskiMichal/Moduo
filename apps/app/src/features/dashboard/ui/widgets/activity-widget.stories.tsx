import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import {
  ACTIVITY_EMPTY,
  ACTIVITY_ERROR,
  activityName,
  ActivityView,
  FEED_NONE_DRAWING,
} from "./activity-parts";
import { ACTIVITY_EDGES, ACTIVITY_ROWS, ACTIVITY_SCOPED } from "./activity-sample";

// HW-35 — Activity at the two sizes it offers, with the studio's rows
// (studio-group3.js `ACT`). e2e/tests/visual/home-fit.spec.ts runs the fit
// check over every tile here (FIT_STORIES).

const open = () => {};
const more = () => {};

const meta: Meta = {
  title: "Home fit/Activity",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {() => <ActivityView rows={ACTIVITY_ROWS} onOpen={open} onMore={more} />}
      </FitMatrix>
    </FitPage>
  ),
});

/** 2×2: rows under their day, two lines while that shows three, else one. */
export const Large = sizeStory("2x2");
/** 4×4: one line a row from 560 px inside, where it happened beside the time. */
export const Big = sizeStory("4x4");

const ALL: WidgetSize[] = ["2x2", "4x4"];

/** Hover on a row: it opens the item (the frame's hover picture). */
export const Hover: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <ActivityView rows={ACTIVITY_ROWS} hoverRow={0} onOpen={open} onMore={more} />}
      </FitMatrix>
    </FitPage>
  ),
};

/** On Northwind's page: its rows only, titled after it. */
export const Scoped: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => (
          <ActivityView
            rows={ACTIVITY_SCOPED}
            name={activityName("Northwind")}
            onOpen={open}
            onMore={more}
          />
        )}
      </FitMatrix>
    </FitPage>
  ),
};

/** Long names and sentences, several people, no where, a deleted end; one row; two rows. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <ActivityView rows={ACTIVITY_EDGES} onOpen={open} onMore={more} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <ActivityView rows={ACTIVITY_EDGES.slice(0, 1)} onOpen={open} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <ActivityView rows={ACTIVITY_EDGES.slice(4, 6)} onOpen={open} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** Nothing yet, first failure, stale, stale and empty, loading. */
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
          {
            name: "error",
            loading: false,
            error: true,
            updatedAt: null,
            reload,
            rows: ACTIVITY_ROWS,
          },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: ACTIVITY_ROWS,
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
            rows: ACTIVITY_ROWS,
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
              tile={{ name: activityName() }}
              source={source}
              isEmpty={rows.length === 0}
              empty={{ title: ACTIVITY_EMPTY, illustration: FEED_NONE_DRAWING }}
              errorTitle={ACTIVITY_ERROR}
              now={NOW}
            >
              {(stale) => (
                <ActivityView rows={[...rows]} stale={stale} onOpen={open} onMore={more} />
              )}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
