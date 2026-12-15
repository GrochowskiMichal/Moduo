// HW-15 — W37 View (specs/home-widgets.md, studio-group1.js `viewW`,
// studio-group4.js `urgencyW`): any saved list, drawn with its module's own
// row. A Tasks view or place uses Tasks' row (check off in place, H27 a); a
// Chat channel its newest messages. Two lines per item when every item fits,
// else one line and "N more"; from 1700 px inside, two columns. A Tasks list
// can be drawn "by urgency" at 2×2 and 4×2: four boxes from the same list.

import { Hash, List as ListIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import type { ChatViewRow } from "@/features/chat/home/view";
import type { FocusRow } from "@/features/tasks/home";
import { urgencyBoxes, type UrgencyKey } from "@/features/tasks/home-view";
import { formatPastDay, formatTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { fitRows, type RowFit, type RowVariant } from "../../kit/fit";
import { ROW_FOCUS_RING } from "../../kit/focus-ring";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import { SetUpState } from "../../kit/set-up";
import { SourceGate } from "../../kit/source-gate";
import { Keep, MoreLine, Tile, TileList, TileRow } from "../../kit/tile";
import { useRowClick, useTileActions } from "../../kit/tile-actions";
import { useRowHeights, useTileLayout } from "../../kit/tile-box";
import { WidgetState } from "../../kit/widget-state";
import type { WidgetComponentProps } from "../../registry/types";
import { FocusTaskRow } from "./focus-parts";
import { FOCUS_ERROR_TITLE, TASKS_DONE_DRAWING } from "./focus-widget";
import { openChatMessage, useViewModel, VIEW_NAME, type ViewModel } from "./view-model";

export const VIEW_EMPTY_TITLE = "Nothing in this view";
export const VIEW_CHAT_ERROR_TITLE = "Couldn't load this channel";
export const VIEW_UNSET_TITLE = "Pick a saved list";
// The studio's line ends "Any view, folder or channel, from any module." Folders
// come with HW-15b's Notes source; the kit's states never end on a full stop.
export const VIEW_UNSET_DETAIL = "Any view or channel, from any module";
export const VIEW_GONE_TITLE = "This list is gone";

/** The studio's `viewUnset` drawing: stacked lists, and a plus. */
export const VIEW_UNSET_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="22" y="8" width="44" height="12" rx="4" />
      <rect x="18" y="24" width="52" height="12" rx="4" />
      <rect x="14" y="40" width="60" height="12" rx="4" />
      <path d="M22 60h40" />
    </g>
    <circle
      className={`${ILL_DETAIL} fill-card`}
      cx="74"
      cy="56"
      r="11"
      stroke="currentColor"
      strokeWidth={1.25}
    />
    <path
      className={ILL_DETAIL}
      d="M74 51v10M69 56h10"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
    />
  </>
);

const ICON = "size-icon-sm shrink-0 text-muted-foreground";

export function viewIcon(model: ViewModel): ReactNode {
  return model.kind === "chat" ? (
    <Hash className={ICON} aria-hidden />
  ) : (
    <ListIcon className={ICON} aria-hidden />
  );
}

/** When a message was posted: the time today, else the day. */
export function chatWhen(at: string, now: Date = new Date()): string {
  return formatPastDay(at, now) === formatPastDay(now, now)
    ? formatTime(at)
    : formatPastDay(at, now);
}

/** The state a View with no list to draw shows (unset, gone, no access, a newer source); else null. */
export function viewStateOf(model: ViewModel): ReactNode {
  switch (model.kind) {
    case "unset":
      return (
        <SetUpState
          title={VIEW_UNSET_TITLE}
          detail={VIEW_UNSET_DETAIL}
          illustration={VIEW_UNSET_DRAWING}
        />
      );
    case "gone":
      return <SetUpState title={VIEW_GONE_TITLE} illustration={VIEW_UNSET_DRAWING} />;
    case "unknown":
      return <WidgetState kind="notConnected" title="Update Moduo to see this list" />;
    case "noAccess":
      return <WidgetState kind="noAccess" title={`No access to ${model.module}`} />;
    default:
      return null;
  }
}

export function ViewWidget({ widget, canWrite }: WidgetComponentProps) {
  const model = useViewModel(widget, canWrite);
  return <ViewTile model={model} />;
}

/** The tile for a model: its state, or its rows. Pure view (the stories draw it). */
export function ViewTile({ model, now }: { model: ViewModel; now?: Date }) {
  const icon = viewIcon(model);
  const state = viewStateOf(model);
  if (state) {
    return (
      <Tile name={VIEW_NAME} icon={icon}>
        {/* One column, even when a wide tile's body is a row. */}
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">{state}</div>
      </Tile>
    );
  }
  if (model.kind !== "tasks" && model.kind !== "chat") return null;
  const urgency = model.kind === "tasks" && model.face === "urgency";
  return (
    <SourceGate
      tile={{ name: model.name, icon, right: urgency ? <UrgencyLabel /> : undefined }}
      source={model.signals}
      isEmpty={model.rows.length === 0}
      empty={{ title: VIEW_EMPTY_TITLE, illustration: TASKS_DONE_DRAWING }}
      errorTitle={model.kind === "tasks" ? FOCUS_ERROR_TITLE : VIEW_CHAT_ERROR_TITLE}
      now={now}
    >
      {(stale) =>
        model.kind === "tasks" ? (
          urgency ? (
            <UrgencyFace model={model} icon={icon} stale={stale} now={now} />
          ) : (
            <ListFace name={model.name} icon={icon} count={model.rows.length} stale={stale}>
              {(i, variant) => {
                const row = model.rows[i] as FocusRow;
                return (
                  <FocusTaskRow
                    key={row.task.id}
                    row={row}
                    index={i}
                    variant={variant}
                    showProject={variant.lines === 1}
                    canWrite={model.canCheck}
                    actions={model.actions}
                    hover={false}
                    hoverActions={false}
                  />
                );
              }}
            </ListFace>
          )
        ) : (
          <ListFace
            name={model.name}
            icon={icon}
            count={model.rows.length}
            stale={stale}
            oneLineFrom={420}
          >
            {(i, variant) => {
              const row = model.rows[i] as ChatViewRow;
              return <ChatRow key={row.id} row={row} variant={variant} now={now} />;
            }}
          </ListFace>
        )
      }
    </SourceGate>
  );
}

function UrgencyLabel() {
  return <span className="text-xs font-medium text-subtle-foreground">By urgency</span>;
}

function StaleLine({ stale }: { stale: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/**
 * The list (the studio's `fitRows`): two lines per item when every item fits
 * that way, else one; two lines only under `oneLineFrom` px inside (300 for tasks, 420 for messages); from 1700 px, two
 * columns of two-line rows.
 */
function useListFit(count: number, stale: boolean, oneLineFrom: number): RowFit {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const room = layout.inner.height - (stale ? 20 : 0);
  const variants = layout.columns === 2 || layout.inner.width < oneLineFrom ? [two] : [two, one];
  let fit = fitRows(count, room, variants, { columns: layout.columns });
  if (fit.shown === 0) fit = fitRows(count, room, [one], { columns: layout.columns });
  // Not even one row beside the more line: the rows that fit, and no count.
  if (fit.shown === 0 && count > 0) {
    fit = { variant: one, shown: Math.max(1, Math.floor(room / one.height)), more: 0 };
    fit.shown = Math.min(count, fit.shown);
  }
  return fit;
}

function ListFace({
  name,
  icon,
  count,
  stale,
  oneLineFrom = 300,
  children,
}: {
  name: string;
  icon: ReactNode;
  count: number;
  stale: ReactNode;
  oneLineFrom?: number;
  children: (index: number, variant: RowVariant) => ReactNode;
}) {
  const layout = useTileLayout();
  const fit = useListFit(count, stale !== null, oneLineFrom);
  const rows = Array.from({ length: fit.shown }, (_, i) => children(i, fit.variant));
  return (
    <Tile name={name} icon={icon}>
      <TileList>
        {layout.columns === 2 ? (
          <div className="grid grid-cols-2 content-start gap-x-10">
            {/* Down the left column first, as Inbox (the studio's two columns). */}
            <div className="flex min-w-0 flex-col">{rows.slice(0, Math.ceil(rows.length / 2))}</div>
            <div className="flex min-w-0 flex-col">{rows.slice(Math.ceil(rows.length / 2))}</div>
          </div>
        ) : (
          rows
        )}
        <StaleLine stale={stale} />
        <MoreLine count={fit.more} name={layout.title ? undefined : name} />
      </TileList>
    </Tile>
  );
}

/** A Chat row (the studio's `chatRow`): who, their words and when. */
export function ChatRow({
  row,
  variant,
  now,
  highlight,
}: {
  row: ChatViewRow;
  variant: RowVariant;
  now?: Date;
  /** The expanded view's highlighted row (H26 a). */
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  const open = rowClick(row.id, () => openChatMessage(row));
  const avatar = (
    <PersonAvatar
      name={row.who}
      id={row.whoId ?? undefined}
      src={row.avatarUrl}
      di={row.di}
      size="sm"
    />
  );
  const when = (
    <Keep className="text-xs text-muted-foreground tabular-nums">{chatWhen(row.at, now)}</Keep>
  );
  const label = `${row.who}: ${row.text}`;
  if (variant.lines === 1) {
    return (
      <TileRow
        height={variant.height}
        onClick={open}
        label={label}
        className={cn(highlight && "ring-2 ring-ring")}
      >
        {avatar}
        <span className="w-37.5 shrink-0 truncate text-base text-foreground">{row.who}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{row.text}</span>
        {when}
      </TileRow>
    );
  }
  return (
    <TileRow
      height={variant.height}
      onClick={open}
      label={label}
      className={cn(highlight && "ring-2 ring-ring")}
    >
      {avatar}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2 leading-5">
          <span className="min-w-0 flex-1 truncate text-base text-foreground">{row.who}</span>
          {when}
        </span>
        <span className="truncate text-sm leading-5 text-muted-foreground">{row.text}</span>
      </span>
    </TileRow>
  );
}

/** The "by urgency" face: four boxes from the same list, each opening its part. */
function UrgencyFace({
  model,
  icon,
  stale,
  now,
}: {
  model: Extract<ViewModel, { kind: "tasks" }>;
  icon: ReactNode;
  stale: ReactNode;
  now?: Date;
}) {
  const layout = useTileLayout();
  const boxes = urgencyBoxes(model.rows, now ?? new Date());
  // Two box rows, 8 px apart; each box keeps its header (20) and padding.
  const boxH = (layout.inner.height - (stale ? 20 : 0) - 8) / 2;
  const lines = Math.max(1, Math.min(2, Math.floor((boxH - 20 - 30) / 22)));
  return (
    <Tile name={model.name} icon={icon} right={<UrgencyLabel />}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-2">
          {boxes.map((box, i) => (
            <UrgencyBox
              key={box.key}
              boxKey={box.key}
              name={box.name}
              rows={box.rows}
              on={i === 0}
              lines={lines}
            />
          ))}
        </div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

function UrgencyBox({
  boxKey,
  name,
  rows,
  on,
  lines,
}: {
  boxKey: UrgencyKey;
  name: string;
  rows: readonly FocusRow[];
  on: boolean;
  lines: number;
}) {
  const rowClick = useRowClick();
  const { openModule } = useTileActions();
  const open = rowClick(`urgency:${boxKey}`, () => openModule?.());
  const left = rows.filter((r) => !r.done);
  return (
    <button
      type="button"
      onClick={open}
      aria-label={`${name}, ${left.length}`}
      className={cn(
        "flex min-h-0 min-w-0 flex-col gap-1 overflow-hidden rounded-md px-3 py-2.5 text-left",
        on
          ? "bg-state-active hover:bg-state-active-hover"
          : "ring-1 ring-border ring-inset hover:bg-state-hover",
        ROW_FOCUS_RING,
      )}
    >
      <span className="flex h-5 shrink-0 items-center justify-between gap-2 text-xs font-medium text-foreground">
        <span className="truncate">{name}</span>
        <Keep className="tabular-nums">{String(left.length)}</Keep>
      </span>
      {left.slice(0, lines).map((row, i) => (
        <span
          key={row.task.id}
          className={cn(
            "truncate text-sm leading-4.5",
            on && i === 0 ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {row.task.title}
        </span>
      ))}
    </button>
  );
}
