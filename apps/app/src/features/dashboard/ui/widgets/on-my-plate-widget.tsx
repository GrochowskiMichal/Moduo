// HW-21 — On my plate (W15, specs/home-widgets.md AC1–AC5): what waits on
// you, oldest first. Shaped by `features/dashboard/on-my-plate.ts` from the
// task store (tasks, your Focus, waits), your bell's task notices and your
// open Catch up items. Frames: the studio's `plateW` (studio-group2.js).
//
//   2×1   a list, one line per item while two don't fit; "N more" at the foot.
//   2×2   a list, two lines per item (who, why) while they fit, else one.
//   4×2   from 860 px inside (the kit's split, H56 a): the oldest large on the
//         left with its one action (Reply or Open), the rest on the right, one
//         line each when there's room (560 px).
//
// A row is a person's: their avatar, what (a task's title, a message's
// words), and the second line with the kind's icon, who and why; its age on
// the right. On hover (or keys) the age gives way to the row's one action.
// The plate keeps chat even next to Catch up (H70 a). An item stays until
// you answer it (REPLAN §13.3). Nothing animates.

import { Check, MessageCircle, MessageSquare, Reply } from "lucide-react";
import { type ReactNode, useCallback, useContext, useMemo } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Eyebrow } from "@/components/ui/eyebrow";
import { useMinuteTick } from "@/features/calendar/ui/use-minute-tick";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import {
  fitRows,
  Keep,
  MoreLine,
  ONE_STEP,
  type RowVariant,
  SourceGate,
  type SourceSignals,
  Tile,
  TileList,
  TileRow,
  TileRowControl,
  useRowClick,
  useRowHeights,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { onMyPlateForHome, plateAge, type PlateItem, type PlateKind } from "../../on-my-plate";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";

const NAME = "On my plate";
export const PLATE_EMPTY = "Nothing waiting on you";
/** From this much room a row says it on one line, with who beside it (the studio's 560). */
const WIDE_ROW = 560;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** The studio's `plateNone`: an empty tray with a tick over it. */
const PLATE_NONE = (
  <>
    <g
      className="text-subtle-foreground"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 44h72v14a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4Z" />
      <path d="M12 44l10-26h52l10 26M34 44a14 6 0 0 0 28 0" />
    </g>
    <path
      className="text-muted-foreground"
      d="m42 26 4 4 8-8"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </>
);

const KIND_ICON: Record<PlateKind, typeof Check> = {
  task: Check,
  comment: MessageSquare,
  chat: MessageCircle,
};

/** Open a row's item: its task, or the message in Chat. */
export function openPlateItem(item: PlateItem): void {
  if (item.target.type === "task") {
    openEntity("task", item.target.id);
    return;
  }
  const { channelId, messageId } = item.target;
  openModuleRoute("/chat", messageId ? { c: channelId, m: messageId } : { c: channelId });
}

function KindIcon({ kind, className }: { kind: PlateKind; className?: string }) {
  const Icon = KIND_ICON[kind];
  return (
    <Icon
      aria-hidden="true"
      className={cn("size-3.5 shrink-0 text-subtle-foreground", className)}
    />
  );
}

/** The row's one action (Reply, Open), at rest in place of the age. */
function ActionButton({
  item,
  onOpen,
  className,
}: {
  item: PlateItem;
  onOpen: (item: PlateItem) => void;
  className?: string;
}) {
  return (
    <TileRowControl className={className}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={`${item.action} ${item.what}`}
        onClick={() => onOpen(item)}
      >
        <Keep>{item.action}</Keep>
      </Button>
    </TileRowControl>
  );
}

type RowProps = {
  item: PlateItem;
  variant: RowVariant;
  nowMs: number;
  onOpen: (item: PlateItem) => void;
  /** One-line rows name who beside the words (room for it). */
  wide?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: boolean;
  /** Its action shows at rest (the studio's hover frame, for stories). */
  showAction?: boolean;
};

/** One item: the person, what, who and why, and its age (or its action on hover). */
export function PlateRow({ item, variant, nowMs, onOpen, wide, highlight, showAction }: RowProps) {
  const rowClick = useRowClick();
  const age = plateAge(item.sinceMs, nowMs);
  const two = variant.lines !== 1;
  return (
    <TileRow
      height={variant.height}
      label={`${item.what}, ${item.who}, ${age}`}
      onClick={rowClick(item.key, () => onOpen(item))}
      className={cn("group gap-3.5", (highlight || showAction) && "bg-state-active")}
    >
      {two ? (
        <span className="flex h-10 min-w-0 flex-1 items-start gap-3.5">
          <PersonAvatar name={item.who} id={item.whoId ?? undefined} size="default" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-md leading-5 text-foreground">{item.what}</span>
            <span className="flex h-5 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <KindIcon kind={item.kind} />
              <span className="min-w-0 shrink truncate">{item.who}</span>
              <span className="min-w-0 flex-1 truncate text-subtle-foreground">{item.why}</span>
            </span>
          </span>
        </span>
      ) : (
        <>
          <PersonAvatar name={item.who} id={item.whoId ?? undefined} size="default" />
          <span className="min-w-0 flex-1 truncate text-md text-foreground">{item.what}</span>
          {wide ? (
            <span className="flex max-w-1/3 min-w-0 shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <KindIcon kind={item.kind} />
              <span className="truncate">{item.who}</span>
            </span>
          ) : null}
        </>
      )}
      <span
        className={cn(
          "min-w-10 shrink-0 text-right text-xs text-muted-foreground tabular-nums",
          two && "h-10 leading-5",
          showAction ? "hidden" : "group-focus-within:hidden group-hover:hidden",
        )}
      >
        <Keep>{age}</Keep>
      </span>
      <ActionButton
        item={item}
        onOpen={onOpen}
        className={cn(
          showAction ? "flex" : "hidden group-focus-within:flex group-hover:flex",
          two && "h-10 items-start",
        )}
      />
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

type ViewProps = {
  items: PlateItem[];
  nowMs: number;
  stale?: ReactNode;
  onOpen: (item: PlateItem) => void;
  /** This row shows its action at rest (stories: the studio's hover frame). */
  showActionFor?: string;
};

/** Rows from the top: the richest that fit every item, else whole rows and "N more". */
function Rows({
  items,
  nowMs,
  stale,
  onOpen,
  showActionFor,
  width,
  height,
}: ViewProps & { width: number; height: number }) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const one: RowVariant = { lines: 1, height: rows.one };
  const two: RowVariant = { lines: 2, height: rows.two };
  const wide = width >= WIDE_ROW;
  // A wide right side says each item on one line (the studio's split rows).
  const variants = wide && layout.split ? [one] : [two, one];
  const room = height - (stale ? STALE_H : 0);
  let fit = fitRows(items.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0) fit = fitRows(items.length, room, [one]);
  const shown = Math.max(1, fit.shown);
  return (
    <TileList>
      {items.slice(0, shown).map((item) => (
        <PlateRow
          key={item.key}
          item={item}
          variant={fit.variant}
          nowMs={nowMs}
          onOpen={onOpen}
          wide={wide}
          showAction={item.key === showActionFor}
        />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : NAME} />
    </TileList>
  );
}

/** The oldest, large on the left (H56 a): its kind and age, what, who and why, and its one action. */
function FirstColumn({
  item,
  nowMs,
  onOpen,
}: {
  item: PlateItem;
  nowMs: number;
  onOpen: (item: PlateItem) => void;
}) {
  const layout = useTileLayout();
  return (
    <div
      data-testid="plate-first"
      className="flex min-h-0 shrink-0 flex-col"
      // The column's width is geometry from the tile's layout.
      style={{ width: layout.leftWidth }}
    >
      <Eyebrow className="flex items-center gap-1.5">
        <KindIcon kind={item.kind} className="text-muted-foreground" />
        <Keep>{plateAge(item.sinceMs, nowMs)}</Keep>
      </Eyebrow>
      <p className="mt-2 line-clamp-3 text-2xl text-foreground">{item.what}</p>
      <p className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <PersonAvatar name={item.who} id={item.whoId ?? undefined} size="default" />
        <span className="shrink-0">{item.who}</span>
        <span className="min-w-0 truncate text-subtle-foreground">{item.why}</span>
      </p>
      <div className="mt-4 flex">
        <Button
          type="button"
          size="sm"
          aria-label={`${item.action} ${item.what}`}
          onClick={() => onOpen(item)}
          {...ONE_STEP}
        >
          {item.action === "Reply" ? <Reply /> : null}
          <Keep>{item.action}</Keep>
        </Button>
      </div>
    </div>
  );
}

/** The split: the oldest on the left, the rest beside it. */
function SplitView({ items, nowMs, stale, onOpen, showActionFor }: ViewProps) {
  const layout = useTileLayout();
  const [first, ...rest] = items;
  if (!first) return null;
  return (
    <Tile name={NAME} bodyClassName="flex-row gap-10">
      <FirstColumn item={first} nowMs={nowMs} onOpen={onOpen} />
      <div
        className="flex min-h-0 shrink-0 flex-col"
        // The rows' width is geometry from the tile's layout.
        style={{ width: layout.rightWidth }}
      >
        {rest.length > 0 ? (
          <Rows
            items={rest}
            nowMs={nowMs}
            stale={stale}
            onOpen={onOpen}
            showActionFor={showActionFor}
            width={layout.rightWidth}
            height={layout.inner.height}
          />
        ) : (
          <TileList>
            <StaleLine stale={stale} />
          </TileList>
        )}
      </div>
    </Tile>
  );
}

/** Nothing waits on you: the tray, quiet words, no full stop. */
export function PlateEmpty() {
  return <WidgetState kind="empty" title={PLATE_EMPTY} illustration={PLATE_NONE} />;
}

export type OnMyPlateBodyProps = {
  size: WidgetSize;
  /** What waits on you, oldest first (`onMyPlateForHome`). */
  items: PlateItem[];
  nowMs: number;
  /** "Updated 10:31" when a read failed. */
  stale?: ReactNode;
  /** Open an item (its action, ⌘-click, or a click in the expanded view). */
  onOpen?: (item: PlateItem) => void;
  /** This row shows its action at rest (stories: the studio's hover frame). */
  showActionFor?: string;
};

/** On my plate's tile, drawn from shaped data: pure, for stories and tests. */
export function OnMyPlateBody({
  items,
  nowMs,
  stale,
  onOpen = openPlateItem,
  showActionFor,
}: OnMyPlateBodyProps) {
  const layout = useTileLayout();
  if (items.length === 0) {
    return (
      <Tile name={NAME}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <PlateEmpty />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  const view = { items, nowMs, stale, onOpen, showActionFor };
  if (layout.split) return <SplitView {...view} />;
  return (
    <Tile name={NAME}>
      <Rows {...view} width={layout.inner.width} height={layout.inner.height} />
    </Tile>
  );
}

// ── Data ────────────────────────────────────────────────────────────────────

type Part = SourceSignals & { reload: () => Promise<void> };

/**
 * The parts' states as one (AC13): loading until each has answered; a first
 * failure only when every part failed with nothing kept (else a part that
 * never loaded stays quiet rather than walling the others); "Updated" from
 * the oldest kept value of a part whose read failed.
 */
export function plateSignals(parts: readonly Part[]): Part {
  const reload = async () => {
    await Promise.all(parts.map((p) => p.reload()));
  };
  const loading = parts.some((p) => p.loading);
  const failed = parts.filter((p) => p.error);
  const stamps = failed.map((p) => p.updatedAt).filter((n): n is number => typeof n === "number");
  if (failed.length > 0 && failed.length === parts.length && stamps.length === 0) {
    return { loading, error: true, updatedAt: null, reload };
  }
  if (stamps.length > 0) return { loading, error: true, updatedAt: Math.min(...stamps), reload };
  return { loading, error: false, updatedAt: null, reload };
}

/** What waits on the signed-in person, re-shaped when a source moves. */
export function useOnMyPlate() {
  const tasks = useDashboardSource("tasks");
  const queue = useDashboardSource("taskQueue");
  const waiting = useDashboardSource("taskWaiting");
  const notifications = useDashboardSource("notifications");
  const plateChat = useDashboardSource("plateChat");
  const ws = useContext(WorkspaceContext);
  const { userId } = useAuth();
  const nowMs = useMinuteTick();
  const tasksVisible = (ws?.modulePermissions.tasks ?? "none") !== "none";
  const chatVisible = (ws?.modulePermissions.chat ?? "none") !== "none";
  const anwOn = ws?.anwEnabled ?? false;
  const members = ws?.members;

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members ?? []) {
      const name = m.displayName?.trim();
      if (name) map.set(m.userId, name);
    }
    for (const p of plateChat.data.people) if (!map.has(p.userId)) map.set(p.userId, p.name);
    return map;
  }, [members, plateChat.data.people]);
  const personName = useCallback((id: string) => names.get(id) ?? null, [names]);
  const buckets = tasks.data.buckets;
  const projectNames = useMemo(() => new Map(buckets.map((b) => [b.id, b.name])), [buckets]);

  const items = useMemo(
    () =>
      onMyPlateForHome({
        me: userId,
        tasks: tasksVisible ? tasks.data.tasks : [],
        queue: tasksVisible ? queue.data : [],
        waiting: tasksVisible ? waiting.data : [],
        notices: tasksVisible ? notifications.data : [],
        chat: chatVisible ? plateChat.data : null,
        anwOn,
        personName,
        projectNames,
      }),
    [
      userId,
      tasksVisible,
      chatVisible,
      tasks.data.tasks,
      queue.data,
      waiting.data,
      notifications.data,
      plateChat.data,
      anwOn,
      personName,
      projectNames,
    ],
  );

  const source = useMemo(
    () =>
      plateSignals([
        ...(tasksVisible ? [tasks, notifications] : []),
        ...(chatVisible ? [plateChat] : []),
      ]),
    [tasksVisible, chatVisible, tasks, notifications, plateChat],
  );
  return { items, nowMs, source, access: tasksVisible || chatVisible };
}

/** The Home tile: shaped data through its sources' states. */
export function OnMyPlateWidget({ size }: WidgetComponentProps) {
  const { items, nowMs, source, access } = useOnMyPlate();
  if (!access) {
    return (
      <Tile name={NAME}>
        <WidgetState kind="noAccess" title="No access to Tasks or Chat" />
      </Tile>
    );
  }
  return (
    <SourceGate
      source={source}
      tile={{ name: NAME }}
      isEmpty={false}
      empty={{ title: PLATE_EMPTY }}
      errorTitle="Couldn't load what waits on you"
      now={new Date(nowMs)}
    >
      {(stale) => <OnMyPlateBody size={size} items={items} nowMs={nowMs} stale={stale} />}
    </SourceGate>
  );
}
