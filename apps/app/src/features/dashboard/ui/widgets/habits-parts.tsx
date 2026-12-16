// HW-44 — W47 Habits' drawing (studio-group4.js `habitsW`, `expanded4`), on
// the kit. Pure view: the rows come from `shapeHabits` (../../habits.ts) and
// every action from the caller, so the stories draw it with fixture rows.
//
//   2×1, 2×2   one row a habit: the ring (one click ticks today), the name,
//              from 320 px wide the six days before today as dots and the
//              streak in days ("9 days"); narrower the streak is a number.
//              Rows fit by height; "N more" expands. From 240 px tall inside,
//              "Add a habit" closes the list. The title row's right carries
//              the dots' day letters and "Streak" when wide, else "View only"
//              for a reader. Drawn marks, no emoji.
//   Expanded   every habit with its last four weeks, the streak ("None"
//              without one), Remove on hover, and "Add a habit".
//
// View-only (no edit on Home): the ring is a plain mark, no Add, no Remove.

import { Check, Plus, X } from "lucide-react";
import { type MouseEvent, type ReactNode, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

import { type HabitView, streakLabel } from "../../habits";
import { fitRows } from "../../kit/fit";
import { ROW_FOCUS_RING } from "../../kit/focus-ring";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../kit/tile";
import { useTileActions } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

export const HABITS_NAME = "Habits";
/** The empty state, quiet, no full stop. */
export const HABITS_EMPTY = "No habits yet";
/** A first failed read. */
export const HABITS_ERROR = "Couldn't load your habits";
export const ADD_HABIT = "Add a habit";

/** From this inner width the six days show as dots and the streak in days. */
export const HABITS_WIDE = 320;
/** From this inner height "Add a habit" closes the list (writers only). */
export const HABITS_ADD_MIN_H = 240;
/** The add line, px (the studio's `.xadd`). */
const ADD_H = 36;
/** Empty state's button from this width. */
const EMPTY_BUTTON_MIN_W = 200;

/** The studio's `g4habNone`: two rings and their lines, and a plus. */
export const HABITS_NONE_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="20" cy="22" r="6" />
      <circle cx="20" cy="42" r="6" />
      <path d="M34 22h40M34 42h30" />
    </g>
    <path
      className={ILL_DETAIL}
      d="M14 58h12M20 52v12"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
    />
  </>
);

export interface HabitsActions {
  /** Tick (or untick) today. */
  tick: (id: string) => void;
  /** Add a habit by name; resolves false when it couldn't be saved. */
  add?: (name: string) => Promise<boolean>;
  /** Remove a habit (the expanded view's hover control), with Undo. */
  remove?: (id: string) => void;
}

/** The ring: one click ticks today for a writer, a plain mark for a reader. */
function HabitTick({
  habit,
  canWrite,
  onTick,
}: {
  habit: HabitView;
  canWrite: boolean;
  onTick: (id: string) => void;
}) {
  const mark = (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-full border-2",
        habit.done ? "border-foreground bg-foreground text-card" : "border-muted-foreground",
      )}
    >
      {habit.done ? <Check className="size-icon-xs" strokeWidth={3.5} /> : null}
    </span>
  );
  if (!canWrite) {
    return (
      <span className="flex shrink-0">
        {mark}
        {habit.done ? <span className="sr-only">Done today</span> : null}
      </span>
    );
  }
  return (
    <TileRowControl>
      <button
        type="button"
        aria-label={habit.done ? `Untick ${habit.name} for today` : `Tick ${habit.name} for today`}
        aria-pressed={habit.done}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          onTick(habit.id);
        }}
        className={cn("inline-flex rounded-full", ROW_FOCUS_RING)}
      >
        {mark}
      </button>
    </TileRowControl>
  );
}

/** A day's dot: filled when ticked (the studio's `.g4hd i`). */
function DayDot({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "size-2 shrink-0 rounded-full",
        on ? "bg-foreground/55" : "ring-1 ring-inset ring-foreground/35",
        className,
      )}
    />
  );
}

/** The six days before today as dots, oldest first. */
function RecentDots({ habit }: { habit: HabitView }) {
  const ticked = habit.recent.filter(Boolean).length;
  return (
    <span
      role="img"
      aria-label={`${ticked} of the last ${habit.recent.length} days`}
      className="flex shrink-0 items-center gap-1.25"
    >
      {habit.recent.map((on, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the dots are days, nothing else
        <DayDot key={i} on={on} />
      ))}
    </span>
  );
}

/** The title row's right when wide: the dots' day letters and "Streak", over their columns. */
function DayHeader({ letters }: { letters: readonly string[] }) {
  return (
    <span aria-hidden="true" className="flex items-center text-2xs text-subtle-foreground">
      <span className="flex items-center gap-1.25">
        {letters.map((letter, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the letters are days in order
          <span key={i} className="w-2 text-center font-normal">
            {letter}
          </span>
        ))}
      </span>
      <span className="ml-2.5 w-14 text-right font-medium">Streak</span>
    </span>
  );
}

/** One habit on the tile: the ring, the name, the dots (wide), the streak. */
function HabitRowView({
  habit,
  height,
  wide,
  canWrite,
  hover,
  onTick,
}: {
  habit: HabitView;
  height: number;
  wide: boolean;
  canWrite: boolean;
  hover?: boolean;
  onTick: (id: string) => void;
}) {
  const { expand } = useTileActions();
  const streak = streakLabel(habit.streak, wide ? "wide" : "narrow");
  const label = [
    habit.name,
    habit.done ? "done today" : "",
    habit.streak > 0 ? `${streakLabel(habit.streak, "wide")} in a row` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <TileRow
      height={height}
      // Habits has no module: a row expands the tile on itself (H26 a).
      onClick={() => expand({ item: habit.id })}
      label={label}
      className={cn("gap-2.5", hover && "bg-state-hover")}
    >
      <HabitTick habit={habit} canWrite={canWrite} onTick={onTick} />
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{habit.name}</span>
      {wide ? <RecentDots habit={habit} /> : null}
      <span
        className={cn(
          "shrink-0 text-right text-xs text-muted-foreground tabular-nums",
          wide ? "w-14" : "min-w-6",
        )}
      >
        {streak ? <Keep>{streak}</Keep> : null}
      </span>
    </TileRow>
  );
}

/** "Add a habit": a quiet line that turns into a name field. Enter adds; Esc cancels. */
export function AddHabitLine({
  onAdd,
  startOpen = false,
  onClose,
}: {
  onAdd: (name: string) => Promise<boolean>;
  startOpen?: boolean;
  /** The field closed with nothing added (Esc, or left empty). */
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // Esc closes the field; the blur that follows must not save what was typed.
  const cancelled = useRef(false);

  const close = () => {
    setName("");
    setOpen(false);
    onClose?.();
  };
  const submit = async () => {
    if (cancelled.current || busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      close();
      return;
    }
    setBusy(true);
    const ok = await onAdd(trimmed);
    setBusy(false);
    if (ok) setName("");
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          cancelled.current = false;
          setOpen(true);
        }}
        className={cn(
          "-mx-2 flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2 text-left text-base text-subtle-foreground hover:bg-state-hover hover:text-foreground",
          ROW_FOCUS_RING,
        )}
      >
        <Plus className="size-icon-sm shrink-0" aria-hidden />
        <span className="truncate">{ADD_HABIT}</span>
      </button>
    );
  }
  return (
    <label className="-mx-2 flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2 text-subtle-foreground focus-within:text-foreground focus-within:ring-2 focus-within:ring-ring">
      <Plus className="size-icon-sm shrink-0" aria-hidden />
      <input
        // biome-ignore lint/a11y/noAutofocus: the field opens from its own button
        autoFocus
        value={name}
        readOnly={busy}
        aria-busy={busy}
        aria-label="Name a habit"
        placeholder="Name a habit"
        // The expanded box leaves Esc to this field (ui/expanded-view.tsx).
        data-own-escape=""
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            cancelled.current = true;
            close();
          }
        }}
        onBlur={() => {
          if (!cancelled.current) void submit().then(() => setOpen(false));
        }}
        className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-subtle-foreground"
      />
    </label>
  );
}

export interface HabitsViewProps {
  habits: readonly HabitView[];
  /** The six days' letters over the dots, oldest first. */
  letters: readonly string[];
  canWrite: boolean;
  actions: HabitsActions;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  /** Stories only: draw this row's hover. */
  hoverRow?: number;
}

/** "View only" in the title row, for a reader. */
const VIEW_ONLY = <span className="text-xs font-medium text-subtle-foreground">View only</span>;

/** No habits yet: the drawing and "Add a habit", which turns into the field. */
function EmptyHabits({
  canWrite,
  onAdd,
  stale,
}: {
  canWrite: boolean;
  onAdd?: (name: string) => Promise<boolean>;
  stale?: ReactNode;
}) {
  const { inner } = useTileLayout();
  const [adding, setAdding] = useState(false);
  const button =
    canWrite && onAdd && inner.width >= EMPTY_BUTTON_MIN_W ? (
      <Button type="button" variant="secondary" size="sm" onClick={() => setAdding(true)}>
        <Plus aria-hidden />
        {ADD_HABIT}
      </Button>
    ) : undefined;
  return (
    <Tile name={HABITS_NAME} right={canWrite ? undefined : VIEW_ONLY}>
      {adding && onAdd ? (
        <TileList>
          <AddHabitLine onAdd={onAdd} startOpen onClose={() => setAdding(false)} />
        </TileList>
      ) : (
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <WidgetState
              kind="empty"
              title={HABITS_EMPTY}
              illustration={HABITS_NONE_DRAWING}
              action={button}
            />
          </div>
          {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
        </div>
      )}
    </Tile>
  );
}

/** Habits' tile body at its size. */
export function HabitsView({
  habits,
  letters,
  canWrite,
  actions,
  stale,
  hoverRow,
}: HabitsViewProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  if (habits.length === 0) {
    return <EmptyHabits canWrite={canWrite} onAdd={actions.add} stale={stale} />;
  }
  const { inner } = layout;
  const canAdd = canWrite && Boolean(actions.add);
  const wide = inner.width >= HABITS_WIDE;
  const right =
    wide && layout.title ? <DayHeader letters={letters} /> : canWrite ? undefined : VIEW_ONLY;

  const addH = canAdd && inner.height >= HABITS_ADD_MIN_H ? ADD_H : 0;
  const staleH = stale ? 20 : 0;
  let fit = fitRows(habits.length, inner.height - addH - staleH, [
    { lines: 1, height: heights.one },
  ]);
  // Not even one row beside the more line: the rows that fit, and no line.
  if (fit.shown === 0) {
    fit = { ...fit, shown: Math.max(1, Math.floor((inner.height - staleH) / heights.one)) };
  }
  return (
    <Tile name={HABITS_NAME} right={right}>
      <TileList>
        {habits.slice(0, fit.shown).map((habit, i) => (
          <HabitRowView
            key={habit.id}
            habit={habit}
            height={fit.variant.height}
            wide={wide}
            canWrite={canWrite}
            hover={hoverRow === i}
            onTick={actions.tick}
          />
        ))}
        {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
        <MoreLine count={fit.more} name={layout.title ? undefined : HABITS_NAME} />
        {addH && actions.add ? <AddHabitLine onAdd={actions.add} /> : null}
      </TileList>
    </Tile>
  );
}

/** The four weeks as dots, a little gap between weeks (the studio's `.g4hd.big`). */
function WeekDots({ habit }: { habit: HabitView }) {
  const ticked = habit.weeks.filter(Boolean).length;
  return (
    <span
      role="img"
      aria-label={`${ticked} of the last ${habit.weeks.length} days`}
      className="flex w-101 shrink-0 items-center gap-1.5"
    >
      {habit.weeks.map((on, i) => (
        <DayDot
          // biome-ignore lint/suspicious/noArrayIndexKey: the dots are days, nothing else
          key={i}
          on={on}
          className={(i + 1) % 7 === 0 && i < habit.weeks.length - 1 ? "mr-1.5" : undefined}
        />
      ))}
    </span>
  );
}

/** The expanded view: every habit with its four weeks and streak, Remove on hover, Add. */
export function HabitsExpandedView({
  habits,
  canWrite,
  actions,
  item,
  stale,
}: {
  habits: readonly HabitView[];
  canWrite: boolean;
  actions: HabitsActions;
  item?: string;
  stale?: ReactNode;
}) {
  const heights = useRowHeights();
  const canAdd = canWrite && Boolean(actions.add);
  if (habits.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-60 flex-1">
          <WidgetState kind="empty" title={HABITS_EMPTY} illustration={HABITS_NONE_DRAWING} />
        </div>
        {canAdd && actions.add ? <AddHabitLine onAdd={actions.add} /> : null}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex h-7 shrink-0 items-center gap-2.5">
        <Eyebrow tone="muted" className="flex-1">
          Habit
        </Eyebrow>
        <Eyebrow tone="muted" className="w-101">
          Last four weeks
        </Eyebrow>
        <Eyebrow tone="muted" className="w-20 text-right">
          Streak
        </Eyebrow>
        {canWrite && actions.remove ? <span className="w-(--ctrl-h-sm)" /> : null}
      </div>
      {habits.map((habit) => (
        <TileRow
          key={habit.id}
          height={heights.one}
          className={cn("group/habit gap-2.5", habit.id === item && "bg-state-active")}
        >
          <HabitTick habit={habit} canWrite={canWrite} onTick={actions.tick} />
          <span className="min-w-0 flex-1 truncate text-base text-foreground">{habit.name}</span>
          <WeekDots habit={habit} />
          <span className="w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
            <Keep>{streakLabel(habit.streak, "expanded")}</Keep>
          </span>
          {canWrite && actions.remove ? (
            <IconButton
              icon={X}
              label={`Remove ${habit.name}`}
              tooltip={null}
              onClick={() => actions.remove?.(habit.id)}
              className="opacity-0 group-hover/habit:opacity-100 focus-visible:opacity-100"
            />
          ) : null}
        </TileRow>
      ))}
      {stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null}
      {canAdd && actions.add ? <AddHabitLine onAdd={actions.add} /> : null}
    </div>
  );
}
