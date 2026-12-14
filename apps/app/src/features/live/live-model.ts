// Live (dock and island, DI3, DI5, DI8): the things that are live right now,
// one capsule each in the bottom bar's centre, in one fixed order. Nothing live
// leaves the centre empty (DI3.4 b).
//
// Pure on purpose: Moduo Native's screen edge (specs/screen-edge.md) ports this
// model and its test vectors, so every surface says the same words. The React
// bar (components/app/live-capsules.tsx) reads the engines, turns what they say
// into these plain inputs, and renders what `liveCapsules` returns.
//
// LC-1 ships Offline, Focus and Soundspace; LC-2 adds Meeting (the rule is
// live-meeting.ts) and Agents (live-agents.ts) in their slots.

import {
  agentsCapsule,
  type AgentsInput,
  focusCapsule,
  type FocusInput,
  meetingCapsule,
  type MeetingInput,
  offlineCapsule,
  type OfflineInput,
  soundspaceCapsule,
  type SoundspaceInput,
} from "./live-words";

/** The fixed order, left to right (DI5; most urgent nearest the left). */
export const LIVE_ORDER = ["offline", "meeting", "focus", "agents", "soundspace"] as const;

export type LiveKind = (typeof LIVE_ORDER)[number];

/** The glyph a capsule leads with. */
export type LiveIcon =
  | "cloud-off"
  | "sync"
  | "timer"
  | "cup"
  | "pause"
  | "bars"
  // A meeting before it starts, then once it's on (round 8, frame 2).
  | "calendar"
  | "people"
  | "bot";

/** One capsule: what it says at rest, compact, and to a screen reader. */
export interface LiveCapsule {
  kind: LiveKind;
  icon: LiveIcon;
  /** The warning colour (sync trouble). */
  tone: "default" | "warning";
  /** The Soundspace bars move while a mix plays. */
  moving: boolean;
  /** Before the words, in tabular secondary text (Focus's clock). */
  lead: string | null;
  /** The words (a task, a mix, "Offline"); truncates first on a narrow bar. */
  label: string;
  /** After the words, never truncated: a meeting's "in 8 min" (titles truncate, times never). */
  trail?: string | null;
  /** The amber dot: an agent needs you (DI21 a). */
  dot?: boolean;
  /** What compact form keeps besides the icon (DI3.5 a): a number or a clock. */
  compact: string | null;
  /** The whole thing in words, for the button's accessible name. */
  spoken: string;
}

/** What each kind reads from its engine; null when it isn't live. */
export interface LiveInputs {
  offline?: OfflineInput | null;
  meeting?: MeetingInput | null;
  focus?: FocusInput | null;
  agents?: AgentsInput | null;
  soundspace?: SoundspaceInput | null;
}

/** The capsules to show, in the fixed order; empty when nothing is live. */
export function liveCapsules(inputs: LiveInputs): LiveCapsule[] {
  const byKind: Partial<Record<LiveKind, LiveCapsule | null>> = {
    offline: inputs.offline ? offlineCapsule(inputs.offline) : null,
    meeting: inputs.meeting ? meetingCapsule(inputs.meeting) : null,
    focus: inputs.focus ? focusCapsule(inputs.focus) : null,
    agents: inputs.agents ? agentsCapsule(inputs.agents) : null,
    soundspace: inputs.soundspace ? soundspaceCapsule(inputs.soundspace) : null,
  };
  return LIVE_ORDER.map((kind) => byKind[kind]).filter((c): c is LiveCapsule => !!c);
}
