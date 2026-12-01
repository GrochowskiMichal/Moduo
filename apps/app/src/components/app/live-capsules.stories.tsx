import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { liveCapsules, type LiveKind } from "../../features/live/live-model";
import type { FocusInput, OfflineInput, SoundspaceInput } from "../../features/live/live-words";
import { LiveCapsuleRow, type LiveItem } from "./live-capsules";
import { OfflineLiveCard } from "./live-card";
import { FocusLiveCard, SoundspaceLiveCard } from "./live-cards";

// Live in the bottom bar's centre (LC-1): every kind this block ships, compact
// beside a mode, and each card. Plain data, no engines: the designer's
// reference for round 5, frames 1 and 2.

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
const noop = () => {};

function itemsOf(inputs: {
  offline?: OfflineInput | null;
  focus?: FocusInput | null;
  soundspace?: SoundspaceInput | null;
}): LiveItem[] {
  return liveCapsules(inputs).map((capsule) => ({
    capsule,
    card:
      capsule.kind === "offline" && inputs.offline ? (
        <OfflineLiveCard input={inputs.offline} onTryNow={noop} />
      ) : capsule.kind === "focus" && inputs.focus ? (
        <FocusLiveCard
          input={inputs.focus}
          nextTitle="Reply to Anna's notes"
          onToggle={noop}
          onDone={noop}
          onOpenFocus={noop}
        />
      ) : capsule.kind === "soundspace" && inputs.soundspace ? (
        <SoundspaceLiveCard input={inputs.soundspace} onToggle={noop} onNextMix={noop} />
      ) : null,
  }));
}

/** The bar's centre at the bar's height, with room above for a card. */
function Bar({
  inputs,
  compact = false,
  startOpen = null,
  mode = false,
}: {
  inputs: Parameters<typeof itemsOf>[0];
  compact?: boolean;
  startOpen?: LiveKind | null;
  mode?: boolean;
}) {
  const [open, setOpen] = useState<LiveKind | null>(startOpen);
  return (
    <div className="flex h-80 items-end justify-center bg-background">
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

export const CompactBesideAMode: Story = {
  args: {
    inputs: { offline: OFFLINE, focus: FOCUS, soundspace: SOUND },
    compact: true,
    mode: true,
  },
};

export const FocusCard: Story = { args: { inputs: { focus: FOCUS }, startOpen: "focus" } };

export const OfflineCard: Story = { args: { inputs: { offline: OFFLINE }, startOpen: "offline" } };

export const SoundspaceCard: Story = {
  args: { inputs: { soundspace: SOUND }, startOpen: "soundspace" },
};
