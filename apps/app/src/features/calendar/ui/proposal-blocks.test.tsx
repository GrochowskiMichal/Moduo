// ANW-10 (specs/anw-v1.md AC15): a D.I.'s proposed new or moved event shows on
// its person's calendar as a dashed block until it's decided; clicking it opens
// its approval message in the D.I. channel. Dashed blocks never accept drag.

import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import { ENTITY_OPEN_EVENT } from "../../../lib/entity-open";
import type { CalendarProposal } from "../../../lib/runtime.types.anw";
import { WorkspaceContext, type WorkspaceContextValue } from "../../workspaces/workspace-context";
import { dayGeometry } from "../grid-layout";
import { useCalendarProposals } from "../hooks/use-calendar-proposals";
import { CalendarProposalsContext, ProposalBlocks } from "./proposal-blocks";

afterEach(cleanup);

const W = "00000000-0000-4000-8000-0000000000b1";
const ROOM = "00000000-0000-4000-8000-0000000000c1";
const DAY = new Date(2026, 11, 3);
const at = (h: number, m = 0) => new Date(2026, 11, 3, h, m).getTime();

const MOVE: CalendarProposal = {
  id: "00000000-0000-4000-8000-0000000000f1",
  diName: "D.I. Mike",
  kind: "move",
  eventId: "00000000-0000-4000-8000-0000000000e1",
  title: "Design review",
  startMs: at(14),
  endMs: at(15),
  allDay: false,
  messageId: "00000000-0000-4000-8000-000000000001",
  channelId: ROOM,
};
const CREATE: CalendarProposal = {
  ...MOVE,
  id: "00000000-0000-4000-8000-0000000000f2",
  kind: "create",
  eventId: null,
  title: "Prep block",
  startMs: at(9),
  endMs: at(10),
  messageId: "00000000-0000-4000-8000-000000000002",
};
const ELSEWHERE: CalendarProposal = {
  ...MOVE,
  id: "00000000-0000-4000-8000-0000000000f3",
  title: "Next week",
  startMs: at(9) + 7 * 86_400_000,
  endMs: at(10) + 7 * 86_400_000,
};

function wrap(on: boolean, children: ReactNode) {
  return (
    <WorkspaceContext.Provider value={{ anwEnabled: on } as unknown as WorkspaceContextValue}>
      {children}
    </WorkspaceContext.Provider>
  );
}

function Column({ list }: { list: CalendarProposal[] }) {
  return (
    <CalendarProposalsContext.Provider value={list}>
      <ProposalBlocks geom={dayGeometry(DAY)} />
    </CalendarProposalsContext.Provider>
  );
}

describe("proposal blocks", () => {
  it("dashed block until decided", async () => {
    // The person's calendar reads its pending proposals; the chat feed says when one moves.
    let current: CalendarProposal[] = [MOVE, CREATE, ELSEWHERE];
    const reads: string[] = [];
    let notify: (() => void) | null = null;
    const runtime = {
      anw: {
        calendarProposals: (workspaceId: string) => {
          reads.push(workspaceId);
          return Promise.resolve(current);
        },
      },
    };
    const watch = (onChange: () => void) => {
      notify = onChange;
      return () => {
        notify = null;
      };
    };
    function Page() {
      const list = useCalendarProposals(runtime, W, watch);
      return <Column list={list} />;
    }
    render(wrap(true, <Page />));

    // Two blocks on this day (the next week's isn't here), dashed, with title and D.I.
    await waitFor(() =>
      expect(document.querySelectorAll("[data-slot='proposal-block']")).toHaveLength(2),
    );
    const block = screen.getByRole("button", { name: /Design review/ });
    expect(block.className).toContain("border-dashed");
    expect(block.textContent).toContain("D.I. Mike");
    expect(screen.getByRole("button", { name: /Prep block/ })).toBeTruthy();
    expect(screen.queryByText(/Next week/)).toBeNull();

    // Never draggable, and a press on it never reaches the grid's gestures.
    expect(block.getAttribute("draggable")).toBe("false");
    let reachedGrid = false;
    const parent = block.parentElement!;
    parent.addEventListener("pointerdown", () => {
      reachedGrid = true;
    });
    fireEvent.pointerDown(block);
    expect(reachedGrid).toBe(false);

    // Clicking opens its message in the D.I. channel.
    const opened: unknown[] = [];
    const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, onOpen);
    fireEvent.click(block);
    window.removeEventListener(ENTITY_OPEN_EVENT, onOpen);
    expect(opened).toEqual([{ type: "chat_channel", id: ROOM, messageId: MOVE.messageId }]);

    // Decided: the next read leaves it out, and its block goes.
    current = [CREATE];
    await act(async () => {
      notify?.();
    });
    await waitFor(() => expect(screen.queryByRole("button", { name: /Design review/ })).toBeNull());
    expect(screen.getByRole("button", { name: /Prep block/ })).toBeTruthy();
    expect(reads.length).toBeGreaterThanOrEqual(2);
  });

  it("renders nothing while ANW is off", async () => {
    const runtime = { anw: { calendarProposals: () => Promise.resolve([MOVE]) } };
    function Page() {
      const list = useCalendarProposals(runtime, W, undefined);
      return <Column list={list} />;
    }
    render(wrap(false, <Page />));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-slot='proposal-block']")).toBeNull();
  });
});
