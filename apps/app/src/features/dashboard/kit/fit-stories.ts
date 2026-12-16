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
    // HW-10: W09 Focus (ui/widgets/focus-widget.stories.tsx).
    name: "Focus",
    stories: [
      "home-fit-focus--small",
      "home-fit-focus--medium",
      "home-fit-focus--large",
      "home-fit-focus--extra-large",
      "home-fit-focus--states",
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
    // HW-41: Weather's three faces, the widest numbers in every font and weight, and its states.
    name: "Weather",
    stories: [
      "home-fit-weather--small",
      "home-fit-weather--medium",
      "home-fit-weather--fonts-cold",
      "home-fit-weather--fonts-hot",
      "home-fit-weather--states",
    ],
  },
  {
    // HW-42: Countdown's four faces, every face font and weight, and its states.
    name: "Countdown",
    stories: [
      "home-fit-countdown--small",
      "home-fit-countdown--medium",
      "home-fit-countdown--fonts",
      "home-fit-countdown--states",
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
  {
    // HW-15: View (W37), with its "by urgency" face.
    name: "View",
    stories: [
      "home-fit-view--medium",
      "home-fit-view--large",
      "home-fit-view--extra-large",
      "home-fit-view--big",
      "home-fit-view--by-urgency",
      "home-fit-view--states",
    ],
  },
  {
    // HW-14: Deadlines (W05).
    name: "Deadlines",
    stories: [
      "home-fit-deadlines--small",
      "home-fit-deadlines--medium",
      "home-fit-deadlines--large",
      "home-fit-deadlines--late",
      "home-fit-deadlines--edges",
      "home-fit-deadlines--states",
    ],
  },
  {
    // HW-13: Up next (W02).
    name: "Up next",
    stories: [
      "home-fit-up-next--small",
      "home-fit-up-next--medium",
      "home-fit-up-next--live",
      "home-fit-up-next--task",
      "home-fit-up-next--edges",
      "home-fit-up-next--states",
    ],
  },
  {
    // HW-20: Waiting on (W14).
    name: "Waiting on",
    stories: [
      "home-fit-waiting-on--medium",
      "home-fit-waiting-on--large",
      "home-fit-waiting-on--extra-large",
      "home-fit-waiting-on--edges",
      "home-fit-waiting-on--states",
    ],
  },
  {
    // HW-16: Close the day (W53).
    name: "Close the day",
    stories: [
      "home-fit-close-the-day--medium",
      "home-fit-close-the-day--large",
      "home-fit-close-the-day--edges",
      "home-fit-close-the-day--states",
    ],
  },
  {
    // HW-7: a renamed widget, the longest name in the title row and the more line.
    name: "Renamed",
    stories: [
      "home-fit-renamed--long-name",
      "home-fit-renamed--long-name-with-date",
      "home-fit-renamed--short-name",
    ],
  },
  {
    // HW-18: Inbox (W49).
    name: "Inbox",
    stories: [
      "home-fit-inbox--extra-large",
      "home-fit-inbox--big",
      "home-fit-inbox--quiet",
      "home-fit-inbox--zero",
      "home-fit-inbox--long",
      "home-fit-inbox--no-snippet",
      "home-fit-inbox--one",
      "home-fit-inbox--states",
    ],
  },
  {
    // HW-21: On my plate (W15).
    name: "On my plate",
    stories: [
      "home-fit-on-my-plate--medium",
      "home-fit-on-my-plate--large",
      "home-fit-on-my-plate--extra-large",
      "home-fit-on-my-plate--quiet",
      "home-fit-on-my-plate--long",
      "home-fit-on-my-plate--states",
    ],
  },
  {
    // HW-22: People to reach (W21).
    name: "People to reach",
    stories: [
      "home-fit-people-to-reach--medium",
      "home-fit-people-to-reach--large",
      "home-fit-people-to-reach--hover",
      "home-fit-people-to-reach--edges",
      "home-fit-people-to-reach--states",
    ],
  },
  {
    // HW-23: Team now (W28).
    name: "Team now",
    stories: [
      "home-fit-team-now--large",
      "home-fit-team-now--extra-large",
      "home-fit-team-now--big",
      "home-fit-team-now--hover",
      "home-fit-team-now--team",
      "home-fit-team-now--edges",
      "home-fit-team-now--states",
    ],
  },
  {
    // HW-25: Catch up (W50).
    name: "Catch up",
    stories: [
      "home-fit-catch-up--medium",
      "home-fit-catch-up--large",
      "home-fit-catch-up--hover",
      "home-fit-catch-up--edges",
      "home-fit-catch-up--states",
    ],
  },
  {
    // HW-24: Board (W52).
    name: "Board",
    stories: [
      "home-fit-board--large",
      "home-fit-board--extra-large",
      "home-fit-board--hover",
      "home-fit-board--edges",
      "home-fit-board--states",
    ],
  },
  {
    // HW-30: Hub (W19), Pinned item its smallest size.
    name: "Hub",
    stories: [
      "home-fit-hub--small",
      "home-fit-hub--medium",
      "home-fit-hub--large",
      "home-fit-hub--extra-large",
      "home-fit-hub--quiet",
      "home-fit-hub--web",
      "home-fit-hub--item",
      "home-fit-hub--edges",
      "home-fit-hub--states",
    ],
  },
  {
    // HW-43: Time (W11), the last 7 days.
    name: "Time",
    stories: [
      "home-fit-time--small",
      "home-fit-time--medium",
      "home-fit-time--large",
      "home-fit-time--running",
      "home-fit-time--edges",
      "home-fit-time--states",
    ],
  },
  {
    // HW-35: Activity (W35).
    name: "Activity",
    stories: [
      "home-fit-activity--large",
      "home-fit-activity--big",
      "home-fit-activity--hover",
      "home-fit-activity--scoped",
      "home-fit-activity--edges",
      "home-fit-activity--states",
    ],
  },
  {
    // HW-36: Recent notes (W33).
    name: "Recent notes",
    stories: [
      "home-fit-recent-notes--medium",
      "home-fit-recent-notes--large",
      "home-fit-recent-notes--hover",
      "home-fit-recent-notes--edges",
      "home-fit-recent-notes--states",
    ],
  },
  {
    // HW-44: Habits (W47).
    name: "Habits",
    stories: [
      "home-fit-habits--medium",
      "home-fit-habits--large",
      "home-fit-habits--edges",
      "home-fit-habits--states",
    ],
  },
  {
    // HW-44: Soundspace (W12).
    name: "Soundspace",
    stories: [
      "home-fit-soundspace--medium",
      "home-fit-soundspace--large",
      "home-fit-soundspace--edges",
      "home-fit-soundspace--states",
    ],
  },
  {
    // HW-45: Quick capture (W31).
    name: "Quick capture",
    stories: [
      "home-fit-quick-capture--small",
      "home-fit-quick-capture--medium",
      "home-fit-quick-capture--states",
    ],
  },
  {
    // HW-47: Getting started (W51).
    name: "Getting started",
    stories: [
      "home-fit-getting-started--medium",
      "home-fit-getting-started--large",
      "home-fit-getting-started--states",
    ],
  },
  {
    // HW-48: Project progress (W25), with its time-against-done face.
    name: "Project progress",
    stories: [
      "home-fit-project-progress--small",
      "home-fit-project-progress--medium",
      "home-fit-project-progress--large",
      "home-fit-project-progress--time-against-done",
      "home-fit-project-progress--states",
    ],
  },
  {
    // HW-50: Upcoming (W48).
    name: "Upcoming",
    stories: [
      "home-fit-upcoming--large",
      "home-fit-upcoming--extra-large",
      "home-fit-upcoming--big",
      "home-fit-upcoming--states",
    ],
  },
  {
    // HW-53: Pinned note (W32).
    name: "Pinned note",
    stories: [
      "home-fit-pinned-note--large",
      "home-fit-pinned-note--extra-large",
      "home-fit-pinned-note--states",
    ],
  },
  {
    // HW-52: Month (W04).
    name: "Month",
    stories: [
      "home-fit-month--large",
      "home-fit-month--six-weeks",
      "home-fit-month--hover",
      "home-fit-month--states",
    ],
  },
  {
    // HW-51: Agenda (W03).
    name: "Agenda",
    stories: ["home-fit-agenda--large", "home-fit-agenda--big", "home-fit-agenda--states"],
  },
];
