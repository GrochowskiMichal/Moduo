// HW-53 — W32 Pinned note's drawing (studio-group5.js `pinnedW`, `pnBlock`,
// `pnFlow`), on the kit: the note's blocks set in columns, the checklist
// rings, "Continues in the note", and its states. Pure view: the note comes
// from Notes' read (`features/notes/pinned.ts`) and the tick from the caller,
// so the stories draw it with fixture notes.
//
//   2×2, 4×4   the note's own blocks at the note's sizes (14 on 21, headings
//              15 semibold), measured with the real font: whole blocks fill
//              columns no wider than 720 px (40 apart) top to bottom; a heading
//              never ends a column; the last paragraph is cut at a whole line
//              (two at least) and "Continues in the note" closes the tile. A
//              tile never scrolls (H4 b).
//
// A checklist item's ring ticks it in one step (H26 a, H83 a: typing happens
// in the expanded view); the first open one is the tile's ONE_STEP. View only
// (or an archived note) draws the rings dashed, not as controls. A task line is
// a live task: its round ring is drawn, never ticked here. Everything else in
// a block is text; a link opens only through `openExternalHttpUrl`.

import { Check } from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import {
  blockText,
  flowNote,
  noteColumns,
  type NoteFlow,
  PINNED_COPY,
  type PinnedBlock,
  type PinnedNote,
  type PinnedSpan,
} from "@/features/notes/pinned";
import { httpUrlOrNull, openExternalHttpUrl } from "@/lib/external-url";
import { cn } from "@/lib/utils";

import { ROW_FOCUS_RING } from "../../kit/focus-ring";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { ONE_STEP } from "../../kit/keys";
import { Keep, Tile } from "../../kit/tile";
import { useTileActions } from "../../kit/tile-actions";
import { useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";

/** Room under the note for the stale line, px. */
const STALE_H = 20;

export type CheckBlock = Extract<PinnedBlock, { kind: "check" }>;

/** Why the rings can't be ticked: a view member, or an archived note. */
export type ReadOnlyReason = "view" | "archived" | null;

// ── Drawings (the studio's `g5noteSet`, `g5noteEmpty`, `g5noteGone`) ────────

const PAGE = "M22 8h32l12 12v42a2 2 0 0 1-2 2H22a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z";
const LINE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.25,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

/** A page with a bookmark: pin a note here. */
export const NOTE_SET_DRAWING = (
  <>
    <g className={ILL_LINE} {...LINE}>
      <path d={PAGE} />
      <path d="M54 8v12h12M30 32h26M30 42h26M30 52h14" />
    </g>
    <path
      className={cn(ILL_DETAIL, "fill-card")}
      d="M70 6v20l6-5 6 5V6"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinejoin="round"
    />
  </>
);

/** An empty page with a caret. */
export const NOTE_EMPTY_DRAWING = (
  <>
    <g className={ILL_LINE} {...LINE}>
      <path d="M26 8h32l12 12v42a2 2 0 0 1-2 2H26a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z" />
      <path d="M58 8v12h12" />
    </g>
    <path
      className={ILL_DETAIL}
      d="M34 34v14"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </>
);

/** A dashed page, crossed out. */
export const NOTE_GONE_DRAWING = (
  <>
    <g className={ILL_LINE} {...LINE} strokeDasharray="3 3">
      <path d={PAGE} />
    </g>
    <circle
      className={cn(ILL_DETAIL, "fill-card")}
      cx={70}
      cy={54}
      r={11}
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="m66 50 8 8m0-8-8 8"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </>
);

// ── Blocks ──────────────────────────────────────────────────────────────────

/** Indent per list level (20 px), up to three. */
const DEPTH = ["", "pl-5", "pl-10", "pl-15"] as const;
const depthClass = (depth: number) => DEPTH[Math.min(depth, DEPTH.length - 1)];

/** Runs of text; a link is a real link, opened only when it's http(s). */
function Spans({ spans }: { spans: readonly PinnedSpan[] }) {
  return (
    <>
      {spans.map((span, i) => {
        const safe = span.href ? httpUrlOrNull(span.href) : null;
        if (!safe) return <Fragment key={i}>{span.text}</Fragment>;
        return (
          <a
            key={i}
            href={safe}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              openExternalHttpUrl(safe);
            }}
            className={cn(
              "rounded-xs underline decoration-subtle-foreground underline-offset-2 hover:decoration-foreground",
              ROW_FOCUS_RING,
            )}
          >
            {span.text}
          </a>
        );
      })}
    </>
  );
}

/** A checklist item's square ring: a control when it can be ticked. */
function CheckRing({
  block,
  tickable,
  oneStep,
  measure,
  onTick,
}: {
  block: CheckBlock;
  tickable: boolean;
  oneStep: boolean;
  measure: boolean;
  onTick?: (block: CheckBlock, checked: boolean) => void;
}) {
  const ring = cn(
    "mt-0.75 grid size-3.5 shrink-0 place-items-center rounded-sm border",
    block.checked
      ? "border-primary bg-primary text-primary-foreground"
      : "border-muted-foreground/50",
  );
  const mark = block.checked ? <Check className="size-2.5" strokeWidth={3} aria-hidden /> : null;
  if (measure || !tickable || !onTick) {
    return (
      <span aria-hidden="true" className={cn(ring, !tickable && !block.checked && "border-dashed")}>
        {mark}
      </span>
    );
  }
  const text = blockText(block);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={block.checked}
      aria-label={text}
      onClick={() => onTick(block, !block.checked)}
      className={cn(ring, "hit-min", !block.checked && "hover:border-foreground", ROW_FOCUS_RING)}
      {...(oneStep ? ONE_STEP : {})}
    >
      {mark}
    </button>
  );
}

interface BlockProps {
  block: PinnedBlock;
  /** First in its column: no space above. */
  first: boolean;
  /** The cut paragraph's lines. */
  lines?: number;
  tickable: boolean;
  oneStep?: boolean;
  /** Drawn only to be measured: nothing in it is a control. */
  measure?: boolean;
  onTick?: (block: CheckBlock, checked: boolean) => void;
}

const TEXT = "text-base leading-5.25 text-foreground break-words whitespace-pre-line text-pretty";

/** A cut block's text keeps whole lines (the count is the flow's, so it rides `style`). */
function clamp(lines: number | undefined): { className?: string; style?: CSSProperties } {
  return lines ? { className: "line-clamp-1", style: { WebkitLineClamp: lines } } : {};
}

/** One block at the note's sizes. */
export function NoteBlock({ block, first, lines, tickable, oneStep, measure, onTick }: BlockProps) {
  const gap = first ? "" : block.kind === "h" ? "pt-2.5" : "pt-1";
  const cut = clamp(lines);
  switch (block.kind) {
    case "h":
      return (
        <div className={cn(gap)}>
          <div
            className={cn(TEXT, "text-md leading-5.25 font-semibold", cut.className)}
            style={cut.style}
          >
            <Spans spans={block.spans} />
          </div>
        </div>
      );
    case "li":
      return (
        <div className={cn(TEXT, "flex gap-2.5", gap, depthClass(block.depth))}>
          {block.marker ? (
            <span className="shrink-0 text-muted-foreground tabular-nums">{block.marker}</span>
          ) : (
            <span
              aria-hidden="true"
              className="mt-2.25 size-1 shrink-0 rounded-full bg-muted-foreground"
            />
          )}
          <span className={cn("min-w-0", cut.className)} style={cut.style}>
            <Spans spans={block.spans} />
          </span>
        </div>
      );
    case "check":
      return (
        <div className={cn(TEXT, "flex gap-2.5", gap, depthClass(block.depth))}>
          <CheckRing
            block={block}
            tickable={tickable}
            oneStep={oneStep === true}
            measure={measure === true}
            onTick={onTick}
          />
          <span
            className={cn(
              "min-w-0",
              block.checked && "text-muted-foreground line-through decoration-subtle-foreground",
              cut.className,
            )}
            style={cut.style}
          >
            <Spans spans={block.spans} />
          </span>
        </div>
      );
    case "task":
      return (
        <div className={cn(TEXT, "flex gap-2.5", gap, depthClass(block.depth))}>
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.75 grid size-3.5 shrink-0 place-items-center rounded-full border",
              block.done
                ? "border-primary bg-primary text-primary-foreground"
                : "border-muted-foreground/50",
            )}
          >
            {block.done ? <Check className="size-2.5" strokeWidth={3} aria-hidden /> : null}
          </span>
          <span
            className={cn(
              "min-w-0",
              block.done && "text-muted-foreground line-through decoration-subtle-foreground",
              cut.className,
            )}
            style={cut.style}
          >
            <Spans spans={block.spans} />
          </span>
        </div>
      );
    case "quote":
      return (
        <div className={cn(gap)}>
          <div className="border-l-2 border-border pl-3">
            <div className={cn(TEXT, "text-muted-foreground", cut.className)} style={cut.style}>
              <Spans spans={block.spans} />
            </div>
          </div>
        </div>
      );
    case "code":
    case "other":
      return (
        <div className={cn(gap)}>
          <div
            className={cn(
              TEXT,
              "text-muted-foreground",
              block.kind === "code" && "font-mono",
              cut.className,
            )}
            style={cut.style}
          >
            {block.text}
          </div>
        </div>
      );
    default:
      return (
        <div className={cn(gap)}>
          <div className={cn(TEXT, cut.className)} style={cut.style}>
            <Spans spans={block.spans} />
          </div>
        </div>
      );
  }
}

// ── The flow ────────────────────────────────────────────────────────────────

const sameHeights = (a: readonly number[] | null, b: readonly number[]) =>
  a !== null && a.length === b.length && a.every((h, i) => h === b[i]);

/** Re-measure once the app's fonts have loaded (a fallback font sets other lines). */
function useFontsReady(): number {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    if (!fonts || fonts.status === "loaded") return;
    let alive = true;
    void fonts.ready.then(() => {
      if (alive) setLoaded((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, []);
  return loaded;
}

/**
 * The note set in columns: every block drawn once, unseen, at the column's
 * width to measure it, then flowed (`flowNote`) and drawn for real.
 */
function NoteColumns({
  blocks,
  width,
  height,
  tickable,
  onTick,
}: {
  blocks: readonly PinnedBlock[];
  width: number;
  height: number;
  tickable: boolean;
  onTick?: (block: CheckBlock, checked: boolean) => void;
}) {
  const { count, width: colWidth } = noteColumns(width);
  const measurer = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<readonly number[] | null>(null);
  const fonts = useFontsReady();
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure again when what's drawn or its width changes
  useLayoutEffect(() => {
    const el = measurer.current;
    if (!el) return;
    const next = Array.from(el.children, (c) => c.getBoundingClientRect().height);
    setHeights((prev) => (sameHeights(prev, next) ? prev : next));
  }, [blocks, colWidth, fonts]);

  const flow: NoteFlow | null =
    heights && heights.length === blocks.length
      ? flowNote(
          blocks.map((b, i) => ({ kind: b.kind, height: heights[i] ?? 0 })),
          count,
          height,
        )
      : null;
  // The tile's one step: the first open checklist item it shows.
  const shown = flow ? flow.columns.flat() : [];
  const oneStep = tickable
    ? shown.find((i) => blocks[i]?.kind === "check" && !(blocks[i] as CheckBlock).checked)
    : undefined;

  return (
    <div className="relative flex min-h-0 w-full min-w-0 flex-1 flex-col">
      <div
        ref={measurer}
        inert
        aria-hidden="true"
        className="invisible absolute top-0 left-0 flex flex-col"
        style={{ width: colWidth }}
      >
        {blocks.map((block, i) => (
          <NoteBlock key={i} block={block} first tickable={tickable} measure />
        ))}
      </div>
      {flow ? (
        <>
          <div className="flex min-h-0 gap-10">
            {flow.columns.map((column, c) => (
              <div key={c} className="flex min-w-0 shrink-0 flex-col" style={{ width: colWidth }}>
                {column.map((i, j) => (
                  <NoteBlock
                    key={i}
                    block={blocks[i] as PinnedBlock}
                    first={j === 0}
                    lines={flow.cut?.index === i ? flow.cut.lines : undefined}
                    tickable={tickable}
                    oneStep={oneStep === i}
                    onTick={onTick}
                  />
                ))}
              </div>
            ))}
          </div>
          {flow.more ? (
            <div className="mt-auto flex h-7 shrink-0 items-end text-xs text-subtle-foreground">
              <Keep>{PINNED_COPY.continues}</Keep>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

// ── The tile ────────────────────────────────────────────────────────────────

/** The title row's right: the note's page with a dot, or why it can't be ticked. */
function NoteMark({ folder, reason }: { folder: string | null; reason: ReadOnlyReason }) {
  const text =
    reason === "archived"
      ? PINNED_COPY.archived
      : reason === "view"
        ? PINNED_COPY.viewOnly
        : folder;
  if (!text) return null;
  return (
    <span className="inline-flex max-w-32 min-w-0 items-center gap-1.5 text-xs font-medium text-subtle-foreground">
      {reason ? null : (
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-subtle-foreground" />
      )}
      <span className="truncate">{text}</span>
    </span>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

export interface PinnedNoteViewProps {
  note: PinnedNote;
  /** Why the rings can't be ticked; null when they can. */
  readOnly: ReadOnlyReason;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  onTick?: (block: CheckBlock, checked: boolean) => void;
}

/** Pinned note's tile body at its size: the note's title row and its content. */
export function PinnedNoteView({ note, readOnly, stale, onTick }: PinnedNoteViewProps) {
  const layout = useTileLayout();
  const right = <NoteMark folder={note.folder} reason={readOnly} />;
  if (note.blocks.length === 0) {
    return (
      <Tile name={note.title} right={right}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <WidgetState kind="empty" title={PINNED_COPY.empty} illustration={NOTE_EMPTY_DRAWING} />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  return (
    <Tile name={note.title} right={right}>
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
        <NoteColumns
          blocks={note.blocks}
          width={layout.inner.width}
          height={layout.inner.height - (stale ? STALE_H : 0)}
          tickable={readOnly === null}
          onTick={onTick}
        />
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** Not set up: pin a note here, with "Choose a note" (it opens the settings). */
export function PinnedNoteUnset() {
  const { openSettings } = useTileActions();
  return (
    <Tile name={PINNED_COPY.name}>
      <WidgetState
        kind="empty"
        title={PINNED_COPY.unset}
        illustration={NOTE_SET_DRAWING}
        action={
          <Button type="button" variant="secondary" size="sm" onClick={openSettings}>
            {PINNED_COPY.choose}
          </Button>
        }
      />
    </Tile>
  );
}

/** The note was deleted (or isn't yours to see any more): "Choose another". */
export function PinnedNoteGone() {
  const { openSettings } = useTileActions();
  return (
    <Tile name={PINNED_COPY.name}>
      <WidgetState
        kind="empty"
        title={PINNED_COPY.gone}
        illustration={NOTE_GONE_DRAWING}
        action={
          <Button type="button" variant="ghost" size="sm" onClick={openSettings}>
            {PINNED_COPY.chooseAnother}
          </Button>
        }
      />
    </Tile>
  );
}
