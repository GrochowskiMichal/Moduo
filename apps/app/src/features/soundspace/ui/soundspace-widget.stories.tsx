import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../dashboard/engine/types";
import { FitMatrix, FitPage } from "../../dashboard/kit";
import { useTileLayout } from "../../dashboard/kit/tile-box";
import { type SoundRow, soundStatus } from "../home";
import { SoundspaceView, type SoundspaceViewActions } from "./soundspace-parts";

// HW-44 — W12 Soundspace at the two sizes it offers, with the studio's mix
// (studio-group4.js `MIX`). Drawn from fixture rows: nothing plays here.
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const meta: Meta = {
  title: "Home fit/Soundspace",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const ROWS: SoundRow[] = [
  { key: "window", name: "Rain on window", level: 62, on: true },
  { key: "cafe", name: "Café murmur", level: 36, on: true },
  { key: "fire", name: "Fireplace", level: 28, on: true },
  { key: "brown", name: "Brown noise", level: 20, on: true },
  { key: "binaural", name: "Alpha 10 Hz", level: 14, on: true },
];
const TWO = ROWS.slice(0, 2);

const MIXES = [
  { id: "rainy", name: "Rainy study", on: true },
  { id: "cabin", name: "Cabin night", on: false },
  { id: "city", name: "City at 2am", on: false },
  { id: "deep", name: "Deep work", on: false },
];

const ACTIONS: SoundspaceViewActions = {
  togglePlay: () => {},
  setLevel: () => {},
  loadMix: () => {},
};

/** The sleep timer stops it at 12:10, as the studio draws. */
const STOPS_AT = new Date(2026, 11, 14, 12, 10).getTime();
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function Tile({
  rows = ROWS,
  playing = true,
  canWrite = true,
  hoverRow,
}: {
  rows?: SoundRow[];
  playing?: boolean;
  canWrite?: boolean;
  hoverRow?: number;
}) {
  const { inner } = useTileLayout();
  const status = soundStatus({
    playing,
    canWrite,
    sleepEndsAt: STOPS_AT,
    width: inner.width,
    clock,
  });
  return (
    <SoundspaceView
      name="Rainy study"
      status={status}
      playing={playing}
      canWrite={canWrite}
      rows={rows}
      mixes={MIXES}
      canAdd
      actions={ACTIONS}
      hoverRow={hoverRow}
    />
  );
}

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <Tile />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×1: play or pause and the mix, the sounds that fit, "N more sounds". */
export const Medium = sizeStory("2x1");
/** 2×2: every sound with its level, "Add a sound". */
export const Large = sizeStory("2x2");

const ALL: WidgetSize[] = ["2x1", "2x2"];

/** Paused; hover on a row; view only (levels shown still, no Add); two sounds, so the mixes show. */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <Tile playing={false} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <Tile hoverRow={0} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <Tile canWrite={false} />}
      </FitMatrix>
      <FitMatrix sizes={ALL}>{() => <Tile rows={TWO} />}</FitMatrix>
    </FitPage>
  ),
};

/** Nothing in the mix yet, for a writer and a reader. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <Tile rows={[]} playing={false} />}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <Tile rows={[]} playing={false} canWrite={false} />}
      </FitMatrix>
    </FitPage>
  ),
};
