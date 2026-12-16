import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { NO_FACTS, shapeSteps, type StepFacts } from "../../getting-started";
import { FitMatrix, FitPage } from "../../kit";
import { GettingStartedBody } from "./getting-started-widget";

// HW-47 — Getting started at the two sizes it offers, with the studio's data
// (studio-group4.js `startW`): two of five done, the steps left at 2×1 and
// every step at 2×2, the next one with its button. Then each state the studio
// draws: the very start (nothing done), one step left, and every step done.
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

/** The studio's GS: a task captured and a calendar connected. */
const STUDIO: StepFacts = { ...NO_FACTS, capture: true, calendar: true };

function Body({ facts = STUDIO }: { facts?: StepFacts }) {
  return <GettingStartedBody model={shapeSteps(facts)} onStep={() => {}} onDismiss={() => {}} />;
}

const meta: Meta = {
  title: "Home fit/Getting started",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <Body />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×1: the bar, the steps left, the next with its button from 260 px wide inside. */
export const Medium = sizeStory("2x1");
/** 2×2: every step from 220 px tall inside, the done ones struck through. */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

const STATES: { name: string; facts: StepFacts }[] = [
  { name: "first", facts: NO_FACTS },
  {
    name: "one-left",
    facts: { capture: true, calendar: true, mac: true, invite: true, customise: false },
  },
  {
    name: "done",
    facts: { capture: true, calendar: true, mac: true, invite: true, customise: true },
  },
];

/** The very start, one step left, and every step done ("You're all set"), at both sizes. */
export const States: Story = {
  render: () => (
    <FitPage>
      {STATES.map((s) => (
        <FitMatrix key={s.name} name={s.name} sizes={ALL} densities={["comfortable"]}>
          {() => <Body facts={s.facts} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
