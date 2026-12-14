import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";

import {
  __resetFocusEngineForTest,
  attachFocusUser,
  bindFocusTask,
  getFocusSession,
  registerFocusFlushSink,
  startFocus,
  stopFocus,
  useFocusSession,
} from "../../features/focus/engine";
import { FocusAwayPrompt } from "../../features/focus/ui/away-prompt";
import { liveAgents } from "../../features/live/live-agents";
import type { LiveCapsule, LiveKind } from "../../features/live/live-model";
import { agentsCapsule, meetingCapsule } from "../../features/live/live-words";
import type { AgentSession } from "../../features/spine/agent-session";
import { makeTask } from "../../features/tasks/helpers";
import type { Task, TaskQueueEntry } from "../../features/tasks/model";
import { useBottomBarSurfaceOpen } from "../../lib/bottom-bar-presence";
import { EMPTY_SNAPSHOT, type StoreSnapshot } from "../../lib/sync/store";
import { TooltipProvider } from "../ui/tooltip";
import { clearBottomBarMode, setBottomBarMode } from "./bottom-bar-mode";
import { GlobalBottomBar } from "./global-bottom-bar";
import { LiveCapsuleRow, LiveCapsules, type LiveItem } from "./live-capsules";
import { OfflineLiveCard } from "./live-card";
import { AgentsLiveCard, doneAndNext, linkedTasksTarget, MeetingLiveCard } from "./live-cards";

const h = rs.hoisted(() => ({
  navigate: rs.fn(),
  // One value per provider for every render, as the providers keep them.
  auth: { runtime: null, userId: "u1" },
  workspace: { selectedWorkspaceId: "ws-1", modulePermissions: { tasks: "edit" }, members: [] },
}));

rs.mock("@tanstack/react-router", () => ({ useNavigate: () => h.navigate }));
rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));

beforeAll(() => {
  // Popovers measure themselves.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

beforeEach(() => {
  rs.useFakeTimers();
  localStorage.clear();
  __resetFocusEngineForTest({ alert: () => {} });
  attachFocusUser("u1");
  h.navigate.mockClear();
});

afterEach(() => {
  cleanup();
  clearBottomBarMode("test-mode");
  __resetFocusEngineForTest();
  rs.useRealTimers();
});

/** Open a capsule's card and let its code load (the cards load lazily). */
async function openCard(button: HTMLElement) {
  fireEvent.click(button);
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

function startOn(title: string, timer?: "off" | "pomodoro") {
  act(() => {
    bindFocusTask({ id: "t1", title, bucketName: "Inbox", workspaceId: "ws-1" });
    startFocus(timer);
  });
  act(() => {
    rs.advanceTimersByTime(30_000);
  });
}

function renderBar() {
  return render(
    <TooltipProvider>
      <GlobalBottomBar live={(compact) => <LiveCapsules compact={compact} />} />
    </TooltipProvider>,
  );
}

const capsule = (over: Partial<LiveCapsule>): LiveCapsule => ({
  kind: "focus",
  icon: "timer",
  tone: "default",
  moving: false,
  lead: null,
  label: "",
  compact: null,
  spoken: "",
  ...over,
});

const ITEMS: LiveItem[] = [
  {
    capsule: capsule({
      kind: "offline",
      icon: "cloud-off",
      tone: "warning",
      label: "Offline",
      compact: "2",
      spoken: "Offline, 2 changes waiting",
    }),
    card: (
      <OfflineLiveCard input={{ offline: true, pending: 2, syncError: null }} onTryNow={() => {}} />
    ),
  },
  {
    capsule: capsule({
      kind: "soundspace",
      icon: "bars",
      moving: true,
      label: "Deep focus",
      spoken: "Deep focus, playing",
    }),
    card: <div>Soundspace card</div>,
  },
];

function Row({ compact = false }: { compact?: boolean }) {
  // The row's open state, as LiveCapsules keeps it.
  const [open, setOpen] = useOpen();
  return <LiveCapsuleRow items={ITEMS} compact={compact} open={open} onOpenChange={setOpen} />;
}

function useOpen() {
  return useState<LiveKind | null>(null);
}

describe("Live capsules (AC1, AC4)", () => {
  it("renders nothing with nothing live", () => {
    renderBar();
    expect(document.querySelector('[data-slot="live"]')).toBeNull();
    // The bar's own tools moved to the top bar (LC-3): the centre is empty.
    expect(screen.queryByRole("button", { name: /^Create new/ })).toBeNull();
  });

  it("a capsule opens its card", async () => {
    render(<Row />);
    const offline = screen.getByRole("button", { name: "Offline, 2 changes waiting" });
    expect(offline.textContent).toBe("Offline");
    expect(offline.getAttribute("aria-expanded")).toBe("false");

    await openCard(offline);
    expect(offline.getAttribute("aria-expanded")).toBe("true");
    const card = document.querySelector('[data-live-card="offline"]') as HTMLElement;
    expect(card.getAttribute("data-side")).toBe("top");
    expect(within(card).getByText("Offline")).not.toBeNull();
    within(card).getByText("2 changes are saved on this device and send when you're back.");
    within(card).getByRole("button", { name: "Try now" });

    // Escape closes it.
    fireEvent.keyDown(card, { key: "Escape" });
    expect(document.querySelector('[data-live-card="offline"]')).toBeNull();

    // Each capsule opens its own card.
    await openCard(screen.getByRole("button", { name: "Deep focus, playing" }));
    expect(screen.getByText("Soundspace card")).not.toBeNull();
    expect(document.querySelector('[data-live-card="offline"]')).toBeNull();
  });

  it("Try now asks the store again", () => {
    const tryNow = rs.fn();
    render(
      <OfflineLiveCard input={{ offline: true, pending: 0, syncError: null }} onTryNow={tryNow} />,
    );
    screen.getByText("Your tasks show the copy on this device until you're back.");
    fireEvent.click(screen.getByRole("button", { name: "Try now" }));
    expect(tryNow).toHaveBeenCalledTimes(1);
  });

  it("a card whose capsule went doesn't open by itself when it comes back", async () => {
    renderBar();
    startOn("Write spec");
    await openCard(screen.getByRole("button", { name: /^Focus on Write spec/ }));
    expect(document.querySelector('[data-live-card="focus"]')).not.toBeNull();
    act(() => {
      stopFocus();
    });
    expect(document.querySelector('[data-live="focus"]')).toBeNull();
    startOn("Write spec");
    expect(document.querySelector('[data-live="focus"]')).not.toBeNull();
    expect(document.querySelector('[data-live-card="focus"]')).toBeNull();
  });

  it("compact beside a mode", async () => {
    setBottomBarMode({
      id: "test-mode",
      label: "Selection",
      actions: [{ id: "done", label: "Done", keyHint: "E", run: () => {} }],
      note: "3 selected",
    });
    renderBar();
    startOn("Write spec");

    const modeRow = document.querySelector('[data-slot="global-bottom-bar"][data-mode]');
    expect(modeRow).not.toBeNull();
    const live = document.querySelector('[data-slot="live"]') as HTMLElement;
    // Beside the mode row, after it, in the same centre (in the box that keeps its width).
    expect(modeRow?.nextElementSibling?.contains(live)).toBe(true);
    expect(modeRow?.parentElement).toBe(live.parentElement?.parentElement);

    const focus = within(live).getByRole("button", { name: /^Focus on Write spec/ });
    expect(focus.getAttribute("data-compact")).toBe("true");
    // Compact: the icon and the clock, no words.
    expect(focus.textContent).toBe("0:30");

    // It still opens its card.
    await openCard(focus);
    const card = document.querySelector('[data-live-card="focus"]') as HTMLElement;
    within(card).getByText("Write spec");
    within(card).getByRole("button", { name: "Pause" });

    // The same row, compact, in the presentational form too.
    cleanup();
    render(<Row compact />);
    const offline = screen.getByRole("button", { name: "Offline, 2 changes waiting" });
    expect(offline.textContent).toBe("2");
    await openCard(offline);
    expect(document.querySelector('[data-live-card="offline"]')).not.toBeNull();
  });
});

describe("the Focus capsule (AC2, AC4; the old top-bar timer's cases)", () => {
  it("shows the clock and the task, pauses and resumes from its card", async () => {
    renderBar();
    startOn("Write spec");
    const focus = screen.getByRole("button", { name: /^Focus on Write spec, 0:30 so far$/ });
    expect(focus.textContent).toBe("0:30Write spec");

    await openCard(focus);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(getFocusSession().running).toBe(false);
    expect(screen.getByRole("button", { name: /paused$/ })).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(getFocusSession().running).toBe(true);
  });

  it("opens Focus from its card", async () => {
    renderBar();
    startOn("Write spec");
    await openCard(screen.getByRole("button", { name: /^Focus on Write spec/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open in Focus" }));
    expect(h.navigate).toHaveBeenCalledWith({ to: "/tasks" });
    expect(document.querySelector('[data-live-card="focus"]')).toBeNull();
  });

  it("under the Off timer shows no clock", () => {
    renderBar();
    startOn("Write spec", "off");
    const focus = screen.getByRole("button", { name: /^Focus on Write spec, timer off$/ });
    expect(focus.textContent).toBe("Write spec");
  });

  it("asks 'while you were away' from its card, with a way into Focus (TV-F1)", async () => {
    renderBar();
    startOn("Write spec");
    act(() => {
      rs.setSystemTime(Date.now() + 10 * 60_000); // the laptop slept for 10 minutes
      rs.advanceTimersByTime(1000);
    });
    const away = screen.getByRole("button", { name: /^You were away 10m/ });
    expect(away.textContent).toBe("Away 10m");
    await openCard(away);
    expect(screen.queryByText("You were away 10m.")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Open in Focus" })).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Count as break" }));
    act(() => {
      rs.advanceTimersByTime(10);
    });
    expect(getFocusSession().away).toBeNull();
    expect(screen.getByRole("button", { name: /^Focus on Write spec/ })).not.toBeNull();
  });

  it("leaves the away question to the Focus view while it's asking (asked once)", () => {
    render(
      <TooltipProvider>
        <LiveCapsules />
        <AwayOnFocusView />
      </TooltipProvider>,
    );
    startOn("Write spec");
    act(() => {
      rs.setSystemTime(Date.now() + 10 * 60_000);
      rs.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("button", { name: /^You were away/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Focus on Write spec/ })).not.toBeNull();
  });

  it("after Stop keeps unsaved time visible until the retry lands (F1-7)", async () => {
    registerFocusFlushSink("ws-1", () => Promise.resolve(false)); // saves fail
    renderBar();
    startOn("Write spec");
    await act(async () => {
      stopFocus();
      for (let i = 0; i < 20; i++) await Promise.resolve();
    });
    const unsaved = screen.getByRole("button", { name: /^Focus time not saved yet/ });
    expect(unsaved.textContent).toBe("Focus time not saved yet");
  });
});

/** Stands in for the Focus view's Now card, which shows the full prompt. */
function AwayOnFocusView() {
  const session = useFocusSession();
  return session.away ? <FocusAwayPrompt away={session.away} /> : null;
}

describe("Done, next (AC4)", () => {
  const task = (id: string, over: Partial<Task> = {}): Task => ({
    ...makeTask({ workspaceId: "ws-1", bucketId: "b1", title: `Task ${id}`, position: id }),
    id,
    ...over,
  });
  const entry = (taskId: string, position: string, userId = "u1"): TaskQueueEntry => ({
    id: `q-${taskId}-${userId}`,
    workspaceId: "ws-1",
    userId,
    taskId,
    position,
    queuedAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  });
  const snapOf = (tasks: Task[], queue: TaskQueueEntry[], over: Partial<StoreSnapshot> = {}) =>
    ({
      ...EMPTY_SNAPSHOT,
      loaded: true,
      bundle: { ...EMPTY_SNAPSHOT.bundle, tasks },
      queue,
      ...over,
    }) as StoreSnapshot;

  it("names the task after the session's in my line-up, skipping waits and unsaved ones", () => {
    const tasks = [task("a"), task("b"), task("tmp-c"), task("d"), task("e")];
    const queue = [
      entry("a", "1"),
      entry("b", "2"),
      entry("tmp-c", "3"),
      entry("d", "4"),
      entry("e", "0", "someone-else"),
    ];
    const plan = doneAndNext(snapOf(tasks, queue), "u1", "a");
    expect(plan?.task.id).toBe("a");
    expect(plan?.next?.id).toBe("b");
    expect(plan?.lineup).toEqual(["a", "b", "tmp-c", "d"]);

    // b waits on someone (In flight), tmp-c isn't saved yet: d is next.
    const waiting = snapOf(tasks, queue, {
      waiting: [{ taskId: "b" }] as StoreSnapshot["waiting"],
    });
    expect(doneAndNext(waiting, "u1", "a")?.next?.id).toBe("d");

    // The last one: Done ends the session.
    expect(doneAndNext(snapOf(tasks, [entry("a", "1")]), "u1", "a")?.next).toBeNull();
  });

  it("offers nothing for a closed, missing or not yet loaded task", () => {
    const queue = [entry("a", "1")];
    expect(doneAndNext(snapOf([task("a", { status: "done" })], queue), "u1", "a")).toBeNull();
    expect(doneAndNext(snapOf([], queue), "u1", "a")).toBeNull();
    expect(doneAndNext(snapOf([task("a")], queue, { loaded: false }), "u1", "a")).toBeNull();
  });
});

// ── LC-2: the Meeting and Agents cards ────────────────────────────────────────

describe("the Meeting card (AC4)", () => {
  const at = (hh: number, mm: number) => new Date(2026, 11, 1, hh, mm).getTime();
  const meeting = { title: "Standup", startMs: at(10, 0), endMs: at(10, 30) };
  const clock = (ms: number) => {
    const d = new Date(ms);
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  function MeetingRow({ nowMs, card }: { nowMs: number; card: React.ReactNode }) {
    const [open, setOpen] = useOpen();
    const live = meetingCapsule({ ...meeting, nowMs });
    if (!live) return null;
    return <LiveCapsuleRow items={[{ capsule: live, card }]} open={open} onOpenChange={setOpen} />;
  }

  it("a capsule opens its card: soon, with Join, its note, linked tasks and the people", async () => {
    const onJoin = rs.fn();
    const onOpenNote = rs.fn();
    const onOpenTasks = rs.fn();
    const nowMs = at(9, 52);
    render(
      <MeetingRow
        nowMs={nowMs}
        card={
          <MeetingLiveCard
            input={{ ...meeting, nowMs }}
            fmt={clock}
            joinUrl="https://meet.google.com/abc-defg-hij"
            notes={[{ id: "n1", title: "Standup agenda" }]}
            taskCount={2}
            people={["Anna", "Kai", "Robin", "Lee"]}
            onJoin={onJoin}
            onOpenNote={onOpenNote}
            onOpenTasks={onOpenTasks}
          />
        }
      />,
    );
    const capsule = screen.getByRole("button", { name: "Standup, in 8 min" });
    expect(capsule.textContent).toBe("Standupin 8 min");
    await openCard(capsule);
    const card = document.querySelector('[data-live-card="meeting"]') as HTMLElement;
    expect(card.getAttribute("data-side")).toBe("top");
    within(card).getByText("Standup");
    within(card).getByText("10:00 to 10:30, in 8 min");
    within(card).getByText("With Anna, Kai and 2 more");
    fireEvent.click(within(card).getByRole("button", { name: "Join" }));
    expect(onJoin).toHaveBeenCalledTimes(1);
    fireEvent.click(within(card).getByRole("button", { name: "Standup agenda" }));
    expect(onOpenNote).toHaveBeenCalledWith("n1");
    fireEvent.click(within(card).getByRole("button", { name: "2 linked tasks" }));
    expect(onOpenTasks).toHaveBeenCalledTimes(1);
    expect(card.textContent).not.toContain("·");
  });

  it("an open card steps toasts under it (it opens into their spot); closing lets them back over", () => {
    const capsule = meetingCapsule({ ...meeting, nowMs: at(9, 52) });
    if (!capsule) throw new Error("no capsule");
    let underCard = false;
    function Probe() {
      underCard = useBottomBarSurfaceOpen();
      return null;
    }
    const row = (open: LiveKind | null) => (
      <>
        <Probe />
        <LiveCapsuleRow
          items={[{ capsule, card: <div>card</div> }]}
          open={open}
          onOpenChange={() => {}}
        />
      </>
    );
    const view = render(row(null));
    expect(underCard).toBe(false);
    view.rerender(row("meeting"));
    expect(underCard).toBe(true);
    view.rerender(row(null));
    expect(underCard).toBe(false);
  });

  it("linked tasks: one opens that task, more open the event where they're listed", () => {
    expect(linkedTasksTarget(["t1"], "e1")).toEqual({ type: "task", id: "t1" });
    expect(linkedTasksTarget(["t1", "t2"], "e1")).toEqual({ type: "event", id: "e1" });
    // No row shows at zero, but the rule still lands somewhere sensible.
    expect(linkedTasksTarget([], "e1")).toEqual({ type: "event", id: "e1" });
  });

  it("on: its note or a way to start one, linked tasks, the Join link; no link, no Join", async () => {
    const onStartNote = rs.fn();
    const nowMs = at(10, 18);
    render(
      <MeetingRow
        nowMs={nowMs}
        card={
          <MeetingLiveCard
            input={{ ...meeting, nowMs }}
            fmt={clock}
            joinUrl="https://meet.google.com/abc-defg-hij"
            notes={[]}
            taskCount={1}
            people={["Anna"]}
            onJoin={() => {}}
            onOpenNote={() => {}}
            onOpenTasks={() => {}}
            onStartNote={onStartNote}
          />
        }
      />,
    );
    await openCard(screen.getByRole("button", { name: "Standup, 12 min left" }));
    const card = document.querySelector('[data-live-card="meeting"]') as HTMLElement;
    within(card).getByText("ends 10:30");
    const rows = within(card)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(rows).toEqual(["Start a note for Standup", "1 linked task", "Join link"]);
    fireEvent.click(within(card).getByRole("button", { name: "Start a note for Standup" }));
    expect(onStartNote).toHaveBeenCalledTimes(1);
    // The people line is for before it starts.
    expect(within(card).queryByText(/^With /)).toBeNull();

    cleanup();
    render(
      <MeetingLiveCard
        input={{ ...meeting, nowMs: at(9, 52) }}
        fmt={clock}
        joinUrl={null}
        notes={[]}
        taskCount={0}
        people={[]}
        onJoin={() => {}}
        onOpenNote={() => {}}
        onOpenTasks={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: /^Join/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /linked task/ })).toBeNull();
    // Without notes' edit access there's no "Start a note".
    expect(screen.queryByRole("button", { name: /^Start a note/ })).toBeNull();
  });
});

describe("the Agents card (AC4)", () => {
  const s = (over: Partial<AgentSession>): AgentSession => ({
    id: "s",
    workspaceId: "ws-1",
    taskId: "t1",
    userId: "u1",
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
  const tasks: Record<string, { title: string; status: string }> = {
    t1: { title: "Write tests", status: "todo" },
    t2: { title: "Ship the brief", status: "todo" },
    t3: { title: "Fix the build", status: "todo" },
  };
  const agents = liveAgents(
    [
      s({ id: "a", taskId: "t1", state: "needs_you", note: "Which branch?" }),
      s({
        id: "b",
        taskId: "t2",
        state: "ready",
        links: [{ url: "https://github.com/o/r/pull/42", label: "PR #42" }],
      }),
      s({ id: "c", taskId: "t3", state: "working", note: "Running the suite" }),
    ],
    { me: "u1", taskOf: (id) => tasks[id] ?? null, seen: new Set() },
  );
  const capsuleOf = agentsCapsule(agents.counts);

  function AgentsRow({ onOpen }: { onOpen: () => void }) {
    const [open, setOpen] = useOpen();
    if (!capsuleOf) return null;
    return (
      <LiveCapsuleRow
        items={[{ capsule: capsuleOf, card: <AgentsLiveCard agents={agents} onOpen={onOpen} /> }]}
        open={open}
        onOpenChange={setOpen}
      />
    );
  }

  it("a capsule opens its card: grouped, one row per session, rows open the task", async () => {
    const onOpen = rs.fn();
    render(<AgentsRow onOpen={onOpen} />);
    const capsule = screen.getByRole("button", { name: "Agents, 1 needs you" });
    expect(capsule.textContent).toBe("1 needs you");
    // The amber dot while one needs you.
    expect(capsule.querySelector('[data-slot="live-dot"]')).not.toBeNull();

    await openCard(capsule);
    const card = document.querySelector('[data-live-card="agents"]') as HTMLElement;
    const headings = [...card.querySelectorAll('[data-slot="live-group"]')].map(
      (g) => g.textContent,
    );
    expect(headings).toEqual(["Needs you", "Ready", "Working"]);
    within(card).getByText("Claude: Which branch?");
    within(card).getByText("Claude: Running the suite");
    fireEvent.click(within(card).getByRole("button", { name: /^Write tests/ }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a", taskId: "t1" }));

    // The arrow opens the agent's own link, in a new tab.
    const arrow = within(card).getByRole("link", { name: "Open PR #42" });
    expect(arrow.getAttribute("href")).toBe("https://github.com/o/r/pull/42");
    expect(arrow.getAttribute("target")).toBe("_blank");
    expect(arrow.getAttribute("rel")).toContain("noopener");
    expect(card.textContent).not.toContain("·");
  });
});
