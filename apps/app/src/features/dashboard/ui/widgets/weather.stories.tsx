import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { loadAllFaceFonts } from "../../faces/face-fonts";
import { FACE_FONTS, FACE_WEIGHTS, FACES, readFaceSettings } from "../../faces/faces";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { TILE_BOXES } from "../../kit/tile-boxes";
import type { WeatherReading } from "../../weather";
import { SAMPLE_CITY, SAMPLE_NOW, SAMPLE_READING } from "./weather-sample";
import { WeatherFace, type WeatherFaceProps } from "./weather-widget";

// HW-41: Weather's three faces (studio-group4.js `weatherW`) at the two sizes
// it offers, in every window, density and title-row setting; the Number face
// in every font and weight with the widest temperatures it can show; and its
// states. A fixed moment and place (Warsaw, 14 December, 10:40), so the fit
// is repeatable. The face fonts load before a story draws.

const SIZES: readonly WidgetSize[] = ["1x1", "2x1"];
const defaults = readFaceSettings("weather", {});

function Weather(props: Partial<WeatherFaceProps> & { reading?: WeatherReading }) {
  const { reading = SAMPLE_READING, ...rest } = props;
  return (
    <WeatherFace
      settings={defaults}
      units="c"
      city={SAMPLE_CITY}
      status={{ state: "ready", reading, staleFrom: null }}
      now={SAMPLE_NOW}
      hour12={false}
      {...rest}
    />
  );
}

const meta: Meta = {
  title: "Home fit/Weather",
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
      {FACES.weather.map((face) => (
        <FitMatrix key={face.key} name={face.label} sizes={[size]}>
          {() => <Weather settings={{ ...defaults, face: face.key }} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
});

export const Small = sizeStory("1x1");
export const Medium = sizeStory("2x1");

/** The widest numbers: -28 °C, and 104 °F. */
const COLD: WeatherReading = { ...SAMPLE_READING, tempC: -27.8, highC: -18.2, lowC: -31.4 };
const HOT: WeatherReading = { ...SAMPLE_READING, tempC: 40, highC: 41.2, lowC: 37.8, code: 0 };

/** Every face in every font and weight, at both sizes, in the 1024 and 5120 windows. */
const fontStory = (reading: WeatherReading, units: "c" | "f"): Story => ({
  render: () => (
    <FitPage>
      {FACES.weather.flatMap((face) =>
        FACE_FONTS.flatMap((font) =>
          FACE_WEIGHTS.map((weight) => (
            <FitMatrix
              key={`${face.key}-${font.key}-${weight}`}
              name={`${face.label}, ${font.name} ${weight}`}
              sizes={SIZES}
              windows={[TILE_BOXES[0], TILE_BOXES[6]]}
              densities={["comfortable"]}
              titleHidden={[false]}
            >
              {() => (
                <Weather
                  reading={reading}
                  units={units}
                  settings={{ face: face.key, font: font.key, weight }}
                />
              )}
            </FitMatrix>
          )),
        ),
      )}
    </FitPage>
  ),
});

export const FontsCold = fontStory(COLD, "c");
export const FontsHot = fontStory(HOT, "f");

/** 15:10 and 20:10 in Warsaw. */
const DUSK = Date.UTC(2026, 11, 14, 14, 10);
const NIGHT = Date.UTC(2026, 11, 14, 19, 10);
const STALE = SAMPLE_READING.at;

/** Not set up, never loaded, kept from earlier (offline and not), °F, the sky at dusk and night, monochrome, no sun, a long place. */
export const States: Story = {
  render: () => {
    const sky = { ...defaults, face: "sky" };
    const chart = { ...defaults, face: "chart" };
    const kept = { state: "ready" as const, reading: SAMPLE_READING, staleFrom: STALE };
    const states: Array<[string, Partial<WeatherFaceProps> & { reading?: WeatherReading }]> = [
      ["Not set up", { status: { state: "unset" } }],
      ["Never loaded", { status: { state: "error" }, onRetry: () => {} }],
      ["Offline, Number", { status: kept, offline: true }],
      ["Offline, Sky", { status: kept, offline: true, settings: sky }],
      ["Offline, Chart", { status: kept, offline: true, settings: chart }],
      ["A read failed online", { status: kept }],
      ["In °F", { units: "f" }],
      ["Chart in °F", { units: "f", settings: chart }],
      ["Sky at dusk", { settings: sky, now: DUSK }],
      ["Sky at night", { settings: sky, now: NIGHT }],
      ["Sky, monochrome", { settings: sky, mono: true }],
      [
        "Sky, polar night",
        {
          settings: sky,
          reading: { ...SAMPLE_READING, sunrise: null, sunset: null, isDay: false },
        },
      ],
      ["Raining, Number", { reading: { ...SAMPLE_READING, code: 95 }, now: DUSK }],
      ["12-hour clock, Chart", { settings: chart, hour12: true }],
      ["A long place", { city: "Llanfairpwllgwyngyll, United Kingdom" }],
      [
        "Number, Unbounded bold, offline",
        {
          settings: { face: "number", font: "unbounded", weight: "bold" },
          status: kept,
          offline: true,
        },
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
            {() => <Weather {...props} />}
          </FitMatrix>
        ))}
      </FitPage>
    );
  },
};
