import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import {
  NOTES_NONE_DRAWING,
  RECENT_NOTES_EMPTY,
  RECENT_NOTES_ERROR,
  RECENT_NOTES_NAME,
  RecentNotesView,
} from "./recent-notes-parts";
import { RECENT_NOTES, RECENT_NOTES_EDGES } from "./recent-notes-sample";

// HW-36 — Recent notes at the two sizes it offers, with the studio's rows
// (studio-group3.js `RNOTES`). e2e/tests/visual/home-fit.spec.ts runs the fit
// check over every tile here (FIT_STORIES).

const open = () => {};

const meta: Meta = {
  title: "Home fit/Recent notes",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {() => <RecentNotesView notes={RECENT_NOTES} onOpen={open} />}
      </FitMatrix>
    </FitPage>
  ),
});

/** 2×1: two lines a note while every note fits that way, else one line, else "N more". */
export const Medium = sizeStory("2x1");
/** 2×2: the same rule with more room. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

/** Hover on a row (the frame's hover picture). */
export const Hover: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <RecentNotesView notes={RECENT_NOTES} hoverRow={0} onOpen={open} />}
      </FitMatrix>
    </FitPage>
  ),
};

/** Untitled, no first line, a long published title, a long first line, a long date; one note; two. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <RecentNotesView notes={RECENT_NOTES_EDGES} onOpen={open} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <RecentNotesView notes={RECENT_NOTES_EDGES.slice(1, 2)} onOpen={open} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <RecentNotesView notes={RECENT_NOTES_EDGES.slice(2, 4)} onOpen={open} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** No notes yet, first failure, stale, stale and empty, loading. */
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
            notes: [],
          },
          {
            name: "error",
            loading: false,
            error: true,
            updatedAt: null,
            reload,
            notes: RECENT_NOTES,
          },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            notes: RECENT_NOTES,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            notes: [],
          },
          {
            name: "loading",
            loading: true,
            error: false,
            updatedAt: null,
            reload,
            notes: RECENT_NOTES,
          },
        ] as const
      ).map(({ name, notes, ...source }) => (
        <FitMatrix
          key={name}
          sizes={ALL}
          densities={name === "empty" ? undefined : ["comfortable"]}
        >
          {() => (
            <SourceGate
              tile={{ name: RECENT_NOTES_NAME }}
              source={source}
              isEmpty={notes.length === 0}
              empty={{ title: RECENT_NOTES_EMPTY, illustration: NOTES_NONE_DRAWING }}
              errorTitle={RECENT_NOTES_ERROR}
              now={NOW}
            >
              {(stale) => <RecentNotesView notes={[...notes]} stale={stale} onOpen={open} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
