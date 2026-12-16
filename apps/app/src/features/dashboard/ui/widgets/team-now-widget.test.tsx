// HW-23 — the live Team now tile, drawn through the data context and the
// workspace's members: each person with Chat's now line (through the seam)
// and Tasks' load line, you first; just you is the solo state; a picked team
// is the title.
import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

import { makeTask } from "@/features/tasks/helpers";
import type { Task, TaskQueueEntry, TasksModuleBundle } from "@/features/tasks/model";
import type { WorkspaceMember } from "@/features/workspaces/types";
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "@/features/workspaces/workspace-context";
import { AuthContext } from "@/providers/auth-provider";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import { copyProblems } from "../../kit/copy";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { registerTeamNow, type TeamNow } from "../../team-now";
import {
  INVITE_LABEL,
  TEAM_EMPTY,
  TEAM_ERROR,
  TEAM_NONE,
  TEAM_NOW_NAME,
  TEAM_SOLO,
  TeamNowBody,
  TeamNowWidget,
} from "./team-now-widget";

afterEach(() => {
  cleanup();
  registerTeamNow(null);
});

const ME = "u-me";
const ANA = "u-ana";

function member(userId: string, name: string, perms = ["tasks.edit"]): WorkspaceMember {
  return {
    id: `m-${userId}`,
    workspaceId: "ws-mock",
    userId,
    role: "editor",
    roleId: null,
    overrides: {},
    perms: perms as WorkspaceMember["perms"],
    joinedAt: null,
    isActive: true,
    removedAt: null,
    displayName: name,
    avatarUrl: null,
  };
}

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    ...makeTask({ workspaceId: "ws-mock", bucketId: "b1", title: id, position: id }),
    id,
    creatorId: ME,
    statusCategory: "todo",
    ...over,
  };
}

const QUEUE: TaskQueueEntry[] = [
  {
    id: "q1",
    workspaceId: "ws-mock",
    userId: ANA,
    taskId: "a1",
    position: "1",
    queuedAt: "2026-10-14T08:00:00Z",
    updatedAt: "2026-10-14T08:00:00Z",
  },
];

const BUNDLE: TasksModuleBundle = {
  buckets: [],
  tasks: [
    task("a1", { assigneeId: ANA, estimateMinutes: 90 }),
    task("a2", { assigneeId: ANA, status: "in_progress", statusCategory: "in_progress" }),
  ],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
  teams: [{ id: "design", name: "Design team" }] as TasksModuleBundle["teams"],
  teamMembers: [{ teamId: "design", userId: ANA }] as TasksModuleBundle["teamMembers"],
};

const WIDGET: WidgetInstance = { id: "w-team", type: "team", size: "4x2", x: 0, y: 0, config: {} };

function Live({
  members,
  widget = WIDGET,
  perms = [],
  role = "member",
}: {
  members: WorkspaceMember[];
  widget?: WidgetInstance;
  perms?: string[];
  role?: string;
}) {
  const workspace = {
    members,
    myPerms: perms,
    selectedWorkspace: { role },
  } as unknown as WorkspaceContextValue;
  const wrap = (node: ReactNode) => (
    <AuthContext.Provider value={{ userId: ME } as never}>
      <WorkspaceContext.Provider value={workspace}>{node}</WorkspaceContext.Provider>
    </AuthContext.Provider>
  );
  return wrap(
    <DashboardSources
      value={makeMockDashboardData({
        tasks: loadedSource(BUNDLE),
        taskQueue: loadedSource(QUEUE),
      })}
    >
      <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "4x2")}>
        <TeamNowWidget widget={widget} size="4x2" canWrite updateConfig={() => {}} />
      </TileBoxProvider>
    </DashboardSources>,
  );
}

const NOW_OF: Record<string, TeamNow> = {
  [ANA]: { text: "Focusing", tail: "until 11:30", tone: "busy" },
};

describe("the live tile", () => {
  it("draws each person with Chat's now line and Tasks' load, you first", () => {
    registerTeamNow(() => (userId) => NOW_OF[userId] ?? null);
    const { container } = render(
      <Live members={[member(ANA, "Ana Nowak"), member(ME, "Maciej Grzywacz")]} />,
    );
    const people = Array.from(container.querySelectorAll("[data-person]"));
    expect(people.map((el) => el.getAttribute("data-person"))).toEqual([ME, ANA]);
    const ana = container.querySelector(`[data-person="${ANA}"]`);
    expect(ana?.textContent).toContain("Ana Nowak");
    expect(ana?.querySelector("[data-team-now]")?.textContent).toBe("Focusinguntil 11:30");
    expect(ana?.querySelector("[data-team-now] + [data-team-load]")?.textContent).toBe(
      "Focus 1, about 1 h 30 min, 1 in progress",
    );
    expect(container.querySelector(`[data-person="${ME}"]`)?.textContent).toContain("(you)");
    expect(screen.getByText("Team now")).toBeTruthy();
    expect(container.textContent).not.toContain("·");
  });

  it("without Chat's hook, shows the load only", () => {
    const { container } = render(
      <Live members={[member(ANA, "Ana Nowak"), member(ME, "Maciej Grzywacz")]} />,
    );
    expect(container.querySelector("[data-team-now]")).toBeNull();
    expect(container.querySelectorAll("[data-team-load]")).toHaveLength(2);
  });

  it("just you: the solo state, with Invite someone only for those who may invite", () => {
    render(<Live members={[member(ME, "Maciej Grzywacz")]} />);
    expect(screen.getByText("Just you here for now")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Invite someone" })).toBeNull();
    cleanup();
    render(<Live members={[member(ME, "Maciej Grzywacz")]} perms={["ws.invite"]} />);
    expect(screen.getByRole("button", { name: "Invite someone" })).toBeTruthy();
  });

  it("one team picked: its name is the title and only its people show", () => {
    const { container } = render(
      <Live
        members={[member(ANA, "Ana Nowak"), member(ME, "Maciej Grzywacz")]}
        widget={{ ...WIDGET, config: { teamId: "design" } }}
      />,
    );
    expect(screen.getByText("Design team")).toBeTruthy();
    const people = Array.from(container.querySelectorAll("[data-person]"));
    expect(people.map((el) => el.getAttribute("data-person"))).toEqual([ANA]);
  });

  it("waits quietly until the member list is read: never 'Just you' before", () => {
    // The read list always holds me; without me it isn't read yet (or failed).
    const { container } = render(<Live members={[]} />);
    expect(screen.queryByText("Just you here for now")).toBeNull();
    expect(container.querySelectorAll("[data-person]").length).toBe(0);
  });

  it("draws outside a data provider without crashing", () => {
    render(<TeamNowWidget widget={WIDGET} size="4x2" canWrite updateConfig={() => {}} />);
    expect(screen.queryByText("Just you here for now")).toBeNull();
  });
});

describe("the empty words", () => {
  const box = tileBoxFor(TILE_BOXES[2], "4x2");
  it("a picked team with nobody says so; with no team picked it doesn't name one", () => {
    render(
      <TileBoxProvider box={box}>
        <TeamNowBody rows={[]} teamName="Design team" />
      </TileBoxProvider>,
    );
    expect(screen.getByText(TEAM_EMPTY)).toBeTruthy();
    cleanup();
    render(
      <TileBoxProvider box={box}>
        <TeamNowBody rows={[]} />
      </TileBoxProvider>,
    );
    expect(screen.getByText(TEAM_NONE)).toBeTruthy();
    expect(screen.queryByText(TEAM_EMPTY)).toBeNull();
  });

  it("every Team now string passes the copy rules", () => {
    for (const s of [TEAM_NOW_NAME, TEAM_SOLO, TEAM_EMPTY, TEAM_NONE, TEAM_ERROR, INVITE_LABEL]) {
      expect(copyProblems(s, { emptyState: true })).toEqual([]);
    }
  });
});
