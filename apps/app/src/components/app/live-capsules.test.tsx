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
import type { LiveCapsule, LiveKind } from "../../features/live/live-model";
import { makeTask } from "../../features/tasks/helpers";
import type { Task, TaskQueueEntry } from "../../features/tasks/model";
import { EMPTY_SNAPSHOT, type StoreSnapshot } from "../../lib/sync/store";
import { TooltipProvider } from "../ui/tooltip";
import { clearBottomBarMode, setBottomBarMode } from "./bottom-bar-mode";
import { GlobalBottomBar } from "./global-bottom-bar";
import { LiveCapsuleRow, LiveCapsules, type LiveItem } from "./live-capsules";
import { OfflineLiveCard } from "./live-card";
import { doneAndNext } from "./live-cards";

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
    // Beside the mode row, after it, in the same centre.
    expect(modeRow?.parentElement).toBe(live.parentElement);
    expect(modeRow?.nextElementSibling).toBe(live);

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
