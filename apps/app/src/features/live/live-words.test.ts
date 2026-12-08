import { describe, expect, it } from "@rstest/core";

import {
  agentsCapsule,
  focusCapsule,
  focusCard,
  type FocusInput,
  offlineCapsule,
  offlineCard,
  soundspaceCapsule,
  soundspaceCard,
} from "./live-words";

const base: FocusInput = {
  active: true,
  elsewhere: false,
  running: true,
  timer: "per_task",
  phase: "work",
  longBreak: false,
  bigClock: 0,
  phaseSeconds: 0,
  taskId: "t1",
  taskTitle: "Write the Q4 brief",
  awaySpan: null,
  unsaved: false,
};

describe("Focus words (AC2, DI35 a)", () => {
  it("focus clock per timer mode", () => {
    // Per task: the time so far, counting up.
    const perTask = focusCapsule({ ...base, bigClock: 1122 });
    expect(perTask).toMatchObject({
      icon: "timer",
      lead: "18:42",
      label: "Write the Q4 brief",
      compact: "18:42",
    });
    expect(focusCapsule({ ...base, bigClock: 1123 })?.lead).toBe("18:43");
    expect(focusCard({ ...base, bigClock: 1122 })).toEqual({
      title: "Write the Q4 brief",
      meta: "18:42 so far",
      progress: null,
    });

    // Pomodoro: the time left in the block, with a thin progress line.
    const pomodoro = { ...base, timer: "pomodoro" as const, bigClock: 1122, phaseSeconds: 1500 };
    expect(focusCapsule(pomodoro)).toMatchObject({ icon: "timer", lead: "18:42" });
    expect(focusCapsule({ ...pomodoro, bigClock: 1121 })?.lead).toBe("18:41");
    expect(focusCard(pomodoro)).toEqual({
      title: "Write the Q4 brief",
      meta: "18:42 left of 25 min",
      progress: { value: 378, max: 1500 },
    });

    // A break shows a cup.
    const onBreak = { ...pomodoro, phase: "break" as const, bigClock: 252, phaseSeconds: 300 };
    expect(focusCapsule(onBreak)).toMatchObject({ icon: "cup", lead: "4:12" });
    expect(focusCard(onBreak).meta).toBe("4:12 left of 5 min break");
    expect(focusCard({ ...onBreak, longBreak: true, phaseSeconds: 900 }).meta).toBe(
      "4:12 left of 15 min long break",
    );

    // Paused: the pause glyph, in any mode.
    expect(focusCapsule({ ...base, bigClock: 60, running: false })).toMatchObject({
      icon: "pause",
      lead: "1:00",
    });
    expect(focusCapsule({ ...onBreak, running: false })?.icon).toBe("pause");
    expect(focusCard({ ...base, bigClock: 60, running: false }).meta).toBe("1:00 so far, paused");

    // Off: no clock, the icon alone in compact form.
    const off = focusCapsule({ ...base, timer: "off" });
    expect(off).toMatchObject({
      icon: "timer",
      lead: null,
      compact: null,
      label: "Write the Q4 brief",
    });
    expect(focusCard({ ...base, timer: "off" }).meta).toBe("Timer off");
  });

  it("says where the session runs, the away question and unsaved time", () => {
    const elsewhere = { ...base, bigClock: 90, elsewhere: true };
    expect(focusCapsule(elsewhere)?.spoken).toBe(
      "Focus on Write the Q4 brief, 1:30 so far, on your other device",
    );
    expect(focusCard(elsewhere).meta).toBe("1:30 so far, on your other device");

    expect(focusCapsule({ ...base, awaySpan: "10m" })).toMatchObject({
      label: "Away 10m",
      compact: "Away",
      lead: null,
    });

    // Stopped with time still unsaved: it stays until the retry lands.
    expect(focusCapsule({ ...base, active: false, taskId: null })).toBeNull();
    expect(focusCapsule({ ...base, active: false, taskId: null, unsaved: true })).toMatchObject({
      icon: "cloud-off",
      label: "Focus time not saved yet",
    });
    // No task bound: nothing.
    expect(focusCapsule({ ...base, taskId: null })).toBeNull();
    // A blank title still reads.
    expect(focusCapsule({ ...base, taskTitle: "  " })?.label).toBe("Untitled");
  });
});

describe("Offline words (AC2)", () => {
  it("offline in the warning colour, waiting changes in compact form and the card", () => {
    expect(offlineCapsule({ offline: false, pending: 0, syncError: null })).toBeNull();

    const offline = { offline: true, pending: 2, syncError: null };
    expect(offlineCapsule(offline)).toMatchObject({
      icon: "cloud-off",
      tone: "warning",
      label: "Offline",
      compact: "2",
      spoken: "Offline, 2 changes waiting",
    });
    expect(offlineCard(offline).meta).toBe(
      "2 changes are saved on this device and send when you're back.",
    );
    expect(offlineCard({ ...offline, pending: 1 }).meta).toBe(
      "1 change is saved on this device and send when you're back.",
    );
    // Offline with nothing waiting: still "Offline".
    expect(offlineCapsule({ ...offline, pending: 0 })).toMatchObject({
      label: "Offline",
      compact: null,
    });

    // A refresh that failed is never shown as if it were live.
    expect(offlineCapsule({ offline: false, pending: 0, syncError: "expired" })).toMatchObject({
      label: "Not up to date",
      tone: "warning",
    });
    // Online, sending what waited.
    expect(offlineCapsule({ offline: false, pending: 3, syncError: null })).toMatchObject({
      icon: "sync",
      tone: "default",
      label: "3 waiting to sync",
    });
  });

  it("online, changes on their way out stay quiet until they've waited a while", () => {
    const sending = { offline: false, pending: 1, syncError: null };
    // A check-off a moment old: nothing in the bar (no flash after every change).
    expect(offlineCapsule({ ...sending, waitedLong: false })).toBeNull();
    // Still waiting after PENDING_QUIET_MS: it says so.
    expect(offlineCapsule({ ...sending, waitedLong: true })?.label).toBe("1 waiting to sync");
    // Offline or a failed refresh say so at once, waited or not.
    expect(offlineCapsule({ ...sending, offline: true, waitedLong: false })?.label).toBe("Offline");
    expect(offlineCapsule({ ...sending, syncError: "expired", waitedLong: false })?.label).toBe(
      "Not up to date",
    );
  });
});

describe("Soundspace words (AC2)", () => {
  it("moving bars and the mix's name, still while paused", () => {
    expect(soundspaceCapsule({ mixName: "Deep focus", playing: true })).toMatchObject({
      icon: "bars",
      moving: true,
      label: "Deep focus",
    });
    expect(soundspaceCapsule({ mixName: null, playing: false })).toMatchObject({
      moving: false,
      label: "Soundspace",
      spoken: "Soundspace, paused",
    });
    expect(soundspaceCard({ mixName: "Deep focus", playing: false })).toEqual({
      title: "Deep focus",
      meta: "Soundspace, paused",
      progress: null,
    });
  });
});

describe("copy rules (AC9)", () => {
  it("never uses a middle dot", () => {
    const words = [
      focusCapsule({ ...base, bigClock: 61, elsewhere: true, running: false }),
      focusCard({ ...base, unsaved: true }),
      offlineCapsule({ offline: true, pending: 2, syncError: null }),
      offlineCard({ offline: false, pending: 0, syncError: "x" }),
      soundspaceCard({ mixName: null, playing: true }),
    ];
    expect(JSON.stringify(words)).not.toContain("·");
  });
});

describe("Agents words (AC2, DI21 a)", () => {
  it("agents say the most urgent state", () => {
    const all = { needsYou: 2, failed: 1, ready: 1, working: 4 };
    expect(agentsCapsule(all)).toMatchObject({
      kind: "agents",
      icon: "bot",
      label: "2 need you",
      compact: "2",
      dot: true,
      spoken: "Agents, 2 need you",
    });
    expect(agentsCapsule({ ...all, needsYou: 1 })?.label).toBe("1 needs you");
    // Nothing needs you: failed beats ready beats working, and no dot.
    expect(agentsCapsule({ ...all, needsYou: 0 })).toMatchObject({
      label: "1 failed",
      compact: "1",
      dot: false,
      spoken: "Agents, 1 failed",
    });
    expect(agentsCapsule({ ...all, needsYou: 0, failed: 0 })).toMatchObject({
      label: "1 ready",
      dot: false,
    });
    expect(agentsCapsule({ needsYou: 0, failed: 0, ready: 0, working: 4 })).toMatchObject({
      label: "4 working",
      compact: "4",
      dot: false,
      spoken: "Agents, 4 working",
    });
    expect(agentsCapsule({ needsYou: 0, failed: 2, ready: 0, working: 0 })?.label).toBe("2 failed");
    // None reporting: no capsule.
    expect(agentsCapsule({ needsYou: 0, failed: 0, ready: 0, working: 0 })).toBeNull();
    expect(JSON.stringify(agentsCapsule(all))).not.toContain("·");
  });
});
