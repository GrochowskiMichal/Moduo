import type { Meta, StoryObj } from "@storybook/react";

import type { ChatViewRow } from "@/features/chat/home/view";
import type { FocusRow } from "@/features/tasks/home";

import type { WidgetSize } from "../../engine/types";
import { FitMatrix, FitPage } from "../../kit/fit-matrix";
import { FOCUS_ACTIONS_NOOP, FOCUS_SAMPLE, rowsOf } from "./focus-sample";
import type { ViewModel, ViewSignals } from "./view-model";
import { ViewTile } from "./view-widget";

// HW-15 — W37 View at every size it offers (studio-group1.js `viewW`), with
// the studio's lists: a Tasks view ("Invoices to send") and a Chat channel
// ("#northwind"); the "by urgency" face at 2×2 and 4×2 (studio-group4.js
// `urgencyW`, "My open tasks"); then each state. The fit harness
// (e2e/tests/visual/home-fit.spec.ts) checks every tile here (FIT_STORIES).

const NOW = new Date(2026, 11, 14, 10, 40);
const NINE_MINUTES_AGO = NOW.getTime() - 9 * 60_000;
const reload = () => Promise.resolve();
const FRESH: ViewSignals = { loading: false, error: false, updatedAt: NOW.getTime(), reload };
const STALE: ViewSignals = { ...FRESH, error: true, updatedAt: NINE_MINUTES_AGO };

const day = (offset: number) =>
  new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + offset).toISOString();

/** The studio's tasks, with the dates and priorities the urgency boxes read. */
function taskRows(done: readonly number[] = []): FocusRow[] {
  const facts: { due: number | null; priority: "high" | "medium" | "low" | null }[] = [
    { due: 0, priority: "high" },
    { due: 0, priority: "high" },
    { due: 1, priority: null },
    { due: 4, priority: "medium" },
    { due: 0, priority: "medium" },
    { due: 1, priority: "low" },
    { due: 4, priority: "medium" },
    { due: null, priority: null },
  ];
  return rowsOf(FOCUS_SAMPLE, done).map((row, i) => ({
    ...row,
    task: {
      ...row.task,
      dueDate: facts[i]?.due == null ? null : day(facts[i]?.due ?? 0),
      priority: facts[i]?.priority ?? null,
    },
  }));
}

const CHAT: [who: string, id: string, text: string, minutesAgo: number][] = [
  [
    "Jonas Schmidt",
    "u-jonas",
    "Sent over the revised scope, the March milestone is a draft now",
    8,
  ],
  ["Ana Nowak", "u-ana", "Can you look at v3 of the deck before Thursday?", 42],
  ["Marta Kowalczyk", "u-marta", "Logo files are in the shared folder", 95],
  ["Tomasz Lewandowski", "u-tomasz", "Invoice for November is paid", 60 * 20],
  ["Jonas Schmidt", "u-jonas", "Moving the review call to Thursday at 11", 60 * 26],
  ["Ana Nowak", "u-ana", "@Jonas Schmidt the brief is on the board", 60 * 49],
  ["Marta Kowalczyk", "u-marta", "Round two of the logos tomorrow", 60 * 74],
];

const chatRows: ChatViewRow[] = CHAT.map(([who, whoId, text, ago], i) => ({
  id: `m${i}`,
  channelId: "c-northwind",
  who,
  whoId,
  avatarUrl: null,
  di: false,
  text,
  at: new Date(NOW.getTime() - ago * 60_000).toISOString(),
}));

function tasks(over: Partial<Extract<ViewModel, { kind: "tasks" }>> = {}): ViewModel {
  return {
    kind: "tasks",
    name: "Invoices to send",
    face: "list",
    rows: taskRows(),
    actions: FOCUS_ACTIONS_NOOP,
    canCheck: true,
    signals: FRESH,
    ...over,
  };
}

function chat(over: Partial<Extract<ViewModel, { kind: "chat" }>> = {}): ViewModel {
  return {
    kind: "chat",
    name: "#northwind",
    channelId: "c-northwind",
    rows: chatRows,
    signals: FRESH,
    ...over,
  };
}

const URGENCY = tasks({ name: "My open tasks", face: "urgency" });

const meta: Meta = {
  title: "Home fit/View",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

/** A size: a Tasks view, then a Chat channel. */
const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{() => <ViewTile model={tasks()} now={NOW} />}</FitMatrix>
      <FitMatrix sizes={[size]}>{() => <ViewTile model={chat()} now={NOW} />}</FitMatrix>
    </FitPage>
  ),
});

/** 2×1. */
export const Medium = sizeStory("2x1");
/** 2×2. */
export const Large = sizeStory("2x2");
/** 4×2. */
export const ExtraLarge = sizeStory("4x2");
/** 4×4: two columns from 1700 px inside. */
export const Big = sizeStory("4x4");

/** By urgency (a Tasks list at 2×2 and 4×2): Now, Schedule, Hand off and Later. */
export const ByUrgency: Story = {
  render: () => (
    <FitPage>
      <FitMatrix sizes={["2x2", "4x2"]}>{() => <ViewTile model={URGENCY} now={NOW} />}</FitMatrix>
    </FitPage>
  ),
};

const SIZES: readonly WidgetSize[] = ["2x1", "2x2", "4x2", "4x4"];

const CASES: Record<string, ViewModel> = {
  unset: { kind: "unset" },
  // Its saved view, project or channel was deleted, archived or left.
  gone: { kind: "gone", module: "Tasks" },
  // A newer client's source (a Notes folder, say).
  unknown: { kind: "unknown" },
  noAccess: { kind: "noAccess", module: "Tasks" },
  // Checked here: struck through, in its place (H27 a).
  checked: tasks({ rows: taskRows([0]) }),
  // A "view" member: no check ring.
  viewOnly: tasks({ canCheck: false }),
  quiet: tasks({ rows: taskRows().slice(0, 2) }),
  quietChat: chat({ rows: chatRows.slice(0, 2) }),
  offline: tasks({ signals: STALE }),
  offlineChat: chat({ signals: STALE }),
  empty: tasks({ rows: [] }),
  emptyChat: chat({ rows: [] }),
  firstFailure: chat({ rows: [], signals: { ...FRESH, error: true, updatedAt: null } }),
  loading: tasks({ rows: [], signals: { ...FRESH, loading: true, updatedAt: null } }),
  urgencyOffline: { ...URGENCY, signals: STALE } as ViewModel,
};

/** Unset, gone, a newer source, no access, checked, view only, quiet, offline, empty, first failure, loading. */
export const States: Story = {
  render: () => (
    <FitPage>
      {Object.entries(CASES).map(([key, model]) => (
        <FitMatrix
          key={key}
          sizes={key === "urgencyOffline" ? ["2x2", "4x2"] : SIZES}
          densities={["comfortable"]}
        >
          {() => <ViewTile model={model} now={NOW} />}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
