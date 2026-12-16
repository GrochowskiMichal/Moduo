import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import type { TeamNow } from "../../team-now";
import {
  TEAM_EMPTY,
  TEAM_ERROR,
  TEAM_NOW_NAME,
  TeamNowBody,
  type TeamNowRow,
} from "./team-now-widget";

// HW-23 — Team now at the three sizes it offers, with the studio's people
// (studio-group2.js `TEAM`), in Chat's and Tasks' words.
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const busy = (text: string, tail = ""): TeamNow => ({ text, tail, tone: "busy" });
const away = (text: string, tail = ""): TeamNow => ({ text, tail, tone: "away" });
const ACTIVE: TeamNow = { text: "Active", tail: "", tone: "plain" };

function p(name: string, now: TeamNow | null, load: string, isMe = false): TeamNowRow {
  return { userId: name, name, isMe, avatarUrl: null, now, load };
}

const TEAM: TeamNowRow[] = [
  p("Ana Nowak", busy("Focusing", "until 11:30"), "Focus 4, about 3 h, 2 in progress"),
  p("Kasia Mazur", busy("In a meeting", "until 12:00"), "Focus 2, about 1 h 30 min, 1 waiting"),
  p("Marta Kowalczyk", ACTIVE, "3 in progress, 2 due this week"),
  p("Piotr Zieliński", ACTIVE, "Focus 5, about 4 h, 4 due this week"),
  p("Lea Novak", away("On vacation", "until Wednesday"), "1 waiting"),
  p("Ben Carter", away("Away"), "Nothing lined up"),
  p("Ola Wrona", ACTIVE, "Focus 1, about 20 min"),
  p("Tomasz Lewandowski", away("Away"), "2 in progress"),
];

const NAMES = [
  "Jonas Schmidt",
  "Ewa Wójcik",
  "Marek Kowalski",
  "Łukasz Wiśniewski",
  "Paulina Zielińska",
  "Kasia Nowicka",
  "Adam Lis",
  "Zofia Krawczyk",
  "Jan Dąbrowski",
  "Ida Pawlak",
  "Olek Michalski",
  "Nina Król",
  "Igor Wieczorek",
  "Maja Jabłońska",
  "Filip Majewski",
  "Hanna Olszewska",
];

/** A long name with "(you)", a long task title, someone with nothing to say, and enough for "N more" in two columns. */
const EDGES: TeamNowRow[] = [
  p(
    "Aleksandra Konstantynowicz-Wiśniewska",
    busy(
      "Focusing on Signed contract for the second phase of the Warsaw office refit",
      "until 11:30",
    ),
    "Focus 12, about 14 h 45 min, 11 in progress, 9 waiting, 13 due this week",
    true,
  ),
  p(
    "Bartholomew Featherstonehaugh",
    { text: "Working from the Lisbon office this week", tail: "until Dec 20", tone: "plain" },
    "Nothing lined up",
  ),
  p("Ben Carter", null, "2 in progress"),
  ...TEAM,
  ...NAMES.map((name, i) => p(name, i % 3 ? ACTIVE : away("Away"), `${i + 1} in progress`)),
];

const meta: Meta = {
  title: "Home fit/Team now",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <TeamNowBody rows={TEAM} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×2: a list, two lines per person while everyone fits, else one, else "N more". */
export const Large = sizeStory("2x2");
/** 4×2: a list; from 1700 px inside, two columns. */
export const ExtraLarge = sizeStory("4x2");
/** 4×4: a list; from 1700 px inside, two columns. */
export const Big = sizeStory("4x4");

const ALL: WidgetSize[] = ["2x2", "4x2", "4x4"];

/** Hover on a row: it opens their tasks (the chevron). */
export const Hover: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <TeamNowBody rows={TEAM} hoverRow={0} />}</FitMatrix>
    </FitPage>
  ),
};

/** One team picked: its name is the title, with the people icon. */
export const Team: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <TeamNowBody rows={TEAM.slice(0, 4)} teamName="Design team" />}
      </FitMatrix>
    </FitPage>
  ),
};

/** Long names and lines, you, nobody's now line, and a crowd for "N more" (two columns too). */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <TeamNowBody rows={EDGES} hoverRow={0} />}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <TeamNowBody rows={EDGES.slice(0, 3)} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;

/** Just you (with and without Invite), nobody in the team, first failure, stale, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => <TeamNowBody rows={TEAM.slice(0, 1)} solo onInvite={() => {}} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <TeamNowBody rows={[]} solo />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => <TeamNowBody rows={[]} teamName="Design team" />}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload },
          { name: "stale", loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload },
          { name: "loading", loading: true, error: false, updatedAt: null, reload },
        ] as const
      ).map(({ name, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {() => (
            <SourceGate
              source={source}
              tile={{ name: TEAM_NOW_NAME }}
              isEmpty={false}
              empty={{ title: TEAM_EMPTY }}
              errorTitle={TEAM_ERROR}
              now={NOW}
            >
              {(stale) => <TeamNowBody rows={TEAM} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
