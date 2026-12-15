// HW-30 — Hub (W19, specs/home-widgets.md AC1–AC5): the heart of a scoped
// page. Frames: the studio's `hubW` (studio-group3.js). Shaped by
// `features/dashboard/hub.ts` (`shapeHub`) from the tasks store, your calendar
// and the Hub's own read (contacts, links, registry rows).
//
//   1×1, 2×1  Pinned item (H16, H73 a): no title row; the thing and its one
//             next fact. A client: its name, then its next meeting (2×1: the
//             meeting and its open tasks as rows). A task: its ring, title and
//             when. Anything else: its kind, title and one fact.
//   2×2, narrow 4×2 and 4×4: the client as the title with its people, the
//             next meeting as a line, then Open tasks and Latest side by side
//             from 420 px inside, else stacked and sharing the height fairly.
//   From 860 px inside: the next meeting large on the left with Join (H56 a),
//             open tasks and latest as two columns.
//   States: nothing picked yet ("Pick"), a quiet client (no meeting booked),
//             Moduo on the web (mail is left out and the tile says so, K10),
//             deleted (never its old name).
//
// Join is the tile's one-step control (Space presses it, HW-4). Book and Pick
// act and never expand. Rows expand on a click, ⌘-click opens the item.

import { CalendarDays, CalendarPlus, Mail, Video } from "lucide-react";
import { type ReactNode, useContext, useMemo } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { resolveEntityIcon } from "@/features/spine/icon-map";
import type { FocusRow } from "@/features/tasks/home";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { openExternalHttpUrl } from "@/lib/external-url";
import { getRuntime } from "@/lib/runtime";
import { formatDay, formatPastDay, formatTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import type { WidgetSize } from "../../engine/types";
import {
  BLOCK_LABEL_H,
  type BlockFit,
  blockShows,
  fitBlock,
  fitStack,
  hubCovers,
  type HubFull,
  type HubItem,
  type HubLatest,
  type HubMeeting,
  type HubPerson,
  hubSubject,
  type HubView,
  kindWord,
  meetingWhen,
  openLine,
  readHubPick,
  shapeHub,
  tasksLabel,
} from "../../hub";
import {
  Keep,
  MoreLine,
  ONE_STEP,
  SourceGate,
  Tile,
  TileBoxProvider,
  TileRow,
  useRowClick,
  useRowHeights,
  useTileActions,
  useTileBox,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";
import { ProjectDot, When } from "./focus-parts";

export const HUB_NAME = "Hub";

/** The studio's `hubPick`: a page with a plus beside it. */
export const HUB_PICK_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="12" y="10" width="60" height="50" rx="4" />
      <path d="M12 22h60M24 32h16M24 40h24M24 48h12M54 32h10M54 40h10" />
    </g>
    <g className={ILL_DETAIL} fill="none" stroke="currentColor" strokeLinecap="round">
      <circle cx="74" cy="56" r="11" strokeWidth={1.25} />
      <path d="M74 51v10M69 56h10" strokeWidth={1.5} />
    </g>
  </>
);

// ── Fit (px, from the classes below) ────────────────────────────────────────
/** The 2×1 head (`h-6`). */
const HEAD_H = 24;
/** The gap under the 2×1 head and under the meeting line. */
const HEAD_GAP = 4;
const MEET_GAP = 8;
/** The web line at the bottom (`h-8`). */
const WEB_LINE_H = 32;
/** Side by side from this wide inside (the studio's 420). */
const TWO_BLOCKS_MIN = 420;
/** The people beside the title from this wide inside (the studio's 300). */
const PEOPLE_MIN = 300;
/** The gap between stacked blocks and between side-by-side ones. */
const STACK_GAP = 6;
/** Most people drawn as faces in a row. */
const MAX_FACES = 3;

export function openMeeting(m: HubMeeting) {
  openEntity("event", m.eventId);
}

function joinMeeting(url: string) {
  openExternalHttpUrl(url);
}

/** Book a meeting: Calendar, to make one (agent's choice: there's no client-aware create yet). */
function bookMeeting() {
  openModuleRoute("/calendar");
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/** Faces, overlapping, the first three. */
export function Faces({ people, size = "sm" }: { people: readonly HubPerson[]; size?: "sm" }) {
  if (people.length === 0) return null;
  return (
    <span className="flex shrink-0 items-center">
      {people.slice(0, MAX_FACES).map((p, i) => (
        <PersonAvatar
          key={p.id}
          name={p.name}
          id={p.id}
          src={p.avatarUrl}
          size={size}
          className={cn(i > 0 && "-ml-1.5 ring-2 ring-card")}
        />
      ))}
    </span>
  );
}

/** The ring of an open task: a plain mark (checking off is Focus's and Tasks'). */
function Ring({ big }: { big?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "shrink-0 rounded-full border-2 border-muted-foreground",
        big ? "size-5" : "size-4",
      )}
    />
  );
}

function RowIcon({ children }: { children: ReactNode }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center text-subtle-foreground">
      {children}
    </span>
  );
}

/** "10:31" today, else "Yesterday", "Thu", "Dec 7". */
export function latestWhen(atMs: number, nowMs: number): string {
  const now = new Date(nowMs);
  return formatPastDay(atMs, now) === "Today" ? formatTime(atMs) : formatPastDay(atMs, now);
}

function MeetingLine({
  meeting,
  height,
  nowMs,
  highlight,
}: {
  meeting: HubMeeting;
  height: number;
  nowMs: number;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  return (
    <TileRow
      height={height}
      label={meeting.title}
      onClick={rowClick(meeting.key, () => openMeeting(meeting))}
      className={cn(highlight && "bg-state-active")}
    >
      <RowIcon>
        <CalendarDays aria-hidden className="size-icon-sm" />
      </RowIcon>
      <Keep className="text-sm text-muted-foreground tabular-nums">
        {meetingWhen(meeting.startMs, new Date(nowMs))}
      </Keep>
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{meeting.title}</span>
    </TileRow>
  );
}

function NoMeetingLine({ height }: { height: number }) {
  return (
    <TileRow height={height}>
      <RowIcon>
        <CalendarDays aria-hidden className="size-icon-sm" />
      </RowIcon>
      <span className="min-w-0 flex-1 truncate text-base text-muted-foreground">
        No meeting booked
      </span>
      <Button type="button" variant="secondary" size="sm" onClick={bookMeeting}>
        <Keep>Book</Keep>
      </Button>
    </TileRow>
  );
}

export function HubTaskRow({
  row,
  height,
  highlight,
}: {
  row: FocusRow;
  height: number;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  return (
    <TileRow
      height={height}
      label={row.task.title}
      onClick={rowClick(`task:${row.task.id}`, () => openEntity("task", row.task.id))}
      className={cn(highlight && "bg-state-active")}
    >
      <Ring />
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{row.task.title}</span>
      <When row={row} className="text-xs text-muted-foreground" />
    </TileRow>
  );
}

export function LatestRow({
  item,
  height,
  nowMs,
  highlight,
}: {
  item: HubLatest;
  height: number;
  nowMs: number;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  const Icon = resolveEntityIcon(item.type, item.icon);
  return (
    <TileRow
      height={height}
      label={item.title}
      onClick={rowClick(item.key, () => openEntity(item.type, item.id))}
      className={cn(highlight && "bg-state-active")}
    >
      <RowIcon>
        <Icon aria-hidden className="size-icon-sm" />
      </RowIcon>
      <span className="min-w-0 flex-1 truncate text-base text-foreground">{item.title}</span>
      <Keep className="text-xs text-muted-foreground tabular-nums">
        {latestWhen(item.atMs, nowMs)}
      </Keep>
    </TileRow>
  );
}

function BlockLabel({ label }: { label: string }) {
  return (
    <div className="flex h-7 shrink-0 items-center">
      <Eyebrow className="text-subtle-foreground">
        <Keep>{label}</Keep>
      </Eyebrow>
    </div>
  );
}

/** A block's "N more": a quiet line; a click expands the tile. */
function BlockMore({ count }: { count: number }) {
  const { expand } = useTileActions();
  if (count < 2) return null;
  return (
    <button
      type="button"
      onClick={() => expand()}
      className="flex h-6 shrink-0 items-center text-left text-xs text-subtle-foreground hover:text-foreground"
    >
      <Keep>{`${count} more`}</Keep>
    </button>
  );
}

function Block({
  label,
  fit,
  children,
  className,
}: {
  label: string;
  fit: BlockFit;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden", className)}>
      <BlockLabel label={label} />
      {children}
      <BlockMore count={fit.more} />
    </div>
  );
}

/** On the web: the client's mail lives on your Mac (K10), said once, at the bottom. */
function WebLine({ name }: { name: string }) {
  return (
    <div className="mt-auto flex h-8 shrink-0 items-end text-xs text-subtle-foreground">
      <span className="flex min-w-0 items-center gap-1.5">
        <Mail aria-hidden="true" className="size-icon-sm shrink-0" />
        <span className="truncate">{`${name}'s mail shows in Moduo for Mac`}</span>
      </span>
    </div>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

// ── The blocks: Open tasks and Latest ───────────────────────────────────────

function TasksRows({ view, shown, h }: { view: HubFull; shown: number; h: number }) {
  return (
    <>
      {view.tasks.slice(0, shown).map((row) => (
        <HubTaskRow key={row.task.id} row={row} height={h} />
      ))}
    </>
  );
}

function LatestRows({
  view,
  shown,
  h,
  nowMs,
}: {
  view: HubFull;
  shown: number;
  h: number;
  nowMs: number;
}) {
  return (
    <>
      {view.latest.slice(0, shown).map((item) => (
        <LatestRow key={item.key} item={item} height={h} nowMs={nowMs} />
      ))}
    </>
  );
}

interface BlockProps {
  view: HubFull;
  fit: BlockFit;
  h: number;
  nowMs: number;
  /** Room for the empty block's quiet line. */
  quiet: boolean;
  className?: string;
}

function TasksBlock({ view, fit, h, quiet, className }: BlockProps) {
  const has = view.tasks.length > 0;
  return (
    <Block label={tasksLabel(view.late)} fit={has ? fit : NO_MORE} className={className}>
      {has ? <TasksRows view={view} shown={fit.shown} h={h} /> : null}
      {!has && quiet ? <Quiet height={h}>No open tasks</Quiet> : null}
    </Block>
  );
}

function LatestBlock({ view, fit, h, nowMs, quiet, className }: BlockProps) {
  const has = view.latest.length > 0;
  return (
    <Block label="Latest" fit={has ? fit : NO_MORE} className={className}>
      {has ? <LatestRows view={view} shown={fit.shown} h={h} nowMs={nowMs} /> : null}
      {!has && quiet ? <Quiet height={h}>Nothing yet</Quiet> : null}
    </Block>
  );
}

/** Open tasks and Latest: side by side when there's room (`columns`), else stacked fairly. */
function Blocks({
  view,
  height,
  columns,
  nowMs,
  gap,
}: {
  view: HubFull;
  height: number;
  columns: boolean;
  nowMs: number;
  gap: string;
}) {
  const { one } = useRowHeights();
  if (columns) {
    const quiet = height >= BLOCK_LABEL_H + one;
    const common = { view, h: one, nowMs, quiet, className: "flex-1" };
    return (
      <div className={cn("flex min-h-0 flex-1", gap)}>
        <TasksBlock {...common} fit={fitBlock(view.tasks.length, height, one)} />
        <LatestBlock {...common} fit={fitBlock(view.latest.length, height, one)} />
      </div>
    );
  }
  // An empty block keeps one row for its quiet line.
  const [t, l] = fitStack(
    [Math.max(1, view.tasks.length), Math.max(1, view.latest.length)],
    height,
    one,
    STACK_GAP,
  ) as [BlockFit, BlockFit];
  const common = { view, h: one, nowMs, quiet: true };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      {blockShows(t) ? <TasksBlock {...common} fit={t} /> : null}
      {blockShows(l) ? <LatestBlock {...common} fit={l} /> : null}
    </div>
  );
}

const NO_MORE: BlockFit = { shown: 0, more: 0 };

function Quiet({ children, height }: { children: string; height: number }) {
  return (
    <TileRow height={height}>
      <span className="truncate text-sm text-subtle-foreground">{children}</span>
    </TileRow>
  );
}

// ── Layouts ─────────────────────────────────────────────────────────────────

function titleOpen(view: HubFull): (() => void) | undefined {
  const open = view.open;
  return open ? () => openEntity(open.type, open.id) : undefined;
}

/** The wide left column with a meeting: when, its title, time and place, who, Join. */
function WideMeeting({ m, nowMs }: { m: HubMeeting; nowMs: number }) {
  const cap = `Next meeting, ${startsIn(m, nowMs)}`;
  return (
    <>
      <Eyebrow>
        <Keep>{cap}</Keep>
      </Eyebrow>
      <button
        type="button"
        onClick={() => openMeeting(m)}
        className="mt-2 line-clamp-3 text-left text-2xl font-normal text-foreground hover:underline"
      >
        {m.title}
      </button>
      <div className="mt-2 flex items-center gap-1.5 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
        <Keep className="tabular-nums">{`${formatTime(m.startMs)} to ${formatTime(m.endMs)}`}</Keep>
        {m.where ? <span className="truncate text-subtle-foreground">{m.where}</span> : null}
      </div>
      {m.people.length ? (
        <div className="mt-2.5 flex items-center gap-1.5 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
          <Faces people={m.people.map((name) => ({ id: name, name, avatarUrl: null }))} />
          <span className="truncate">{peopleWords(m.people)}</span>
        </div>
      ) : null}
      {m.joinUrl ? (
        <div className="mt-4 flex gap-2">
          <Button
            {...ONE_STEP}
            type="button"
            variant="secondary"
            size="sm"
            aria-label={`Join ${m.title}`}
            onClick={() => joinMeeting(m.joinUrl!)}
          >
            <Video />
            <Keep>Join</Keep>
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** The wide left column with no meeting: the last touch and what it was, Book a meeting. */
function WideQuiet({ view, nowMs }: { view: HubFull; nowMs: number }) {
  const touched = view.lastTouchMs;
  const what = touched !== null ? view.latest[0]?.title : undefined;
  return (
    <>
      <Eyebrow>
        <Keep>No meeting booked</Keep>
      </Eyebrow>
      <p className="mt-2 line-clamp-3 text-2xl font-normal text-foreground">
        {touched !== null
          ? `Last touch ${lastTouchWords(touched, new Date(nowMs))}`
          : openLine(view.tasks.length, view.late, { word: true })}
      </p>
      {what ? <p className="mt-2 truncate text-xs text-muted-foreground">{what}</p> : null}
      <div className="mt-4 flex gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={bookMeeting}>
          <CalendarPlus />
          <Keep>Book a meeting</Keep>
        </Button>
      </div>
    </>
  );
}

/** From 860 px inside: the next meeting large on the left with Join, the blocks as columns. */
function WideHub({ view, nowMs, stale }: { view: HubFull; nowMs: number; stale?: ReactNode }) {
  const layout = useTileLayout();
  const height = layout.inner.height - (view.mailLeftOut ? WEB_LINE_H : 0) - (stale ? 20 : 0);
  return (
    <Tile name={view.name} right={<Faces people={view.people} />} onTitleClick={titleOpen(view)}>
      <div className="flex shrink-0 flex-col" style={{ width: layout.leftWidth }}>
        {view.meeting ? (
          <WideMeeting m={view.meeting} nowMs={nowMs} />
        ) : (
          <WideQuiet view={view} nowMs={nowMs} />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <Blocks view={view} height={height} columns nowMs={nowMs} gap="gap-8" />
        {view.mailLeftOut ? <WebLine name={view.name} /> : null}
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** 2×2 and narrow 4×2, 4×4: the meeting as a line, then the blocks. */
function ListHub({ view, nowMs, stale }: { view: HubFull; nowMs: number; stale?: ReactNode }) {
  const layout = useTileLayout();
  const { one } = useRowHeights();
  const height =
    layout.inner.height - one - MEET_GAP - (view.mailLeftOut ? WEB_LINE_H : 0) - (stale ? 20 : 0);
  const two = layout.inner.width >= TWO_BLOCKS_MIN;
  return (
    <Tile
      name={view.name}
      right={layout.inner.width >= PEOPLE_MIN ? <Faces people={view.people} /> : undefined}
      onTitleClick={titleOpen(view)}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="mb-2 flex shrink-0 flex-col">
          {view.meeting ? (
            <MeetingLine meeting={view.meeting} height={one} nowMs={nowMs} />
          ) : (
            <NoMeetingLine height={one} />
          )}
        </div>
        <Blocks view={view} height={height} columns={two} nowMs={nowMs} gap="gap-6" />
        {view.mailLeftOut ? <WebLine name={view.name} /> : null}
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** 1×1: the client and its next meeting (quiet: its open tasks and last touch). */
function SmallHub1({ view, nowMs }: { view: HubFull; nowMs: number }) {
  const layout = useTileLayout();
  const big = layout.inner.width >= 240;
  // The narrowest 1×1 has no room for "No meeting booked" in small caps.
  const quiet = layout.inner.width >= 150 ? "No meeting booked" : "No meeting";
  const m = view.meeting;
  const cap = m ? "Next meeting" : quiet;
  const now = new Date(nowMs);
  return (
    <Tile name={view.name} onTitleClick={titleOpen(view)}>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-6 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap">
          {big ? <PersonAvatar name={view.name} id={view.open?.id} size="sm" /> : null}
          <span className="truncate text-base font-semibold text-foreground">{view.name}</span>
        </div>
        <Eyebrow className={cn("shrink-0", big ? "mt-3.5" : "mt-2.5")}>
          <Keep>{cap}</Keep>
        </Eyebrow>
        <p className="mt-0.5 line-clamp-2 min-h-0 text-base leading-4.75 text-foreground">
          {m ? m.title : openLine(view.tasks.length, view.late, { word: true })}
        </p>
        <div className="mt-auto flex shrink-0 items-center gap-1.5 overflow-hidden pt-1 text-xs leading-5 text-muted-foreground">
          {m || view.lastTouchMs !== null ? (
            <Keep className="tabular-nums">
              {m
                ? meetingWhen(m.startMs, now)
                : `Last touch ${lastTouchWords(view.lastTouchMs ?? 0, now, big)}`}
            </Keep>
          ) : null}
        </div>
      </div>
    </Tile>
  );
}

/** 2×1: the client with its people, then its next things as rows. */
function SmallHub2({ view, nowMs }: { view: HubFull; nowMs: number }) {
  const layout = useTileLayout();
  const { one } = useRowHeights();
  const rows: ReactNode[] = [];
  if (view.meeting) {
    rows.push(<MeetingLine key="m" meeting={view.meeting} height={one} nowMs={nowMs} />);
  }
  for (const row of view.tasks) rows.push(<HubTaskRow key={row.task.id} row={row} height={one} />);
  const avail = layout.inner.height - HEAD_H - HEAD_GAP;
  let n = Math.max(0, Math.floor(avail / one));
  if (rows.length > n) n = Math.max(0, Math.floor((avail - 32) / one));
  if (rows.length - n === 1) n = Math.max(0, n - 1);
  const more = rows.length - n;
  return (
    <Tile name={view.name} onTitleClick={titleOpen(view)}>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-6 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap">
          <PersonAvatar name={view.name} id={view.open?.id} size="sm" />
          <span className="truncate text-base font-semibold text-foreground">{view.name}</span>
          <Keep className="text-xs text-muted-foreground">
            {openLine(view.tasks.length, view.late)}
          </Keep>
          {layout.inner.width >= PEOPLE_MIN ? (
            <span className="ml-auto flex">
              <Faces people={view.people} />
            </span>
          ) : null}
        </div>
        <div className="h-1 shrink-0" />
        {rows.slice(0, n)}
        {more >= 2 ? <MoreLine count={more} /> : null}
      </div>
    </Tile>
  );
}

/** A single item at any size: the thing and its one next fact. */
function ItemTile({ item, size }: { item: HubItem; size: WidgetSize }) {
  const layout = useTileLayout();
  const one = size === "1x1";
  const rowClick = useRowClick();
  const Icon = resolveEntityIcon(item.type, item.icon);
  const task = item.task;
  const kind = kindWord(item.type);
  return (
    <Tile name={item.title}>
      <button
        type="button"
        onClick={rowClick(`${item.type}:${item.id}`, () => openEntity(item.type, item.id))}
        aria-label={item.title}
        className="flex min-h-0 flex-1 flex-col text-left"
      >
        {task ? (
          <Ring big />
        ) : (
          <span className="flex h-5 shrink-0 items-center gap-1.5 text-subtle-foreground">
            <Icon aria-hidden className="size-icon-sm" />
            <Eyebrow>
              <Keep>{kind}</Keep>
            </Eyebrow>
          </span>
        )}
        <span
          className={cn(
            "mt-2 min-h-0 text-foreground",
            one ? "line-clamp-3 text-base leading-4.75" : "line-clamp-2 text-md leading-5.25",
          )}
        >
          {item.title}
        </span>
        <span className="mt-auto flex shrink-0 items-center gap-1.5 overflow-hidden pt-1 text-xs leading-5 whitespace-nowrap text-muted-foreground">
          {task ? (
            <>
              <When row={task} />
              <ProjectDot color={task.projectColor} />
              {layout.inner.width >= 200 ? <span className="truncate">{task.project}</span> : null}
            </>
          ) : item.fact && item.fact !== kindWord(item.type) ? (
            <Keep className="tabular-nums">{item.fact}</Keep>
          ) : null}
        </span>
      </button>
    </Tile>
  );
}

// ── Words ───────────────────────────────────────────────────────────────────

/** "in 50 min", "now", "in 3 h", "tomorrow", "on Thu". */
export function startsIn(m: HubMeeting, nowMs: number): string {
  if (m.startMs <= nowMs) return "now";
  const minutes = Math.round((m.startMs - nowMs) / 60_000);
  if (minutes < 60) return `in ${Math.max(1, minutes)} min`;
  const day = formatDay(m.startMs, new Date(nowMs));
  if (day === "Today") return `in ${Math.round(minutes / 60)} h`;
  return day === "Tomorrow" ? "tomorrow" : `on ${day}`;
}

/** "Jonas Schmidt and Ana Nowak", "4 people". */
function peopleWords(names: readonly string[]): string {
  if (names.length >= 3) return `${names.length} people`;
  return names.join(" and ");
}

/**
 * "today", "yesterday", else "on" the short day ("on Mon", "on Dec 7"), as the
 * frame says it; the narrowest tiles drop the "on" ("Mon").
 */
function lastTouchWords(ms: number, now: Date, on = true): string {
  const day = formatPastDay(ms, now);
  if (day === "Today" || day === "Yesterday") return day.toLowerCase();
  return on ? `on ${day}` : day;
}

// ── The body and the live tile ──────────────────────────────────────────────

export interface HubBodyProps {
  view: HubView;
  size: WidgetSize;
  nowMs: number;
  stale?: ReactNode;
}

/** Nothing picked yet: "Pick what it's about", and Pick (it opens settings). */
export function HubPick({ title = HUB_NAME }: { title?: string }) {
  const box = useTileBox();
  const { openSettings } = useTileActions();
  const narrow = box.width < 200;
  return (
    <Tile name={title}>
      <WidgetState
        kind="empty"
        title={narrow ? "Pick what it's about" : "Pick a client, project or person"}
        illustration={HUB_PICK_DRAWING}
        action={
          narrow ? undefined : (
            <Button type="button" variant="secondary" size="sm" onClick={openSettings}>
              <Keep>Pick</Keep>
            </Button>
          )
        }
      />
    </Tile>
  );
}

function HubDeleted({ title }: { title: string }) {
  const box = useTileBox();
  const { openSettings } = useTileActions();
  return (
    <Tile name={HUB_NAME}>
      <WidgetState
        kind="empty"
        title={title}
        illustration={HUB_PICK_DRAWING}
        action={
          box.width < 200 ? undefined : (
            <Button type="button" variant="secondary" size="sm" onClick={openSettings}>
              <Keep>Pick</Keep>
            </Button>
          )
        }
      />
    </Tile>
  );
}

/** Pinned item has no title row (H16): the thing names itself. */
function NoTitle({ children }: { children: ReactNode }) {
  const box = useTileBox();
  return (
    <TileBoxProvider box={box} titleHidden>
      {children}
    </TileBoxProvider>
  );
}

export function HubBody({ view, size, nowMs, stale }: HubBodyProps) {
  const layout = useTileLayout();
  const small = size === "1x1" || size === "2x1";
  switch (view.state) {
    case "pick":
      return <HubPick />;
    case "loading":
      return (
        <Tile name={HUB_NAME}>
          <WidgetState kind="loading" />
        </Tile>
      );
    case "deleted":
      return <HubDeleted title={view.title} />;
    case "item":
      // The item names itself, at every size (agent's choice: the studio draws
      // a single item only at 1×1 and 2×1).
      return (
        <NoTitle>
          <ItemTile item={view.item} size={size} />
        </NoTitle>
      );
    case "hub":
      if (size === "1x1") {
        return (
          <NoTitle>
            <SmallHub1 view={view} nowMs={nowMs} />
          </NoTitle>
        );
      }
      if (size === "2x1") {
        return (
          <NoTitle>
            <SmallHub2 view={view} nowMs={nowMs} />
          </NoTitle>
        );
      }
      return layout.split ? (
        <WideHub view={view} nowMs={nowMs} stale={stale} />
      ) : (
        <ListHub view={view} nowMs={nowMs} stale={stale} />
      );
  }
}

/** The live view of a Hub tile: what it's about, shaped from Home's sources. */
export function useHubView(config: Record<string, unknown>) {
  const tasks = useDashboardSource("tasks");
  const tasksComplete = useDashboardSource("tasksComplete");
  const calendar = useDashboardSource("calendar");
  const shared = useDashboardSource("calendarShared");
  const hub = useDashboardSource("hub");
  const members = useContext(WorkspaceContext)?.members;
  const { scope } = usePageScope();
  const { userId } = useAuth();
  const nowMs = useMinuteTick();
  const minute = Math.floor(nowMs / 60_000);
  const subject = useMemo(() => hubSubject(readHubPick(config), scope), [config, scope]);
  const web = !getRuntime()?.email.engine;
  // The read was for this tile's subject: a new pick waits for its own read
  // (loading, or the error with Retry), never "deleted" from the last one.
  const covered = !subject || hubCovers(hub.data, subject);
  const view = useMemo(
    () =>
      shapeHub({
        subject,
        tasks: tasks.data,
        tasksSettled: tasksComplete ?? false,
        events: calendar.data.events,
        accounts: calendar.data.accounts,
        shared: shared.data,
        self: userId,
        members: members ?? [],
        reads: hub.data,
        readsLoaded: covered,
        web,
        now: new Date(minute * 60_000),
      }),
    [
      subject,
      tasks.data,
      tasksComplete,
      calendar.data,
      shared.data,
      userId,
      members,
      hub,
      covered,
      web,
      minute,
    ],
  );
  const source = covered ? hub : { ...hub, updatedAt: null, loading: hub.loading || !hub.error };
  return { view, hub: source, nowMs };
}

export function HubWidget({ widget, size }: WidgetComponentProps) {
  const { view, hub, nowMs } = useHubView(widget.config);
  if (view.state === "pick") return <HubBody view={view} size={size} nowMs={nowMs} />;
  return (
    <SourceGate
      source={hub}
      tile={{ name: view.state === "hub" ? view.name : HUB_NAME }}
      isEmpty={false}
      empty={{ title: "Nothing here yet" }}
      errorTitle="Couldn't load this hub"
    >
      {(stale) => <HubBody view={view} size={size} nowMs={nowMs} stale={stale} />}
    </SourceGate>
  );
}
