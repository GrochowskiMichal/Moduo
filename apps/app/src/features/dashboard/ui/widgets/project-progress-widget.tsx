// HW-48 — Project progress (W25, specs/home-widgets.md AC1–AC5): one
// project's open work against its done work, and what's due next. Shaped by
// `features/tasks/home-progress.ts`. Frames: the studio's `progressW`
// (studio-group4.js), picked by the tile's pixels:
//
//   under 200 px wide   the open count as a big number, "open, 7 done".
//   wider               the open count (32 px) with "open, 7 of 20 done" and
//                       the bar; under 200 px inside, the next due task on
//                       one line at the bottom; taller, "Next due" and its
//                       rows with "N more".
//   time against done   (the face, from 200 px wide) the time gone and the
//                       work done as two bars, and a line that says how far
//                       apart they run.
//
// About the tile's own pick (`config.projectId`), else its page's project
// (HW-6). The title opens the project in Tasks; a row opens its task. There's
// no one-step control: the ring is a plain mark, as on Hub's task rows.

import { CircleAlert, Flag, Folder } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo } from "react";

import { normalizeLabelColor } from "@/components/tag-colors";
import { Eyebrow } from "@/components/ui/eyebrow";
import type { FocusRow } from "@/features/tasks/home";
import {
  openCaption,
  progressProjectId,
  type ProjectProgress,
  projectProgress,
  timeDoneLine,
} from "@/features/tasks/home-progress";
import { useToday } from "@/features/tasks/use-today";
import { cn } from "@/lib/utils";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import type { WidgetSize } from "../../engine/types";
import {
  BigNumber,
  DISPLAY_CLASS,
  fitRows,
  Keep,
  MoreLine,
  SetUpState,
  SourceGate,
  Tile,
  TileList,
  TileRow,
  useRowClick,
  useRowHeights,
  useTileBox,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { type ProgressFace, projectLink, readProgressConfig } from "../../project-progress-config";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";

export const PROGRESS_NAME = "Project progress";

/** Under this tile width, the big number alone (the studio's `tw < 200`). */
const SMALL_TILE = 200;
/** From this height inside, "Next due" lists rows; below, one line. */
const ROWS_MIN = 200;
/** From this width inside, the face's line says how far apart, in days. */
const WIDE_LINE = 300;
/** The name line when the title row is hidden (the studio's `.fz`, 18 px and 6 below). */
const NAME_LINE_H = 24;
/** The head: the 32 px number, 8 px, the 4 px bar. */
const HEAD_H = 44;
/** "Next due": 14 px above, its 28 px label. */
const NEXT_LABEL_H = 42;
/** A row's spoken name: its title and when it's due. */
function rowLabel(row: FocusRow): string {
  return row.when
    ? `${row.task.title}, due ${row.late ? `${row.when} late` : row.when}`
    : row.task.title;
}

/** The one-line next due task: the smallest row a click can hit (P3). */
const NEXT_LINE_H = 28;
/** The stale line's room. */
const STALE_H = 20;

/** The studio's folder and a fading bar: a project with nothing in it yet. */
const NO_WORK = (
  <g
    className="text-subtle-foreground"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.25}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M14 22a4 4 0 0 1 4-4h14l6 6h26a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4z" />
    <path d="M26 44h32" strokeDasharray="2 4" />
  </g>
);

const openTask = (row: FocusRow) => openEntity("task", row.task.id);

/** The big number's face: the app font, light and tight (the studio's `.dg`). */
const DIGITS = "font-light tracking-tight text-foreground";

/** The project's dot in its label hue (the studio's `pdot`); neutral without one. */
function ProjectDot({ color }: { color: string | null }) {
  if (!color) {
    return (
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-subtle-foreground" />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-label={normalizeLabelColor(color)}
      className="tag-dot size-1.5 shrink-0 rounded-full"
    />
  );
}

/** The title row's right: the project's dot and its client, or "Archived" for an archived project. */
function ClientMark({
  color,
  client,
  archived,
}: {
  color: string | null;
  client: string | null;
  archived: boolean;
}) {
  const text = archived ? "Archived" : client;
  return (
    <span className="inline-flex max-w-32 min-w-0 items-center gap-1.5 text-xs font-medium text-subtle-foreground">
      <ProjectDot color={color} />
      {text ? <span className="truncate">{text}</span> : null}
    </span>
  );
}

/** The project's name when the title row is hidden. */
function NameLine({ name }: { name: string }) {
  const { title } = useTileLayout();
  if (title) return null;
  return (
    <p className="h-6 shrink-0 truncate pb-1.5 text-sm leading-4.5 font-medium text-foreground">
      {name}
    </p>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

/** The bar: done over total, neutral, never moving (H62 b). */
function Bar({
  pct,
  label,
  dim,
  thick,
}: {
  pct: number;
  label: string;
  dim?: boolean;
  thick?: boolean;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={cn(
        "min-w-0 shrink-0 overflow-hidden rounded-full bg-foreground/15",
        // In a row (the time face) it takes the room left; in the head it spans the width.
        thick ? "h-1.5 flex-1" : "h-1 w-full",
      )}
    >
      {/* The bar's length is geometry from the counts, not a design value. */}
      <div
        className={cn("h-full rounded-full", dim ? "bg-foreground/40" : "bg-foreground/70")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** "open," and "7 of 20 done" never cut; they wrap between the two in a narrow tile. */
function Caption({ text }: { text: string }) {
  const [first, ...rest] = text.split(" ");
  return (
    <span className="flex min-w-0 flex-wrap gap-x-1 text-xs text-subtle-foreground tabular-nums">
      <Keep>{first}</Keep>
      <Keep>{rest.join(" ")}</Keep>
    </span>
  );
}

/** The 2×1 and 2×2 head: the open count, its caption and the bar. */
function Head({ progress }: { progress: ProjectProgress }) {
  return (
    <div className="flex h-11 shrink-0 flex-col justify-between">
      <div className="flex min-w-0 items-baseline gap-2">
        <span className={`${cn(DIGITS, "leading-none tabular-nums")} ${DISPLAY_CLASS[32]}`}>
          <Keep>{String(progress.open)}</Keep>
        </span>
        <Caption text={openCaption(progress, false)} />
      </div>
      <Bar pct={progress.pct} label={`${progress.name}: ${progress.pct}% done`} />
    </div>
  );
}

/** A due date, "late" said in words with an icon (never colour alone, P2). */
function When({ row }: { row: FocusRow }) {
  if (!row.when) return null;
  return (
    <span
      data-late={row.late || undefined}
      className={cn(
        "flex shrink-0 items-center gap-1 text-xs tabular-nums",
        row.late ? "text-warning-text" : "text-muted-foreground",
      )}
    >
      {row.late ? <CircleAlert aria-hidden="true" className="size-3 shrink-0" /> : null}
      <Keep>{row.late ? `${row.when} late` : row.when}</Keep>
    </span>
  );
}

/** One task due next: its ring (a plain mark), its title and when. */
export function NextRow({
  row,
  height,
  two,
  highlight,
}: {
  row: FocusRow;
  height: number;
  two?: boolean;
  highlight?: boolean;
}) {
  const rowClick = useRowClick();
  const label = rowLabel(row);
  return (
    <TileRow
      height={height}
      label={label}
      onClick={rowClick(row.task.id, () => openTask(row))}
      className={cn(highlight && "bg-state-active")}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 rounded-full border-2 border-muted-foreground",
          two && "self-start mt-0.5",
        )}
      />
      {two ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-md leading-5 text-foreground">{row.task.title}</span>
          <span className="flex h-5 items-center">
            <When row={row} />
          </span>
        </span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-md text-foreground">{row.task.title}</span>
          <When row={row} />
        </>
      )}
    </TileRow>
  );
}

/** Under 200 px inside: the next due task on one line, pinned to the bottom. */
function NextLine({ progress }: { progress: ProjectProgress }) {
  const next = progress.next[0];
  if (!next) {
    return (
      <p className="mt-auto flex h-5 shrink-0 items-center gap-2 text-xs text-muted-foreground">
        <Flag aria-hidden="true" className="size-3.5 shrink-0 text-subtle-foreground" />
        {progress.open === 0 ? "All done" : "Nothing due"}
      </p>
    );
  }
  return (
    <div className="mt-auto flex min-w-0 shrink-0 flex-col">
      <NextLineRow row={next} />
    </div>
  );
}

function NextLineRow({ row }: { row: FocusRow }) {
  const rowClick = useRowClick();
  return (
    <TileRow
      height={NEXT_LINE_H}
      label={rowLabel(row)}
      onClick={rowClick(row.task.id, () => openTask(row))}
      className="gap-2 text-xs text-muted-foreground"
    >
      <Flag aria-hidden="true" className="size-3.5 shrink-0 text-subtle-foreground" />
      {/* As drawn: the time follows the title, not the far edge. */}
      <span className="min-w-0 truncate">{row.task.title}</span>
      <When row={row} />
    </TileRow>
  );
}

/** "Next due" and its rows, the richest that fit, else whole rows and "N more". */
function NextRows({ progress, height }: { progress: ProjectProgress; height: number }) {
  const layout = useTileLayout();
  const rows = useRowHeights();
  const fit = fitRows(progress.next.length, height - NEXT_LABEL_H, [
    { lines: 1, height: rows.one },
  ]);
  return (
    <div className="mt-3.5 flex min-h-0 flex-1 flex-col">
      <Eyebrow as="p" className="flex h-7 shrink-0 items-center">
        Next due
      </Eyebrow>
      {progress.next.length === 0 ? (
        <p className="flex h-8.5 items-center text-sm text-muted-foreground">
          {progress.open === 0 ? "All done" : "Nothing due"}
        </p>
      ) : (
        <TileList>
          {progress.next.slice(0, fit.shown).map((row) => (
            <NextRow key={row.task.id} row={row} height={fit.variant.height} />
          ))}
          <MoreLine count={fit.more} name={layout.title ? undefined : progress.name} />
        </TileList>
      )}
    </div>
  );
}

type ViewProps = {
  progress: ProjectProgress;
  client: string | null;
  stale?: ReactNode;
  onTitle: () => void;
};

/** Under 200 px wide: the open count as large as it fits, and what's done. */
function SmallView({ progress, stale, onTitle }: ViewProps) {
  const layout = useTileLayout();
  const { inner } = layout;
  const room = inner.height - (layout.title ? 24 : 44) - (stale ? STALE_H : 0);
  return (
    <Tile name={progress.name} onTitleClick={onTitle}>
      <div className="flex min-h-0 flex-1 flex-col justify-between">
        <NameLine name={progress.name} />
        <div className="flex flex-col gap-1">
          <BigNumber
            value={String(progress.open)}
            maxWidth={inner.width - 6}
            maxHeight={Math.max(32, room)}
            className={DIGITS}
          />
          <Caption text={openCaption(progress, true)} />
        </div>
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** From 200 px wide: the head, then what's due next. */
function OpenView({ progress, client, stale, onTitle }: ViewProps) {
  const layout = useTileLayout();
  const { inner } = layout;
  const rowsRoom = inner.height - (layout.title ? 0 : NAME_LINE_H) - HEAD_H - (stale ? STALE_H : 0);
  return (
    <Tile
      name={progress.name}
      icon={<Folder aria-hidden="true" className="size-icon-sm shrink-0" />}
      right={<ClientMark color={progress.color} client={client} archived={progress.archived} />}
      onTitleClick={onTitle}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <NameLine name={progress.name} />
        <Head progress={progress} />
        {inner.height >= ROWS_MIN ? (
          <NextRows progress={progress} height={rowsRoom} />
        ) : rowsRoom >= NEXT_LINE_H ? (
          <NextLine progress={progress} />
        ) : // Stale in the smallest 2×1: "Updated" takes the next line's place (the box lists it).
        null}
        <StaleLine stale={stale} />
      </div>
    </Tile>
  );
}

/** One bar of the time face: its word, the bar and its share. */
function TimeBar({ label, pct, dim }: { label: string; pct: number; dim?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-11 shrink-0 text-xs text-muted-foreground">{label}</span>
      <Bar pct={pct} label={`${label}: ${pct}%`} dim={dim} thick />
      <span className="w-10.5 shrink-0 text-right text-xs text-foreground tabular-nums">
        <Keep>{`${pct}%`}</Keep>
      </span>
    </div>
  );
}

/** The time-against-done face: the time gone over the work done. */
function TimeDoneView({ progress, client, stale, onTitle }: ViewProps) {
  const layout = useTileLayout();
  const time = progress.time;
  return (
    <Tile
      name={progress.name}
      icon={<Folder aria-hidden="true" className="size-icon-sm shrink-0" />}
      right={<ClientMark color={progress.color} client={client} archived={progress.archived} />}
      onTitleClick={onTitle}
    >
      {time ? (
        <div className="flex min-h-0 flex-1 flex-col justify-between">
          <NameLine name={progress.name} />
          <div className="grid gap-2.5">
            <TimeBar label="Time" pct={time.timePct} dim />
            <TimeBar label="Done" pct={time.donePct} />
          </div>
          <p className="h-5 shrink-0 truncate text-xs leading-5 text-subtle-foreground">
            {timeDoneLine(time, progress.open, layout.inner.width >= WIDE_LINE)}
          </p>
          <StaleLine stale={stale} />
        </div>
      ) : (
        <WidgetState
          kind="empty"
          title="No target date"
          detail={layout.inner.width >= WIDE_LINE ? "Set one on the project in Tasks" : undefined}
          illustration={NO_WORK}
        />
      )}
    </Tile>
  );
}

export type ProgressBodyProps = {
  size: WidgetSize;
  progress: ProjectProgress;
  /** The project's client, by name; null without one (or without Contacts). */
  client: string | null;
  face: ProgressFace;
  stale?: ReactNode;
  /** The title's click: the project in Tasks. */
  onTitle?: () => void;
};

/** Project progress's tile, drawn from shaped data: pure, for stories and tests. */
export function ProgressBody({
  size,
  progress,
  client,
  face,
  stale,
  onTitle = () => openProject(progress.projectId),
}: ProgressBodyProps) {
  const box = useTileBox();
  const props = { progress, client, stale, onTitle };
  // Backlog and Won't do aren't counted, so "no tasks" could be untrue: say what's counted.
  if (progress.total === 0) {
    return (
      <Tile name={progress.name} onTitleClick={onTitle}>
        <WidgetState
          kind="empty"
          title={box.width < SMALL_TILE ? "Nothing yet" : "Nothing open or done yet"}
          illustration={NO_WORK}
        />
      </Tile>
    );
  }
  if (size === "1x1" || box.width < SMALL_TILE) return <SmallView {...props} />;
  if (face === "timedone") return <TimeDoneView {...props} />;
  return <OpenView {...props} />;
}

/** Nothing picked on a page that isn't a project's: one "Set up". */
export function ProgressUnset() {
  const box = useTileBox();
  return (
    <Tile name={PROGRESS_NAME}>
      <SetUpState
        title="Pick a project"
        illustration={NO_WORK}
        showButton={box.width >= SMALL_TILE}
      />
    </Tile>
  );
}

/**
 * The picked project is gone (H88 a): never its old name. Only a whole read
 * says "deleted"; a partial one (offline, cut) says it can't be found.
 */
export function ProgressGone({ sure }: { sure: boolean }) {
  const box = useTileBox();
  const narrow = box.width < SMALL_TILE;
  const title = sure
    ? narrow
      ? "Project deleted"
      : "This project was deleted"
    : narrow
      ? "Not found"
      : "Can't find this project";
  return (
    <Tile name={PROGRESS_NAME}>
      <SetUpState title={title} illustration={NO_WORK} showButton={!narrow} />
    </Tile>
  );
}

function openProject(projectId: string) {
  const link = projectLink(projectId);
  openModuleRoute(link.route, link.search);
}

// ── Data ────────────────────────────────────────────────────────────────────

export type ProgressModel =
  | { kind: "unset" }
  /** Missing from a read that isn't whole: never called deleted. */
  | { kind: "missing" }
  | { kind: "gone" }
  | { kind: "ready"; progress: ProjectProgress; client: string | null };

/** What one tile shows, from its pick or its page's project. */
export function useProgress(config: Record<string, unknown>) {
  const tasks = useDashboardSource("tasks");
  const tasksComplete = useDashboardSource("tasksComplete") ?? false;
  const clients = useDashboardSource("clientNames").data;
  const { scope } = usePageScope();
  const today = useToday();
  const { projectId: pick, face } = readProgressConfig(config);
  const projectId = progressProjectId(pick, scope);
  const model = useMemo<ProgressModel>(() => {
    if (!projectId) return { kind: "unset" };
    const progress = projectProgress({ bundle: tasks.data, projectId, today, now: new Date() });
    if (!progress) return tasksComplete ? { kind: "gone" } : { kind: "missing" };
    const found = [...tasks.data.buckets, ...(tasks.data.archivedBuckets ?? [])].find(
      (b) => b.id === projectId,
    );
    const clientId = found?.clientCompanyId ?? found?.clientContactId ?? null;
    return { kind: "ready", progress, client: clientId ? (clients[clientId] ?? null) : null };
  }, [projectId, tasks.data, tasksComplete, clients, today]);
  return { model, face, source: tasks };
}

/** The Home tile: shaped data through the tasks source's states. */
export function ProjectProgressWidget({ widget, size }: WidgetComponentProps) {
  const { model, face, source } = useProgress(widget.config);
  if (model.kind === "unset") return <ProgressUnset />;
  if (model.kind === "gone") return <ProgressGone sure />;
  return (
    <SourceGate
      source={source}
      tile={{ name: PROGRESS_NAME }}
      isEmpty={false}
      empty={{ title: "Nothing open or done yet" }}
      errorTitle="Couldn't load your tasks"
    >
      {(stale) =>
        model.kind === "ready" ? (
          <ProgressBody
            size={size}
            progress={model.progress}
            client={model.client}
            face={face}
            stale={stale}
          />
        ) : (
          <ProgressGone sure={false} />
        )
      }
    </SourceGate>
  );
}
