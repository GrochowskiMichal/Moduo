// The Live capsules' cards (LC-1; round 5, frame 2): the one floating-surface
// recipe with menu rows, each card the thing's name, one quiet meta line, then
// its rows. Loaded the first time a card opens (live-capsules.tsx).

import { isOpenTask } from "@contracts/vocabularies";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  ExternalLink,
  type LucideIcon,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { formatAwaySpan } from "../../features/focus/away-copy";
import { type FocusTimerView, toggleFocusPause } from "../../features/focus/timer";
import { FocusAwayPrompt, useFullAwayPromptShown } from "../../features/focus/ui/away-prompt";
import { requestFocusView } from "../../features/focus/view-request";
import {
  focusCard,
  type FocusInput,
  type LiveCardHead,
  offlineCard,
  type OfflineInput,
  soundspaceCard,
  type SoundspaceInput,
} from "../../features/live/live-words";
import { nextMixScene } from "../../features/soundspace/model";
import {
  pauseSoundspace,
  type PlaybackSnapshot,
  playSoundspace,
} from "../../features/soundspace/store";
import { finishOutsideTasks } from "../../features/tasks/check-off";
import { focusLineup } from "../../features/tasks/focus-screen";
import type { Task } from "../../features/tasks/model";
import { queueEntriesOf } from "../../features/tasks/queue";
import type { StoreSnapshot, WorkspaceStore } from "../../lib/sync/store";
import { undoToast } from "../../lib/undo-toast";
import { cn } from "../../lib/utils";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";
import { Progress } from "../ui/progress";
import { focusInputOf, soundspaceInputOf } from "./live-capsules";

// ── The card ──────────────────────────────────────────────────────────────────

/** A card's head: the thing's name, one quiet meta line, a thin progress line. */
export function LiveCard({ head, children }: { head: LiveCardHead; children?: ReactNode }) {
  return (
    <div className="flex flex-col">
      <div className="px-2 pt-2 pb-1.5">
        <div className="truncate text-sm font-medium text-foreground">{head.title}</div>
        <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">{head.meta}</div>
      </div>
      {head.progress ? (
        <Progress
          size="sm"
          value={head.progress.value}
          max={head.progress.max}
          label="Time through this block"
          className="mx-2 mt-1 mb-2 w-auto"
        />
      ) : null}
      {children}
    </div>
  );
}

/** One menu row inside a card (the floating surface's row recipe). */
export function LiveCardRow({
  icon: Glyph,
  onSelect,
  disabled,
  children,
}: {
  icon: LucideIcon;
  onSelect: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-popover-foreground",
        "transition-colors duration-(--motion-fade) ease-(--ease-out) outline-none hover:bg-state-active focus-visible:bg-state-active",
        "disabled:pointer-events-none disabled:opacity-50",
      )}
    >
      <Glyph aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}

// ── The cards, presentational ─────────────────────────────────────────────────

export function OfflineLiveCard({
  input,
  onTryNow,
}: {
  input: OfflineInput;
  onTryNow: () => void;
}) {
  return (
    <LiveCard head={offlineCard(input)}>
      <LiveCardRow icon={RefreshCw} onSelect={onTryNow}>
        Try now
      </LiveCardRow>
    </LiveCard>
  );
}

export function FocusLiveCard({
  input,
  away,
  nextTitle,
  onToggle,
  onDone,
  onOpenFocus,
}: {
  input: FocusInput;
  /** The "while you were away" question, asked here instead of the rows. */
  away?: ReactNode;
  /** The task Done moves on to (null: the session ends with it). */
  nextTitle: string | null;
  onToggle: () => void;
  /** Absent when Done can't run from here (another workspace, read-only). */
  onDone?: () => void;
  onOpenFocus: () => void;
}) {
  const open = (
    <LiveCardRow icon={ExternalLink} onSelect={onOpenFocus}>
      Open in Focus
    </LiveCardRow>
  );
  if (!input.active) return <LiveCard head={focusCard(input)}>{open}</LiveCard>;
  if (away) {
    return (
      <LiveCard head={focusCard(input)}>
        <div className="px-2 pb-1">{away}</div>
        {open}
      </LiveCard>
    );
  }
  return (
    <LiveCard head={focusCard(input)}>
      <LiveCardRow icon={input.running ? Pause : Play} onSelect={onToggle}>
        {input.running ? "Pause" : "Resume"}
      </LiveCardRow>
      {onDone ? (
        <LiveCardRow icon={Check} onSelect={onDone}>
          {nextTitle ? `Done, next: ${nextTitle}` : "Done"}
        </LiveCardRow>
      ) : null}
      {open}
    </LiveCard>
  );
}

export function SoundspaceLiveCard({
  input,
  onToggle,
  onNextMix,
}: {
  input: SoundspaceInput;
  onToggle: () => void;
  onNextMix: () => void;
}) {
  return (
    <LiveCard head={soundspaceCard(input)}>
      <LiveCardRow icon={input.playing ? Pause : Play} onSelect={onToggle}>
        {input.playing ? "Pause" : "Play"}
      </LiveCardRow>
      <LiveCardRow icon={SkipForward} onSelect={onNextMix}>
        Next mix
      </LiveCardRow>
    </LiveCard>
  );
}

// ── The cards, live ──────────────────────────────────────────────────────────

/** The task after the session's in my line-up, and the session's own task (open, saved). */
function doneAndNext(
  snap: StoreSnapshot,
  userId: string | null,
  taskId: string,
): { task: Task; next: Task | null; lineup: string[] } | null {
  if (!snap.loaded) return null;
  const byId = new Map(snap.bundle.tasks.filter((t) => !t.deletedAt).map((t) => [t.id, t]));
  const task = byId.get(taskId);
  if (!task || !isOpenTask(task)) return null;
  const lineup = queueEntriesOf(snap.queue, userId).map((e) => e.taskId);
  const queued = lineup.map((id) => byId.get(id)).filter((t): t is Task => t !== undefined);
  const inFlight = new Set(snap.waiting.map((w) => w.taskId));
  const { upNext } = focusLineup(queued, task, inFlight);
  return { task, next: upNext.find((t) => !t.id.startsWith("tmp-")) ?? null, lineup };
}

/** The Focus card, live: Pause, Done and next, Open in Focus, the away question. */
export function FocusCardLive({
  timer,
  store,
  snap,
  close,
}: {
  timer: FocusTimerView;
  store: WorkspaceStore | null;
  snap: StoreSnapshot;
  close: () => void;
}) {
  const navigate = useNavigate();
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId, modulePermissions } = useWorkspace();
  const awayAskedThere = useFullAwayPromptShown();
  const away = awayAskedThere ? null : timer.away;
  const input = focusInputOf(timer, away ? formatAwaySpan(away.awaySeconds) : null);

  const canEdit = modulePermissions.tasks === "edit" || modulePermissions.tasks === "admin";
  const here = !!timer.taskId && timer.workspaceId === selectedWorkspaceId;
  const plan = canEdit && here && timer.taskId ? doneAndNext(snap, userId, timer.taskId) : null;

  const openFocus = () => {
    close();
    requestFocusView();
    void navigate({ to: "/tasks" });
  };
  // Finishing takes it out of my Focus; the run follower (FocusRunFollower)
  // moves the session to the next task, or ends it, and counts it done.
  const done =
    plan && store && runtime && selectedWorkspaceId
      ? () => {
          close();
          void finishOutsideTasks({
            store,
            tasks: runtime.tasks,
            workspaceId: selectedWorkspaceId,
            task: plan.task,
            copy: snap.bundle.tasks,
            lineupBefore: plan.lineup,
            sayLone: true,
          }).catch(() => toast.error("Couldn’t complete that task."));
        }
      : undefined;

  return (
    <FocusLiveCard
      input={input}
      away={away ? <FocusAwayPrompt away={away} compact /> : null}
      nextTitle={plan?.next?.title.trim() || (plan?.next ? "Untitled" : null)}
      onToggle={() => toggleFocusPause()}
      onDone={done}
      onOpenFocus={openFocus}
    />
  );
}

export function SoundspaceCardLive({ pb }: { pb: PlaybackSnapshot }) {
  const input = soundspaceInputOf(pb);
  const { ownerId, scene } = pb;
  if (!input || !ownerId || !scene) return null;
  return (
    <SoundspaceLiveCard
      input={input}
      onToggle={() => (pb.playing ? pauseSoundspace() : playSoundspace(ownerId, scene))}
      onNextMix={() => {
        // A hand-built space would be gone: Undo brings it back (the widget follows).
        const next = nextMixScene(scene);
        playSoundspace(ownerId, next);
        undoToast(`Playing ${next.mixName ?? "Soundspace"}`, {
          onUndo: () => playSoundspace(ownerId, scene),
        });
      }}
    />
  );
}
