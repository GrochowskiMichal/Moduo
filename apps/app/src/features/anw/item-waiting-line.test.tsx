// ANW-9 (specs/anw-v1.md AC12 for the app): a task with a pending proposal
// shows a line that opens its approval message in the D.I. channel, through
// chat's deep link. Hidden when ANW is off, and when nothing waits.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import type { ItemProposal } from "../../lib/runtime.types.anw";
import { WorkspaceContext, type WorkspaceContextValue } from "../workspaces/workspace-context";
import { ItemWaitingLine } from "./item-waiting-line";

afterEach(cleanup);

const W = "00000000-0000-4000-8000-0000000000b1";
const TASK = "00000000-0000-4000-8000-0000000000e1";
const ROOM = "00000000-0000-4000-8000-0000000000c1";
const MSG = "00000000-0000-4000-8000-000000000001";

const PENDING: ItemProposal = {
  id: "00000000-0000-4000-8000-0000000000f1",
  diId: "00000000-0000-4000-8000-0000000000d1",
  diName: "D.I. Mike",
  messageId: MSG,
  channelId: ROOM,
  createdAt: "2026-12-01T10:00:00Z",
};

function fake(list: ItemProposal[]) {
  const reads: string[] = [];
  return {
    reads,
    runtime: {
      anw: {
        itemProposals: (workspaceId: string, entityType: "task", entityId: string) => {
          reads.push(`${workspaceId}:${entityType}:${entityId}`);
          return Promise.resolve(list);
        },
      },
    },
  };
}

function withAnw(on: boolean, children: ReactNode) {
  return (
    <WorkspaceContext.Provider value={{ anwEnabled: on } as unknown as WorkspaceContextValue}>
      {children}
    </WorkspaceContext.Provider>
  );
}

describe("ItemWaitingLine (ANW-9)", () => {
  it("the item shows a line that opens the message", async () => {
    const f = fake([PENDING]);
    const opened: unknown[] = [];
    const listen = (e: Event) => opened.push((e as CustomEvent).detail);
    window.addEventListener(ENTITY_OPEN_EVENT, listen);
    try {
      render(
        withAnw(
          true,
          <ItemWaitingLine
            workspaceId={W}
            entityType="task"
            entityId={TASK}
            runtime={f.runtime}
          />,
        ),
      );
      const line = await screen.findByRole("button", { name: /D\.I\. Mike proposes a change/ });
      expect(f.reads).toEqual([`${W}:task:${TASK}`]);
      fireEvent.click(line);
      expect(opened).toEqual([
        expect.objectContaining({ type: "chat_channel", id: ROOM, messageId: MSG }),
      ]);
    } finally {
      window.removeEventListener(ENTITY_OPEN_EVENT, listen);
    }
  });

  it("hidden when off, and when nothing waits", async () => {
    const off = fake([PENDING]);
    const { container, unmount } = render(
      withAnw(
        false,
        <ItemWaitingLine workspaceId={W} entityType="task" entityId={TASK} runtime={off.runtime} />,
      ),
    );
    expect(container.textContent).toBe("");
    expect(off.reads).toEqual([]);
    unmount();

    const none = fake([]);
    const r = render(
      withAnw(
        true,
        <ItemWaitingLine workspaceId={W} entityType="task" entityId={TASK} runtime={none.runtime} />,
      ),
    );
    await waitFor(() => expect(none.reads.length).toBe(1));
    expect(r.container.textContent).toBe("");
  });
});
