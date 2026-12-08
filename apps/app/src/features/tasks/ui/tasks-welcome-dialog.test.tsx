// TV-U17 · Tasks' welcome, on the first-visit modal (AO-10): Tasks' highlights
// in the first-visit frame; when it opens by itself (from the tab or ⌘ number,
// once per person, never for someone who already made tasks here), what it
// seeds, and what the role answered in onboarding (O3, AO-5) does.

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";

import {
  currentPreferences,
  DEFAULT_PREFERENCES,
  updatePreferences,
} from "../../../lib/preferences";
import { setDomainReconciledForTest } from "../../../lib/prefs-sync";
import { CACHE_VERSION, cacheKey, memoryCache } from "../../../lib/sync/cache";
import { setStoreOptionsForTests, workspaceStore } from "../../../lib/sync/store";
import {
  noteOpenedOnPurpose,
  requestShowMeAround,
  resetFirstVisitForTests,
} from "../../first-visit/first-visit";
import type { FirstVisitState } from "../../first-visit/use-first-visit";
import type { TaskCommands } from "../commands";
import { makeTask } from "../helpers";
import type { Bucket, Task } from "../model";
import {
  type FakeRuntimeExtras,
  FakeTasksProvider,
  fakeTasksRuntime,
  type FakeTasksSeed,
} from "../testing/fake-tasks";
import { TasksWelcomeDialog } from "./tasks-welcome-dialog";
import { type TasksWelcome, useTasksWelcome } from "./use-tasks-welcome";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  localStorage.clear();
  resetFirstVisitForTests();
  updatePreferences({
    firstVisit: {},
    tasksOnboarding: { ...DEFAULT_PREFERENCES.tasksOnboarding },
  });
  setDomainReconciledForTest("preferences", null);
  // Tasks opened from its tab: the welcome may open by itself.
  noteOpenedOnPurpose("tasks");
});
afterEach(cleanup);

function fakeWelcome(over: { visit?: Partial<FirstVisitState> } = {}) {
  const visit: FirstVisitState = {
    open: true,
    index: 0,
    setIndex: rs.fn(),
    close: rs.fn(),
    reopen: rs.fn(),
    ...over.visit,
  };
  const welcome: TasksWelcome = {
    visit,
    reopen: visit.reopen,
  };
  return welcome;
}

describe("the dialog", () => {
  it("never asks the role: the highlights come first (AO-5, call 12a)", () => {
    render(<TasksWelcomeDialog welcome={fakeWelcome()} />);
    expect(screen.queryByRole("heading", { name: "What will you run in Moduo?" })).toBeNull();
    expect(document.querySelector("[data-slot=first-visit]")).toBeTruthy();
  });

  it("closing the highlights returns focus to the opener", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const view = render(<TasksWelcomeDialog welcome={fakeWelcome()} />);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Next" })),
    );
    view.rerender(<TasksWelcomeDialog welcome={fakeWelcome({ visit: { open: false } })} />);
    await waitFor(() => expect(document.activeElement).toBe(opener));
    opener.remove();
  });

  it("then Tasks' highlights, on the first-visit frame", () => {
    const welcome = fakeWelcome();
    render(<TasksWelcomeDialog welcome={welcome} />);
    expect(document.querySelector("[data-slot=first-visit][data-module=tasks]")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Above the line is yours" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(welcome.visit.setIndex).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(welcome.visit.close).toHaveBeenCalled();
  });
});

// ── when it opens by itself ───────────────────────────────────────────────

const ME = "user-me";
const WS = "ws-1";

function bucket(id: string, over: Partial<Bucket> = {}): Bucket {
  return {
    id,
    workspaceId: WS,
    ownerId: ME,
    name: id,
    isSystem: false,
    group: null,
    position: id,
    createdAt: "",
    updatedAt: "",
    deletedAt: null,
    ...over,
  };
}

/** Your Inbox: where the teaching tasks go. */
const INBOX = bucket("inbox-1", { name: "Inbox", isSystem: true });

function task(id: string, creatorId: string, bucketId = INBOX.id): Task {
  return { ...makeTask({ workspaceId: WS, bucketId, title: id, position: id }), id, creatorId };
}

/**
 * The workspace as the server holds it (your Inbox, plus `over`), and a spy
 * for `createTask` (the teaching tasks).
 */
function fakeWorkspace(
  over: { tasks?: Task[]; buckets?: Bucket[]; createTask?: (...args: never[]) => unknown } = {},
) {
  const seed: FakeTasksSeed = {
    tasks: over.tasks ?? [],
    buckets: [INBOX, ...(over.buckets ?? [])],
  };
  const createTask = rs.fn(over.createTask ?? (() => Promise.resolve(null)));
  return { seed, createTask, commands: { createTask } as unknown as Partial<TaskCommands> };
}

type FakeWorkspace = ReturnType<typeof fakeWorkspace>;

/**
 * A provider on `ws`'s store, already read as a warm page finds it. `extras`
 * replaces runtime calls (a server slow to answer); `prepare` runs before the
 * store is made (a device copy to open from).
 */
async function tasksHost(
  ws: FakeWorkspace,
  opts: { extras?: FakeRuntimeExtras; prepare?: () => void } = {},
) {
  const fake = fakeTasksRuntime(ws.seed, opts.extras);
  opts.prepare?.();
  const store = workspaceStore(fake.runtime, ME, WS);
  const release = store.acquire();
  await store.whenRest();
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <FakeTasksProvider runtime={fake.runtime} userId={ME} workspaceId={WS} commands={ws.commands}>
        {children}
      </FakeTasksProvider>
    );
  }
  return { Wrapper, release, store };
}

async function renderWelcome(
  ws: FakeWorkspace,
  opts: {
    isOwner?: boolean;
    runtime?: unknown;
    onFirstView?: () => void;
    holdFirstView?: boolean;
  } = {},
) {
  const host = await tasksHost(ws);
  const view = renderHook(
    () =>
      useTasksWelcome({
        runtime: (opts.runtime ?? null) as never,
        workspaceId: WS,
        isOwner: opts.isOwner ?? false,
        onFirstView: opts.onFirstView ?? (() => undefined),
        holdFirstView: opts.holdFirstView,
      }),
    { wrapper: host.Wrapper },
  );
  // The provider holds the store now.
  host.release();
  return view;
}

const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("useTasksWelcome", () => {
  it("waits for the person's preferences, then opens on the highlights, once", async () => {
    const { result } = await renderWelcome(fakeWorkspace());
    expect(result.current.visit.open).toBe(false);
    act(() => setDomainReconciledForTest("preferences", ME));
    expect(result.current.visit.open).toBe(true);
    // Both stamps: the first-visit one, and the older key for older builds.
    expect(currentPreferences().firstVisit.tasks).toBeTruthy();
    expect(currentPreferences().tasksOnboarding.welcomeSeenAt).not.toBeNull();
    await flush();
  });

  it("never opens when Tasks was reached from a link, search or capture", async () => {
    resetFirstVisitForTests();
    setDomainReconciledForTest("preferences", ME);
    const { result } = await renderWelcome(fakeWorkspace());
    await flush();
    expect(result.current.visit.open).toBe(false);
    expect(currentPreferences().tasksOnboarding.welcomeSeenAt).toBeNull();
  });

  it("never opens once seen, and never for someone who already made tasks here", async () => {
    setDomainReconciledForTest("preferences", ME);
    const experienced = await renderWelcome(fakeWorkspace({ tasks: [task("t1", ME)] }));
    expect(experienced.result.current.visit.open).toBe(false);
    // Marked seen quietly: no other device asks either.
    expect(currentPreferences().tasksOnboarding.welcomeSeenAt).not.toBeNull();
    experienced.unmount();
    noteOpenedOnPurpose("tasks");
    const again = await renderWelcome(fakeWorkspace());
    expect(again.result.current.visit.open).toBe(false);
  });

  it("waits while the tasks come only from this device's copy", async () => {
    setDomainReconciledForTest("preferences", ME);
    // The device copy holds the whole workspace (open and the rest); the
    // server answers only once let through.
    const cache = memoryCache();
    cache.records.set(cacheKey(ME, WS), {
      v: CACHE_VERSION,
      savedAt: Date.now(),
      tables: { buckets: { rows: [INBOX], cursor: null } },
      restLoaded: true,
      outbox: [],
    });
    let serverUp: () => void = () => {};
    const up = new Promise<void>((resolve) => {
      serverUp = resolve;
    });
    const ws = fakeWorkspace();
    const host = await tasksHost(ws, {
      prepare: () => setStoreOptionsForTests({ cache, listen: () => () => {} }),
      extras: {
        tasks: {
          syncRead: async ({ table, part }: { table: keyof FakeTasksSeed; part?: string }) => {
            await up;
            return {
              rows: table === "tasks" && part === "rest" ? [] : (ws.seed[table] ?? []),
              deleted: [],
              maxUpdatedAt: null,
              truncated: null,
            };
          },
        },
      },
    });
    expect(host.store.getSnapshot()).toMatchObject({ fromCache: true, restLoaded: true });
    const { result } = renderHook(
      () =>
        useTasksWelcome({
          runtime: null,
          workspaceId: WS,
          isOwner: false,
          onFirstView: () => undefined,
        }),
      { wrapper: host.Wrapper },
    );
    host.release();
    expect(result.current.visit.open).toBe(false);
    await act(async () => serverUp());
    await waitFor(() => expect(result.current.visit.open).toBe(true));
  });

  it("seeds the three teaching tasks in the owner's empty workspace, once", async () => {
    setDomainReconciledForTest("preferences", ME);
    const ws = fakeWorkspace();
    await renderWelcome(ws, { isOwner: true });
    await flush();
    await flush();
    const create = ws.createTask;
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls.map((c) => (c[0] as { bucketId: string }).bucketId)).toEqual([
      "inbox-1",
      "inbox-1",
      "inbox-1",
    ]);
    expect(currentPreferences().tasksOnboarding.seeded["ws-1"]).toBeTruthy();
  });

  it("never seeds a workspace whose only projects are archived", async () => {
    setDomainReconciledForTest("preferences", ME);
    // An archived project, with its task: the store sets both apart.
    const ws = fakeWorkspace({
      buckets: [bucket("old", { archivedAt: "2026-10-01T09:00:00Z" })],
      tasks: [task("t0", ME, "old")],
    });
    await renderWelcome(ws, { isOwner: true });
    await flush();
    await flush();
    expect(ws.createTask).not.toHaveBeenCalled();
  });

  it("stops seeding when the workspace changes mid-way", async () => {
    setDomainReconciledForTest("preferences", ME);
    let release: () => void = () => {};
    const ws = fakeWorkspace({
      createTask: () =>
        new Promise((resolve) => {
          release = () => resolve(null);
        }),
    });
    const host = await tasksHost(ws);
    const view = renderHook(
      ({ workspaceId }) =>
        useTasksWelcome({
          runtime: null,
          workspaceId,
          isOwner: true,
          onFirstView: () => undefined,
        }),
      { initialProps: { workspaceId: WS }, wrapper: host.Wrapper },
    );
    host.release();
    await flush();
    expect(ws.createTask).toHaveBeenCalledTimes(1);
    view.rerender({ workspaceId: "ws-2" });
    await act(async () => release());
    await flush();
    expect(ws.createTask).toHaveBeenCalledTimes(1);
  });

  it("never seeds a workspace someone else prepared", async () => {
    setDomainReconciledForTest("preferences", ME);
    const ws = fakeWorkspace({ tasks: [task("t1", "organiser")], buckets: [bucket("p1")] });
    const { result } = await renderWelcome(ws, { isOwner: false });
    await flush();
    expect(result.current.visit.open).toBe(true);
    expect(ws.createTask).not.toHaveBeenCalled();
  });

  it("the role answered in onboarding opens its first view and adds its starter template", async () => {
    updatePreferences({
      tasksOnboarding: {
        ...DEFAULT_PREFERENCES.tasksOnboarding,
        role: "creator",
        roleAt: "2026-12-01T09:00:00Z",
      },
    });
    setDomainReconciledForTest("preferences", ME);
    const onFirstView = rs.fn();
    const createStarterTemplate = rs.fn(() =>
      Promise.resolve({ id: "tpl-1", name: "Podcast episode" }),
    );
    const runtime = {
      tasks: { createStarterTemplate, listTemplates: rs.fn(() => Promise.resolve([])) },
    };
    const { result } = await renderWelcome(fakeWorkspace({ buckets: [bucket("p1")] }), {
      runtime,
      onFirstView,
      isOwner: true,
    });
    expect(result.current.visit.open).toBe(true);
    expect(onFirstView).toHaveBeenCalledTimes(1);
    expect(onFirstView).toHaveBeenCalledWith({ selection: "p1", board: true });
    await flush();
    expect(createStarterTemplate).toHaveBeenCalledTimes(1);
    expect(createStarterTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: "ws-1", starter: "episode" }),
    );
  });

  it("a page opened on a link keeps its place; the starter still lands", async () => {
    updatePreferences({
      tasksOnboarding: {
        ...DEFAULT_PREFERENCES.tasksOnboarding,
        role: "client_work",
        roleAt: "2026-12-01T09:00:00Z",
      },
    });
    setDomainReconciledForTest("preferences", ME);
    const onFirstView = rs.fn();
    const createStarterTemplate = rs.fn(() =>
      Promise.resolve({ id: "tpl-2", name: "Client onboarding" }),
    );
    const runtime = {
      tasks: { createStarterTemplate, listTemplates: rs.fn(() => Promise.resolve([])) },
    };
    const { result } = await renderWelcome(fakeWorkspace(), {
      runtime,
      onFirstView,
      holdFirstView: true,
      isOwner: true,
    });
    expect(result.current.visit.open).toBe(true);
    expect(onFirstView).not.toHaveBeenCalled();
    await flush();
    expect(createStarterTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ starter: "client_onboarding" }),
    );
  });

  it("someone who already made a task keeps their place, and their role's starter lands", async () => {
    updatePreferences({
      tasksOnboarding: {
        ...DEFAULT_PREFERENCES.tasksOnboarding,
        role: "founder",
        roleAt: "2026-12-01T09:00:00Z",
      },
    });
    setDomainReconciledForTest("preferences", ME);
    const onFirstView = rs.fn();
    const createStarterTemplate = rs.fn(() =>
      Promise.resolve({ id: "tpl-3", name: "Monthly close" }),
    );
    const runtime = {
      tasks: { createStarterTemplate, listTemplates: rs.fn(() => Promise.resolve([])) },
    };
    const { result } = await renderWelcome(fakeWorkspace({ tasks: [task("t1", ME)] }), {
      runtime,
      onFirstView,
      isOwner: true,
    });
    expect(result.current.visit.open).toBe(false);
    expect(onFirstView).not.toHaveBeenCalled();
    await flush();
    expect(createStarterTemplate).toHaveBeenCalledTimes(1);
    expect(createStarterTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ starter: "monthly_close" }),
    );
  });

  it("a workspace someone else owns never gets the starter", async () => {
    updatePreferences({
      tasksOnboarding: {
        ...DEFAULT_PREFERENCES.tasksOnboarding,
        role: "founder",
        roleAt: "2026-12-01T09:00:00Z",
      },
    });
    setDomainReconciledForTest("preferences", ME);
    const createStarterTemplate = rs.fn(() =>
      Promise.resolve({ id: "tpl-4", name: "Monthly close" }),
    );
    const runtime = {
      tasks: { createStarterTemplate, listTemplates: rs.fn(() => Promise.resolve([])) },
    };
    const { result } = await renderWelcome(fakeWorkspace(), { runtime, isOwner: false });
    expect(result.current.visit.open).toBe(true);
    await flush();
    expect(createStarterTemplate).not.toHaveBeenCalled();
  });

  it("no role (Something else, or a joiner never asked) keeps Tasks' own defaults", async () => {
    updatePreferences({
      tasksOnboarding: { ...DEFAULT_PREFERENCES.tasksOnboarding, roleAt: "2026-12-01T09:00:00Z" },
    });
    setDomainReconciledForTest("preferences", ME);
    const onFirstView = rs.fn();
    const { result } = await renderWelcome(fakeWorkspace(), { onFirstView });
    expect(result.current.visit.open).toBe(true);
    expect(onFirstView).not.toHaveBeenCalled();
  });

  it("Help → Show me around reopens the highlights", async () => {
    updatePreferences({
      tasksOnboarding: {
        ...DEFAULT_PREFERENCES.tasksOnboarding,
        welcomeSeenAt: "2026-10-13T09:00:00Z",
      },
    });
    setDomainReconciledForTest("preferences", ME);
    const { result } = await renderWelcome(fakeWorkspace());
    expect(result.current.visit.open).toBe(false);
    act(() => requestShowMeAround("tasks"));
    expect(result.current.visit.open).toBe(true);
  });
});
