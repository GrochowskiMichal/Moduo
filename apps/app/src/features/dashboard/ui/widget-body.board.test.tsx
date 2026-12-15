// ANW-12 (AC18): a placed Board renders through WidgetBody — the platform gate
// doesn't read ANW (that is the gallery's gate and the widget's own), so it
// draws its groups where ANW is on and nothing (no placeholder) where it's off.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import type { AnwBoard } from "@/lib/runtime.types.anw";

import { WorkspaceContext, type WorkspaceContextValue } from "../../workspaces/workspace-context";
import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../context/dashboard-data-context";
import { WidgetBody } from "./widget-body";

afterEach(cleanup);

const BOARD: AnwBoard = {
  channelId: "c1",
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
  ],
  leases: [],
  approvals: [],
  questions: [],
};

function renderBody(anwEnabled: boolean) {
  const workspace = {
    anwEnabled,
    selectedWorkspaceId: "w1",
    modulePermissions: { tasks: "edit", notes: "edit" },
  } as unknown as WorkspaceContextValue;
  return render(
    <WorkspaceContext.Provider value={workspace}>
      <DashboardSources value={makeMockDashboardData({ anwBoard: loadedSource(BOARD) })}>
        <WidgetBody widget={{ id: "b1", type: "board", size: "4x2", x: 0, y: 0, config: {} }} />
      </DashboardSources>
    </WorkspaceContext.Provider>,
  );
}

describe("a placed Board through WidgetBody", () => {
  it("renders its groups where ANW is on", async () => {
    renderBody(true);
    // The widget's code loads on first use (`anw/lazy.tsx`).
    expect(await screen.findByText("At work")).toBeTruthy();
    expect(screen.getByText("available now")).toBeTruthy();
  });

  it("renders nothing where ANW is off, not a platform placeholder", () => {
    const { container } = renderBody(false);
    expect(container.textContent).toBe("");
  });
});
