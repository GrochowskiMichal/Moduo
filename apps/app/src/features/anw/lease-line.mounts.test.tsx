// ANW-6 (specs/anw-v1.md AC9) where people see it: the task panel (its side
// panel and its full-page layout) and the event popover each show the item's
// lease line, read for that item, and nothing while ANW is off.

import { afterEach, beforeAll, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

rs.mock("../tasks/assignees", () => ({
  useAssignees: () => ({ assignees: [], currentUserId: "u1", byId: () => null }),
  previewAssign: async () => null,
  initialsOf: (name: string) => name.slice(0, 2).toUpperCase(),
}));

rs.mock("../spine/hooks/use-comment-people", () => ({
  useCommentPeople: () => ({
    currentUserId: "u1",
    mentionable: [],
    names: [],
    nameOf: () => null,
    personOf: () => null,
  }),
}));

import { TooltipProvider } from "../../components/ui/tooltip";
import type { ItemLease } from "../../lib/runtime.types.anw";
import type { CalendarEventModel } from "../calendar/events";
import { EventPopover } from "../calendar/ui/event-popover";
import { makeTask } from "../tasks/helpers";
import type { Bucket, Task } from "../tasks/model";
import { renderWithTasks } from "../tasks/testing/render-with-tasks";
import { TaskDetailPanel } from "../tasks/ui/task-detail-panel";
import { WorkspaceContext } from "../workspaces/workspace-context";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(cleanup);

const IN_12_MIN = () => new Date(Date.now() + 12 * 60_000 - 1_000).toISOString();

/** A runtime whose only port is ANW's lease reads, holding a lease on `held`. */
function leaseRuntime(held: { type: "task" | "event"; id: string; name: string }) {
  const reads: string[] = [];
  const runtime = {
    anw: {
      itemLease: (_ws: string, type: "task" | "event", id: string) => {
        reads.push(`${type}:${id}`);
        const lease: ItemLease | null =
          type === held.type && id === held.id
            ? {
                entityType: type,
                entityId: id,
                diId: "D1",
                holderName: held.name,
                expiresAt: IN_12_MIN(),
              }
            : null;
        return Promise.resolve(lease);
      },
      watchLease: () => () => {},
    },
  };
  return { runtime: runtime as never, reads };
}

function anw(enabled: boolean) {
  return ({ children }: { children: ReactNode }) => (
    <WorkspaceContext.Provider value={{ anwEnabled: enabled } as never}>
      {children}
    </WorkspaceContext.Provider>
  );
}

const INBOX: Bucket = {
  id: "inbox",
  workspaceId: "w",
  ownerId: "u1",
  name: "Inbox",
  isSystem: true,
  group: null,
  position: "a",
  createdAt: "",
  updatedAt: "",
  deletedAt: null,
};

const T1: Task = {
  ...makeTask({ workspaceId: "w", bucketId: "inbox", title: "Held task", position: "a" }),
  id: "t1",
  creatorId: "u1",
  assigneeId: "u1",
};

async function openTask(layout: "panel" | "page", enabled: boolean) {
  const fake = leaseRuntime({ type: "task", id: "t1", name: "D.I. Anna" });
  await renderWithTasks(
    <TooltipProvider>
      <TaskDetailPanel
        task={T1}
        layout={layout}
        runtime={fake.runtime}
        onRequestCapture={() => {}}
        onSelectTask={() => {}}
      />
    </TooltipProvider>,
    { seed: { buckets: [INBOX], tasks: [T1] }, workspaceId: "w", wrapper: anw(enabled) },
  );
  return fake;
}

describe("the task panel's lease line", () => {
  for (const layout of ["panel", "page"] as const) {
    it(`shows holder and minutes left in the ${layout} layout`, async () => {
      const fake = await openTask(layout, true);
      await screen.findByText("D.I. Anna · 12 min left");
      expect(fake.reads).toContain("task:t1");
    });
  }

  it("shows nothing while ANW is off", async () => {
    const fake = await openTask("panel", false);
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Task title" })).toBeTruthy());
    expect(fake.reads).toEqual([]);
    expect(document.querySelector('[data-slot="lease-line"]')).toBeNull();
  });
});

const EVENT: CalendarEventModel = {
  id: "ev-a",
  workspaceId: "w",
  ownerId: "u1",
  sourceAccountId: null,
  externalEventId: null,
  calendarId: "moduo",
  title: "Design review",
  description: "",
  startsAt: "2026-11-03T10:00:00.000Z",
  endsAt: "2026-11-03T11:00:00.000Z",
  allDay: false,
  rrule: null,
  status: "confirmed",
  location: null,
  color: null,
  createdAt: "2026-10-20T10:00:00.000Z",
  updatedAt: "2026-10-20T10:00:00.000Z",
  deletedAt: null,
  attendees: [],
  isPrivate: false,
};

function openPopover(enabled: boolean) {
  const fake = leaseRuntime({ type: "event", id: "ev-a", name: "D.I. Mike" });
  const Wrapper = anw(enabled);
  render(
    <Wrapper>
      <EventPopover
        event={EVENT}
        occStartMs={Date.parse(EVENT.startsAt)}
        occEndMs={Date.parse(EVENT.endsAt)}
        anchorRect={new DOMRect(0, 0, 10, 10)}
        canEdit
        sourceLabel={null}
        runtime={fake.runtime}
        onOpenDetail={() => {}}
        onDelete={() => {}}
        onClose={() => {}}
      />
    </Wrapper>,
  );
  return fake;
}

describe("the event popover's lease line", () => {
  it("shows holder and minutes left", async () => {
    const fake = openPopover(true);
    await screen.findByText("D.I. Mike · 12 min left");
    expect(fake.reads).toEqual(["event:ev-a"]);
  });

  it("shows nothing while ANW is off", async () => {
    const fake = openPopover(false);
    await screen.findByText("Design review");
    expect(fake.reads).toEqual([]);
    expect(document.querySelector('[data-slot="lease-line"]')).toBeNull();
  });
});
