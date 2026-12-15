// HW-2 — the "Home fit" stories the fit harness checks
// (e2e/tests/visual/home-fit.spec.ts, "<widget> fits everywhere"). Each widget
// block adds its own entry: one story per size it offers, titled
// "Home fit/<Widget>", each drawn with `FitMatrix`. The harness also fails when
// Storybook has a "Home fit" story that isn't listed here.

/** Storybook ids of stories titled "Home fit/…" start with this. */
export const FIT_STORY_PREFIX = "home-fit-";

export interface FitStoryEntry {
  /** The widget's name, as the test names it. */
  name: string;
  /** Its stories' Storybook ids. */
  stories: readonly string[];
}

export const FIT_STORIES: readonly FitStoryEntry[] = [
  {
    // The kit's proof (HW-2): Focus's frame on the kit, with fixture data.
    // HW-10 builds the real Focus widget and its own stories.
    name: "Focus (kit proof)",
    stories: [
      "home-fit-focus-kit-proof--small",
      "home-fit-focus-kit-proof--medium",
      "home-fit-focus-kit-proof--large",
      "home-fit-focus-kit-proof--extra-large",
      "home-fit-focus-kit-proof--states",
    ],
  },
  {
    // HW-40: Clock's four faces, every face font and weight, and its states.
    name: "Clock",
    stories: [
      "home-fit-clock--small",
      "home-fit-clock--medium",
      "home-fit-clock--large",
      "home-fit-clock--fonts-numerals",
      "home-fit-clock--fonts-dial",
      "home-fit-clock--fonts-day",
      "home-fit-clock--fonts-world",
      "home-fit-clock--states",
    ],
  },
  {
    // HW-12: Today (W01).
    name: "Today",
    stories: [
      "home-fit-today--large",
      "home-fit-today--extra-large",
      "home-fit-today--wide",
      "home-fit-today--live",
      "home-fit-today--quiet",
      "home-fit-today--states",
    ],
  },
  {
    // HW-11: Focus timer (W10).
    name: "Focus timer",
    stories: [
      "home-fit-focus-timer--small",
      "home-fit-focus-timer--medium",
      "home-fit-focus-timer--large",
      "home-fit-focus-timer--states",
    ],
  },
];
