// ANW-12 (specs/anw-v1.md AC18): the Board widget lists D.I.s at work (marking
// those available now), leases held, approvals and questions waiting for me;
// each row opens its item or message; empty state; nothing while ANW is off.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import type { AnwBoard } from "@/lib/runtime.types.anw";

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../../workspaces/workspace-context";
import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { BoardWidget } from "./board-widget";

afterEach(cleanup);

const ROOM = "00000000-0000-4000-8000-0000000000c1";
const TASK = "00000000-0000-4000-8000-0000000000e1";
const EVENT = "00000000-0000-4000-8000-0000000000e2";
const MSG_A = "00000000-0000-4000-8000-000000000001";
const MSG_Q = "00000000-0000-4000-8000-000000000002";

const BOARD: AnwBoard = {
  channelId: ROOM,
  dis: [
    { id: "d1", principalId: "u1", name: "D.I. Mike", availableNow: true },
    { id: "d2", principalId: "u2", name: "D.I. Maciej", availableNow: false },
  ],
  leases: [
    {
      entityType: "event",
      entityId: EVENT,
      title: "Design review",
      diId: "d2",
      diName: "D.I. Maciej",
      expiresAt: "2026-12-01T10:05:00Z",
    },
  ],
  approvals: [
    {
      id: "p1",
      diId: "d1",
      diName: "D.I. Mike",
      entityType: "task",
      entityId: TASK,
      title: "Launch plan",
      messageId: MSG_A,
      channelId: ROOM,
      createdAt: "2026-12-01T09:00:00Z",
    },
  ],
  questions: [
    {
      id: "q1",
      diId: "d2",
      diName: "D.I. Maciej",
      question: "Which day works for the review?",
      entityType: null,
      entityId: null,
      messageId: MSG_Q,
      channelId: ROOM,
      dueAt: null,
      createdAt: "2026-12-01T09:30:00Z",
    },
  ],
};

const EMPTY: AnwBoard = { channelId: ROOM, dis: [], leases: [], approvals: [], questions: [] };

function renderBoard(board: AnwBoard, anwEnabled = true) {
  const workspace = { anwEnabled, selectedWorkspaceId: "w1" } as unknown as WorkspaceContextValue;
  return render(
    <WorkspaceContext.Provider value={workspace}>
      <DashboardSources value={makeMockDashboardData({ anwBoard: loadedSource(board) })}>
        <BoardWidget
          widget={{ id: "b1", type: "board", size: "L", x: 0, y: 0, config: {} }}
          size="L"
          canWrite
          updateConfig={() => {}}
        />
      </DashboardSources>
    </WorkspaceContext.Provider>,
  );
}

function captureOpens(): { detail: unknown }[] {
  const opened: { detail: unknown }[] = [];
  window.addEventListener(ENTITY_OPEN_EVENT, (e) =>
    opened.push({ detail: (e as CustomEvent).detail }),
  );
  return opened;
}

describe("BoardWidget (AC18)", () => {
  it("four groups, available now, rows open items", () => {
    const opened = captureOpens();
    renderBoard(BOARD);

    expect(screen.getByText("D.I.s at work")).toBeTruthy();
    expect(screen.getByText("Leases held")).toBeTruthy();
    expect(screen.getByText("Approvals waiting for me")).toBeTruthy();
    expect(screen.getByText("Questions waiting for me")).toBeTruthy();

    // Only the D.I. with a runner online is marked.
    const mike = screen.getByRole("button", { name: /D\.I\. Mike/ });
    const maciej = screen.getByRole("button", { name: /^D\.I\. Maciej$/ });
    expect(mike.textContent).toContain("available now");
    expect(maciej.textContent).not.toContain("available now");
    expect(screen.getAllByText("available now")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /Design review/ }));
    expect(opened.at(-1)?.detail).toEqual({ type: "event", id: EVENT });

    fireEvent.click(screen.getByRole("button", { name: /Launch plan/ }));
    expect(opened.at(-1)?.detail).toEqual({ type: "chat_channel", id: ROOM, messageId: MSG_A });

    fireEvent.click(screen.getByRole("button", { name: /Which day works/ }));
    expect(opened.at(-1)?.detail).toEqual({ type: "chat_channel", id: ROOM, messageId: MSG_Q });

    fireEvent.click(maciej);
    expect(opened.at(-1)?.detail).toEqual({ type: "chat_channel", id: ROOM });
  });

  it("shows the empty state when nothing waits", () => {
    renderBoard(EMPTY);
    expect(screen.getByText("Nothing from D.I.s right now.")).toBeTruthy();
    expect(screen.queryByText("Leases held")).toBeNull();
  });

  it("renders nothing while ANW is off (an instance left on the layout)", () => {
    const { container } = renderBoard(BOARD, false);
    expect(container.textContent).toBe("");
  });
});
