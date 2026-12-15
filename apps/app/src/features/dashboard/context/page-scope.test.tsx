// HW-6 (AC9): a widget on a scoped page reads its sources filtered to the
// scope; a kind that doesn't follow scopes, or a plain page, reads them whole.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render } from "@testing-library/react";

import type { TasksModuleBundle } from "@/features/tasks/model";

import type { KnownScope } from "../engine/page-scope";
import type { WidgetType } from "../engine/types";
import {
  DashboardSourceOverrides,
  useDashboardSource,
  type WidgetSource,
} from "./dashboard-data-context";
import { PageScopeProvider, ScopedSources } from "./page-scope";

afterEach(cleanup);

const source = <T,>(data: T): WidgetSource<T> => ({
  data,
  loading: false,
  error: false,
  reload: () => Promise.resolve(),
});

const bundle = {
  buckets: [
    { id: "relaunch", name: "Relaunch", isSystem: false, deletedAt: null },
    { id: "brand", name: "Brand", isSystem: false, deletedAt: null },
  ],
  tasks: [
    { id: "t1", bucketId: "relaunch" },
    { id: "t2", bucketId: "brand" },
  ],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
} as unknown as TasksModuleBundle;

function Probe() {
  const tasks = useDashboardSource("tasks");
  const queue = useDashboardSource("taskQueue");
  return (
    <p>
      {tasks.data.tasks.map((t) => t.id).join(",")}|{queue.data.map((r) => r.taskId).join(",")}
    </p>
  );
}

function shown(kind: WidgetType, scope: KnownScope | null): string {
  const { container } = render(
    <DashboardSourceOverrides
      value={{
        tasks: source(bundle),
        taskQueue: source([{ taskId: "t1" }, { taskId: "t2" }] as never),
      }}
    >
      <PageScopeProvider value={{ scope, people: null }}>
        <ScopedSources kind={kind}>
          <Probe />
        </ScopedSources>
      </PageScopeProvider>
    </DashboardSourceOverrides>,
  );
  return container.textContent ?? "";
}

describe("a scoped page's widgets", () => {
  const relaunch: KnownScope = { kind: "project", id: "relaunch", label: "Relaunch" };

  it("read only the scope's tasks and rows", () => {
    expect(shown("upcoming", relaunch)).toBe("t1|t1");
  });

  it("a kind that doesn't follow scopes reads everything", () => {
    expect(shown("clock", relaunch)).toBe("t1,t2|t1,t2");
  });

  it("a plain page reads everything", () => {
    expect(shown("upcoming", null)).toBe("t1,t2|t1,t2");
  });
});
