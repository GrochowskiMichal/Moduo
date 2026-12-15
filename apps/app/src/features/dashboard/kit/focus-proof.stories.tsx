import type { Meta, StoryObj } from "@storybook/react";
import { Play } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { WidgetSize } from "../engine/types";
import { BigNumber } from "./big-number";
import { fitRows, type RowVariant } from "./fit";
import { FitMatrix, FitPage } from "./fit-matrix";
import { ROW_FOCUS_RING } from "./focus-ring";
import { SourceGate } from "./source-gate";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "./tile";
import { useRowHeights, useTileLayout } from "./tile-box";

// HW-2's proof: Focus's frame (W09, studio-group1.js `focusW`) built on the
// kit, with fixture data, at the four sizes Focus offers. HW-10 builds the
// real widget from this; these stories prove the kit fits everywhere
// (e2e/tests/visual/home-fit.spec.ts).

type Task = { title: string; project: string; due: string; estimate?: string };

const QUEUE: Task[] = [
  {
    title: "Send Northwind the revised scope",
    project: "Northwind",
    due: "14:00",
    estimate: "45 min",
  },
  {
    title: "Review the Q1 hiring plan comments",
    project: "Operations",
    due: "Today",
    estimate: "30 min",
  },
  { title: "Book the offsite venue", project: "Operations", due: "Today" },
  { title: "Draft the January newsletter", project: "Moduo", due: "Today", estimate: "1 h" },
  { title: "Pay the Stripe invoice", project: "Admin", due: "Today", estimate: "5 min" },
  { title: "Call Paulina about the workshop contract", project: "Workshops", due: "Tomorrow" },
  {
    title: "Update the brand deck with the round-two logos",
    project: "Brand",
    due: "Fri",
    estimate: "2 h",
  },
  { title: "Reply to the podcast invite", project: "Moduo", due: "Fri" },
];

const NOW = new Date(2026, 11, 14, 10, 40).getTime();
const noop = () => {};

function Ring({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-4 shrink-0 rounded-full border-2 border-muted-foreground", className)}
    />
  );
}

/** The check: a one-step control inside the row, above the row's own link. */
function Check({ task }: { task: Task }) {
  return (
    <TileRowControl>
      <button
        type="button"
        aria-label={`Complete ${task.title}`}
        onClick={noop}
        className={cn("inline-flex rounded-full", ROW_FOCUS_RING)}
      >
        <Ring />
      </button>
    </TileRowControl>
  );
}

function ProjectDot() {
  return (
    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-subtle-foreground" />
  );
}

function OneLineRow({ task, height, showProject }: RowProps) {
  return (
    <TileRow height={height} onClick={noop} label={task.title}>
      <Check task={task} />
      <span className="min-w-0 flex-1 truncate text-md text-foreground">{task.title}</span>
      {showProject ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <ProjectDot />
          {task.project}
        </span>
      ) : null}
      <span className="min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        <Keep>{task.due}</Keep>
      </span>
    </TileRow>
  );
}

function TwoLineRow({ task, height }: RowProps) {
  return (
    <TileRow height={height} onClick={noop} label={task.title}>
      <Check task={task} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-md leading-5 text-foreground">{task.title}</span>
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs leading-5 text-muted-foreground">
          <Keep className="tabular-nums">{task.due}</Keep>
          <ProjectDot />
          <span className="truncate">{task.project}</span>
          {task.estimate ? (
            <span className="shrink-0 text-subtle-foreground">{task.estimate}</span>
          ) : null}
        </span>
      </span>
    </TileRow>
  );
}

type RowProps = { task: Task; height: number; showProject: boolean };

function TaskRow({ variant, ...rest }: Omit<RowProps, "height"> & { variant: RowVariant }) {
  return variant.lines === 1 ? (
    <OneLineRow {...rest} height={variant.height} />
  ) : (
    <TwoLineRow {...rest} height={variant.height} />
  );
}

type BodyProps = { queue: Task[]; stale?: ReactNode };

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** 1×1, roomy: the next task with Start. */
function SmallWide({ queue, stale }: BodyProps) {
  const next = queue[0];
  return (
    <Tile name="Focus">
      <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">
        Next
      </span>
      <p className="mt-2 line-clamp-3 text-2xl text-foreground">{next.title}</p>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Keep>{next.due}</Keep>
        <ProjectDot />
        <span className="truncate">{next.project}</span>
      </p>
      <div className="mt-auto flex items-end gap-2 pt-2">
        <Button size="sm">
          <Play />
          <Keep>Start</Keep>
        </Button>
      </div>
      <StaleLine stale={stale} />
    </Tile>
  );
}

const CLAMP = ["line-clamp-1", "line-clamp-2", "line-clamp-3"] as const;

/** 1×1, small: the next task's title as far as it fits. */
function SmallNarrow({ queue, stale }: BodyProps) {
  const layout = useTileLayout();
  const next = queue[0];
  const staleH = stale ? 20 : 0;
  // leading-5: 20 px a line.
  const lines = Math.max(1, Math.min(3, Math.floor((layout.inner.height - 48 - staleH) / 20)));
  return (
    <Tile name="Focus">
      <Ring className="mb-2 size-5" />
      <p className={cn("text-base leading-5 text-foreground", CLAMP[lines - 1])}>{next.title}</p>
      <p className="mt-auto flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
        <Keep>{next.due}</Keep>
        <ProjectDot />
      </p>
      <StaleLine stale={stale} />
    </Tile>
  );
}

/** Wide: the next task large on the left with Start (H56 a), the rest beside it. */
function Split({ queue, stale }: BodyProps) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const [next, ...rest] = queue;
  const one: RowVariant = { lines: 1, height: rows.one };
  const two: RowVariant = { lines: 2, height: rows.two };
  const variants = layout.rightWidth >= 560 ? [one] : [two, one];
  const fit = fitRows(rest.length, layout.inner.height - (stale ? 20 : 0), variants, {
    columns: layout.columns,
  });
  return (
    <Tile name="Focus">
      <div className="flex min-h-0 shrink-0 flex-col" style={{ width: layout.leftWidth }}>
        <span className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">
          Next
        </span>
        <p className="mt-2 line-clamp-3 text-2xl text-foreground">{next.title}</p>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <ProjectDot />
          <span className="truncate">{next.project}</span>
          <Keep className="text-subtle-foreground">{next.due}</Keep>
        </p>
        <div className="mt-4 flex gap-2">
          <Button size="sm">
            <Play />
            <Keep>Start</Keep>
          </Button>
        </div>
        {/* The count grows into a big number only where the column has room for it. */}
        {layout.inner.height >= 320 ? (
          <div className="mt-auto flex items-end gap-2">
            <BigNumber
              value={String(queue.length)}
              maxWidth={layout.leftWidth / 2}
              maxHeight={48}
            />
            <span className="pb-1 text-xs text-subtle-foreground">in your queue</span>
          </div>
        ) : (
          <p className="mt-auto text-xs text-subtle-foreground tabular-nums">
            <Keep>{`${queue.length} in your queue`}</Keep>
          </p>
        )}
      </div>
      <TileList>
        <div
          className={cn(
            "grid content-start gap-x-10",
            layout.columns === 2 ? "grid-cols-2" : "grid-cols-1",
          )}
        >
          {rest.slice(0, fit.shown).map((t) => (
            <TaskRow key={t.title} task={t} variant={fit.variant} showProject />
          ))}
        </div>
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : "Focus"} onClick={noop} />
      </TileList>
    </Tile>
  );
}

/** A list: two lines per task while it's narrow, one when it's wide enough. */
function List({ queue, stale }: BodyProps) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const one: RowVariant = { lines: 1, height: rows.one };
  const two: RowVariant = { lines: 2, height: rows.two };
  const wide = layout.inner.width >= 420;
  const variants = layout.inner.width < 300 ? [two] : wide ? [one] : [two, one];
  const room = layout.inner.height - (stale ? 20 : 0);
  let fit = fitRows(queue.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0) fit = fitRows(queue.length, room, [one]);
  if (fit.shown === 0) return <SmallNarrow queue={queue} stale={stale} />;
  return (
    <Tile name="Focus">
      <TileList>
        {queue.slice(0, fit.shown).map((t) => (
          <TaskRow key={t.title} task={t} variant={fit.variant} showProject={wide} />
        ))}
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : "Focus"} onClick={noop} />
      </TileList>
    </Tile>
  );
}

/** Focus's frame on the kit. `stale` is the "Updated" line when the source failed. */
function FocusProof({ size, ...body }: BodyProps & { size: WidgetSize }) {
  const layout = useTileLayout();
  if (size === "1x1") {
    return layout.inner.width >= 240 ? <SmallWide {...body} /> : <SmallNarrow {...body} />;
  }
  return layout.split ? <Split {...body} /> : <List {...body} />;
}

const meta: Meta = {
  title: "Home fit/Focus kit proof",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const sizeStory = (size: WidgetSize): Story => ({
  render: () => (
    <FitPage>
      <FitMatrix sizes={[size]}>{(s) => <FocusProof size={s} queue={QUEUE} />}</FitMatrix>
    </FitPage>
  ),
});

/** 1×1: the next task only. */
export const Small = sizeStory("1x1");
/** 2×1. */
export const Medium = sizeStory("2x1");
/** 2×2. */
export const Large = sizeStory("2x2");
/** 4×2: splits from 860 px inside. */
export const ExtraLarge = sizeStory("4x2");

const reload = () => Promise.resolve();
const NINE_MINUTES_AGO = NOW - 9 * 60_000;
const SOURCES = {
  empty: { loading: false, error: false, updatedAt: NOW, reload },
  emptyStale: { loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload },
  error: { loading: false, error: true, updatedAt: null, reload },
  stale: { loading: false, error: true, updatedAt: NINE_MINUTES_AGO, reload },
  loading: { loading: true, error: false, updatedAt: null, reload },
} as const;
type SourceKey = keyof typeof SOURCES;
const EMPTY_KEYS: readonly SourceKey[] = ["empty", "emptyStale"];

/** Empty, empty and stale, first failure, stale and loading, at every size and window. */
export const States: Story = {
  render: () => (
    <FitPage>
      {(Object.keys(SOURCES) as SourceKey[]).map((key) => (
        <FitMatrix key={key} sizes={["1x1", "2x1", "2x2", "4x2"]} densities={["comfortable"]}>
          {(size) => (
            <SourceGate
              tile={{ name: "Focus" }}
              source={SOURCES[key]}
              isEmpty={EMPTY_KEYS.includes(key)}
              empty={{ title: size === "1x1" ? "All done" : "Your queue is empty" }}
              errorTitle="Couldn't load your tasks"
              now={new Date(NOW)}
            >
              {(stale) => <FocusProof size={size} queue={QUEUE} stale={stale} />}
            </SourceGate>
          )}
        </FitMatrix>
      ))}
    </FitPage>
  ),
};
