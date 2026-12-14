// LC-2: the Meeting and Agents capsules as LiveCapsules reads them. The
// calendar read (useLiveMeeting) and the shared Tasks store stand in for the
// network here; the cards' own rows are in live-capsules.test.tsx.
import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { CalendarEventModel } from "../../features/calendar/events";
import type { LiveMeetingNow } from "../../features/live/live-meeting";
import type { AgentSession } from "../../features/spine/agent-session";
import { makeTask } from "../../features/tasks/helpers";
import type { Task } from "../../features/tasks/model";
import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import { EMPTY_SNAPSHOT, type StoreSnapshot } from "../../lib/sync/store";
import { LiveCapsules } from "./live-capsules";

const h = rs.hoisted(() => ({
  auth: { runtime: null as unknown, userId: "u1" },
  workspace: {
    selectedWorkspaceId: "ws-1",
    modulePermissions: { tasks: "edit", calendar: "edit", notes: "edit" },
    members: [],
  },
  meeting: null as unknown,
  store: null as unknown,
  snap: null as unknown,
}));

rs.mock("@tanstack/react-router", () => ({ useNavigate: () => () => {} }));
rs.mock("../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));
rs.mock("../../features/live/use-live-meeting", () => ({ useLiveMeeting: () => h.meeting }));
rs.mock("../../lib/sync/react", () => ({
  useWorkspaceStore: () => h.store,
  useStoreSnapshot: () => h.snap,
}));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

beforeEach(() => {
  localStorage.clear();
  h.auth.runtime = null;
  h.meeting = null;
  h.store = null;
  h.snap = EMPTY_SNAPSHOT;
  h.workspace.modulePermissions.tasks = "edit";
});

afterEach(() => {
  cleanup();
});

async function openCard(button: HTMLElement) {
  fireEvent.click(button);
  await act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

const at = (hh: number, mm: number) => new Date(2026, 11, 1, hh, mm).getTime();

function meetingNow(
  nowMs: number,
  id = "e1",
  title = "Standup",
  startMs = at(10, 0),
): LiveMeetingNow {
  const event = {
    id,
    title,
    attendees: [{ email: "anna@example.com", name: "Anna", status: "accepted" }],
  } as CalendarEventModel;
  return {
    event,
    startMs,
    endMs: startMs + 30 * 60_000,
    phase: nowMs < startMs ? "soon" : "on",
    joinUrl: null,
    nowMs,
  };
}

describe("the Meeting capsule, live (AC1, AC3, AC4)", () => {
  it("sits in its slot, and a card open when the meeting ends stays until closed", async () => {
    h.meeting = meetingNow(at(10, 18));
    const { rerender } = render(<LiveCapsules />);
    const capsule = screen.getByRole("button", { name: "Standup, 12 min left" });
    await openCard(capsule);
    expect(document.querySelector('[data-live-card="meeting"]')).not.toBeNull();

    // It ends: the card stays open, and so does its capsule.
    h.meeting = null;
    rerender(<LiveCapsules />);
    const card = document.querySelector('[data-live-card="meeting"]') as HTMLElement;
    expect(card).not.toBeNull();
    expect(document.querySelector('[data-live="meeting"]')).not.toBeNull();

    // Closed: the capsule goes.
    fireEvent.keyDown(card, { key: "Escape" });
    rerender(<LiveCapsules />);
    expect(document.querySelector('[data-live-card="meeting"]')).toBeNull();
    expect(document.querySelector('[data-live="meeting"]')).toBeNull();
  });

  it("back to back, an open card keeps its meeting until closed, then the next shows", async () => {
    h.meeting = meetingNow(at(10, 25));
    const { rerender } = render(<LiveCapsules />);
    await openCard(screen.getByRole("button", { name: "Standup, 5 min left" }));
    h.meeting = meetingNow(at(10, 30), "e2", "Review", at(10, 30));
    rerender(<LiveCapsules />);
    const card = document.querySelector('[data-live-card="meeting"]') as HTMLElement;
    expect(card.textContent).toContain("Standup");
    expect(card.textContent).not.toContain("Review");
    fireEvent.keyDown(card, { key: "Escape" });
    rerender(<LiveCapsules />);
    expect(screen.getByRole("button", { name: "Review, 30 min left" })).not.toBeNull();
  });

  it("starts a note named for it, linked to the event and its linked people, and opens it", async () => {
    const createLink = rs.fn(() => Promise.resolve({}));
    const create = rs.fn(() => Promise.resolve({ id: "n9", title: "Standup" }));
    h.auth.runtime = {
      spine: {
        listLinks: () =>
          Promise.resolve([
            {
              id: "l1",
              sourceType: "event",
              sourceId: "e1",
              targetType: "contact",
              targetId: "c1",
              relationKind: "references",
            },
          ]),
        getEntities: () =>
          Promise.resolve([{ type: "contact", id: "c1", label: "Anna", deletedAt: null }]),
        createLink,
      },
      notesV2: { create },
    };
    const opened: unknown[] = [];
    const listen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, listen);
    try {
      h.meeting = meetingNow(at(10, 18));
      render(<LiveCapsules />);
      await openCard(screen.getByRole("button", { name: "Standup, 12 min left" }));
      fireEvent.click(await screen.findByRole("button", { name: "Start a note for Standup" }));
      await act(async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve();
      });
      expect(create).toHaveBeenCalledWith({ workspaceId: "ws-1", title: "Standup" });
      const sources = createLink.mock.calls.map(
        (c) => (c as unknown as [{ source: unknown }])[0].source,
      );
      expect(sources).toEqual([
        { type: "event", id: "e1" },
        { type: "contact", id: "c1" },
      ]);
      expect(opened).toEqual([{ type: "note", id: "n9" }]);
    } finally {
      window.removeEventListener(ENTITY_OPEN_EVENT, listen);
    }
  });
});

describe("the Agents capsule, live (AC2, AC4, DI21 a)", () => {
  const session = (over: Partial<AgentSession>): AgentSession => ({
    id: "s1",
    workspaceId: "ws-1",
    taskId: "t1",
    userId: "u1",
    agent: "Claude",
    state: "ready",
    note: "Tests pass",
    step: null,
    steps: null,
    links: [],
    earlier: [],
    summaryAt: null,
    summaryPostedAt: null,
    startedAt: "2026-12-01T09:00:00Z",
    updatedAt: "2026-12-01T09:10:00Z",
    stoppedAt: null,
    deletedAt: null,
    ...over,
  });
  const task = (id: string, title: string): Task => ({
    ...makeTask({ workspaceId: "ws-1", bucketId: "b1", title, position: id }),
    id,
  });
  const snapWith = (sessions: AgentSession[]) =>
    ({
      ...EMPTY_SNAPSHOT,
      loaded: true,
      bundle: { ...EMPTY_SNAPSHOT.bundle, tasks: [task("t1", "Write tests")] },
      agentSessions: sessions,
    }) as StoreSnapshot;

  it("says the most urgent state, opens the task, and drops Ready once opened", async () => {
    h.store = { reload: () => Promise.resolve() };
    h.snap = snapWith([session({})]);
    const opened: unknown[] = [];
    const listen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, listen);
    try {
      render(<LiveCapsules />);
      await openCard(screen.getByRole("button", { name: "Agents, 1 ready" }));
      fireEvent.click(screen.getByRole("button", { name: /^Write tests/ }));
      expect(opened).toEqual([{ type: "task", id: "t1" }]);
      // Opened: Ready drops out, and the card closes with it.
      expect(document.querySelector('[data-live="agents"]')).toBeNull();
      expect(document.querySelector('[data-live-card="agents"]')).toBeNull();

      // It survives a reload of the bar (this device remembers).
      cleanup();
      const again = render(<LiveCapsules />);
      expect(document.querySelector('[data-live="agents"]')).toBeNull();

      // A new report (its last line pushed onto earlier) brings it back.
      h.snap = snapWith([
        session({
          updatedAt: "2026-12-01T09:20:00Z",
          earlier: [{ at: "2026-12-01T09:10:00Z", state: "ready", note: "Tests pass" }],
        }),
      ]);
      again.rerender(<LiveCapsules />);
      expect(screen.getByRole("button", { name: "Agents, 1 ready" })).not.toBeNull();
    } finally {
      window.removeEventListener(ENTITY_OPEN_EVENT, listen);
    }
  });

  it("shows nothing without access to Tasks", () => {
    h.store = null;
    h.workspace.modulePermissions.tasks = "none";
    h.snap = snapWith([session({ state: "needs_you" })]);
    render(<LiveCapsules />);
    expect(document.querySelector('[data-live="agents"]')).toBeNull();
  });
});
