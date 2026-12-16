// HW-48 — the live Project progress tile, drawn through the data context:
// nothing picked on a plain page, a project's page with no pick, a pick that
// wins over the page, a deleted pick (never its old name, and only from a
// whole read), the client's name, the 1×1 big number, and the time face.
import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { makeTask } from "@/features/tasks/helpers";
import type { Bucket, Task, TasksModuleBundle } from "@/features/tasks/model";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { PageScopeProvider } from "../../context/page-scope";
import type { WidgetInstance, WidgetSize } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { ProjectProgressSettings } from "./project-progress-expanded";
import { ProjectProgressWidget } from "./project-progress-widget";

afterEach(cleanup);

const project = (over: Partial<Bucket> = {}): Bucket =>
  ({
    id: "p-site",
    workspaceId: "w",
    ownerId: "u",
    name: "Website relaunch",
    isSystem: false,
    group: null,
    position: "a",
    color: "blue",
    clientCompanyId: "co1",
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    deletedAt: null,
    ...over,
  }) as Bucket;

let seq = 0;
const task = (over: Partial<Task> = {}): Task => {
  seq += 1;
  return {
    ...makeTask({ workspaceId: "w", bucketId: "p-site", title: `Task ${seq}`, position: "a" }),
    id: `t${seq}`,
    statusCategory: "todo",
    ...over,
  };
};

const TASKS: TasksModuleBundle = {
  buckets: [project(), project({ id: "p-other", name: "Brand refresh", clientCompanyId: null })],
  tasks: [
    task({ title: "Send the revised scope", dueOn: "2099-01-05", dueDate: "2099-01-05T12:00:00" }),
    task(),
    task({ statusCategory: "done" }),
    task({ bucketId: "p-other", title: "Pick the typeface" }),
  ],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
};

function Live({
  config = {},
  scope = null,
  size = "2x1",
  complete = true,
  win = 2,
}: {
  config?: Record<string, unknown>;
  scope?: { kind: "project" | "client"; id: string } | null;
  size?: WidgetSize;
  complete?: boolean;
  win?: number;
}) {
  const widget: WidgetInstance = {
    id: "w-progress",
    type: "project-progress",
    size,
    x: 0,
    y: 0,
    config,
  };
  const data = makeMockDashboardData({
    tasks: loadedSource(TASKS),
    tasksComplete: complete,
    clientNames: loadedSource({ co1: "Northwind" }),
  });
  return (
    <DashboardSources value={data}>
      <PageScopeProvider value={scope ? { scope, people: null } : null}>
        <TileBoxProvider box={tileBoxFor(TILE_BOXES[win], size)}>
          <ProjectProgressWidget widget={widget} size={size} canWrite updateConfig={() => {}} />
        </TileBoxProvider>
      </PageScopeProvider>
    </DashboardSources>
  );
}

describe("the live Project progress", () => {
  it("on a plain page with nothing picked, asks for a project", () => {
    render(<Live />);
    expect(screen.getByText("Pick a project")).toBeTruthy();
  });

  it("on a client's page with nothing picked, still asks for a project", () => {
    render(<Live scope={{ kind: "client", id: "co1" }} />);
    expect(screen.getByText("Pick a project")).toBeTruthy();
  });

  it("on a project's page, shows that project: open against done, the client, what's due next", () => {
    render(<Live scope={{ kind: "project", id: "p-site" }} />);
    expect(screen.getAllByText("Website relaunch").length).toBeGreaterThan(0);
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText("1 of 3 done")).toBeTruthy();
    expect(screen.getByText("Northwind")).toBeTruthy();
    expect(screen.getByText("Send the revised scope")).toBeTruthy();
  });

  it("its own pick wins over the page", () => {
    render(<Live scope={{ kind: "project", id: "p-site" }} config={{ projectId: "p-other" }} />);
    expect(screen.getAllByText("Brand refresh").length).toBeGreaterThan(0);
    expect(screen.queryByText("Send the revised scope")).toBeNull();
  });

  it("a deleted pick says so from a whole read, and never shows its old name", () => {
    render(<Live config={{ projectId: "p-gone" }} />);
    expect(screen.getByText("This project was deleted")).toBeTruthy();
  });

  it("a pick missing from a read that isn't whole is never called deleted", () => {
    render(<Live config={{ projectId: "p-gone" }} complete={false} />);
    expect(screen.queryByText("This project was deleted")).toBeNull();
    expect(screen.getByText("Can't find this project")).toBeTruthy();
  });

  it("at 1×1 in a small window, the open count and what's done", () => {
    render(<Live config={{ projectId: "p-site" }} size="1x1" win={0} />);
    expect(screen.getByText("1 done")).toBeTruthy();
  });

  it("the time face without a target date says so", () => {
    render(<Live config={{ projectId: "p-site", face: "timedone" }} />);
    expect(screen.getByText("No target date")).toBeTruthy();
  });

  it("the time face with dates draws both bars", () => {
    const tasks: TasksModuleBundle = {
      ...TASKS,
      buckets: [project({ startsOn: "2026-01-01", targetOn: "2099-01-01" })],
    };
    const widget: WidgetInstance = {
      id: "w-progress",
      type: "project-progress",
      size: "2x1",
      x: 0,
      y: 0,
      config: { projectId: "p-site", face: "timedone" },
    };
    render(
      <DashboardSources
        value={makeMockDashboardData({ tasks: loadedSource(tasks), tasksComplete: true })}
      >
        <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x1")}>
          <ProjectProgressWidget widget={widget} size="2x1" canWrite updateConfig={() => {}} />
        </TileBoxProvider>
      </DashboardSources>,
    );
    expect(screen.getByText("Time")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.getByText("33%")).toBeTruthy();
  });
});

describe("Project progress settings", () => {
  function Settings({
    config,
    writes,
    bundle = TASKS,
  }: {
    config: Record<string, unknown>;
    writes: Record<string, unknown>[];
    bundle?: TasksModuleBundle;
  }) {
    const widget: WidgetInstance = {
      id: "w-progress",
      type: "project-progress",
      size: "2x1",
      x: 0,
      y: 0,
      config,
    };
    return (
      <DashboardSources
        value={makeMockDashboardData({ tasks: loadedSource(bundle), tasksComplete: true })}
      >
        <ProjectProgressSettings widget={widget} updateConfig={(patch) => writes.push(patch)} />
      </DashboardSources>
    );
  }

  it("the face switch writes only the face", () => {
    const writes: Record<string, unknown>[] = [];
    render(<Settings config={{ projectId: "p-site" }} writes={writes} />);
    fireEvent.click(screen.getByText("Time against done"));
    expect(writes).toEqual([{ face: "timedone" }]);
  });

  it("an archived pick stays picked", () => {
    const writes: Record<string, unknown>[] = [];
    const bundle: TasksModuleBundle = {
      ...TASKS,
      buckets: [],
      archivedBuckets: [project({ name: "Old site" })],
      archivedTasks: [],
    };
    render(<Settings config={{ projectId: "p-site" }} writes={writes} bundle={bundle} />);
    expect(screen.getByText("Old site, archived")).toBeTruthy();
  });
});
