// Live in the bottom bar's centre (specs/live-capsules.md, LC-1; dock and
// island DI3.6 c, DI20 a): one filled capsule per live thing, in the fixed
// order of `features/live/live-model.ts`, each opening its own card upward
// (DI3.7 a). While a mode holds the centre they go compact beside its row
// (DI3.5 a) and still open their cards.
//
// The Offline, Focus and Soundspace capsules replace the top bar's sync
// status, Focus timer and Soundspace chip (DI3.1); LC-2 adds the next meeting
// (the rule is features/live/live-meeting.ts) and your agents. The row is
// presentational (stories and tests drive it with plain data); `LiveCapsules`
// reads the engines. The cards (live-cards.tsx) load when one first opens, so
// the app's first load stays small.

import {
  Bot,
  Calendar,
  CloudOff,
  Coffee,
  type LucideIcon,
  Pause,
  RefreshCw,
  Timer,
  Users,
} from "lucide-react";
import { Component, lazy, type ReactNode, Suspense, useEffect, useMemo, useState } from "react";

import { formatAwaySpan } from "../../features/focus/away-copy";
import { type FocusTimerView, useFocusTimer } from "../../features/focus/timer";
import { useFullAwayPromptShown } from "../../features/focus/ui/away-prompt";
import { useAgentsSeen } from "../../features/live/agents-seen";
import { type LiveAgentRow, liveAgents, quietedByOpening } from "../../features/live/live-agents";
import type { LiveMeetingNow } from "../../features/live/live-meeting";
import {
  type LiveCapsule,
  liveCapsules,
  type LiveIcon,
  type LiveKind,
} from "../../features/live/live-model";
import type {
  FocusInput,
  MeetingInput,
  OfflineInput,
  SoundspaceInput,
} from "../../features/live/live-words";
import { useLiveMeeting } from "../../features/live/use-live-meeting";
import { useWaitedLong } from "../../features/live/use-waited-long";
import { voiceCount } from "../../features/soundspace/model";
import { type PlaybackSnapshot, useSoundspacePlayback } from "../../features/soundspace/store";
import { useMarkBottomBarSurface } from "../../lib/bottom-bar-presence";
import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import { useStoreSnapshot, useWorkspaceStore } from "../../lib/sync/react";
import { cn } from "../../lib/utils";
import { useAuth } from "../../providers/auth-provider";
import { useWorkspace } from "../../providers/workspace-provider";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { LiveCard, OfflineLiveCard } from "./live-card";

// The Focus and Soundspace cards render only while open: their code loads
// the first time one does, or as soon as something is live (preloaded below).
// The Offline card is in the main bundle (live-card.tsx): it must open offline.
// React.lazy remembers a failed load: after one (opened offline), the
// boundary below swaps in fresh loaders so the next open tries again.
function lazyCards() {
  return {
    Meeting: lazy(() => import("./live-cards").then((m) => ({ default: m.MeetingCardLive }))),
    Focus: lazy(() => import("./live-cards").then((m) => ({ default: m.FocusCardLive }))),
    Agents: lazy(() => import("./live-cards").then((m) => ({ default: m.AgentsLiveCard }))),
    Soundspace: lazy(() => import("./live-cards").then((m) => ({ default: m.SoundspaceCardLive }))),
  };
}
let cards = lazyCards();

// ── The capsule ───────────────────────────────────────────────────────────────

const GLYPHS: Record<Exclude<LiveIcon, "bars">, LucideIcon> = {
  "cloud-off": CloudOff,
  sync: RefreshCw,
  timer: Timer,
  cup: Coffee,
  pause: Pause,
  calendar: Calendar,
  people: Users,
  bot: Bot,
};

/** Soundspace's three bars, moving while a mix plays (still under reduce motion). */
function Bars({ moving }: { moving: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-2.5 w-icon-sm items-end justify-center gap-px",
        moving && "soundspace-eq",
      )}
    >
      {[0, 1, 2].map((i) => (
        <i
          key={i}
          className={cn("block h-full w-0.5 rounded-full bg-current", !moving && "scale-y-50")}
        />
      ))}
    </span>
  );
}

function CapsuleGlyph({ capsule }: { capsule: LiveCapsule }) {
  const tone = capsule.tone === "warning" ? "text-warning" : "text-muted-foreground";
  if (capsule.icon === "bars") {
    return (
      <span className={tone}>
        <Bars moving={capsule.moving} />
      </span>
    );
  }
  const Glyph = GLYPHS[capsule.icon];
  return <Glyph aria-hidden className={cn("size-icon-sm shrink-0", tone)} />;
}

type CapsuleProps = React.ComponentProps<"button"> & { capsule: LiveCapsule; compact?: boolean };

/**
 * A filled tile on the 32 px control rung (DI20 a): the secondary-button fill,
 * one step brighter on hover or while its card is open. Compact keeps the
 * icon and a number or clock, no words.
 */
export function LiveCapsuleButton({ capsule, compact = false, className, ...props }: CapsuleProps) {
  const warning = capsule.tone === "warning";
  return (
    <button
      type="button"
      data-live={capsule.kind}
      data-compact={compact || undefined}
      aria-label={capsule.spoken}
      className={cn(
        "inline-flex h-(--ctrl-h) min-w-0 shrink-0 items-center gap-2 rounded-md bg-state-active text-sm whitespace-nowrap text-foreground",
        "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active-hover aria-expanded:bg-state-active-hover",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        compact ? "px-2" : "px-3",
        className,
      )}
      {...props}
    >
      <CapsuleGlyph capsule={capsule} />
      {capsule.dot ? (
        <span
          aria-hidden
          data-slot="live-dot"
          className="size-1.5 shrink-0 rounded-full bg-warning"
        />
      ) : null}
      {compact ? (
        capsule.compact ? (
          <span className={cn("tabular-nums", warning && "text-warning")}>{capsule.compact}</span>
        ) : null
      ) : (
        <>
          {capsule.lead ? (
            <span className="tabular-nums text-muted-foreground">{capsule.lead}</span>
          ) : null}
          {capsule.trail ? (
            // The title truncates; the time after it never does.
            <span className="flex min-w-0 items-baseline gap-1">
              <span className="max-w-48 truncate">{capsule.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{capsule.trail}</span>
            </span>
          ) : (
            <span className="max-w-48 truncate">{capsule.label}</span>
          )}
        </>
      )}
    </button>
  );
}

// ── The row ───────────────────────────────────────────────────────────────────

export interface LiveItem {
  capsule: LiveCapsule;
  /** The card's content; mounted only while it's open. */
  card: ReactNode;
}

/**
 * The capsules, 6 px apart, each opening its card upward from where it sits.
 * Nothing live renders nothing (no placeholder).
 */
export function LiveCapsuleRow({
  items,
  compact = false,
  open,
  onOpenChange,
}: {
  items: readonly LiveItem[];
  compact?: boolean;
  open: LiveKind | null;
  onOpenChange: (kind: LiveKind | null) => void;
}) {
  // A card opens upward into the toasts' spot: they step under it while it's open.
  useMarkBottomBarSurface(open !== null && items.length > 0);
  if (items.length === 0) return null;
  return (
    <fieldset
      data-slot="live"
      aria-label="Live"
      className="m-0 flex min-w-0 items-center gap-1.5 border-0 p-0"
    >
      {items.map(({ capsule, card }) => (
        <Popover
          key={capsule.kind}
          open={open === capsule.kind}
          onOpenChange={(next) => onOpenChange(next ? capsule.kind : null)}
        >
          <PopoverTrigger asChild>
            <LiveCapsuleButton capsule={capsule} compact={compact} />
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="center"
            data-live-card={capsule.kind}
            className="w-max min-w-52 max-w-80 p-1"
          >
            {card}
          </PopoverContent>
        </Popover>
      ))}
    </fieldset>
  );
}

// ── Reading the engines ───────────────────────────────────────────────────────

export function focusInputOf(timer: FocusTimerView, awaySpan: string | null): FocusInput {
  return {
    active: timer.active,
    elsewhere: timer.elsewhere,
    running: timer.running,
    timer: timer.timer,
    phase: timer.phase,
    longBreak: timer.longBreak,
    bigClock: timer.bigClock,
    phaseSeconds: timer.phaseSeconds,
    taskId: timer.taskId,
    taskTitle: timer.taskTitle,
    awaySpan,
    unsaved: timer.unsaved,
  };
}

export function soundspaceInputOf(pb: PlaybackSnapshot): SoundspaceInput | null {
  if (!pb.ownerId || !pb.scene || voiceCount(pb.scene) === 0) return null;
  return { mixName: pb.scene.mixName, playing: pb.playing };
}

function sameOccurrence(a: LiveMeetingNow, b: LiveMeetingNow | null): boolean {
  return !!b && a.event.id === b.event.id && a.startMs === b.startMs;
}

export function meetingInputOf(m: LiveMeetingNow): MeetingInput {
  return { title: m.event.title, startMs: m.startMs, endMs: m.endMs, nowMs: m.nowMs };
}

/** Open a task, note or event the way every linked row does (lib/entity-open.ts). */
export function openEntity(type: "task" | "note" | "event", id: string): void {
  window.dispatchEvent(new CustomEvent(ENTITY_OPEN_EVENT, { detail: { type, id } }));
}

/** A card whose code couldn't load (offline, a chunk gone) says so in place. */
class CardBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    cards = lazyCards();
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <LiveCard
        head={{
          title: "Couldn't open this",
          meta: "Try again when you're back online.",
          progress: null,
        }}
      />
    );
  }
}

function LazyCard({ children }: { children: ReactNode }) {
  return (
    <CardBoundary>
      <Suspense fallback={null}>{children}</Suspense>
    </CardBoundary>
  );
}

/**
 * Live, read from the engines: the shared Tasks store's sync state and your
 * agents' sessions, the next meeting on your calendar, the Focus session
 * (here or on another device) and the loaded Soundspace.
 */
export function LiveCapsules({ compact = false }: { compact?: boolean }) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId, modulePermissions } = useWorkspace();
  const tasksAccess = modulePermissions.tasks !== "none";
  const store = useWorkspaceStore(runtime, userId, selectedWorkspaceId, tasksAccess);
  const snap = useStoreSnapshot(store);
  const timer = useFocusTimer();
  const awayAskedThere = useFullAwayPromptShown();
  const pb = useSoundspacePlayback();
  const meetingNow = useLiveMeeting({
    runtime,
    workspaceId: selectedWorkspaceId,
    me: userId,
    enabled: modulePermissions.calendar !== "none",
  });
  const [seen, markSeen] = useAgentsSeen(userId);
  const [open, setOpen] = useState<LiveKind | null>(null);
  const close = () => setOpen(null);

  // A meeting that ends while its card is open keeps its capsule and card
  // until the card closes (Edge cases).
  // Back to back, an open card keeps the meeting it opened on.
  const [heldMeeting, setHeldMeeting] = useState<LiveMeetingNow | null>(null);
  const cardOpen = open === "meeting" && !!heldMeeting;
  if (
    meetingNow &&
    meetingNow !== heldMeeting &&
    (!cardOpen || sameOccurrence(meetingNow, heldMeeting))
  ) {
    setHeldMeeting(meetingNow);
  }
  const meeting = cardOpen ? heldMeeting : meetingNow;

  const tasks = snap.bundle.tasks;
  const taskById = useMemo(
    () => new Map(tasks.filter((t) => !t.deletedAt).map((t) => [t.id, t])),
    [tasks],
  );
  const agents =
    store && tasksAccess
      ? liveAgents(snap.agentSessions ?? [], {
          me: userId,
          taskOf: (id) => taskById.get(id),
          seen,
        })
      : null;

  // No store: the empty snapshot, nothing pending.
  const waitedLong = useWaitedLong(snap.pending);
  const offline: OfflineInput | null = store
    ? { offline: snap.offline, pending: snap.pending, syncError: snap.syncError, waitedLong }
    : null;
  const away = awayAskedThere ? null : timer.away;
  const capsules = liveCapsules({
    offline,
    meeting: meeting ? meetingInputOf(meeting) : null,
    focus: focusInputOf(timer, away ? formatAwaySpan(away.awaySeconds) : null),
    agents: agents?.counts ?? null,
    soundspace: soundspaceInputOf(pb),
  });

  // A row opens its task in the right panel; Ready and Failed quiet once opened.
  const openAgent = (row: LiveAgentRow) => {
    close();
    if (quietedByOpening(row.state)) markSeen(row.seenKey);
    openEntity("task", row.taskId);
  };

  // A capsule that went while its card was open leaves no open card behind:
  // it would pop open by itself the next time that thing goes live.
  if (open && !capsules.some((c) => c.kind === open)) setOpen(null);

  // Something is live: fetch the cards' code now, while the network is there.
  const anyLive = capsules.length > 0;
  useEffect(() => {
    if (anyLive) void import("./live-cards");
  }, [anyLive]);

  const cardOf = (kind: LiveKind): ReactNode => {
    switch (kind) {
      case "offline":
        return offline ? (
          <OfflineLiveCard input={offline} onTryNow={() => void store?.reload()} />
        ) : null;
      case "meeting":
        return meeting ? (
          <LazyCard>
            <cards.Meeting meeting={meeting} close={close} />
          </LazyCard>
        ) : null;
      case "focus":
        return (
          <LazyCard>
            <cards.Focus timer={timer} store={store} snap={snap} close={close} />
          </LazyCard>
        );
      case "agents":
        return agents ? (
          <LazyCard>
            <cards.Agents agents={agents} onOpen={openAgent} />
          </LazyCard>
        ) : null;
      case "soundspace":
        return (
          <LazyCard>
            <cards.Soundspace pb={pb} />
          </LazyCard>
        );
      default:
        return null;
    }
  };

  return (
    <LiveCapsuleRow
      items={capsules.map((capsule) => ({ capsule, card: cardOf(capsule.kind) }))}
      compact={compact}
      open={open}
      onOpenChange={setOpen}
    />
  );
}
