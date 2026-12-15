import type { Meta, StoryObj } from "@storybook/react";

import type { CountdownTarget } from "../../countdown";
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
import { CountdownFace, type CountdownFaceProps } from "./countdown-widget";

// HW-42: Countdown's four faces (studio-group4.js `countW`) at the two sizes it
// offers, in every window, density and title-row setting; every face font and
// weight in the tightest and the widest windows; and its states. The studio's
// sample: on 14 December, 13 days to "Lisbon trip" on Sunday 27 December, set
// 30 days before it. The face fonts load before a story draws.

const TODAY = "2026-12-14";
const SIZES: readonly WidgetSize[] = ["1x1", "2x1"];
const LISBON: CountdownTarget = { state: "set", what: "Lisbon trip", on: "2026-12-27", kind: null };
const LAUNCH: CountdownTarget = {
  state: "set",
  what: "Northwind launch",
  on: "2026-12-18",
  kind: "event",
};

function Countdown(props: Partial<CountdownFaceProps> & { settings: FaceSettings }) {
  return (
    <CountdownFace
      target={LISBON}
      today={TODAY}
      setOn="2026-11-27"
      dateOrder="day_month"
      {...props}
    />
  );
}

const defaults = readFaceSettings("countdown", {});

const meta: Meta = {
  title: "Home fit/Countdown",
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
      {FACES.countdown.map((face) => (
        <FitMatrix key={face.key} name={face.label} sizes={[size]}>
          {() => (
            <Countdown
              settings={{ ...defaults, face: face.key }}
              // Since counts up from a day that passed.
              {...(face.key === "since" ? { target: { ...LISBON, on: "2026-11-27" } } : {})}
            />
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
});

export const Small = sizeStory("1x1");
export const Medium = sizeStory("2x1");

/** Every face in every font and weight, at both sizes, in the 1024 and 5120 windows. */
export const Fonts: Story = {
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
            {() => (
              <Countdown
                settings={{ face: "number", font: font.key, weight }}
                // A long count is the widest number a face draws.
                target={{ ...LISBON, on: "2029-09-10" }}
              />
            )}
          </FitMatrix>
        )),
      )}
    </FitPage>
  ),
};

/** Unset, gone, an item, Today, Passed, a long way off, one day, many days, no day it was set. */
export const States: Story = {
  render: () => {
    const states: Array<[string, Partial<CountdownFaceProps> & { settings: FaceSettings }]> = [
      ["Unset", { settings: defaults, target: { state: "unset" } }],
      ["Event gone", { settings: defaults, target: { state: "gone", kind: "event" } }],
      ["Task gone", { settings: defaults, target: { state: "gone", kind: "task" } }],
      ["An event", { settings: defaults, target: LAUNCH }],
      ["An event, Ring", { settings: { ...defaults, face: "ring" }, target: LAUNCH }],
      [
        "A task, Days",
        { settings: { ...defaults, face: "days" }, target: { ...LAUNCH, kind: "task" } },
      ],
      ["Today", { settings: defaults, target: { ...LISBON, on: TODAY } }],
      ["Passed", { settings: defaults, target: { ...LISBON, on: "2026-12-12" } }],
      ["Passed yesterday", { settings: defaults, target: { ...LISBON, on: "2026-12-13" } }],
      [
        "Passed long ago",
        { settings: { ...defaults, face: "ring" }, target: { ...LISBON, on: "2026-10-02" } },
      ],
      ["One day", { settings: defaults, target: { ...LISBON, on: "2026-12-15" } }],
      ["A long way off", { settings: defaults, target: { ...LISBON, on: "2029-09-10" } }],
      [
        "Days, a year of dots",
        {
          settings: { ...defaults, face: "days" },
          target: { ...LISBON, on: "2027-12-14" },
          setOn: "2026-12-01",
        },
      ],
      ["Ring, no day it was set", { settings: { ...defaults, face: "ring" }, setOn: null }],
      ["A date with no name", { settings: defaults, target: { ...LISBON, what: "" } }],
      [
        "A long name",
        {
          settings: defaults,
          target: { ...LISBON, what: "Quarterly planning offsite with the whole studio in Lisbon" },
        },
      ],
      ["Month first", { settings: defaults, dateOrder: "month_day" }],
      [
        "Since, one day",
        { settings: { ...defaults, face: "since" }, target: { ...LISBON, on: "2026-12-13" } },
      ],
      ["Monochrome", { settings: { ...defaults, face: "ring" }, mono: true }],
      ["Unbounded bold", { settings: { face: "number", font: "unbounded", weight: "bold" } }],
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
            {() => <Countdown {...props} />}
          </FitMatrix>
        ))}
      </FitPage>
    );
  },
};
