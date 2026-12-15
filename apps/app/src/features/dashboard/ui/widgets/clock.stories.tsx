import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { loadAllFaceFonts } from "../../faces/face-fonts";
import {
  FACE_FONTS,
  FACE_WEIGHTS,
  FACES,
  type FaceSettings,
  readFaceSettings,
} from "../../faces/faces";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { TILE_BOXES } from "../../kit/tile-boxes";
import { ClockFace, type ClockFaceProps } from "./clock-widget";

// HW-40: Clock's four faces (studio-group4.js `clockW`) at the three sizes it
// offers, in every window, density and title-row setting; every face font and
// weight in the tightest and the widest windows; and its states. A fixed
// moment and place (Warsaw, 14 December, 10:40), so the fit is repeatable.
// The face fonts load before a story draws: the faces measure real glyphs.

const NOW = new Date("2026-12-14T09:40:00Z");
const EVENING = new Date("2026-12-14T17:30:00Z");
/** Reykjavik at 1 pm on midsummer day: the sun sets after midnight. */
const MIDSUMMER = new Date("2026-06-21T13:00:00Z");
const HERE = "Europe/Warsaw";
const PLACES = ["America/New_York", "Asia/Tokyo", "Asia/Kolkata"];
const SIZES: readonly WidgetSize[] = ["1x1", "2x1", "2x2"];

function Clock({
  size,
  settings,
  ...rest
}: Partial<ClockFaceProps> & { size: WidgetSize; settings: FaceSettings }) {
  return (
    <ClockFace
      settings={settings}
      zones={PLACES}
      here={HERE}
      now={NOW}
      hour12={false}
      dateOrder="day_month"
      size={size}
      {...rest}
    />
  );
}

const defaults = readFaceSettings("clock", {});

const meta: Meta = {
  title: "Home fit/Clock",
  parameters: { layout: "fullscreen" },
  loaders: [
    async () => {
      await loadAllFaceFonts();
      return {};
    },
  ],
};
export default meta;

type Story = StoryObj;

/** Every face at one size, in every window, density and title-row setting. */
const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      {FACES.clock.map((face) => (
        <FitMatrix key={face.key} name={face.label} sizes={[size]}>
          {(s) => <Clock size={s} settings={{ ...defaults, face: face.key }} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
});

export const Small = sizeStory("1x1");
export const Medium = sizeStory("2x1");
export const Large = sizeStory("2x2");

/** One face in every font and weight, at every size, in the 1024 and 5120 windows. */
const fontStory = (face: string): Story => ({
  render: () => (
    <FitPage>
      {FACE_FONTS.flatMap((font) =>
        FACE_WEIGHTS.map((weight) => (
          <FitMatrix
            key={`${font.key}-${weight}`}
            name={`${font.name} ${weight}`}
            sizes={SIZES}
            windows={[TILE_BOXES[0], TILE_BOXES[6]]}
            densities={["comfortable"]}
            titleHidden={[false]}
          >
            {(s) => <Clock size={s} settings={{ face, font: font.key, weight }} />}
          </FitMatrix>
        )),
      )}
    </FitPage>
  ),
});

export const FontsNumerals = fontStory("numerals");
export const FontsDial = fontStory("dial");
export const FontsDay = fontStory("day");
export const FontsWorld = fontStory("world");

/** Evening, the polar night, a zone without a sun, a sunset after midnight, monochrome, a 12-hour clock, the second hand. */
export const States: Story = {
  render: () => {
    const states: Array<[string, Partial<ClockFaceProps> & { settings: FaceSettings }]> = [
      ["Day, evening", { settings: { ...defaults, face: "day" }, now: EVENING }],
      ["Day, polar night", { settings: { ...defaults, face: "day" }, here: "Arctic/Longyearbyen" }],
      ["Day, no sun for the zone", { settings: { ...defaults, face: "day" }, here: "Etc/UTC" }],
      [
        "Day, sunset after midnight",
        { settings: { ...defaults, face: "day" }, here: "Atlantic/Reykjavik", now: MIDSUMMER },
      ],
      ["Day, monochrome", { settings: { ...defaults, face: "day" }, mono: true }],
      ["World, monochrome", { settings: { ...defaults, face: "world" }, mono: true }],
      ["World, here only", { settings: { ...defaults, face: "world" }, zones: [] }],
      ["Numerals, 12-hour", { settings: defaults, hour12: true, now: EVENING }],
      ["Numerals, month first", { settings: defaults, dateOrder: "month_day" }],
      ["Dial, second hand", { settings: { ...defaults, face: "dial" }, seconds: true }],
      [
        "Numerals, Unbounded bold",
        { settings: { face: "numerals", font: "unbounded", weight: "bold" } },
      ],
      [
        "Numerals, Bodoni light",
        { settings: { face: "numerals", font: "bodoni", weight: "light" } },
      ],
    ];
    return (
      <FitPage>
        {states.map(([name, props]) => (
          <FitMatrix
            key={name}
            name={name}
            sizes={SIZES}
            windows={[TILE_BOXES[0], TILE_BOXES[2], TILE_BOXES[6]]}
            densities={["comfortable"]}
            titleHidden={[false]}
          >
            {(s) => <Clock size={s} {...props} />}
          </FitMatrix>
        ))}
      </FitPage>
    );
  },
};
