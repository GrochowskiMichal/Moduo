// HW-16 — Close the day (W53), live: the widget through the dashboard data
// context (the tasks store, Catch up's open items), its states, and its
// closed day from the tile's config.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { ChatCatchupItem, ChatMessage } from "@/features/chat/model";
import { makeTask } from "@/features/tasks/helpers";
import type { Task } from "@/features/tasks/model";
import { formatTime } from "@/lib/time-format";
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "../../../workspaces/workspace-context";
import { closePatch } from "../../close-day";
import { pendingWhile } from "../../context/close-day-data";
import {
  type DashboardData,
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetSize } from "../../engine/types";
import { tileStatus } from "../../kit/source-gate";
import { TileActionsProvider } from "../../kit/tile-actions";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { CLOSE_DAY_CLEAR, closedWords, ROLL_LABEL } from "./close-day-parts";
import { closeDaySignals, CloseDayWidget, writesNotes } from "./close-day-widget";

afterEach(cleanup);

const ME = "u-me";
const HOUR = 3_600_000;
// The calendar has answered (the meetings are read from it).
const ANSWERED: Partial<DashboardData> = {
  calendar: { ...makeMockDashboardData().calendar, updatedAt: 1 },
};

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "w1", bucketId: "ops", title: id, position: id }),
    id,
    creatorId: ME,
    assigneeId: ME,
    statusCategory: "todo",
    ...over,
  };
}

const TASKS = {
  buckets: [],
  tasks: [] as Task[],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
};

const CATCHUP: ChatCatchupItem = {
  id: "c1",
  channelId: "design",
  messageId: "m1",
  chainRootId: null,
  reason: "mention",
  actorId: "u-ana",
  createdAt: new Date(Date.now() - HOUR).toISOString(),
  laterUntil: null,
  returnedAt: null,
  at: new Date(Date.now() - HOUR).toISOString(),
};

const MESSAGE = {
  id: "m1",
  workspaceId: "w1",
  channelId: "design",
  parentId: null,
  replyToId: null,
  kind: "message",
  authorId: "u-ana",
  body: "can you look at v3?",
  deletedAt: null,
  createdAt: CATCHUP.createdAt,
  updatedAt: CATCHUP.createdAt,
} as unknown as ChatMessage;

function renderLive(
  data: Partial<DashboardData>,
  {
    size = "2x2",
    config = {},
    canWrite = true,
  }: { size?: WidgetSize; config?: Record<string, unknown>; canWrite?: boolean } = {},
) {
  const auth = { userId: ME } as AuthContextValue;
  const workspace = {
    anwEnabled: false,
    selectedWorkspaceId: "w1",
    modulePermissions: {
      notes: "edit",
      tasks: "edit",
      calendar: "edit",
      contacts: "edit",
      chat: "edit",
    },
  } as unknown as WorkspaceContextValue;
  const updateConfig = rs.fn();
  const view = render(
    <AuthContext.Provider value={auth}>
      <WorkspaceContext.Provider value={workspace}>
        <DashboardSources value={makeMockDashboardData({ ...ANSWERED, ...data })}>
          <TileActionsProvider
            actions={{
              expand: () => {},
              openSettings: () => {},
              openModule: null,
              expanded: false,
            }}
          >
            <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
              <CloseDayWidget
                widget={{ id: "cd1", type: "close-day", size, x: 0, y: 0, config }}
                size={size}
                canWrite={canWrite}
                updateConfig={updateConfig}
              />
            </TileBoxProvider>
          </TileActionsProvider>
        </DashboardSources>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>,
  );
  return { ...view, updateConfig };
}

const drifted = task("Review the Q1 hiring plan comments", {
  scheduledAt: new Date(Date.now() - 2 * HOUR).toISOString(),
});

describe("Close the day, live (HW-16, W53)", () => {
  it("lists your drifted tasks and chat asked of you, with the roll button", () => {
    renderLive({
      tasks: loadedSource({ ...TASKS, tasks: [drifted] }),
      catchupChat: loadedSource({
        items: [CATCHUP],
        messages: { m1: MESSAGE },
        people: [{ userId: "u-ana", name: "Ana", avatarUrl: null, role: "member" }],
        channels: [
          { id: "design", kind: "channel", name: "design", dmKey: null, archivedAt: null },
        ] as never,
      }),
    });
    expect(screen.getByText("Review the Q1 hiring plan comments")).toBeTruthy();
    expect(screen.getByText("Ana in #design: can you look at v3?")).toBeTruthy();
    expect(screen.getByText(ROLL_LABEL)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tomorrow: Review the Q1 hiring plan comments" }),
    ).toBeTruthy();
  });

  it("with nothing open says so, with Close the day, and closing writes the day", () => {
    const { updateConfig } = renderLive({ tasks: loadedSource(TASKS) });
    expect(screen.getByText(CLOSE_DAY_CLEAR)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close the day" }));
    expect(updateConfig).toHaveBeenCalledTimes(1);
    expect(updateConfig.mock.calls[0]?.[0]).toMatchObject({ closedOn: expect.any(String) });
  });

  it("an idle read (the gallery's preview, a source that's off) never holds the tile", () => {
    renderLive({ tasks: loadedSource(TASKS), calendar: makeMockDashboardData().calendar });
    expect(screen.getByText(CLOSE_DAY_CLEAR)).toBeTruthy();
  });

  it("with only chat open, the button says Close the day, not Roll", () => {
    renderLive({
      tasks: loadedSource(TASKS),
      catchupChat: loadedSource({
        items: [CATCHUP],
        messages: { m1: MESSAGE },
        people: [],
        channels: [],
      }),
    });
    expect(screen.queryByText(ROLL_LABEL)).toBeNull();
    expect(screen.getByRole("button", { name: "Close the day" })).toBeTruthy();
  });

  it("closed today: the time and nothing else", () => {
    const at = Date.now();
    renderLive({ tasks: loadedSource({ ...TASKS, tasks: [drifted] }) }, { config: closePatch(at) });
    const time = formatTime(at);
    expect(screen.getByText(closedWords(time))).toBeTruthy();
    expect(screen.queryByText("Review the Q1 hiring plan comments")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a view member gets no Tomorrow, and the button only closes the day", () => {
    renderLive({ tasks: loadedSource({ ...TASKS, tasks: [drifted] }) }, { canWrite: false });
    expect(screen.queryByRole("button", { name: /^Tomorrow/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Close the day" })).toBeTruthy();
  });
});

describe("Add notes needs Notes you can write in", () => {
  it("editors and admins (owners), not viewers", () => {
    expect(["edit", "admin", "view", "none", undefined].map(writesNotes)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe("a read that's on and hasn't answered holds the tile", () => {
  const idle = { data: 0, loading: false, error: false, reload: () => Promise.resolve() };
  it("loading while on and never answered; idle while off; answered or failed is not", () => {
    expect(pendingWhile(idle, true).loading).toBe(true);
    expect(pendingWhile(idle, false).loading).toBe(false);
    expect(pendingWhile({ ...idle, updatedAt: 5 }, true).loading).toBe(false);
    expect(pendingWhile({ ...idle, error: true }, true).loading).toBe(false);
  });
});

describe("Close the day's state from its reads (AC13)", () => {
  const READY = { loading: false, error: false, updatedAt: 1000 };
  it("holds while chat or the meetings' notes have no answer yet", () => {
    expect(tileStatus(closeDaySignals(READY, [{ loading: true, error: false }]), false).state).toBe(
      "loading",
    );
  });
  it("a failed first tasks read is the error state", () => {
    const s = closeDaySignals({ loading: false, error: true, updatedAt: null }, [
      { loading: false, error: false },
    ]);
    expect(tileStatus(s, false).state).toBe("error");
  });
});
