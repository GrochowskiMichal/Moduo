import type { Meta, StoryObj } from "@storybook/react";

import type { DayItem } from "@/features/calendar/today";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { SourceGate } from "../../kit/source-gate";
import { TileNameProvider } from "../../kit/tile-box";
import { NAME_MAX } from "../../widget-settings";
import { FOCUS_NAME, FocusView } from "./focus-parts";
import { FOCUS_ACTIONS_NOOP, FOCUS_SAMPLE, rowsOf } from "./focus-sample";
import { TodayBody } from "./today-widget";

// HW-7 — a renamed widget (H17 b; the studio's `renamed` frame) at every size,
// with the longest name the Name field takes: the title row and the "more"
// line (title row off) give way, the count never does. Focus stands in for
// every kit body: the name reaches Tile and MoreLine through the frame's
// TileNameProvider, whichever body draws them. The fit harness
// (e2e/tests/visual/home-fit.spec.ts) checks every tile here.

const NOW = new Date(2026, 11, 14, 10, 40).getTime();
const reload = () => Promise.resolve();
const FRESH = { loading: false, error: false, updatedAt: NOW };
const ROWS = rowsOf(FOCUS_SAMPLE);

/** The longest name, as the Name field caps it. */
const LONGEST = "Everything Northwind needs from us before the board meets in".slice(0, NAME_MAX);

function Renamed({ size, name }: { size: WidgetSize; name: string }) {
  return (
    <TileNameProvider name={name}>
      <SourceGate
        tile={{ name: FOCUS_NAME }}
        source={{ ...FRESH, reload }}
        isEmpty={false}
        empty={{ title: "Nothing to focus on" }}
        now={new Date(NOW)}
      >
        {(stale) => (
          <FocusView rows={ROWS} actions={FOCUS_ACTIONS_NOOP} canWrite size={size} stale={stale} />
        )}
      </SourceGate>
    </TileNameProvider>
  );
}

const meta: Meta = {
  title: "Home fit/Renamed",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

/** The longest name at every size Focus offers, title row on and off. */
export const LongName: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={["1x1", "2x1", "2x2", "4x2"]}>
        {(size) => <Renamed size={size} name={LONGEST} />}
      </FitMatrix>
    </FitPage>
  ),
};

const at = (h: number, m = 0) => new Date(2026, 11, 14, h, m).getTime();
const meeting = (key: string, h: number, title: string): DayItem => ({
  key,
  kind: "meeting",
  entityType: "event",
  entityId: key,
  title,
  startMs: at(h),
  endMs: at(h, 30),
  where: "Google Meet",
  hue: "blue",
  joinUrl: null,
});
const DAY = [
  meeting("a", 11, "Northwind check-in"),
  meeting("b", 13, "Lunch with Tomasz"),
  meeting("c", 15, "Design review"),
  meeting("d", 17, "1:1 with Ana"),
];

/** Today: the longest name beside the date on the title row's right. */
export const LongNameWithDate: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={["2x2", "4x2", "8x2"]}>
        {(size) => (
          <TileNameProvider name={LONGEST}>
            <TodayBody size={size} items={DAY} connected nowMs={NOW} />
          </TileNameProvider>
        )}
      </FitMatrix>
    </FitPage>
  ),
};

/** A short name, as the studio draws it (Agenda renamed Client calls). */
export const ShortName: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={["2x2", "4x2"]} densities={["comfortable"]}>
        {(size) => <Renamed size={size} name="Client calls" />}
      </FitMatrix>
    </FitPage>
  ),
};
