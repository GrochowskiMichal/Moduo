import type { Meta, StoryObj } from "@storybook/react";

import { type BoardShape, shapeBoard } from "@/features/anw/home/board";
import { boardSample } from "@/features/anw/home/board-sample";
import type { AnwBoard } from "@/lib/runtime.types.anw";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage, SourceGate } from "../../kit";
import { BOARD_EMPTY, BOARD_ERROR, BOARD_NAME, BoardBody } from "./board-widget";

// HW-24 — Board at the two sizes it offers, with the studio's agents
// (studio-group2.js `BOARDW`, `BOARDA`; what they hold folded in, H68 a).
// e2e/tests/visual/home-fit.spec.ts runs the fit check over every tile here
// (FIT_STORIES).

const NOW = Date.parse("2026-12-14T10:40:00");
const BOARD = boardSample(NOW);
const SHAPE = shapeBoard(BOARD, NOW);

/** The longest words: a long question and title, a removed agent, five more agents, ten waiting. */
function edges(): BoardShape {
  const base = boardSample(NOW, 5);
  const long: AnwBoard = {
    ...base,
    approvals: [
      ...base.approvals,
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `long${i}`,
        diId: i === 0 ? "removed" : "x1",
        diName: "Kestrel",
        entityType: i % 2 ? "event" : "task",
        entityId: i % 3 ? `e${i}` : null,
        title:
          i === 0
            ? "Move the quarterly planning workshop with the whole design team to the first Thursday after the holidays"
            : `Follow up on the proposal for the second phase, item ${i + 1}`,
        messageId: `ml${i}`,
        channelId: base.channelId ?? "",
        createdAt: new Date(NOW - (i + 2) * 86_400_000).toISOString(),
      })),
    ],
    questions: [
      ...base.questions,
      {
        id: "q-long",
        diId: "x2",
        diName: "Rook",
        question:
          "Should the March milestone say draft, or should it wait until the client signs the second phase?",
        entityType: null,
        entityId: null,
        messageId: "m-ql",
        channelId: base.channelId ?? "",
        dueAt: null,
        createdAt: new Date(NOW - 3 * 3_600_000).toISOString(),
      },
    ],
  };
  return shapeBoard(long, NOW);
}

const meta: Meta = {
  title: "Home fit/Board",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <BoardBody shape={SHAPE} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×2: waiting rows, then At work when it all fits, else one line of who's at work. */
export const Large = sizeStory("2x2");
/** 4×2: the same, until 860 px inside; from there waiting on the left, at work on the right. */
export const ExtraLarge = sizeStory("4x2");

const ALL: WidgetSize[] = ["2x2", "4x2"];

/** Hover on a row: Review takes the age's place (the frame's hover picture). */
export const Hover: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <BoardBody shape={SHAPE} hoverRow={0} />}</FitMatrix>
    </FitPage>
  ),
};

/** Only a question waiting; nothing waiting but agents at work; long words, many agents, "N more". */
export const Edges: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>
        {() => (
          <BoardBody
            shape={{ ...SHAPE, waiting: SHAPE.waiting.filter((r) => r.kind === "question") }}
          />
        )}
      </FitMatrix>
      <FitMatrix sizes={ALL}>
        {() => <BoardBody shape={{ ...shapeBoard(boardSample(NOW, 5), NOW), waiting: [] }} />}
      </FitMatrix>
      <FitMatrix sizes={ALL}>{() => <BoardBody shape={edges()} hoverRow={1} />}</FitMatrix>
    </FitPage>
  ),
};

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const NONE: BoardShape = { waiting: [], atWork: [] };

/** Nothing from agents, first failure, stale, stale and nothing, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={ALL}>{() => <BoardBody shape={NONE} />}</FitMatrix>
      {(
        [
          { name: "error", loading: false, error: true, updatedAt: null, reload, shape: SHAPE },
          {
            name: "stale",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            shape: SHAPE,
          },
          {
            name: "stale-none",
            loading: false,
            error: true,
            updatedAt: NINE_MINUTES_AGO,
            reload,
            shape: NONE,
          },
          { name: "loading", loading: true, error: false, updatedAt: null, reload, shape: SHAPE },
        ] as const
      ).map(({ name, shape, ...source }) => (
        <FitMatrix key={name} sizes={ALL} densities={["comfortable"]}>
          {() => (
            <SourceGate
              tile={{ name: BOARD_NAME }}
              source={source}
              isEmpty={false}
              empty={{ title: BOARD_EMPTY }}
              errorTitle={BOARD_ERROR}
              now={new Date(NOW)}
            >
              {(stale) => <BoardBody shape={shape} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
