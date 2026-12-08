// The Live capsules' cards (LC-1; round 5, frame 2): the one floating-surface
// recipe with menu rows, each card the thing's name, one quiet meta line, then
// its rows. Loaded the first time a card opens (live-capsules.tsx).

import { type AgentSessionState, isOpenTask } from "@contracts/vocabularies";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Check,
  ExternalLink,
  FilePlus,
  FileText,
  ListChecks,
  Pause,
  Play,
  SkipForward,
  Video,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";

import { dayPrep } from "../../features/calendar/day-prep";
import { formatAwaySpan } from "../../features/focus/away-copy";
import { type FocusTimerView, takeOverFocus, toggleFocusPause } from "../../features/focus/timer";
import { FocusAwayPrompt, useFullAwayPromptShown } from "../../features/focus/ui/away-prompt";
import { requestFocusView } from "../../features/focus/view-request";
import type { LiveAgentRow, LiveAgents } from "../../features/live/live-agents";
import type { LiveMeetingNow } from "../../features/live/live-meeting";
import {
  focusCard,
  type FocusInput,
  meetingCard,
  type MeetingInput,
  meetingPeople,
  soundspaceCard,
  type SoundspaceInput,
} from "../../features/live/live-words";
import { newLinkedNoteLinkArgs, selectLinkedNotes } from "../../features/notes/linked-notes";
import { nextMixScene } from "../../features/soundspace/model";
import {
  getSoundspaceSnapshot,
  pauseSoundspace,
  type PlaybackSnapshot,
  playSoundspace,
  syncSoundspace,
} from "../../features/soundspace/store";
import { linkWords } from "../../features/spine/agent-session";
import { useEntityHub } from "../../features/spine/hooks/use-entity-hub";
import { finishOutsideTasks } from "../../features/tasks/check-off";
import { focusLineup } from "../../features/tasks/focus-screen";
import type { Task } from "../../features/tasks/model";
import { queueEntriesOf } from "../../features/tasks/queue";
import type { StoreSnapshot, WorkspaceStore } from "../../lib/sync/store";
import { undoToast } from "../../lib/undo-toast";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";
import { Progress } from "../ui/progress";
import { focusInputOf, meetingInputOf, openEntity, soundspaceInputOf } from "./live-capsules";
import { LiveCard, LiveCardRow } from "./live-card";

// ── The cards, presentational ─────────────────────────────────────────────────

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
  const head = focusCard(input);
  const line = head.progress ? (
    <Progress
      size="sm"
      value={head.progress.value}
      max={head.progress.max}
      label="Time through this block"
      className="mx-2 mt-1 mb-2 w-auto"
    />
  ) : null;
  if (!input.active)
    return (
      <LiveCard head={head} progress={line}>
        {open}
      </LiveCard>
    );
  if (away) {
    return (
      <LiveCard head={head} progress={line}>
        <div className="px-2 pb-1">{away}</div>
        {open}
      </LiveCard>
    );
  }
  return (
    <LiveCard head={head} progress={line}>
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
export function doneAndNext(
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
          // Run on another device: take it over first (as Pause does), so this
          // device's run follower moves it on and counts it done.
          if (timer.elsewhere) takeOverFocus();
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
          onUndo: () => {
            // Only while that mix is still the one loaded here; playing or
            // paused stays as it is now.
            const now = getSoundspaceSnapshot();
            if (now.ownerId !== ownerId || now.scene !== next) return;
            if (now.playing) playSoundspace(ownerId, scene);
            else syncSoundspace(ownerId, scene);
          },
        });
      }}
    />
  );
}

// ── Meeting (LC-2) ────────────────────────────────────────────────────────────

function linkedTasks(n: number): string {
  return n === 1 ? "1 linked task" : `${n} linked tasks`;
}

/** "N linked tasks" opens the one task, or the event, where several are listed. */
export function linkedTasksTarget(
  taskIds: readonly string[],
  eventId: string,
): { type: "task" | "event"; id: string } {
  const only = taskIds.length === 1 ? taskIds[0] : undefined;
  return only ? { type: "task", id: only } : { type: "event", id: eventId };
}

/**
 * The Meeting card (round 5, frame 2). Soon: the title, "10:00 to 10:30, in 8
 * min"; Join (with a link), its note (the agenda), linked tasks (one opens
 * itself, more open the event), the people.
 * On: the title, "ends 10:30"; its note (or "Start a note for <title>"),
 * linked tasks, the Join link.
 */
export function MeetingLiveCard({
  input,
  fmt,
  joinUrl,
  notes,
  taskCount,
  people,
  onJoin,
  onOpenNote,
  onOpenTasks,
  onStartNote,
}: {
  input: MeetingInput;
  /** The clock a time is said in (the person's own by default). */
  fmt?: (ms: number) => string;
  joinUrl: string | null;
  /** The notes linked to the event; the first is its note. */
  notes: readonly { id: string; title: string }[];
  taskCount: number;
  /** Everyone on it but you. */
  people: readonly string[];
  onJoin: () => void;
  onOpenNote: (noteId: string) => void;
  /** Opens the one linked task, or the event, where several are listed. */
  onOpenTasks: () => void;
  /** Absent without Notes' edit access. */
  onStartNote?: () => void;
}) {
  const head = meetingCard(input, fmt);
  const on = input.nowMs >= input.startMs;
  const note = notes[0] ?? null;
  const noteRow = note ? (
    <LiveCardRow icon={FileText} onSelect={() => onOpenNote(note.id)}>
      {note.title}
    </LiveCardRow>
  ) : on && onStartNote ? (
    <LiveCardRow icon={FilePlus} onSelect={onStartNote}>
      {`Start a note for ${head.title}`}
    </LiveCardRow>
  ) : null;
  const tasksRow =
    taskCount > 0 ? (
      <LiveCardRow icon={ListChecks} onSelect={onOpenTasks}>
        {linkedTasks(taskCount)}
      </LiveCardRow>
    ) : null;
  const join = (words: string) =>
    joinUrl ? (
      <LiveCardRow icon={Video} onSelect={onJoin}>
        {words}
      </LiveCardRow>
    ) : null;
  const peopleLine = on ? null : meetingPeople(people);
  return (
    <LiveCard head={head}>
      {on ? null : join("Join")}
      {noteRow}
      {tasksRow}
      {on ? join("Join link") : null}
      {peopleLine ? (
        <div className="truncate px-2 pt-1 pb-1.5 text-xs text-muted-foreground">{peopleLine}</div>
      ) : null}
    </LiveCard>
  );
}

/** The Meeting card, live: the event's linked notes, tasks and people (one hub read). */
export function MeetingCardLive({
  meeting,
  close,
}: {
  meeting: LiveMeetingNow;
  close: () => void;
}) {
  const { runtime } = useAuth();
  const { selectedWorkspaceId, modulePermissions } = useWorkspace();
  const { event } = meeting;
  const focus = useMemo(() => ({ type: "event", id: event.id }), [event.id]);
  const hub = useEntityHub(runtime, selectedWorkspaceId, focus);
  const [starting, setStarting] = useState(false);

  const notes = selectLinkedNotes(hub.sections)
    .filter((n) => !n.tombstoned)
    .map((n) => ({ id: n.noteId, title: n.title }));
  const others = (type: string) => {
    const ids = new Set<string>();
    for (const section of hub.sections)
      for (const row of section.rows)
        if (row.other.type === type && !row.tombstoned) ids.add(row.other.id);
    return [...ids];
  };
  const taskIds = others("task");
  const people = dayPrep(event, null).people.map((p) => p.name);

  const ready = hub.status === "ready";
  const canNote =
    ready &&
    (modulePermissions.notes === "edit" || modulePermissions.notes === "admin") &&
    !!runtime &&
    !!selectedWorkspaceId;
  // "Start a note for Standup": a note named for it, linked to the event and
  // to the people already linked to it, then opened.
  const startNote =
    canNote && runtime && selectedWorkspaceId
      ? () => {
          if (starting) return;
          setStarting(true);
          close();
          const title = event.title.trim() || "A meeting";
          void (async () => {
            const note = await runtime.notesV2.create({ workspaceId: selectedWorkspaceId, title });
            const from = [
              { type: "event", id: event.id },
              ...others("contact").map((id) => ({ type: "contact", id })),
            ];
            // The note is made: a link that fails never hides it (a retry
            // would make a second one), it says so and opens anyway.
            await Promise.all(
              from.map((ref) =>
                runtime.spine.createLink({
                  workspaceId: selectedWorkspaceId,
                  ...newLinkedNoteLinkArgs(ref, note),
                  sourceLabel: ref.type === "event" ? title : undefined,
                }),
              ),
            ).catch(() => toast.error(`The note is made but couldn't be linked to ${title}.`));
            openEntity("note", note.id);
          })()
            .catch(() => toast.error("Couldn't start the note."))
            .finally(() => setStarting(false));
        }
      : undefined;

  return (
    <MeetingLiveCard
      input={meetingInputOf(meeting)}
      joinUrl={meeting.joinUrl}
      // Until the links are read, nothing about them: an offer to start a
      // note could make a second one beside the note it already has.
      notes={ready ? notes : []}
      taskCount={ready ? taskIds.length : 0}
      people={people}
      onJoin={() => {
        close();
        if (meeting.joinUrl) window.open(meeting.joinUrl, "_blank", "noopener,noreferrer");
      }}
      onOpenNote={(id) => {
        close();
        openEntity("note", id);
      }}
      onOpenTasks={() => {
        close();
        const target = linkedTasksTarget(taskIds, event.id);
        openEntity(target.type, target.id);
      }}
      onStartNote={startNote}
    />
  );
}

// ── Agents (LC-2) ─────────────────────────────────────────────────────────────

const GROUP_WORDS: Record<AgentSessionState, string> = {
  needs_you: "Needs you",
  failed: "Failed",
  ready: "Ready",
  working: "Working",
};

function AgentRow({ row, onOpen }: { row: LiveAgentRow; onOpen: (row: LiveAgentRow) => void }) {
  const who = row.note ? `${row.agent}: ${row.note}` : row.agent;
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <button
        type="button"
        onClick={() => onOpen(row)}
        className="flex min-w-0 flex-1 flex-col rounded-sm px-2 py-1.5 text-left transition-colors duration-(--motion-fade) ease-(--ease-out) outline-none hover:bg-state-active focus-visible:bg-state-active"
      >
        <span className="truncate text-sm text-popover-foreground">{row.taskTitle}</span>
        <span className="truncate text-xs text-muted-foreground">{who}</span>
      </button>
      {row.link ? (
        <a
          href={row.link.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${linkWords(row.link)}`}
          title={linkWords(row.link)}
          className="grid size-(--ctrl-h) shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) outline-none hover:bg-state-active hover:text-foreground focus-visible:bg-state-active"
        >
          <ArrowUpRight aria-hidden className="size-icon-sm" />
        </a>
      ) : null}
    </div>
  );
}

/**
 * The Agents card (round 5, frame 2): no title; grouped Needs you, Failed,
 * Ready, Working; one row per session (task, agent and its note). A row opens
 * the task; the arrow opens the agent's own link.
 */
export function AgentsLiveCard({
  agents,
  onOpen,
}: {
  agents: LiveAgents;
  onOpen: (row: LiveAgentRow) => void;
}) {
  return (
    <div className="flex max-h-96 flex-col overflow-y-auto scrollbar-thin">
      {agents.groups.map((group) => (
        <div key={group.state} className="flex flex-col">
          <div data-slot="live-group" className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
            {GROUP_WORDS[group.state]}
          </div>
          {group.rows.map((row) => (
            <AgentRow key={row.id} row={row} onOpen={onOpen} />
          ))}
        </div>
      ))}
    </div>
  );
}
