// ANW-12 (specs/anw-v1.md AC18): the Board widget lists agents at work (marking
// those available now), leases held, approvals and questions waiting for me;
// each row opens its item or message; empty state; nothing while ANW is off.
// CREW-7 (specs/anw-crew.md AC14, M3): "At work" shows each agent's face in its
// colour, "<Name> · <Person>", what it's doing and "available now".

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
    {
      id: "d1",
      principalId: "u1",
      name: "Kestrel",
      face: "f3",
      color: "amber",
      person: "Mike",
      working: false,
      activity: null,
      availableNow: true,
    },
    {
      id: "d2",
      principalId: "u2",
      name: "Atlas",
      face: "f5",
      color: null,
      person: "Maciej",
      working: false,
      activity: null,
      availableNow: false,
    },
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
          widget={{ id: "b1", type: "board", size: "4x4", x: 0, y: 0, config: {} }}
          size="4x4"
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

    expect(screen.getByText("At work")).toBeTruthy();
    expect(screen.getByText("Leases held")).toBeTruthy();
    expect(screen.getByText("Approvals waiting for me")).toBeTruthy();
    expect(screen.getByText("Questions waiting for me")).toBeTruthy();

    // Only the D.I. with a runner online is marked.
    const mike = screen.getByRole("button", { name: /^Kestrel · Mike/ });
    const maciej = screen.getByRole("button", { name: /^Atlas · Maciej/ });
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

  it("agents at work: face, Name · Person, activity and available now (AC14)", () => {
    const crew: AnwBoard = {
      ...EMPTY,
      dis: [
        {
          id: "k1",
          principalId: "u1",
          name: "Kestrel",
          face: "f3",
          color: "amber",
          person: "Mike",
          working: true,
          activity: "Writing the second draft",
          availableNow: false,
        },
        {
          id: "a1",
          principalId: "u2",
          name: "Atlas",
          face: "f5",
          color: null,
          person: "Maciej",
          working: false,
          activity: null,
          availableNow: true,
        },
        {
          id: "w1",
          principalId: "u1",
          name: "Wren",
          face: "f8",
          color: "teal",
          person: "Mike",
          working: true,
          activity: null,
          availableNow: true,
        },
        {
          id: "r1",
          principalId: "u3",
          name: "Rook",
          face: "f1",
          color: "blue",
          person: null,
          working: false,
          activity: null,
          availableNow: false,
        },
      ],
    };
    renderBoard(crew);

    expect(screen.getByText("At work")).toBeTruthy();
    expect(screen.queryByText("D.I.s at work")).toBeNull();

    // A running agent: its face in its colour, "Kestrel · Mike", what it's doing.
    const kestrel = screen.getByRole("button", { name: /^Kestrel · Mike/ });
    const face = kestrel.querySelector("[data-face]");
    expect(face?.getAttribute("data-face")).toBe("f3");
    expect(face?.getAttribute("data-label")).toBe("amber");
    expect(kestrel.textContent).toContain("Writing the second draft");
    expect(kestrel.textContent).not.toContain("available now");

    // No stored colour takes a hue still (its person's); idle and available now.
    const atlas = screen.getByRole("button", { name: /^Atlas · Maciej/ });
    expect(atlas.querySelector("[data-face]")?.getAttribute("data-face")).toBe("f5");
    expect(atlas.querySelector("[data-face]")?.getAttribute("data-label")).toBeTruthy();
    expect(atlas.textContent).toContain("Idle");
    expect(atlas.textContent).toContain("available now");

    // Running with no line the caller may read: "Working".
    const wren = screen.getByRole("button", { name: /^Wren · Mike/ });
    expect(wren.textContent).toContain("Working");
    expect(wren.textContent).toContain("available now");
    expect(wren.querySelector("[data-face]")?.getAttribute("data-label")).toBe("teal");

    // A person the app can't name: the agent's name alone, no dangling " · ".
    const rook = screen.getByRole("button", { name: /^Rook/ });
    expect(rook.textContent).not.toContain("·");
    expect(rook.textContent).toContain("Idle");

    // The face is decoration: the row reads as its words.
    expect(face?.closest("[aria-hidden='true']")).toBeTruthy();
    expect(screen.getAllByText("available now")).toHaveLength(2);
  });

  it("shows the empty state when nothing waits", () => {
    renderBoard(EMPTY);
    expect(screen.getByText("Nothing from the crew right now.")).toBeTruthy();
    expect(screen.queryByText("Leases held")).toBeNull();
  });

  it("renders nothing while ANW is off (an instance left on the layout)", () => {
    const { container } = renderBoard(BOARD, false);
    expect(container.textContent).toBe("");
  });
});
