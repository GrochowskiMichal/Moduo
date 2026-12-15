// HW-35 — the live Activity tile, drawn through the data context: notices and
// links as one list under their days, a link shown once, mutes, the scope's
// name, and "N more" opening the bell.
import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

import type { NotificationItem } from "@/features/spine/notifications";
import type { RecentLinkItem } from "@/features/spine/recent";
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from "@/features/workspaces/workspace-context";
import { shortcutEvent } from "@/lib/shortcuts";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { PageScopeProvider } from "../../context/page-scope";
import type { WidgetInstance, WidgetSize } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { ActivityWidget } from "./activity-widget";

afterEach(cleanup);

const minsAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function notice(id: string, over: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id,
    source: "spine",
    workspaceId: "ws",
    targetType: "task",
    targetId: `t-${id}`,
    op: "tasks.completed",
    payload: { title: `Task ${id}` },
    createdAt: minsAgo(5),
    readAt: null,
    dismissedAt: null,
    actorType: "user",
    actorId: "u-ana",
    actorLabel: "Ana Nowak",
    ...over,
  };
}

const LINK: RecentLinkItem = {
  id: "l1",
  relationKind: "references",
  origin: "manual",
  createdAt: minsAgo(30),
  createdBy: "u-jonas",
  source: { type: "note", id: "n1", label: "Phase 2 risks", icon: null, tombstoned: false },
  target: { type: "company", id: "c1", label: "Northwind", icon: null, tombstoned: false },
};

const WORKSPACE = {
  selectedWorkspaceId: "ws",
  members: [{ userId: "u-jonas", displayName: "Jonas Schmidt" }],
  modulePermissions: { tasks: "edit", notes: "edit", chat: "edit" },
} as unknown as WorkspaceContextValue;

const WIDGET: WidgetInstance = {
  id: "w-act",
  type: "activity",
  size: "2x2",
  x: 0,
  y: 0,
  config: {},
};

function Live({
  notices = [],
  links = [],
  size = "2x2",
  wrap = (n) => n,
}: {
  notices?: NotificationItem[];
  links?: RecentLinkItem[];
  size?: WidgetSize;
  wrap?: (node: ReactNode) => ReactNode;
}) {
  return (
    <WorkspaceContext.Provider value={WORKSPACE}>
      <DashboardSources
        value={makeMockDashboardData({
          notifications: loadedSource(notices),
          recentLinks: loadedSource(links),
        })}
      >
        {wrap(
          <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
            <ActivityWidget
              widget={{ ...WIDGET, size }}
              size={size}
              canWrite
              updateConfig={() => {}}
            />
          </TileBoxProvider>,
        )}
      </DashboardSources>
    </WorkspaceContext.Provider>
  );
}

describe("the live Activity tile", () => {
  it("says nothing has happened yet, quietly", () => {
    render(<Live />);
    expect(screen.getByText("Nothing has happened yet")).toBeTruthy();
  });

  it("lists notices and links as sentences under their day", () => {
    render(<Live notices={[notice("a")]} links={[LINK]} />);
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Ana Nowak")).toBeTruthy();
    expect(screen.getByText(/completed “Task a”/)).toBeTruthy();
    expect(screen.getByText("Jonas Schmidt")).toBeTruthy();
    expect(screen.getByText(/linked Phase 2 risks to Northwind/)).toBeTruthy();
  });

  it("shows a link once when its notice came too", () => {
    const linkNotice = notice("ln", {
      op: "links.create",
      targetType: "note",
      targetId: "n1",
      payload: { link_id: "l1", relation_kind: "references" },
      actorId: "u-jonas",
      actorLabel: "Jonas Schmidt",
    });
    render(<Live notices={[linkNotice]} links={[LINK]} />);
    expect(screen.getAllByText("Jonas Schmidt")).toHaveLength(1);
    expect(screen.queryByText(/linked this/)).toBeNull();
  });

  it("is titled after a scoped page", () => {
    render(
      <Live
        notices={[notice("a")]}
        wrap={(node) => (
          <PageScopeProvider
            value={{ scope: { kind: "project", id: "b", label: "Northwind" }, people: null }}
          >
            {node}
          </PageScopeProvider>
        )}
      />,
    );
    expect(screen.getByText("Northwind activity")).toBeTruthy();
  });

  it("opens the bell from N more", () => {
    const many = Array.from({ length: 14 }, (_, i) =>
      notice(`n${i}`, { createdAt: minsAgo(5 + i) }),
    );
    let opened = 0;
    const onBell = () => {
      opened += 1;
    };
    window.addEventListener(shortcutEvent("notifications"), onBell);
    try {
      render(<Live notices={many} />);
      fireEvent.click(screen.getByText(/\d+ more/));
      expect(opened).toBe(1);
    } finally {
      window.removeEventListener(shortcutEvent("notifications"), onBell);
    }
  });
});
