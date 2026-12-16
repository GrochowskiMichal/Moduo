import type { Meta, StoryObj } from "@storybook/react";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate, Tile } from "../../kit";
import type { PlateItem, PlateKind } from "../../on-my-plate";
import { OnMyPlateBody, PLATE_EMPTY, PlateNoAccess } from "./on-my-plate-widget";

// HW-21 — On my plate at the three sizes it offers, with the studio's items
// (studio-group2.js `PLATE`, without the mail row: mail that needs your reply
// is later work). e2e/tests/visual/home-fit.spec.ts runs the fit check over
// every tile here (FIT_STORIES).

const NOW = new Date(2026, 11, 14, 10, 40);
const NOW_MS = NOW.getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function p(
  kind: PlateKind,
  who: string,
  what: string,
  why: string,
  ago: number,
  action: PlateItem["action"],
): PlateItem {
  const key = `${kind}:${what}`;
  return {
    key,
    kind,
    what,
    who,
    whoId: who,
    why,
    sinceMs: NOW_MS - ago,
    action,
    target:
      kind === "chat"
        ? { type: "chat", channelId: "c", messageId: key }
        : { type: "task", id: key },
  };
}

const PLATE: PlateItem[] = [
  p(
    "task",
    "Ana Nowak",
    "Review the homepage copy",
    "Handed to you, Website relaunch",
    DAY,
    "Open",
  ),
  p(
    "chat",
    "Marta Kowalczyk",
    "Can you look at v3 of the logo?",
    "Mentioned you, #design",
    3 * HOUR,
    "Reply",
  ),
  p("comment", "Tomasz Lewandowski", "Q1 hiring plan", "Commented on your task", 2 * HOUR, "Reply"),
  p(
    "task",
    "Paulina Zielińska",
    "Approve the workshop agenda",
    "Assigned to you, Workshops",
    HOUR,
    "Open",
  ),
  p("chat", "Kasia Mazur", "Are we still on for Friday?", "Sent you a message", 20 * MIN, "Reply"),
  p(
    "chat",
    "Jonas Schmidt",
    "Two small notes on the revised scope",
    "Replied in your chain, #northwind",
    12 * MIN,
    "Reply",
  ),
];
/** A quiet day: two things (the studio's `quiet`). */
const QUIET = PLATE.slice(2, 4);
/** The longest words a row can carry, and the longest ages. */
const LONG: PlateItem[] = [
  p(
    "task",
    "Łukasz Wiśniewski-Kowalczyk",
    "Update the brand deck with the round-two logos and the new colour notes from the workshop",
    "Handed to you, A project with a very long name indeed",
    23 * DAY,
    "Open",
  ),
  p(
    "chat",
    "A former member",
    "Message",
    "Mentioned your team, #a-channel-with-a-long-name",
    9 * DAY,
    "Reply",
  ),
  p(
    "comment",
    "Paulina Zielińska",
    "Signed workshop contract",
    "Commented, Workshops",
    59 * MIN,
    "Reply",
  ),
  ...PLATE.slice(3),
];

const meta: Meta = {
  title: "Home fit/On my plate",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>
        {(s) => <OnMyPlateBody size={s} items={PLATE} nowMs={NOW_MS} />}
      </FitMatrix>
    </FitPage>
  ),
});

/** 2×1: a list, one line per item while two don't fit. */
export const Medium = sizeStory("2x1");
/** 2×2: two lines per item (who, why) while they fit. */
export const Large = sizeStory("2x2");
/** 4×2: from 860 px inside, the oldest on the left with its action. */
export const ExtraLarge = sizeStory("4x2");

const ALL: WidgetSize[] = ["2x1", "2x2", "4x2"];

/** A quiet day, one item, and a row's action at rest (the studio's hover frame). */
export const Quiet: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(s) => <OnMyPlateBody size={s} items={QUIET} nowMs={NOW_MS} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => <OnMyPlateBody size={s} items={PLATE.slice(0, 1)} nowMs={NOW_MS} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => (
          <OnMyPlateBody size={s} items={PLATE} nowMs={NOW_MS} showActionFor={PLATE[1]?.key} />
        )}
      </FitMatrix>
    </FitPage>
  ),
};

/** The longest names, titles, reasons and ages. */
export const Long: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(s) => <OnMyPlateBody size={s} items={LONG} nowMs={NOW_MS} />}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW_MS - 9 * MIN;

/** Nothing waiting, no access, first failure, stale, stale and nothing waiting, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {(size) => <OnMyPlateBody size={size} items={[]} nowMs={NOW_MS} />}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {() => (
          <Tile name="On my plate">
            <PlateNoAccess />
          </Tile>
        )}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, rows: PLATE },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: PLATE,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: [],
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, rows: PLATE },
        ] as const
      ).map(({ name, rows, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {(size) => (
            <SourceGate
              tile={{ name: "On my plate" }}
              source={source}
              isEmpty={false}
              empty={{ title: PLATE_EMPTY }}
              errorTitle="Couldn't load what waits on you"
              now={NOW}
            >
              {(stale) => (
                <OnMyPlateBody size={size} items={[...rows]} nowMs={NOW_MS} stale={stale} />
              )}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
