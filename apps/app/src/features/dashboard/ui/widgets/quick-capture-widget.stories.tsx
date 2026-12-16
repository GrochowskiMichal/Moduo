import type { Meta, StoryObj } from "@storybook/react";

import type { CaptureTarget } from "../../engine/page-scope";
import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit";
import { type CaptureAdded, QuickCaptureBody } from "./quick-capture-widget";

// HW-45 — Quick capture at the two sizes it offers, with the studio's data
// (studio-group4.js `captureW`): the button under 200 px wide, else the
// field. Then each state the studio draws: typing, just added with Undo,
// offline, on Northwind's page, view only.
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const NORTHWIND: CaptureTarget = { bucketId: "nw", tagId: null, label: "Northwind" };

interface BodyState {
  canWrite?: boolean;
  online?: boolean;
  target?: CaptureTarget | null;
  text?: string;
  added?: CaptureAdded | null;
}

function Body({ state = {} }: { state?: BodyState }) {
  return (
    <QuickCaptureBody
      canWrite={state.canWrite ?? true}
      online={state.online ?? true}
      target={state.target ?? null}
      color={state.target ? "blue" : null}
      text={state.text ?? ""}
      onText={() => {}}
      onSubmit={() => {}}
      added={state.added ?? null}
      onOpenBar={() => {}}
    />
  );
}

const meta: Meta = {
  title: "Home fit/Quick capture",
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

/** 1×1: the button under 200 px wide, the field from the 1920 window. */
export const Small = sizeStory("1x1");
/** 2×1: the field; Enter adds to Inbox. */
export const Medium = sizeStory("2x1");

const ALL: WidgetSize[] = ["1x1", "2x1"];

const STATES: { name: string; state: BodyState }[] = [
  { name: "typing", state: { text: "Call Paulina about the workshop contract tomorrow" } },
  { name: "added", state: { added: { where: "Inbox", undo: () => {} } } },
  { name: "offline", state: { online: false } },
  { name: "scope", state: { target: NORTHWIND } },
  { name: "view", state: { canWrite: false } },
];

/** Typing, just added, offline, on Northwind's page and view only, at both sizes. */
export const States: Story = {
  render: () => (
    <FitPage>
      {STATES.map((s) => (
        <FitMatrix key={s.name} name={s.name} sizes={ALL} densities={["comfortable"]}>
          {() => <Body state={s.state} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
