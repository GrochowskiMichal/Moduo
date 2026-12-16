// HW-50 — the live Upcoming tile, drawn through the data context: the days
// with work under their labels, Earlier's late rows, the empty state, a
// project's page (its name in the title row, no project on one-line rows), a
// "view" member, hover's Unschedule only for a work session, and the
// expanded view's 14 days.
import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen, within } from "@testing-library/react";

import { TooltipProvider } from "@/components/ui/tooltip";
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
import { UpcomingExpanded } from "./upcoming-expanded";
import { UpcomingWidget } from "./upcoming-widget";

afterEach(cleanup);

// The tile reads the signed-in person; outside the provider that's nobody, so
// only unassigned work is "mine" (Upcoming's coverage). Tasks here are unassigned.

const project = (id: string, name: string, color: string | null): Bucket =>
  ({
    id,
    workspaceId: "w",
    ownerId: "u",
    name,
    isSystem: false,
    group: null,
    position: id,
    color,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    deletedAt: null,
  }) as Bucket;

/** Local midnight `days` from today, plus a clock time. */
function dayAt(days: number, h = 0, m = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m).toISOString();
}

let seq = 0;
const task = (title: string, over: Partial<Task> = {}): Task => {
  seq += 1;
  return {
    ...makeTask({ workspaceId: "w", bucketId: "p-nw", title, position: String(seq) }),
    id: `t${seq}`,
    assigneeId: null,
    statusCategory: "todo",
    ...over,
  };
};

const BUCKETS = [project("p-nw", "Northwind", "blue"), project("p-admin", "Admin", null)];

const TASKS: Task[] = [
  task("Invoice for October", { dueDate: dayAt(-2), bucketId: "p-admin" }),
  task("Send the revised scope", { scheduledAt: dayAt(0, 23, 30), durationMinutes: 45 }),
  task("Pay the Stripe invoice", { dueDate: dayAt(0), bucketId: "p-admin" }),
  task("Plan the offsite", { dueDate: dayAt(10) }),
  task("Done already", { dueDate: dayAt(0), statusCategory: "done", status: "done" }),
];

function bundle(tasks: Task[]): TasksModuleBundle {
  return {
    buckets: BUCKETS,
    tasks,
    tags: [],
    tagLinks: [],
    taskRelations: [],
    truncated: [],
  } as TasksModuleBundle;
}

const widget = (
  config: Record<string, unknown> = {},
  size: WidgetSize = "2x2",
): WidgetInstance => ({
  id: "w-upcoming",
  type: "upcoming",
  size,
  x: 0,
  y: 0,
  config,
});

function Live({
  tasks = TASKS,
  scope = null,
  size = "2x2",
  canWrite = true,
  win = 2,
}: {
  tasks?: Task[];
  scope?: { kind: "project" | "client"; id: string; label?: string } | null;
  size?: WidgetSize;
  canWrite?: boolean;
  win?: number;
}) {
  const data = makeMockDashboardData({ tasks: loadedSource(bundle(tasks)) });
  return (
    <TooltipProvider>
      <DashboardSources value={data}>
        <PageScopeProvider value={scope ? { scope, people: null } : null}>
          <TileBoxProvider box={tileBoxFor(TILE_BOXES[win], size)}>
            <UpcomingWidget
              widget={widget({}, size)}
              size={size}
              canWrite={canWrite}
              updateConfig={() => {}}
            />
          </TileBoxProvider>
        </PageScopeProvider>
      </DashboardSources>
    </TooltipProvider>
  );
}

describe("the live Upcoming", () => {
  it("draws the days with work under their labels, open tasks only", () => {
    render(<Live size="4x4" />);
    for (const label of ["Earlier", "Today", "Later"]) expect(screen.getByText(label)).toBeTruthy();
    for (const title of [
      "Invoice for October",
      "Send the revised scope",
      "Pay the Stripe invoice",
      "Plan the offsite",
    ]) {
      expect(screen.getByRole("button", { name: title })).toBeTruthy();
    }
    expect(screen.queryByText("Done already")).toBeNull();
    expect(screen.queryByText("Tomorrow")).toBeNull();
  });

  it("says how late an Earlier task is, in the warning colour on one-line rows", () => {
    // All fit as two-line rows: the "when" stays quiet, as drawn.
    const { unmount } = render(<Live size="4x4" />);
    expect(screen.getByText("2 days late").closest(".text-warning-text")).toBeNull();
    unmount();
    // Too many for two lines: one-line rows, "2 days late" in the warning colour.
    const busy = [
      ...TASKS,
      ...Array.from({ length: 10 }, (_, i) => task(`Filler ${i}`, { dueDate: dayAt(1) })),
    ];
    render(<Live tasks={busy} size="2x2" />);
    expect(screen.getByText("2 days late").closest(".text-warning-text")).toBeTruthy();
  });

  it("is quiet when nothing is due", () => {
    render(<Live tasks={[task("Someday", {})]} />);
    expect(screen.getByText("Nothing due in the next days")).toBeTruthy();
  });

  it("on a project's page names it in the title row and leaves it off one-line rows", () => {
    const scope = { kind: "project" as const, id: "p-nw" };
    const scoped = TASKS.filter((t) => t.bucketId === "p-nw" && t.statusCategory !== "done");
    // Two-line rows keep the project, so their second line is never empty (as drawn).
    const { unmount } = render(<Live tasks={scoped} size="4x4" scope={scope} />);
    expect(screen.getAllByText("Northwind")).toHaveLength(1 + scoped.length);
    expect(screen.getByRole("button", { name: "Send the revised scope" })).toBeTruthy();
    unmount();
    // Too many for two lines: one-line rows, the project only in the title row.
    const busy = [
      ...scoped,
      ...Array.from({ length: 10 }, (_, i) => task(`Filler ${i}`, { dueDate: dayAt(1) })),
    ];
    render(<Live tasks={busy} size="2x2" scope={scope} />);
    expect(screen.getAllByText("Northwind")).toHaveLength(1);
    expect(screen.getByText(/^[2-9]\d* more$|^\d{2,} more$/)).toBeTruthy();
  });

  it("offers Unschedule only on a work session, and nothing to a view member", () => {
    const { unmount } = render(<Live size="4x4" />);
    expect(screen.getAllByRole("button", { name: "Unschedule" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Start" }).length).toBeGreaterThan(1);
    expect(screen.getAllByRole("button", { name: /^Complete / }).length).toBe(4);
    unmount();
    render(<Live size="4x4" canWrite={false} />);
    expect(screen.queryByRole("button", { name: "Unschedule" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Complete / })).toBeNull();
  });

  it("in the expanded view names each of 14 days when asked", () => {
    const data = makeMockDashboardData({ tasks: loadedSource(bundle(TASKS)) });
    const view = (config: Record<string, unknown>) => (
      <TooltipProvider>
        <DashboardSources value={data}>
          <UpcomingExpanded
            widget={widget(config)}
            canWrite
            updateConfig={() => {}}
            close={() => {}}
          />
        </DashboardSources>
      </TooltipProvider>
    );
    const { rerender, container } = render(view({}));
    expect(within(container).getByText("Later")).toBeTruthy();
    rerender(view({ days: 14 }));
    expect(within(container).queryByText("Later")).toBeNull();
    expect(within(container).getByRole("button", { name: "Plan the offsite" })).toBeTruthy();
  });
});
