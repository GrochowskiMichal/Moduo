// ANW-9 (specs/anw-v1.md AC12 for the app): a task with a pending proposal
// shows a line that opens its approval message in the D.I. channel, through
// chat's deep link. Hidden when ANW is off, and when nothing waits.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import { ENTITY_OPEN_EVENT } from "../../lib/entity-open";
import type { AnwProposal, ItemProposal } from "../../lib/runtime.types.anw";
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

const DETAIL: AnwProposal = {
  id: PENDING.id,
  opName: "tasks_op_update_with",
  entityType: "task",
  entityId: TASK,
  state: "pending",
  error: null,
  changes: [
    { field: "title", before: "Launch plan", after: "Launch plan v2" },
    { field: "status", before: "todo", after: "in_progress" },
  ],
};

function fake(list: ItemProposal[], detail: AnwProposal | null = null) {
  const reads: string[] = [];
  const details: string[] = [];
  let current = list;
  return {
    reads,
    details,
    set(next: ItemProposal[]) {
      current = next;
    },
    runtime: {
      anw: {
        itemProposals: (workspaceId: string, entityType: "task", entityId: string) => {
          reads.push(`${workspaceId}:${entityType}:${entityId}`);
          return Promise.resolve(current);
        },
        getProposal: (workspaceId: string, id: string) => {
          details.push(`${workspaceId}:${id}`);
          return detail ? Promise.resolve(detail) : Promise.reject(new Error("not there"));
        },
      },
    },
  };
}

/** The live signal the panel hands in (the chat feed): the test fires it. */
function signal() {
  const fns = new Set<() => void>();
  return {
    watch: (fn: () => void) => {
      fns.add(fn);
      return () => {
        fns.delete(fn);
      };
    },
    fire: () => {
      for (const fn of fns) fn();
    },
    get size() {
      return fns.size;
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
          <ItemWaitingLine workspaceId={W} entityType="task" entityId={TASK} runtime={f.runtime} />,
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

  it("shows the real before → after to a reader who can see the item, and stays live", async () => {
    const f = fake([PENDING], DETAIL);
    const live = signal();
    render(
      withAnw(
        true,
        <ItemWaitingLine
          workspaceId={W}
          entityType="task"
          entityId={TASK}
          runtime={f.runtime}
          watch={live.watch}
        />,
      ),
    );
    await screen.findByRole("button", { name: /D\.I\. Mike proposes a change/ });
    const changes = await screen.findAllByText(/Launch plan|todo|in_progress/);
    expect(changes.length).toBeGreaterThan(0);
    expect(screen.getByText("Launch plan v2")).toBeTruthy();
    expect(screen.getByText("in_progress")).toBeTruthy();
    expect(f.details).toEqual([`${W}:${PENDING.id}`]);

    // Decided while the panel stays open: the feed says so and the line goes.
    expect(live.size).toBe(1);
    f.set([]);
    live.fire();
    await waitFor(() => expect(f.reads.length).toBe(2));
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  });

  it("a reader the proposal's detail is hidden from sees only the line", async () => {
    const f = fake([PENDING], null);
    const { container } = render(
      withAnw(
        true,
        <ItemWaitingLine workspaceId={W} entityType="task" entityId={TASK} runtime={f.runtime} />,
      ),
    );
    await screen.findByRole("button", { name: /D\.I\. Mike proposes a change/ });
    await waitFor(() => expect(f.details.length).toBe(1));
    expect(container.querySelectorAll('[data-slot="approval-change"]').length).toBe(0);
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
        <ItemWaitingLine
          workspaceId={W}
          entityType="task"
          entityId={TASK}
          runtime={none.runtime}
        />,
      ),
    );
    await waitFor(() => expect(none.reads.length).toBe(1));
    expect(r.container.textContent).toBe("");
  });
});
