// HW-24 — the live Board tile (W52), drawn through the data context: what
// waits for you and who's at work, each row opening its message or item, the
// quiet empty state, and the wide split. CREW-7 (specs/anw-crew.md AC14) as
// HW-24 draws it: each agent's face on the colour its person chose, and its
// name alone, since Home never shows a middle dot (home-widgets AC14).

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
import type { WidgetSize } from "../../engine/types";
import { copyProblems } from "../../kit/copy";
import { type ExpandOptions, TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { BoardWidget } from "./board-widget";

afterEach(cleanup);

const ROOM = "00000000-0000-4000-8000-0000000000c1";
const TASK = "00000000-0000-4000-8000-0000000000e1";
const EVENT = "00000000-0000-4000-8000-0000000000e2";
const MSG_A = "00000000-0000-4000-8000-000000000001";
const MSG_Q = "00000000-0000-4000-8000-000000000002";
const minAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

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
      working: true,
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
      diName: "Atlas",
      expiresAt: minAgo(-5),
    },
  ],
  approvals: [
    {
      id: "p1",
      diId: "d1",
      diName: "Kestrel",
      entityType: "task",
      entityId: TASK,
      title: "Launch plan",
      messageId: MSG_A,
      channelId: ROOM,
      createdAt: minAgo(12),
    },
  ],
  questions: [
    {
      id: "q1",
      diId: "d2",
      diName: "Atlas",
      question: "Which day works for the review?",
      entityType: null,
      entityId: null,
      messageId: MSG_Q,
      channelId: ROOM,
      dueAt: null,
      createdAt: minAgo(35),
    },
  ],
};

const EMPTY: AnwBoard = { channelId: ROOM, dis: [], leases: [], approvals: [], questions: [] };

function renderBoard(
  board: AnwBoard,
  { size = "4x2", win = 2, expand = () => {} } = {} as {
    size?: WidgetSize;
    win?: number;
    expand?: (opts?: ExpandOptions) => void;
  },
) {
  const workspace = {
    anwEnabled: true,
    selectedWorkspaceId: "w1",
  } as unknown as WorkspaceContextValue;
  const actions = { expand, openSettings: () => {}, openModule: null, expanded: false };
  return render(
    <WorkspaceContext.Provider value={workspace}>
      <DashboardSources value={makeMockDashboardData({ anwBoard: loadedSource(board) })}>
        <TileActionsProvider actions={actions}>
          <TileBoxProvider box={tileBoxFor(TILE_BOXES[win]!, size)}>
            <BoardWidget
              widget={{ id: "b1", type: "board", size, x: 0, y: 0, config: {} }}
              size={size}
              canWrite
              updateConfig={() => {}}
            />
          </TileBoxProvider>
        </TileActionsProvider>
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

describe("BoardWidget (HW-24)", () => {
  it("waiting for you, then at work, from the data context", () => {
    renderBoard(BOARD);
    expect(screen.getByText("Board")).toBeTruthy();
    expect(screen.getByText("Waiting for you")).toBeTruthy();
    expect(screen.getByText("At work")).toBeTruthy();
    // Newest first, in the studio's words.
    const waits = screen.getAllByRole("button", {
      name: /, (A change to approve|A question for you), /,
    });
    expect(waits.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Launch plan, Kestrel, A change to approve, 12 min",
      "Which day works for the review?, Atlas, A question for you, 35 min",
    ]);
    // What an agent holds sits in its row (H68 a); no separate list.
    expect(screen.getByRole("button", { name: "Atlas, Working on Design review" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kestrel, Available now" })).toBeTruthy();
    expect(screen.queryByText("Leases held")).toBeNull();
  });

  it("each row's one action opens its message; ⌘-click on a row opens it too", () => {
    const opened = captureOpens();
    renderBoard(BOARD);
    fireEvent.click(screen.getByRole("button", { name: "Review: Launch plan" }));
    expect(opened.at(-1)?.detail).toEqual({ type: "chat_channel", id: ROOM, messageId: MSG_A });
    fireEvent.click(screen.getByRole("button", { name: "Reply: Which day works for the review?" }));
    expect(opened.at(-1)?.detail).toEqual({ type: "chat_channel", id: ROOM, messageId: MSG_Q });
    // ⌘-click an at-work row: the item it holds, else the agents' channel.
    fireEvent.click(screen.getByRole("button", { name: "Atlas, Working on Design review" }), {
      metaKey: true,
    });
    expect(opened.at(-1)?.detail).toEqual({ type: "event", id: EVENT });
    fireEvent.click(screen.getByRole("button", { name: "Kestrel, Available now" }), {
      metaKey: true,
    });
    expect(opened.at(-1)?.detail).toEqual({ type: "chat_channel", id: ROOM });
  });

  it("agents at work: face in its person's colour, name alone, what it's on (AC14)", () => {
    renderBoard({ ...BOARD, approvals: [], questions: [] });
    const kestrel = screen.getByRole("button", { name: "Kestrel, Available now" }).parentElement!;
    const face = kestrel.querySelector("[data-face]");
    expect(face?.getAttribute("data-face")).toBe("f3");
    expect(face?.getAttribute("data-label")).toBe("amber");
    // No stored colour takes its person's hue still.
    const atlas = screen.getByRole("button", { name: /^Atlas, / }).parentElement!;
    expect(atlas.querySelector("[data-face]")?.getAttribute("data-label")).toBeTruthy();
    // The face is decoration; no AI badge, no middle dot anywhere on the tile.
    expect(face?.closest("[aria-hidden='true']")).toBeTruthy();
    expect(document.body.textContent).not.toContain("·");
    expect(document.body.textContent).not.toContain("Mike");
    expect(screen.getByText("Nothing waiting for you")).toBeTruthy();
  });

  it("from 860 px inside, waiting on the left and at work on the right", () => {
    // A 4×2 in a 2560 window is about 1240 px wide.
    const { container } = renderBoard(BOARD, { size: "4x2", win: 4 });
    const labels = [...container.querySelectorAll("[data-slot='eyebrow']")].map(
      (e) => e.textContent,
    );
    expect(labels).toEqual(["Waiting for you", "At work"]);
    const left = screen.getByText("Waiting for you").parentElement!;
    expect(left.textContent).toContain("Launch plan");
    expect(left.textContent).not.toContain("Working on Design review");
  });

  it("a plain click on a row expands the tile on that row", () => {
    const expanded: (ExpandOptions | undefined)[] = [];
    renderBoard(BOARD, { expand: (o) => expanded.push(o) });
    fireEvent.click(screen.getByRole("button", { name: /^Launch plan, Kestrel/ }));
    expect(expanded.at(-1)).toEqual({ item: "p:p1" });
    fireEvent.click(screen.getByRole("button", { name: "Kestrel, Available now" }));
    expect(expanded.at(-1)).toEqual({ item: "d1" });
  });

  it("narrow and short: waiting rows, then who's at work in one pinned line, its count whole", () => {
    // A 2×2 in a 1024 window (242×282): five agents don't fit as rows under three waiting.
    const many: AnwBoard = {
      ...BOARD,
      approvals: [
        ...BOARD.approvals,
        { ...BOARD.approvals[0]!, id: "p2", messageId: "m2", title: "Second" },
        { ...BOARD.approvals[0]!, id: "p3", messageId: "m3", title: "Third" },
      ],
      dis: ["Kestrel", "Atlas", "Wren", "Rook", "Heron"].map((name, i) => ({
        ...BOARD.dis[0]!,
        id: i === 0 ? "d1" : `d${i + 5}`,
        name,
      })),
    };
    const { container } = renderBoard(many, { size: "2x2", win: 0 });
    expect(screen.queryByText("At work")).toBeNull();
    const line = screen.getByRole("button", { name: /at work$/ });
    expect(line.textContent).toBe("Kestrel, Atlas, Wren and 2 more at work");
    // The count and "at work" sit in a Keep, so the fit check fails them if cut.
    expect(line.querySelector("[data-keep]")?.textContent).toBe(" and 2 more at work");
    expect(container.textContent).not.toContain("1 more");
  });

  it("nothing from agents: the quiet empty state, no full stop", () => {
    renderBoard(EMPTY);
    expect(screen.getByText("Nothing from agents right now")).toBeTruthy();
    expect(copyProblems("Nothing from agents right now", { emptyState: true })).toEqual([]);
  });
});
