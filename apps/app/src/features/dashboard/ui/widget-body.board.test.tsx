// ANW-12, HW-24 (AC12): a placed Board renders through WidgetBody. The
// platform gate doesn't read ANW (that is the gallery's gate and the grid's,
// HW-5), so it draws its lists where ANW is on; where it's off (a tile the
// grid shows only in edit mode) it draws its name alone and loads no code.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import type { AnwBoard } from "@/lib/runtime.types.anw";

import { WorkspaceContext, type WorkspaceContextValue } from "../../workspaces/workspace-context";
import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../context/dashboard-data-context";
import { TileBoxProvider } from "../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../kit/tile-boxes";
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
        <TileBoxProvider box={tileBoxFor(TILE_BOXES[2]!, "4x2")}>
          <WidgetBody widget={{ id: "b1", type: "board", size: "4x2", x: 0, y: 0, config: {} }} />
        </TileBoxProvider>
      </DashboardSources>
    </WorkspaceContext.Provider>,
  );
}

describe("a placed Board through WidgetBody", () => {
  it("renders its lists where ANW is on", async () => {
    renderBody(true);
    // The widget's code loads on first use (`anw/lazy.tsx`).
    expect(await screen.findByText("At work")).toBeTruthy();
    expect(screen.getByText("Available now")).toBeTruthy();
  });

  it("draws its name alone where ANW is off, nothing about agents", () => {
    const { container } = renderBody(false);
    expect(container.textContent).toBe("Board");
  });
});
