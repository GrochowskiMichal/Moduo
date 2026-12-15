import type { Meta, StoryObj } from "@storybook/react";

import type { WaitingOnItem, WaitingOnRow } from "@/features/tasks/home-waiting";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import {
  WAITING_EMPTY,
  WAITING_ERROR,
  type WaitingOnActions,
  WaitingOnView,
} from "./waiting-on-parts";

// HW-20 — Waiting on at the three sizes it offers, with the studio's waits
// (studio-group2.js `WAITON`; its chat questions are drawn as tasks and mail
// here, since the widget reads no chat). e2e/tests/visual/home-fit.spec.ts
// runs the fit check over every tile here (FIT_STORIES).

const NOW = new Date(2026, 11, 14, 10, 40).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function w(
  kind: "task" | "mail",
  who: string,
  what: string,
  where: string,
  ageMs: number,
  whoId: string | null = who,
): WaitingOnItem {
  return {
    key: `${kind}:${what}`,
    kind,
    id: what,
    what,
    who,
    whoId,
    where,
    sinceMs: NOW - ageMs,
    entryIds: kind === "task" ? [`w-${what}`] : [],
  };
}

const WAITON: WaitingOnItem[] = [
  w("mail", "Łukasz Wiśniewski", "Invoice 2026-114", "Mail, sent by you", 8 * DAY),
  w("mail", "Jonas Schmidt", "Re: Scope for phase 2", "Mail, sent by you", 5 * DAY),
  w("task", "Ana Nowak", "Homepage illustrations", "Waiting on, Website relaunch", 3 * DAY),
  w("task", "Paulina Zielińska", "Signed workshop contract", "Waiting on, Workshops", 2 * DAY),
  w("task", "Tomasz Lewandowski", "Check the venue deposit", "Waiting on, Berlin workshop", DAY),
  w("mail", "Marta Kowalczyk", "Which week works for the offsite?", "Mail, sent by you", 4 * HOUR),
];

/** The longest words: two people on one task, a wait on a thing, a long subject, minutes old. */
const EDGES: WaitingOnItem[] = [
  w(
    "task",
    "Legal sign-off, Paulina Zielińska, Tomasz Lewandowski",
    "Renew the studio insurance before the end of the year",
    "Waiting on, A project with a rather long name",
    123 * DAY,
    "Paulina Zielińska",
  ),
  w("task", "Legal sign-off", "Workshop contract", "Waiting on", 12 * DAY, null),
  w(
    "mail",
    "Konstantinos Papadopoulos-Wiśniewski",
    "Re: Re: Fwd: Quote for the January photo shoot, revised with the second location",
    "Mail, sent by you",
    3 * HOUR,
  ),
  w("task", "An agent", "Draft the newsletter", "Waiting on, Moduo", 20 * 60_000, null),
];

const rowsOf = (items: readonly WaitingOnItem[], done = -1): WaitingOnRow[] =>
  items.map((item, i) => ({ item, done: i === done }));

const noop = () => {};
const ACTIONS: WaitingOnActions = { gotIt: noop, undo: noop, nudge: noop, open: noop };

const meta: Meta = {
  title: "Home fit/Waiting on",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const view = (
  size: WidgetSize,
  rows: WaitingOnRow[],
  more: { web?: boolean; hoverRow?: number; canWrite?: boolean } = {},
) => (
  <WaitingOnView
    rows={rows}
    actions={ACTIONS}
    canWrite={more.canWrite ?? true}
    size={size}
    nowMs={NOW}
    web={more.web}
    hoverRow={more.hoverRow}
  />
);

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{(s) => view(s, rowsOf(WAITON))}</FitMatrix>
    </FitPage>
  ),
});

/** 2×1: a list, oldest first. */
export const Medium = sizeStory("2x1");
/** 2×2: two lines per wait while they fit, else one. */
export const Large = sizeStory("2x2");
/** 4×2: from 860 px inside, the count on the left. */
export const ExtraLarge = sizeStory("4x2");

const ALL: WidgetSize[] = ["2x1", "2x2", "4x2"];

/** The longest names and words, a wait on a thing, and a view-only member (no Got it). */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{(s) => view(s, rowsOf(EDGES))}</FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, rowsOf(EDGES), { canWrite: false })}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, rowsOf(WAITON.slice(0, 1)))}
      </FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const NOT_MAIL = WAITON.filter((x) => x.kind !== "mail");

/** Got it, hover, the web, nothing waiting, first failure, stale, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, rowsOf(WAITON, 1))}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, rowsOf(WAITON), { hoverRow: 0 })}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, rowsOf(NOT_MAIL), { web: true })}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, [])}
      </FitMatrix>
      <FitMatrix sizes={ALL} densities={["comfortable"]}>
        {(s) => view(s, [], { web: true })}
      </FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, rows: WAITON },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: WAITON,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            rows: [],
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, rows: WAITON },
        ] as const
      ).map(({ name, rows, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {(size) => (
            <SourceGate
              tile={{ name: "Waiting on" }}
              source={source}
              isEmpty={false}
              empty={{ title: WAITING_EMPTY }}
              errorTitle={WAITING_ERROR}
              now={new Date(NOW)}
            >
              {(stale) => (
                <WaitingOnView
                  rows={rowsOf(rows)}
                  actions={ACTIONS}
                  canWrite
                  size={size}
                  nowMs={NOW}
                  stale={stale}
                />
              )}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
