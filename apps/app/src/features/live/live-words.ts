// The words each Live capsule and card says, written once per kind (dock and
// island, "one wording source"). Capsules and cards say the same thing at two
// lengths; nothing here reads an engine. Sentence case, no middle dot.

import { formatFocusClock as liveClock } from "../focus/clock";
import type { LiveCapsule } from "./live-model";

// ── Offline (sync trouble) ────────────────────────────────────────────────────

/** The shared Tasks store's sync state (lib/sync/store.ts). */
export interface OfflineInput {
  offline: boolean;
  /** Captures and check-offs waiting on this device. */
  pending: number;
  /** A refresh that failed (a refused session, an ended trial). */
  syncError: string | null;
}

/** A card's head: its title, one quiet meta line, an optional progress line. */
export interface LiveCardHead {
  title: string;
  meta: string;
  /** A thin line under the meta (a pomodoro block), in seconds. */
  progress: { value: number; max: number } | null;
}

function changes(n: number): string {
  return n === 1 ? "1 change" : `${n} changes`;
}

/**
 * Offline while the network is gone (the warning colour); "Not up to date"
 * when a refresh failed; "2 waiting to sync" while waiting changes go out.
 * Nothing when all is sent.
 */
export function offlineCapsule(input: OfflineInput): LiveCapsule | null {
  const { offline, pending, syncError } = input;
  if (!offline && pending === 0 && !syncError) return null;
  const count = pending > 0 ? String(pending) : null;
  if (offline) {
    return {
      kind: "offline",
      icon: "cloud-off",
      tone: "warning",
      moving: false,
      lead: null,
      label: "Offline",
      compact: count,
      spoken: pending > 0 ? `Offline, ${changes(pending)} waiting` : "Offline",
    };
  }
  if (syncError) {
    return {
      kind: "offline",
      icon: "cloud-off",
      tone: "warning",
      moving: false,
      lead: null,
      label: "Not up to date",
      compact: count,
      spoken: "Not up to date",
    };
  }
  return {
    kind: "offline",
    icon: "sync",
    tone: "default",
    moving: false,
    lead: null,
    label: `${pending} waiting to sync`,
    compact: count,
    spoken: `${changes(pending)} waiting to sync`,
  };
}

/** The Offline card's head (round 5, frame 2). */
export function offlineCard(input: OfflineInput): LiveCardHead {
  const { offline, pending, syncError } = input;
  if (offline) {
    return {
      title: "Offline",
      meta:
        pending > 0
          ? `${changes(pending)} ${pending === 1 ? "is" : "are"} saved on this device and send when you're back.`
          : "Your tasks show the copy on this device until you're back.",
      progress: null,
    };
  }
  if (syncError) {
    return {
      title: "Not up to date",
      meta: `Tasks couldn't refresh (${syncError}).`,
      progress: null,
    };
  }
  return {
    title: "Syncing",
    meta: `${changes(pending)} ${pending === 1 ? "is" : "are"} on the way.`,
    progress: null,
  };
}

// ── Focus ─────────────────────────────────────────────────────────────────────

/** What the Focus engine says of the session (features/focus/timer.ts). */
export interface FocusInput {
  /** A session is on, here or on another of my devices. */
  active: boolean;
  /** Read through from another device. */
  elsewhere: boolean;
  running: boolean;
  timer: "per_task" | "pomodoro" | "off";
  phase: "work" | "break";
  longBreak: boolean;
  /** The clock's number: time left (pomodoro), time so far (per task), 0 (off). */
  bigClock: number;
  /** The pomodoro block's length, seconds (0 otherwise). */
  phaseSeconds: number;
  taskId: string | null;
  taskTitle: string;
  /** "While you were away" waiting for an answer here, as its span ("42m"). */
  awaySpan: string | null;
  /** Tracked time that hasn't saved yet (being retried). */
  unsaved: boolean;
}

function titleOf(input: FocusInput): string {
  return input.taskTitle.trim() || "Untitled";
}

const UNSAVED_CAPSULE: LiveCapsule = {
  kind: "focus",
  icon: "cloud-off",
  tone: "default",
  moving: false,
  lead: null,
  label: "Focus time not saved yet",
  compact: null,
  spoken: "Focus time not saved yet, retrying, nothing is lost",
};

function breakWord(input: FocusInput): string {
  return input.longBreak ? "long break" : "break";
}

function onBreak(input: FocusInput): boolean {
  return input.timer === "pomodoro" && input.phase === "break";
}

/** Paused wins over a break's cup. */
function focusIcon(input: FocusInput): LiveCapsule["icon"] {
  if (!input.running) return "pause";
  return onBreak(input) ? "cup" : "timer";
}

/** The clock said in words, for the capsule's name. */
function spokenClock(input: FocusInput, clock: string | null): string {
  if (!clock) return "timer off";
  if (input.timer !== "pomodoro") return `${clock} so far`;
  return onBreak(input) ? `${clock} left of the ${breakWord(input)}` : `${clock} left`;
}

/** What follows the clock: paused, elsewhere, unsaved. */
function stateWords(input: FocusInput, withUnsaved: boolean): (string | null)[] {
  return [
    input.running ? null : "paused",
    input.elsewhere ? "on your other device" : null,
    withUnsaved && input.unsaved ? "time not saved yet" : null,
  ];
}

function joined(parts: (string | null)[]): string {
  return parts.filter(Boolean).join(", ");
}

/**
 * Focus's own clock (DI35 a): per task the time so far, counting up; pomodoro
 * the time left in the block, a cup on a break; paused, a pause glyph; timer
 * off, no clock. Then the task. Stopped with time still unsaved, it says so
 * until the retry lands.
 */
export function focusCapsule(input: FocusInput): LiveCapsule | null {
  if (!input.active) return input.unsaved ? UNSAVED_CAPSULE : null;
  if (!input.taskId) return null;
  const title = titleOf(input);
  if (input.awaySpan) {
    return {
      ...UNSAVED_CAPSULE,
      icon: "timer",
      label: `Away ${input.awaySpan}`,
      compact: "Away",
      spoken: `You were away ${input.awaySpan}, Focus on ${title}`,
    };
  }
  const clock = input.timer === "off" ? null : liveClock(input.bigClock);
  return {
    ...UNSAVED_CAPSULE,
    icon: focusIcon(input),
    lead: clock,
    label: title,
    compact: clock,
    spoken: joined([`Focus on ${title}`, spokenClock(input, clock), ...stateWords(input, false)]),
  };
}

/** The card's clock line: "18:42 left of 25 min", "4:12 so far", "Timer off". */
function cardClock(input: FocusInput): string {
  if (input.timer === "off") return "Timer off";
  const clock = liveClock(input.bigClock);
  if (input.timer !== "pomodoro") return `${clock} so far`;
  const minutes = Math.max(1, Math.round(input.phaseSeconds / 60));
  return onBreak(input)
    ? `${clock} left of ${minutes} min ${breakWord(input)}`
    : `${clock} left of ${minutes} min`;
}

/** The Focus card's head: the task, then the clock line (round 5, frame 2). */
export function focusCard(input: FocusInput): LiveCardHead {
  if (!input.active) {
    return {
      title: "Focus time not saved yet",
      meta: "Retrying, nothing is lost.",
      progress: null,
    };
  }
  const block = input.timer === "pomodoro" && input.phaseSeconds > 0;
  return {
    title: titleOf(input),
    meta: joined([cardClock(input), ...stateWords(input, true)]),
    progress: block
      ? { value: input.phaseSeconds - input.bigClock, max: input.phaseSeconds }
      : null,
  };
}

// ── Soundspace ────────────────────────────────────────────────────────────────

/** A loaded Soundspace (features/soundspace/store.ts): playing, or paused after. */
export interface SoundspaceInput {
  mixName: string | null;
  playing: boolean;
}

/** Moving bars and the mix's name (today's chip, restyled). */
export function soundspaceCapsule(input: SoundspaceInput): LiveCapsule {
  const name = input.mixName ?? "Soundspace";
  return {
    kind: "soundspace",
    icon: "bars",
    tone: "default",
    moving: input.playing,
    lead: null,
    label: name,
    compact: null,
    spoken: `${name}, ${input.playing ? "playing" : "paused"}`,
  };
}

/** The Soundspace card's head: the mix, then Soundspace. */
export function soundspaceCard(input: SoundspaceInput): LiveCardHead {
  return {
    title: input.mixName ?? "Soundspace",
    meta: input.playing ? "Soundspace" : "Soundspace, paused",
    progress: null,
  };
}
