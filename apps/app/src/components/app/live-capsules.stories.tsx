import type { Meta, StoryObj } from "@storybook/react";
import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { type LiveAgents, liveAgents } from "../../features/live/live-agents";
import { liveCapsules, type LiveKind } from "../../features/live/live-model";
import type {
  AgentsInput,
  FocusInput,
  MeetingInput,
  OfflineInput,
  SoundspaceInput,
} from "../../features/live/live-words";
import type { AgentSession } from "../../features/spine/agent-session";
import { IconButton } from "../ui/icon-button";
import { Toaster } from "../ui/sonner";
import { type BottomBarMode, useBottomBarModeOwner } from "./bottom-bar-mode";
import { GlobalBottomBar } from "./global-bottom-bar";
import { LiveCapsuleRow, type LiveItem } from "./live-capsules";
import { OfflineLiveCard } from "./live-card";
import { AgentsLiveCard, FocusLiveCard, MeetingLiveCard, SoundspaceLiveCard } from "./live-cards";

// Live in the bottom bar's centre (LC-1, LC-2): every kind, compact beside a
// mode, and each card. Plain data, no engines: the designer's reference for
// round 5, frames 1 and 2, and round 8's cell lexicon (frame 2).

const OFFLINE: OfflineInput = { offline: true, pending: 2, syncError: null };
const FOCUS: FocusInput = {
  active: true,
  elsewhere: false,
  running: true,
  timer: "pomodoro",
  phase: "work",
  longBreak: false,
  bigClock: 1122,
  phaseSeconds: 1500,
  taskId: "t1",
  taskTitle: "Write the Q4 brief",
  awaySpan: null,
  unsaved: false,
};
const SOUND: SoundspaceInput = { mixName: "Deep focus", playing: true };
const START = new Date(2026, 11, 1, 10, 0).getTime();
const SOON: MeetingInput = {
  title: "Design review",
  startMs: START,
  endMs: START + 30 * 60_000,
  nowMs: START - 8 * 60_000,
};
const ON: MeetingInput = { ...SOON, nowMs: START + 18 * 60_000 };

const session = (over: Partial<AgentSession>): AgentSession => ({
  id: "s",
  workspaceId: "ws",
  taskId: "t1",
  userId: "me",
  agent: "Claude",
  state: "working",
  note: null,
  step: null,
  steps: null,
  links: [],
  earlier: [],
  summaryAt: null,
  summaryPostedAt: null,
  startedAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-01T09:00:00Z",
  stoppedAt: null,
  deletedAt: null,
  ...over,
});
const TASKS: Record<string, { title: string; status: string }> = {
  t1: { title: "Write the Q4 brief", status: "todo" },
  t2: { title: "Fix the flaky sync test", status: "todo" },
  t3: { title: "Research booking tools", status: "todo" },
  t4: { title: "Migrate the invoices", status: "todo" },
};
const AGENTS: LiveAgents = liveAgents(
  [
    session({ id: "a", taskId: "t1", state: "needs_you", note: "Which tone for the intro?" }),
    session({ id: "b", taskId: "t2", state: "failed", note: "CI is red on main" }),
    session({
      id: "c",
      taskId: "t3",
      state: "ready",
      note: "Five tools compared",
      links: [{ url: "https://example.com/report", label: "Report" }],
    }),
    session({ id: "d", taskId: "t4", state: "working", note: "Step 3 of 5" }),
  ],
  { me: "me", taskOf: (id) => TASKS[id] ?? null, seen: new Set() },
);
const noop = () => {};

type Inputs = {
  offline?: OfflineInput | null;
  meeting?: MeetingInput | null;
  focus?: FocusInput | null;
  agents?: AgentsInput | null;
  soundspace?: SoundspaceInput | null;
};

function cardOf(kind: LiveKind, inputs: Inputs) {
  switch (kind) {
    case "offline":
      return inputs.offline ? <OfflineLiveCard input={inputs.offline} onTryNow={noop} /> : null;
    case "meeting":
      return inputs.meeting ? (
        <MeetingLiveCard
          input={inputs.meeting}
          joinUrl="https://meet.google.com/abc-defg-hij"
          notes={inputs.meeting.nowMs < START ? [{ id: "n1", title: "Design review agenda" }] : []}
          taskCount={2}
          people={["Anna", "Kai", "Robin", "Lee"]}
          onJoin={noop}
          onOpenNote={noop}
          onOpenTasks={noop}
          onStartNote={noop}
        />
      ) : null;
    case "focus":
      return inputs.focus ? (
        <FocusLiveCard
          input={inputs.focus}
          nextTitle="Reply to Anna's notes"
          onToggle={noop}
          onDone={noop}
          onOpenFocus={noop}
        />
      ) : null;
    case "agents":
      return inputs.agents ? <AgentsLiveCard agents={AGENTS} onOpen={noop} /> : null;
    case "soundspace":
      return inputs.soundspace ? (
        <SoundspaceLiveCard input={inputs.soundspace} onToggle={noop} onNextMix={noop} />
      ) : null;
  }
}

function itemsOf(inputs: Inputs): LiveItem[] {
  return liveCapsules(inputs).map((capsule) => ({ capsule, card: cardOf(capsule.kind, inputs) }));
}

/** The bar's centre at the bar's height, with room above for a card. */
function Bar({
  inputs,
  compact = false,
  startOpen = null,
  mode = false,
}: {
  inputs: Inputs;
  compact?: boolean;
  startOpen?: LiveKind | null;
  mode?: boolean;
}) {
  const [open, setOpen] = useState<LiveKind | null>(startOpen);
  return (
    <div className="flex h-96 items-end justify-center bg-background">
      <div className="flex h-(--bar-h) items-center gap-4">
        {mode ? <span className="text-sm text-muted-foreground">3 selected</span> : null}
        <LiveCapsuleRow
          items={itemsOf(inputs)}
          compact={compact}
          open={open}
          onOpenChange={setOpen}
        />
      </div>
    </div>
  );
}

const meta: Meta<typeof Bar> = {
  title: "Live/Capsules",
  component: Bar,
};

export default meta;
type Story = StoryObj<typeof meta>;

const ALL: Inputs = {
  offline: OFFLINE,
  meeting: SOON,
  focus: FOCUS,
  agents: AGENTS.counts,
  soundspace: SOUND,
};

export const AllFive: Story = { args: { inputs: ALL } };

export const Three: Story = {
  args: { inputs: { offline: OFFLINE, focus: FOCUS, soundspace: SOUND } },
};

export const JustFocus: Story = { args: { inputs: { focus: { ...FOCUS, timer: "per_task" } } } };

export const FocusStates: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <Bar inputs={{ focus: { ...FOCUS, phase: "break", bigClock: 252, phaseSeconds: 300 } }} />
      <Bar inputs={{ focus: { ...FOCUS, running: false } }} />
      <Bar inputs={{ focus: { ...FOCUS, timer: "off" } }} />
      <Bar inputs={{ focus: { ...FOCUS, awaySpan: "42m" } }} />
    </div>
  ),
};

export const MeetingStates: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <Bar inputs={{ meeting: SOON }} />
      <Bar inputs={{ meeting: ON }} />
    </div>
  ),
};

export const AgentsStates: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      <Bar inputs={{ agents: { needsYou: 2, failed: 1, ready: 1, working: 4 } }} />
      <Bar inputs={{ agents: { needsYou: 0, failed: 1, ready: 1, working: 4 } }} />
      <Bar inputs={{ agents: { needsYou: 0, failed: 0, ready: 1, working: 4 } }} />
      <Bar inputs={{ agents: { needsYou: 0, failed: 0, ready: 0, working: 4 } }} />
    </div>
  ),
};

export const CompactBesideAMode: Story = {
  args: { inputs: ALL, compact: true, mode: true },
};

export const MeetingSoonCard: Story = { args: { inputs: { meeting: SOON }, startOpen: "meeting" } };

export const MeetingOnCard: Story = { args: { inputs: { meeting: ON }, startOpen: "meeting" } };

export const FocusCard: Story = { args: { inputs: { focus: FOCUS }, startOpen: "focus" } };

export const AgentsCard: Story = {
  args: { inputs: { agents: AGENTS.counts }, startOpen: "agents" },
};

export const OfflineCard: Story = { args: { inputs: { offline: OFFLINE }, startOpen: "offline" } };

export const SoundspaceCard: Story = {
  args: { inputs: { soundspace: SOUND }, startOpen: "soundspace" },
};

// A selection mode with more than six actions (so More ▾ shows), Live compact
// beside it, and two toasts over the bar: what a toast covers when More opens.
/** The Tasks bulk row (tasks-v3 block 16): six with keys, six more under More. */
const SELECTION: BottomBarMode = {
  id: "story-selection",
  label: "Selection",
  actions: [
    ["Complete", "Space"],
    ["Focus", "Q"],
    ["Assign", "@"],
    ["Tag", "#"],
    ["Date", "D"],
    ["Delete", "⌫"],
    ["Move", "B"],
    ["Status", "⇧S"],
    ["Section", undefined],
    ["Priority", "P"],
    ["Waiting", undefined],
    ["Team", undefined],
  ].map(([label, keyHint]) => ({
    id: String(label).toLowerCase(),
    label: String(label),
    keyHint,
    run: noop,
  })),
  note: "4 selected, Esc clears",
};

function ShellBottom() {
  useBottomBarModeOwner(SELECTION);
  const [open, setOpen] = useState<LiveKind | null>(null);
  useEffect(() => {
    toast("Archived 3 tasks", { duration: Infinity, action: { label: "Undo", onClick: noop } });
    toast("Moved to Later", { duration: Infinity });
    return () => {
      toast.dismiss();
    };
  }, []);
  return (
    <div className="flex h-screen flex-col bg-background">
      <div className="flex-1" />
      {/* The shell's bar (app-chrome.tsx): two side slots around the centre. */}
      <div className="relative flex h-(--bar-h) flex-row items-center bg-background px-4">
        <div className="flex flex-1 flex-row items-center justify-start gap-2">
          <IconButton icon={ChevronsLeft} label="Collapse left panel" size="md" />
        </div>
        <GlobalBottomBar
          live={(compact) => (
            <LiveCapsuleRow
              items={itemsOf(ALL)}
              compact={compact}
              open={open}
              onOpenChange={setOpen}
            />
          )}
        />
        <div className="flex flex-1 flex-row items-center justify-end">
          <IconButton icon={ChevronsRight} label="Collapse right panel" size="md" />
        </div>
      </div>
      <Toaster />
    </div>
  );
}

export const ToastsOverAMode: Story = {
  args: { inputs: ALL },
  render: () => <ShellBottom />,
  parameters: { layout: "fullscreen" },
};
