// HW-44 — W12 Soundspace's drawing on Home (studio-group4.js `soundW`), on the
// dashboard kit. Pure view: the rows come from `soundRows` (../home.ts) and
// every action from the caller, so the stories draw it with fixture rows.
//
//   2×1, 2×2   the head: play or pause (the tile's one-step control: Space on
//              the focused tile presses it), the mix's name and what it's
//              doing. Then one row per sound with its level: a slider from
//              280 px wide, a number narrower. Rows fit by height; "N more
//              sounds" expands. From 260 px tall inside, "Add a sound" closes
//              the list; when every sound shows and there's room, the mixes
//              sit at the bottom, as many as fit on one line.
//   Empty      "Nothing in the mix yet", with a mix and "Add a sound".
//
// View-only (no edit on Home): the levels show, nothing to drag, no Add, and
// the mixes are words, not buttons. Playing is drawn still (H62 b).

import { Headphones, Pause, Play, Plus } from "lucide-react";
import { type ReactElement, type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";

import { fitRows } from "../../dashboard/kit/fit";
import { ROW_FOCUS_RING } from "../../dashboard/kit/focus-ring";
import { ILL_DETAIL, ILL_LINE } from "../../dashboard/kit/illustrations";
import { ONE_STEP } from "../../dashboard/kit/keys";
import { Keep, MoreLine, Tile, TileList, TileRow, TileRowControl } from "../../dashboard/kit/tile";
import { useRowClick } from "../../dashboard/kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../dashboard/kit/tile-box";
import { WidgetState } from "../../dashboard/kit/widget-state";
import type { SoundRow } from "../home";
import { SOUND_ICONS } from "./sound-icons";

export const SOUNDSPACE_NAME = "Soundspace";
export const SOUNDSPACE_EMPTY = "Nothing in the mix yet";
export const ADD_SOUND = "Add a sound";

/** From this inner width a sound's level is a slider; narrower, a number. */
export const SLIDER_MIN_W = 280;
/** From this inner height "Add a sound" closes the list (writers only). */
export const ADD_MIN_H = 260;
/** The head, px (the studio's `.g4sh`, 40) and the gap under it (6) and above the add line. */
const HEAD_H = 48;
const ROWS_GAP = 6;
/** The add line, px (the studio's `.xadd`). */
const ADD_H = 36;
/** The mixes need this much room under the rows (label 28, gap 8, chips 28, 12 to spare). */
const MIXES_H = 76;
/** …and this much width. */
const MIXES_MIN_W = 240;
/** The empty state's "Add a sound" from this width… */
const EMPTY_BUTTONS_MIN_W = 200;
/** …and a ready-made mix beside it from this one (narrower, the two don't fit). */
const EMPTY_MIX_MIN_W = 300;

/** The studio's `g4soundNone`: three level lines and their knobs, and a sound's waves. */
export const SOUND_NONE_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
    >
      <path d="M16 24h44M16 38h44M16 52h44" />
      <circle className="fill-card" cx="30" cy="24" r="3.5" />
      <circle className="fill-card" cx="46" cy="38" r="3.5" />
      <circle className="fill-card" cx="24" cy="52" r="3.5" />
    </g>
    <path
      className={ILL_DETAIL}
      d="M68 30c3 3 3 13 0 16M74 25c5 6 5 20 0 26"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
    />
  </>
);

export interface SoundspaceViewActions {
  togglePlay: () => void;
  /** A sound's level, 0 to 100. */
  setLevel: (key: SoundRow["key"], level: number) => void;
  loadMix: (id: string) => void;
  /**
   * Wraps a button so it opens the sound picker (the live tile's `AddSound`);
   * absent in stories, where the button does nothing.
   */
  renderAdd?: (trigger: ReactElement) => ReactNode;
}

/** A sound's icon: its own, or headphones for the binaural beat. */
export function SoundIcon({ row }: { row: SoundRow }) {
  const Icon = row.key === "binaural" ? Headphones : SOUND_ICONS[row.key];
  return (
    <span
      aria-hidden="true"
      className="grid size-4 shrink-0 place-items-center text-subtle-foreground"
    >
      <Icon className="size-icon-sm" />
    </span>
  );
}

/** A level a reader can see but not change: the track and its fill, no thumb. */
function LevelBar({ row, width }: { row: SoundRow; width: number }) {
  return (
    <span
      role="img"
      aria-label={`${row.name} at ${row.level}%`}
      className="relative block h-1 shrink-0 overflow-hidden rounded-full bg-foreground/15"
      // The bar's width is the tile's geometry, not a design value.
      style={{ width }}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground"
        style={{ width: `${row.level}%` }}
      />
    </span>
  );
}

/** A sound's level: a slider for a writer, a bar for a reader, a number when narrow. */
export function SoundLevel({
  row,
  width,
  canWrite,
  onLevel,
}: {
  row: SoundRow;
  /** The slider's width, px; 0 draws the level as a number. */
  width: number;
  canWrite: boolean;
  onLevel: (key: SoundRow["key"], level: number) => void;
}) {
  if (width <= 0) {
    return (
      <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        <Keep>{`${row.level}%`}</Keep>
      </span>
    );
  }
  if (!canWrite) return <LevelBar row={row} width={width} />;
  return (
    // A press on the track sets the level; it never expands the tile.
    <TileRowControl>
      <Slider
        data-no-expand=""
        size="sm"
        thumbLabel={`${row.name} level`}
        className="shrink-0"
        style={{ width }}
        value={[row.level]}
        max={100}
        onValueChange={([v]) => onLevel(row.key, v ?? row.level)}
      />
    </TileRowControl>
  );
}

/** The slider's width at an inner width: min(220, 42%) from 280 px, else none. */
export function sliderWidth(innerWidth: number): number {
  return innerWidth >= SLIDER_MIN_W ? Math.round(Math.min(220, innerWidth * 0.42)) : 0;
}

/** Play or pause: the tile's one-step control (HW-4), round, filled while playing. */
export function PlayPause({
  playing,
  onClick,
  disabled = false,
}: {
  playing: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  const Icon = playing ? Pause : Play;
  return (
    <button
      {...ONE_STEP}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      aria-label={playing ? "Pause the space" : "Play the space"}
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full disabled:opacity-50",
        playing
          ? "bg-foreground text-card"
          : "bg-state-active text-foreground hover:bg-state-active-hover",
        ROW_FOCUS_RING,
      )}
    >
      <Icon aria-hidden className="size-icon-sm fill-current" />
    </button>
  );
}

/** The head: play or pause, the mix's name, and what it's doing. */
function Head({
  name,
  status,
  playing,
  onToggle,
}: {
  name: string;
  status: string;
  playing: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-2.5">
      <PlayPause playing={playing} onClick={onToggle} />
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-base font-semibold text-foreground">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{status}</span>
      </span>
    </div>
  );
}

/** One sound on the tile: its icon, its name, its level. */
function SoundRowView({
  row,
  height,
  slider,
  canWrite,
  hover,
  onLevel,
}: {
  row: SoundRow;
  height: number;
  slider: number;
  canWrite: boolean;
  hover?: boolean;
  onLevel: (key: SoundRow["key"], level: number) => void;
}) {
  const rowClick = useRowClick();
  return (
    <TileRow
      height={height}
      // Soundspace has no module: a row expands the tile on that sound (H26 a).
      onClick={rowClick(row.key, () => {})}
      label={`${row.name}, ${row.on ? "" : "off, "}level ${row.level}%`}
      className={cn("gap-2.5", hover && "bg-state-hover")}
    >
      <SoundIcon row={row} />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-base",
          row.on ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {row.name}
      </span>
      <SoundLevel row={row} width={slider} canWrite={canWrite} onLevel={onLevel} />
    </TileRow>
  );
}

/** A mix's chip; the loaded one filled. A button for a writer. */
function MixChip({
  mix,
  canWrite,
  onMix,
}: {
  mix: { id: string; name: string; on: boolean };
  canWrite: boolean;
  onMix?: (id: string) => void;
}) {
  const look = cn(
    "flex h-7 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm",
    mix.on
      ? "bg-state-active text-foreground"
      : "text-muted-foreground ring-1 ring-inset ring-border",
  );
  if (!canWrite || !onMix) return <span className={look}>{mix.name}</span>;
  return (
    <button
      type="button"
      aria-pressed={mix.on}
      onClick={(e) => {
        e.stopPropagation();
        onMix(mix.id);
      }}
      className={cn(look, !mix.on && "hover:text-foreground", ROW_FOCUS_RING)}
    >
      {mix.name}
    </button>
  );
}

/** The mixes, as many as fit on one line (measured on hidden copies, so none is ever cut). */
function Mixes({
  mixes,
  canWrite,
  onMix,
}: {
  mixes: readonly { id: string; name: string; on: boolean }[];
  canWrite: boolean;
  onMix: (id: string) => void;
}) {
  const lineRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(mixes.length);
  useLayoutEffect(() => {
    const line = lineRef.current;
    const probe = probeRef.current;
    if (!line || !probe) return;
    const measure = () => {
      const room = line.getBoundingClientRect().width;
      const widths = [...probe.children].map((c) => c.getBoundingClientRect().width);
      let used = 0;
      let n = 0;
      for (const w of widths) {
        const next = used + (n > 0 ? 8 : 0) + w;
        if (next > room + 0.5) break;
        used = next;
        n += 1;
      }
      setShown(n);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    // The hidden copies widen when the web font arrives.
    observer.observe(probe);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="mt-auto flex shrink-0 flex-col gap-2">
      <Eyebrow tone="muted" className="flex h-7 items-center">
        Mixes
      </Eyebrow>
      <div ref={lineRef} className="relative flex h-7 min-w-0 gap-2">
        <div
          ref={probeRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute top-0 left-0 flex gap-2"
        >
          {mixes.map((mix) => (
            <MixChip key={mix.id} mix={mix} canWrite={false} />
          ))}
        </div>
        {mixes.slice(0, shown).map((mix) => (
          <MixChip key={mix.id} mix={mix} canWrite={canWrite} onMix={onMix} />
        ))}
      </div>
    </div>
  );
}

export interface SoundspaceViewProps {
  name: string;
  status: string;
  playing: boolean;
  canWrite: boolean;
  rows: readonly SoundRow[];
  mixes: readonly { id: string; name: string; on: boolean }[];
  /** False when the space is full (eight sounds): no "Add a sound". */
  canAdd: boolean;
  actions: SoundspaceViewActions;
  /** Stories only: draw this row's hover. */
  hoverRow?: number;
}

/** The empty tile: the drawing, a ready-made mix and "Add a sound". */
function EmptyView({
  canWrite,
  firstMix,
  actions,
}: {
  canWrite: boolean;
  firstMix: { id: string; name: string } | undefined;
  actions: SoundspaceViewActions;
}) {
  const { inner } = useTileLayout();
  const addButton = (
    <Button type="button" variant="secondary" size="sm">
      <Plus aria-hidden />
      {ADD_SOUND}
    </Button>
  );
  const buttons =
    canWrite && inner.width >= EMPTY_BUTTONS_MIN_W ? (
      <span className="flex gap-2">
        {firstMix && inner.width >= EMPTY_MIX_MIN_W ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => actions.loadMix(firstMix.id)}
          >
            {firstMix.name}
          </Button>
        ) : null}
        {actions.renderAdd ? actions.renderAdd(addButton) : addButton}
      </span>
    ) : undefined;
  return (
    <Tile name={SOUNDSPACE_NAME}>
      <WidgetState
        kind="empty"
        title={SOUNDSPACE_EMPTY}
        illustration={SOUND_NONE_DRAWING}
        action={buttons}
      />
    </Tile>
  );
}

/** Soundspace's tile body at its size. */
export function SoundspaceView({
  name,
  status,
  playing,
  canWrite,
  rows,
  mixes,
  canAdd,
  actions,
  hoverRow,
}: SoundspaceViewProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  if (rows.length === 0) {
    return <EmptyView canWrite={canWrite} firstMix={mixes[0]} actions={actions} />;
  }
  const { inner } = layout;
  const addH = canWrite && canAdd && inner.height >= ADD_MIN_H ? ADD_H : 0;
  let fit = fitRows(rows.length, inner.height - HEAD_H - addH, [{ lines: 1, height: heights.one }]);
  // Not even one row beside the more line: the rows that fit, and no line.
  if (fit.shown === 0) {
    fit = { ...fit, shown: Math.max(0, Math.floor((inner.height - HEAD_H) / heights.one)) };
  }
  const left = inner.height - HEAD_H - ROWS_GAP - fit.shown * heights.one - addH;
  const showMixes = fit.more === 0 && left >= MIXES_H && inner.width >= MIXES_MIN_W;
  const slider = sliderWidth(inner.width);
  const addLine = (
    <button
      type="button"
      className={cn(
        "-mx-2 flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2 text-left text-base text-subtle-foreground hover:bg-state-hover hover:text-foreground",
        ROW_FOCUS_RING,
      )}
    >
      <Plus className="size-icon-sm shrink-0" aria-hidden />
      <span className="truncate">{ADD_SOUND}</span>
    </button>
  );
  return (
    <Tile name={SOUNDSPACE_NAME}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Head name={name} status={status} playing={playing} onToggle={actions.togglePlay} />
        <TileList className="mt-1.5">
          {rows.slice(0, fit.shown).map((row, i) => (
            <SoundRowView
              key={row.key}
              row={row}
              height={fit.variant.height}
              slider={slider}
              canWrite={canWrite}
              hover={hoverRow === i}
              onLevel={actions.setLevel}
            />
          ))}
          {fit.more > 0 ? (
            <MoreLine
              count={fit.more}
              noun="sounds"
              name={layout.title ? undefined : SOUNDSPACE_NAME}
            />
          ) : null}
          {addH ? (actions.renderAdd ? actions.renderAdd(addLine) : addLine) : null}
          {showMixes ? <Mixes mixes={mixes} canWrite={canWrite} onMix={actions.loadMix} /> : null}
        </TileList>
      </div>
    </Tile>
  );
}
