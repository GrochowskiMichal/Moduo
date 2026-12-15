// HW-45 — Quick capture (W31), live: through the dashboard data context
// (outside a provider too: a key missing from the defaults crashed HW-42's
// tile), a double Enter makes one task (the DB-5 incident), it captures into
// the page's scope (HW-6), Undo takes it back, the narrow button opens the
// capture bar there, and nothing takes the caret by itself (HW-3).

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const upserts: { bucketId: string; title: string }[] = [];
  const deletes: string[] = [];
  let release: (() => void) | null = null;
  const runtime = {
    tasks: {
      seedInbox: () => Promise.resolve({ id: "inbox" }),
      upsertTask(task: { id: string; bucketId: string; title: string }) {
        upserts.push({ bucketId: task.bucketId, title: task.title });
        // Held until the test lets it go, so a second Enter lands mid-write.
        return new Promise((resolve) => {
          release = () => resolve({ ...task, id: "t-new" });
        });
      },
      deleteTask(q: { taskId: string }) {
        deletes.push(q.taskId);
        return Promise.resolve({ id: q.taskId });
      },
    },
  };
  // The shared store, when a test turns it on: its projects, and the capture's answer.
  const storeCaptures: { title: string; bucketId: string | undefined }[] = [];
  const tagged: { taskId: string; tagId: string }[] = [];
  const state = {
    store: null as unknown,
    queued: false,
    flag: true,
  };
  const store = {
    whenLoaded: () => Promise.resolve(),
    isDisposed: () => false,
    getSnapshot: () => ({
      bundle: {
        buckets: [{ id: "nw", name: "Northwind", isSystem: false, deletedAt: null }],
      },
    }),
    begin: () => ({ settle: () => {} }),
  };
  return {
    upserts,
    deletes,
    runtime,
    release: () => release?.(),
    storeCaptures,
    tagged,
    state,
    store,
  };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));
// No shared store unless a test turns it on: the write goes straight to the server.
rs.mock("@/lib/sync/store", () => ({ findWorkspaceStore: () => fake.state.store }));
rs.mock("@/lib/sync/capture", () => ({
  captureTaskToStore: (_store: unknown, fields: { title: string }, opts: { bucketId?: string }) => {
    fake.storeCaptures.push({ title: fields.title, bucketId: opts.bucketId });
    return Promise.resolve({
      saved: fake.state.queued ? null : { id: "t-store", title: fields.title },
      queued: fake.state.queued,
      taskId: "t-store",
      bucketId: opts.bucketId ?? "inbox",
    });
  },
}));
rs.mock("@/features/tags/store", () => ({
  attachTag: (_ctx: unknown, entity: { entityId: string }, tagId: string) =>
    fake.tagged.push({ taskId: entity.entityId, tagId }),
}));
rs.mock("@/hooks/use-flag", () => ({ useFlag: () => fake.state.flag }));

import { dispatchCreateNew } from "@/components/app/create-events";
import type { TasksModuleBundle } from "@/features/tasks/model";
import { CAPTURE_OPEN_EVENT } from "@/lib/capture-open";
import { sessionResources } from "@/lib/resource-cache";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { PageScopeProvider } from "../../context/page-scope";
import type { KnownScope } from "../../engine/page-scope";
import type { WidgetSize } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { QuickCaptureWidget } from "./quick-capture-widget";

afterEach(cleanup);
beforeEach(() => {
  sessionResources.clear();
  fake.upserts.length = 0;
  fake.deletes.length = 0;
  fake.storeCaptures.length = 0;
  fake.tagged.length = 0;
  Object.assign(fake.state, { store: null, queued: false, flag: true });
});

const BUNDLE = {
  buckets: [
    { id: "inbox", name: "Inbox", isSystem: true, deletedAt: null, archivedAt: null },
    { id: "nw", name: "Northwind", color: "blue", isSystem: false, deletedAt: null },
  ],
  tasks: [],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
} as unknown as TasksModuleBundle;

/** 1440×900: a 1×1 is the button (169 px), a 2×1 the field. */
const widget = (size: WidgetSize, canWrite = true) => (
  <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
    <QuickCaptureWidget
      widget={{ id: "w-qc", type: "quick-capture", size, x: 0, y: 0, config: {} }}
      size={size}
      canWrite={canWrite}
      updateConfig={() => {}}
    />
  </TileBoxProvider>
);

const live = (size: WidgetSize, scope: KnownScope | null = null) => (
  <DashboardSources value={makeMockDashboardData({ tasks: loadedSource(BUNDLE) })}>
    <PageScopeProvider value={{ scope, people: null }}>{widget(size)}</PageScopeProvider>
  </DashboardSources>
);

const field = () => screen.getByRole("textbox", { name: "Capture a task" }) as HTMLTextAreaElement;

describe("Quick capture, live (HW-45)", () => {
  it("draws outside a data provider: every source it reads has a default", () => {
    render(widget("2x1"));
    expect(field().placeholder).toBe("Capture a task");
    expect(screen.getByText("To Inbox")).toBeTruthy();
  });

  it("no double task: a second Enter while the first is saving makes nothing", async () => {
    render(live("2x1"));
    fireEvent.change(field(), { target: { value: "Call Paulina" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    fireEvent.keyDown(field(), { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Add to Inbox" }));
    await waitFor(() => expect(fake.upserts).toHaveLength(1));
    await act(async () => fake.release());
    expect(fake.upserts).toEqual([{ bucketId: "inbox", title: "Call Paulina" }]);
    await waitFor(() => expect(field().value).toBe(""));
    expect(fake.upserts).toHaveLength(1);
  });

  it("Shift+Enter is a new line, not a capture", () => {
    render(live("2x1"));
    fireEvent.change(field(), { target: { value: "Two" } });
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true });
    expect(fake.upserts).toHaveLength(0);
  });

  it("on a project's page says so and captures into the project, then Undo takes it back", async () => {
    render(live("2x1", { kind: "project", id: "nw", label: "Northwind" }));
    expect(screen.getByText("To Northwind")).toBeTruthy();
    fireEvent.change(field(), { target: { value: "Revised scope" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(fake.upserts).toHaveLength(1));
    await act(async () => fake.release());
    expect(fake.upserts[0]!.bucketId).toBe("nw");
    expect(await screen.findByText("Added to Northwind")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(fake.deletes).toEqual(["t-new"]));
    expect(screen.queryByText("Added to Northwind")).toBeNull();
  });

  it("the narrow button opens the capture bar at the page's project", async () => {
    const requests: unknown[] = [];
    const onOpen = (e: Event) => requests.push((e as CustomEvent).detail);
    window.addEventListener(CAPTURE_OPEN_EVENT, onOpen);
    try {
      render(live("1x1", { kind: "project", id: "nw", label: "Northwind" }));
      expect(screen.queryByRole("textbox")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Capture a task, to Northwind" }));
      await waitFor(() => expect(requests).toEqual([{ destination: { projectId: "nw" } }]));
    } finally {
      window.removeEventListener(CAPTURE_OPEN_EVENT, onOpen);
    }
  });

  it("the button reads the projects from the store once loaded, so a press before the source has them still files there", async () => {
    fake.state.store = fake.store;
    const requests: unknown[] = [];
    const onOpen = (e: Event) => requests.push((e as CustomEvent).detail);
    window.addEventListener(CAPTURE_OPEN_EVENT, onOpen);
    try {
      // The tasks source has no projects yet (its default): the line can't name it.
      render(
        <DashboardSources value={makeMockDashboardData()}>
          <PageScopeProvider
            value={{ scope: { kind: "project", id: "nw", label: "Northwind" }, people: null }}
          >
            {widget("1x1")}
          </PageScopeProvider>
        </DashboardSources>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Capture a task, to Inbox" }));
      await waitFor(() => expect(requests).toEqual([{ destination: { projectId: "nw" } }]));
    } finally {
      window.removeEventListener(CAPTURE_OPEN_EVENT, onOpen);
    }
  });

  it("through the store on a tag's page: into your Inbox, tagged; a capture waiting to sync offers no Undo", async () => {
    fake.state.store = fake.store;
    render(live("2x1", { kind: "tag", id: "tag-q1", label: "q1" }));
    expect(screen.getByText("To Inbox, tagged q1")).toBeTruthy();
    fireEvent.change(field(), { target: { value: "Brief" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(await screen.findByText("Added to Inbox")).toBeTruthy();
    expect(fake.storeCaptures).toEqual([{ title: "Brief", bucketId: undefined }]);
    expect(fake.tagged).toEqual([{ taskId: "t-store", tagId: "tag-q1" }]);
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();

    fake.state.queued = true;
    fireEvent.change(field(), { target: { value: "Later" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(fake.storeCaptures).toHaveLength(2));
    await waitFor(() => expect(field().value).toBe(""));
    // Not tagged while it waits (the server doesn't have it yet), and nothing to take back.
    expect(fake.tagged).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("⌘N belongs to the bar: with the bar on it never takes the caret; with it off it lands in the field", () => {
    const view = render(live("2x1"));
    act(() => dispatchCreateNew());
    expect(document.activeElement).not.toBe(field());
    view.unmount();
    fake.state.flag = false;
    render(live("2x1"));
    act(() => dispatchCreateNew());
    expect(document.activeElement).toBe(field());
  });

  it("view only: the field reads View only, adds nothing and has no send; the button is no button", () => {
    const view = render(widget("2x1", false));
    expect(field().placeholder).toBe("View only");
    expect(field().readOnly).toBe(true);
    expect(screen.getByText("You can look, not add")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    fireEvent.change(field(), { target: { value: "x" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(fake.upserts).toHaveLength(0);
    view.unmount();
    render(widget("1x1", false));
    expect(screen.getByText("View only")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("takes no focus by itself: a second copy (the expanded box's) leaves the caret where it was", () => {
    render(
      <>
        {live("2x1")}
        {live("2x1")}
      </>,
    );
    expect(document.activeElement?.tagName).not.toBe("TEXTAREA");
  });
});
