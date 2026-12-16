// HW-23 — Team now (W28, specs/home-widgets.md AC1–AC5): each person with
// Chat's now line and Tasks' load line (TV-H1, CH70), commas instead of middle
// dots. People only: agents stay on Board (H69 a). Frames: the studio's `teamW`
// (studio-group2.js).
//
//   list         two lines per person while everyone fits that way, else one
//                line (from 560 px inside; narrower keeps two lines): the
//                name, the now line in the middle, the load on the right.
//                "N more" when they don't fit; rows never scroll.
//   two columns  from 1700 px inside: two-line rows in two columns, halves
//                when everyone fits, else filled columns and "N more".
//
// No left column (the studio's going-ahead list, item 4): a team list has no
// next thing and no key number. A row is the person; a click expands the tile
// on that row (HW-3), ⌘-click or a click in the box opens their tasks. One
// team picked in settings: its name is the title, with the people icon. Just
// you in the workspace: "Just you here for now", with Invite someone for
// those who may invite. Ownership, never surveillance: nothing about runs or
// tracked time per person (decision 12).

import { ChevronRight, Plus, UsersRound } from "lucide-react";
import { type ReactNode, useContext, useMemo } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { dispatchOpenSettings } from "@/features/settings/settings-events";
import { canBeAssignee } from "@/features/sharing/rules";
import { loadLine, teamLoad, type TeamPerson } from "@/features/tasks/home";
import { reportRange } from "@/features/tasks/time-report";
import { useToday } from "@/features/tasks/use-today";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import {
  fitRows,
  Keep,
  MORE_LINE_H,
  MoreLine,
  type RowVariant,
  SourceGate,
  Tile,
  TileList,
  TileRow,
  useRowClick,
  useRowHeights,
  useTileLayout,
  WidgetState,
} from "../../kit";
import { ILL_DETAIL, ILL_LINE } from "../../kit/illustrations";
import type { WidgetComponentProps } from "../../registry/types";
import { type TeamNow, teamNowHook, type TeamNowTone } from "../../team-now";
import { openModuleRoute } from "../../widget-nav";

export const TEAM_NOW_NAME = "Team now";
export const TEAM_SOLO = "Just you here for now";
export const TEAM_EMPTY = "No one in this team yet";
export const TEAM_NONE = "No one to show yet";
export const TEAM_ERROR = "Couldn't load your team's tasks";
export const INVITE_LABEL = "Invite someone";

/** From this row width, one-line rows are offered (the studio's 560). */
const ONE_LINE_MIN = 560;
/** Room under the rows for the stale line, px. */
const STALE_H = 20;

/** One person as the tile draws them. */
export type TeamNowRow = {
  userId: string;
  /** Their name ("You" when they have none and it's you). */
  name: string;
  isMe: boolean;
  avatarUrl: string | null;
  /** Chat's now line; null when there's nothing to say. */
  now: TeamNow | null;
  /** Tasks' load line ("Focus 2, about 1 h 30 min, 1 waiting"). */
  load: string;
};

const TONE: Record<TeamNowTone, string> = {
  busy: "text-foreground",
  away: "text-subtle-foreground",
  plain: "text-muted-foreground",
};

/** The studio's `teamSolo`: you, and a dashed someone beside you. */
const TEAM_SOLO_DRAWING = (
  <>
    <g
      className={ILL_LINE}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="38" cy="26" r="11" />
      <path d="M16 64a22 22 0 0 1 44 0" />
    </g>
    <g
      className={ILL_DETAIL}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeDasharray="3 3"
    >
      <circle cx="68" cy="30" r="8" />
      <path d="M56 62a14 14 0 0 1 24 0" />
    </g>
  </>
);

/** Their tasks: yours are My tasks; anyone else's land on All (Tasks has no per-person place yet). */
export function openPersonTasks(row: Pick<TeamNowRow, "isMe">): void {
  openModuleRoute("/tasks", { place: row.isMe ? "mine" : "all" });
}

/** The now line's words; the "until" part never gives way, a task title does. */
function NowWords({ now, className }: { now: TeamNow; className?: string }) {
  return (
    <span
      data-team-now=""
      className={cn(
        "flex min-w-0 items-center gap-1 overflow-hidden tabular-nums",
        TONE[now.tone],
        className,
      )}
    >
      <span className="min-w-0 truncate">{now.text}</span>
      {now.tail ? <Keep>{now.tail}</Keep> : null}
    </span>
  );
}

/** The name; you read "Maciej Grzywacz (you)" (MOD-137), and a long name gives way before "(you)". */
function Name({ row, className }: { row: TeamNowRow; className?: string }) {
  return (
    <span className={cn("flex min-w-0 text-base text-foreground", className)}>
      <span className="min-w-0 truncate">{row.name}</span>
      {row.isMe && row.name !== "You" ? (
        <span className="shrink-0 whitespace-pre text-muted-foreground"> (you)</span>
      ) : null}
    </span>
  );
}

type RowProps = {
  row: TeamNowRow;
  variant: RowVariant;
  /** Draw the hover state (a story, or the frame's hover picture). */
  hover?: boolean;
  /** The row the tile was clicked on (H26 a). */
  highlight?: boolean;
  onOpen: (row: TeamNowRow) => void;
};

/** One person: the name, then the now line and the load. */
export function TeamPersonRow({ row, variant, hover, highlight, onOpen }: RowProps) {
  const rowClick = useRowClick();
  const nowText = row.now ? [row.now.text, row.now.tail].filter(Boolean).join(" ") : "";
  const label = [row.isMe && row.name !== "You" ? `${row.name} (you)` : row.name, nowText, row.load]
    .filter(Boolean)
    .join(", ");
  const chevron = (
    <ChevronRight
      aria-hidden
      className={cn(
        "size-3.5 shrink-0 text-muted-foreground",
        hover ? "block" : "hidden group-focus-within:block group-hover:block",
      )}
    />
  );
  return (
    <TileRow
      height={variant.height}
      label={label}
      onClick={rowClick(row.userId, () => onOpen(row))}
      className={cn("group gap-3.5", highlight ? "bg-state-active" : hover && "bg-state-hover")}
    >
      {variant.lines === 1 ? (
        <>
          <PersonAvatar name={row.name} id={row.userId} src={row.avatarUrl} size="sm" />
          <span data-person={row.userId} className="flex min-w-0 flex-1 items-center gap-3">
            <Name row={row} className="flex-1" />
            {row.now ? <NowWords now={row.now} className="max-w-1/3 text-xs" /> : null}
            <span
              data-team-load=""
              className="max-w-2/5 min-w-0 truncate text-right text-xs text-muted-foreground tabular-nums"
            >
              {row.load}
            </span>
          </span>
        </>
      ) : (
        <>
          <span className="flex h-10 shrink-0 items-start">
            <PersonAvatar name={row.name} id={row.userId} src={row.avatarUrl} size="sm" />
          </span>
          <span data-person={row.userId} className="grid min-w-0 flex-1">
            <Name row={row} className="leading-5" />
            <span className="flex h-5 min-w-0 items-center gap-1.5 overflow-hidden text-xs">
              {row.now ? <NowWords now={row.now} className="max-w-3/5 shrink" /> : null}
              <span
                data-team-load=""
                className={cn(
                  "min-w-0 flex-1 basis-0 truncate text-subtle-foreground",
                  row.now && "ml-1",
                )}
              >
                {row.load}
              </span>
            </span>
          </span>
        </>
      )}
      {chevron}
    </TileRow>
  );
}

function StaleLine({ stale }: { stale?: ReactNode }) {
  return stale ? <div className="flex h-5 shrink-0 items-end">{stale}</div> : null;
}

type ListProps = {
  rows: readonly TeamNowRow[];
  /** The tile's name, for "Team now, 7 more" when the title row is hidden. */
  name: string;
  stale?: ReactNode;
  /** Index of the row drawn hovered (stories; the frame's hover picture). */
  hoverRow?: number;
  onOpen: (row: TeamNowRow) => void;
};

/** A list from the top: the richest rows that fit everyone, else whole rows and "N more". */
function Rows({ rows, name, stale, hoverRow, onOpen }: ListProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const one: RowVariant = { lines: 1, height: heights.one };
  const two: RowVariant = { lines: 2, height: heights.two };
  const room = layout.inner.height - (stale ? STALE_H : 0);
  const variants = layout.inner.width >= ONE_LINE_MIN ? [two, one] : [two];
  let fit = fitRows(rows.length, room, variants);
  // Not even one two-line row fits beside the more line: one-line rows instead.
  if (fit.shown === 0 && rows.length > 0) fit = fitRows(rows.length, room, [one]);
  const shown = rows.slice(0, Math.max(fit.shown, Math.min(1, rows.length)));
  return (
    <TileList>
      {shown.map((row, i) => (
        <TeamPersonRow
          key={row.userId}
          row={row}
          variant={fit.variant}
          hover={hoverRow === i}
          onOpen={onOpen}
        />
      ))}
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : name} />
    </TileList>
  );
}

/** From 1700 px inside: two columns of two-line rows. */
function Columns({ rows, name, stale, hoverRow, onOpen }: ListProps) {
  const layout = useTileLayout();
  const heights = useRowHeights();
  const two: RowVariant = { lines: 2, height: heights.two };
  const room = layout.inner.height - (stale ? STALE_H : 0);
  const fit = fitRows(rows.length, room, [two], { columns: 2 });
  if (fit.shown === 0) return <Rows rows={rows} name={name} stale={stale} onOpen={onOpen} />;
  // Everyone fits: halves. Else the first column fills, the second takes the rest.
  const perColumn =
    fit.more === 0
      ? Math.ceil(fit.shown / 2)
      : Math.max(1, Math.floor((room - MORE_LINE_H) / two.height));
  const shown = rows.slice(0, fit.shown);
  const column = (part: readonly TeamNowRow[], offset: number) => (
    <div className="flex min-w-0 flex-1 flex-col">
      {part.map((row, i) => (
        <TeamPersonRow
          key={row.userId}
          row={row}
          variant={two}
          hover={hoverRow === i + offset}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
  return (
    <TileList>
      <div data-team-columns="" className="flex shrink-0 gap-10">
        {column(shown.slice(0, perColumn), 0)}
        {column(shown.slice(perColumn), perColumn)}
      </div>
      <StaleLine stale={stale} />
      <MoreLine count={fit.more} name={layout.title ? undefined : name} />
    </TileList>
  );
}

/** Just you, nobody in the picked team, or nobody to show: quiet words and a drawing, no full stop. */
export function TeamNowEmpty({
  solo,
  team = false,
  onInvite,
}: {
  solo: boolean;
  /** A team is picked. */
  team?: boolean;
  /** Invite someone; absent for those who may not invite. */
  onInvite?: () => void;
}) {
  return (
    <WidgetState
      kind="empty"
      title={solo ? TEAM_SOLO : team ? TEAM_EMPTY : TEAM_NONE}
      illustration={TEAM_SOLO_DRAWING}
      action={
        solo && onInvite ? (
          <Button size="sm" variant="secondary" onClick={onInvite}>
            <Plus />
            <Keep>{INVITE_LABEL}</Keep>
          </Button>
        ) : undefined
      }
    />
  );
}

export type TeamNowBodyProps = {
  /** The people, shaped. */
  rows: readonly TeamNowRow[];
  /** The picked team's name: the title, with the people icon. */
  teamName?: string | null;
  /** Just you in the workspace. */
  solo?: boolean;
  /** Invite someone (solo); absent for those who may not invite. */
  onInvite?: () => void;
  /** "Updated 10:31" when the last read failed. */
  stale?: ReactNode;
  hoverRow?: number;
  /** Open a person's tasks (⌘-click, or a click in the expanded view). */
  onOpen?: (row: TeamNowRow) => void;
};

/** Team now's tile, drawn from shaped rows: pure, for stories and tests. */
export function TeamNowBody({
  rows,
  teamName,
  solo = false,
  onInvite,
  stale,
  hoverRow,
  onOpen = openPersonTasks,
}: TeamNowBodyProps) {
  const layout = useTileLayout();
  const name = teamName ?? TEAM_NOW_NAME;
  const icon = teamName ? <UsersRound aria-hidden className="size-3.5 shrink-0" /> : undefined;
  if (solo || rows.length === 0) {
    return (
      <Tile name={name} icon={icon}>
        <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
          <div className="min-h-0 flex-1">
            <TeamNowEmpty solo={solo} team={Boolean(teamName)} onInvite={onInvite} />
          </div>
          <StaleLine stale={stale} />
        </div>
      </Tile>
    );
  }
  const props = { rows, name, stale, hoverRow, onOpen };
  return (
    <Tile name={name} icon={icon}>
      {layout.columns === 2 ? <Columns {...props} /> : <Rows {...props} />}
    </Tile>
  );
}

// ── Data ────────────────────────────────────────────────────────────────────

const NONE: never[] = [];

/** Open Settings on Members & access, where invites are made. */
export function inviteSomeone(): void {
  dispatchOpenSettings({ section: "access" });
}

/** The people for this tile: Tasks' load over the reader's copy, with Chat's now line. */
export function useTeamNow(widget: WidgetInstance) {
  const tasks = useDashboardSource("tasks");
  const taskQueue = useDashboardSource("taskQueue");
  const taskWaiting = useDashboardSource("taskWaiting");
  const workspaceId = useDashboardSource("workspaceId");
  const workspace = useContext(WorkspaceContext);
  const members = workspace?.members ?? NONE;
  const { userId } = useAuth();
  const { weekStartsOn } = useTimeRegion();
  const today = useToday();
  // Chat's hook, registered before this chunk's first render (team-now-lazy.tsx).
  const useNowOf = teamNowHook();
  const nowOf = useNowOf(workspaceId);

  const teamId = typeof widget.config.teamId === "string" ? widget.config.teamId : null;
  const teams = tasks.data.teams ?? NONE;
  const teamMembers = tasks.data.teamMembers ?? NONE;

  const people = useMemo<TeamPerson[]>(
    () =>
      members
        .filter((m) => m.isActive && !m.removedAt)
        .map((m) => ({
          userId: m.userId,
          name: m.displayName?.trim() || null,
          avatarUrl: m.avatarUrl,
          canTakeTasks: canBeAssignee(m.perms),
        })),
    [members],
  );
  const waitingTaskIds = useMemo(
    () => new Set(taskWaiting.data.map((w) => w.taskId)),
    [taskWaiting.data],
  );
  const load = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    const weekEnd = reportRange(
      "this_week",
      new Date(y ?? 0, (m ?? 1) - 1, d ?? 1),
      weekStartsOn,
    ).to;
    return teamLoad({
      tasks: tasks.data.tasks,
      queue: taskQueue.data,
      waitingTaskIds,
      people,
      teamMembers,
      teamIds: teams.map((t) => t.id),
      teamId,
      me: userId,
      weekEnd,
    });
  }, [
    today,
    weekStartsOn,
    tasks.data.tasks,
    taskQueue.data,
    waitingTaskIds,
    people,
    teamMembers,
    teams,
    teamId,
    userId,
  ]);
  const rows = useMemo<TeamNowRow[]>(
    () =>
      load.rows.map((r) => ({
        userId: r.userId,
        name: r.name ?? (r.isMe ? "You" : "Member"),
        isMe: r.isMe,
        avatarUrl: r.avatarUrl,
        now: nowOf(r.userId),
        load: loadLine(r),
      })),
    [load.rows, nowOf],
  );
  const team = teamId ? teams.find((t) => t.id === teamId) : undefined;
  const canInvite =
    workspace?.selectedWorkspace?.role === "owner" ||
    (workspace?.myPerms ?? NONE).includes("ws.invite");
  // The member list always holds me once it's read: until then (or when the
  // read failed) the tile waits quietly rather than say "Just you".
  const membersRead = userId !== null && members.some((m) => m.userId === userId);
  const source = useMemo(
    () => (membersRead ? tasks : { ...tasks, loading: true, error: false, updatedAt: null }),
    [membersRead, tasks],
  );
  return {
    rows,
    source,
    teamName: team?.name ?? null,
    // Just you in the workspace (a picked team with nobody in it says so instead).
    solo: !team && people.filter((p) => p.userId !== userId).length === 0,
    onInvite: canInvite ? inviteSomeone : undefined,
  };
}

/** The Home tile: shaped data through the tasks source's states. */
export function TeamNowWidget({ widget }: WidgetComponentProps) {
  const { rows, source, teamName, solo, onInvite } = useTeamNow(widget);
  return (
    <SourceGate
      source={source}
      tile={{ name: teamName ?? TEAM_NOW_NAME }}
      isEmpty={false}
      empty={{ title: TEAM_EMPTY }}
      errorTitle={TEAM_ERROR}
    >
      {(stale) => (
        <TeamNowBody
          rows={rows}
          teamName={teamName}
          solo={solo}
          onInvite={onInvite}
          stale={stale}
        />
      )}
    </SourceGate>
  );
}
