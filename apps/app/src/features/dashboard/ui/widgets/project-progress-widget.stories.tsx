import type { Meta, StoryObj } from "@storybook/react";

import { makeTask } from "@/features/tasks/helpers";
import type { FocusRow } from "@/features/tasks/home";
import type { ProjectProgress } from "@/features/tasks/home-progress";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import type { ProgressFace } from "../../project-progress-config";
import { ProgressBody, ProgressGone, ProgressUnset } from "./project-progress-widget";

// HW-48 — Project progress at the three sizes it offers, with the studio's
// project (studio-group4.js `PRG`): Website relaunch for Northwind, 7 of 20
// done, 57 % of its time gone, Send Northwind the revised scope due at 14:00.
// Then the time-against-done face at 2×1 and 2×2, and each state: nothing
// picked, deleted, no work yet, no target date, all done, the widest numbers
// and a long name, and stale. e2e/tests/visual/home-fit.spec.ts runs the fit
// check over every tile here (FIT_STORIES).

const NOW = new Date(2026, 11, 14, 10, 0, 0);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;
const reload = () => Promise.resolve();

function row(title: string, when: string | null, late = false): FocusRow {
  return {
    task: { ...makeTask({ workspaceId: "w", bucketId: "p", title, position: "a" }), id: title },
    done: false,
    project: "Website relaunch",
    projectColor: "blue",
    when,
    late,
    estimate: null,
  };
}

const NEXT: FocusRow[] = [
  row("Send Northwind the revised scope", "14:00"),
  row("Staging review notes", "Wed"),
  row("Launch checklist", "Fri"),
  row("Hand over the brand files", "Dec 21"),
  row("Write the launch post", "Dec 22"),
  row("Check the redirects", "Dec 23"),
];

const STUDIO: ProjectProgress = {
  projectId: "p",
  name: "Website relaunch",
  color: "blue",
  archived: false,
  open: 13,
  done: 7,
  total: 20,
  pct: 35,
  next: NEXT,
  time: { timePct: 57, donePct: 35, lagDays: 14, past: false },
};

function Body({
  progress = STUDIO,
  face = "open",
  client = "Northwind",
  size,
}: {
  progress?: ProjectProgress;
  face?: ProgressFace;
  client?: string | null;
  size: WidgetSize;
}) {
  return (
    <ProgressBody size={size} progress={progress} client={client} face={face} onTitle={() => {}} />
  );
}

const meta: Meta = {
  title: "Home fit/Project progress",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{(s) => <Body size={s} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1: the open count as large as it fits, "open, 7 done" (the studio's `tw < 200`). */
export const Small = sizeStory("1x1");
/** 2×1: the count, its caption and the bar, the next due task on one line. */
export const Medium = sizeStory("2x1");
/** 2×2: "Next due" and its rows from 200 px inside, with "N more". */
export const Large = sizeStory("2x2");

/** The time-against-done face at the two sizes it was drawn. */
export const TimeAgainstDone: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={["2x1", "2x2"]}>{(s) => <Body size={s} face="timedone" />}</FitMatrix>
    </FitPage>
  ),
};

const ALL: WidgetSize[] = ["1x1", "2x1", "2x2"];

const WIDE: ProjectProgress = {
  ...STUDIO,
  name: "The Northwind website relaunch and the brand handover in one project",
  open: 1284,
  done: 9716,
  total: 11000,
  pct: 88,
  next: [
    row("Reply to the long thread about the staging server and its certificates", "23 days", true),
    ...NEXT,
  ],
};

const STATES: {
  name: string;
  progress: ProjectProgress;
  face?: ProgressFace;
  client?: string | null;
}[] = [
  { name: "widest", progress: WIDE, client: "Northwind Traders International" },
  { name: "archived", progress: { ...STUDIO, archived: true } },
  { name: "all-done", progress: { ...STUDIO, open: 0, done: 20, pct: 100, next: [] } },
  { name: "nothing-due", progress: { ...STUDIO, next: [] }, client: null },
  { name: "no-work", progress: { ...STUDIO, open: 0, done: 0, total: 0, pct: 0, next: [] } },
  { name: "no-target", progress: { ...STUDIO, time: null }, face: "timedone" },
  {
    name: "ahead",
    progress: { ...STUDIO, time: { timePct: 30, donePct: 55, lagDays: -9, past: false } },
    face: "timedone",
  },
];

/** Nothing picked, deleted, then the widest numbers, archived, all done, nothing due, no work, no target date, ahead. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix name="unset" sizes={ALL} densities={["comfortable"]}>
        {() => <ProgressUnset />}
      </FitMatrix>
      <FitMatrix name="deleted" sizes={ALL} densities={["comfortable"]}>
        {() => <ProgressGone sure />}
      </FitMatrix>
      <FitMatrix name="not-found" sizes={ALL} densities={["comfortable"]}>
        {() => <ProgressGone sure={false} />}
      </FitMatrix>
      {STATES.map((s) => (
        <FitMatrix key={s.name} name={s.name} sizes={ALL} densities={["comfortable"]}>
          {(size) => (
            <Body
              size={size}
              progress={s.progress}
              face={s.face}
              client={s.client === undefined ? "Northwind" : s.client}
            />
          )}
        </FitMatrix>
      ))}
      <FitMatrix name="stale" sizes={ALL} densities={["comfortable"]}>
        {(size) => (
          <SourceGate
            tile={{ name: "Project progress" }}
            source={{ loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload }}
            isEmpty={false}
            empty={{ title: "No tasks in this project yet" }}
            errorTitle="Couldn't load your tasks"
            now={NOW}
          >
            {(stale) => (
              <ProgressBody
                size={size}
                progress={STUDIO}
                client="Northwind"
                face="open"
                stale={stale}
                onTitle={() => {}}
              />
            )}
          </SourceGate>
        )}
      </FitMatrix>
      <FitMatrix name="stale-face" sizes={["2x1", "2x2"]} densities={["comfortable"]}>
        {(size) => (
          <SourceGate
            tile={{ name: "Project progress" }}
            source={{ loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload }}
            isEmpty={false}
            empty={{ title: "No tasks in this project yet" }}
            now={NOW}
          >
            {(stale) => (
              <ProgressBody
                size={size}
                progress={STUDIO}
                client="Northwind"
                face="timedone"
                stale={stale}
                onTitle={() => {}}
              />
            )}
          </SourceGate>
        )}
      </FitMatrix>
    </FitPage>
  ),
};
