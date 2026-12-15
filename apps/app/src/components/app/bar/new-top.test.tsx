// SN-8 · New's shared top, as the Task body lays it out in the bar (AC20, AC22, AC23):
// the link offer is one click and "from this" always links, ↵ adds and closes,
// ⌘↵ adds and keeps the bar (destination and people kept, the date dropped),
// ⇧↵ opens the description, and a kept draft keeps its destination (not the Inbox's).

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { $getRoot, type LexicalEditor } from "lexical";

import { EMPTY_FIELDS, saveDraft } from "../../../features/tasks/capture/capture-draft";
import type { Bucket, Task } from "../../../features/tasks/model";
import type { CaptureContext } from "../../../lib/capture-registry";

const ME = "u-me";
const WS = "w1";

const h = rs.hoisted(() => ({
  runtime: null as unknown,
  bundle: null as unknown,
  workspace: { selectedWorkspaceId: "w1", modulePermissions: { tasks: "edit" } },
  auth: { runtime: null as unknown, userId: "u-me" },
}));

rs.mock("../../../lib/sync/react", () => ({
  useWorkspaceStore: () => null,
  useStoreSnapshot: () => ({ loaded: true, bundle: h.bundle }),
}));
rs.mock("../../../providers/auth-provider", () => ({
  useAuth: () => h.auth,
}));
rs.mock("../../../providers/workspace-provider", () => ({
  useWorkspace: () => h.workspace,
}));
rs.mock("../../../features/tasks/assignees", () => ({
  useAssignees: () => ({
    assignees: [
      {
        userId: "u-me",
        name: "Me",
        fullName: "Alex Rivera",
        avatarUrl: null,
        isMe: true,
        canTakeTasks: true,
      },
      {
        userId: "u-ana",
        name: "Ana Kowalska",
        fullName: "Ana Kowalska",
        avatarUrl: null,
        isMe: false,
        canTakeTasks: true,
      },
    ],
    currentUserId: "u-me",
    byId: () => null,
  }),
}));

import { TaskCaptureBody } from "../../../features/tasks/capture/task-capture";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  const rangeProto = Range.prototype as unknown as Record<string, unknown>;
  rangeProto.getBoundingClientRect ??= () => ({
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
  });
  rangeProto.getClientRects ??= () => [];
});

const bucket = (id: string, name: string, over: Partial<Bucket> = {}): Bucket => ({
  id,
  workspaceId: WS,
  ownerId: ME,
  name,
  isSystem: false,
  group: null,
  position: id,
  createdAt: "",
  updatedAt: "",
  deletedAt: null,
  ...over,
});

function fakeRuntime() {
  const saved: Task[] = [];
  const links: unknown[] = [];
  const bundle = {
    buckets: [bucket("inbox-me", "Inbox", { isSystem: true }), bucket("p-acme", "Acme website")],
    tasks: [],
    tags: [
      {
        id: "t-print",
        workspaceId: WS,
        ownerId: ME,
        name: "print",
        color: null,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
        deletedAt: null,
      },
    ],
    tagLinks: [],
    taskRelations: [],
    sections: [],
    teams: [],
    teamMembers: [],
    truncated: [],
  };
  const runtime = {
    tasks: {
      seedInbox: rs.fn(async () => bucket("inbox-me", "Inbox", { isSystem: true })),
      upsertTask: rs.fn(async (task: Task) => {
        saved.push(task);
        return task;
      }),
      addReminder: rs.fn(async () => []),
      addWaiting: rs.fn(async () => []),
      opQueueAdd: rs.fn(async () => []),
      attachTag: rs.fn(async () => ({})),
      mentionInTask: rs.fn(async () => {}),
    },
    spine: {
      createLink: rs.fn(async (input: unknown) => {
        links.push(input);
        return {};
      }),
      searchEntities: rs.fn(async () => []),
    },
  };
  return { runtime, saved, links, bundle };
}

const source = {
  kind: "email" as const,
  label: "Reply to Anna about the brief",
  ref: { type: "email_thread", id: "e-1" },
};

function renderBar(context: Partial<CaptureContext> = {}, draft = "") {
  const onDone = rs.fn();
  const utils = render(
    <TaskCaptureBody
      draft={draft}
      onDraftChange={() => {}}
      writable
      onDone={onDone}
      context={{ source: null, openId: 1, ...context }}
      typeChip={<span>Task</span>}
      bar={{
        token: <span>Task</span>,
        tabs: <div>tabs</div>,
        placeholder: "Task name, then a date, @person or #tag",
      }}
    />,
  );
  return { ...utils, onDone };
}

const title = () => screen.getByRole("textbox", { name: "Task title" });
const destination = () => screen.getByRole("button", { name: /^Destination: / });

/** Wait for the words, then put both carets at the end so a key lands there. */
async function ready(words: string) {
  const box = title();
  await waitFor(() => expect(box.textContent).toBe(words));
  box.focus();
  act(() => {
    (box as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor.update(
      () => $getRoot().selectEnd(),
      { discrete: true },
    );
  });
  return box;
}

let fake: ReturnType<typeof fakeRuntime>;
beforeEach(() => {
  fake = fakeRuntime();
  h.runtime = fake.runtime;
  h.auth.runtime = fake.runtime;
  h.bundle = fake.bundle;
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("the link offer (AC22, 33 b)", () => {
  it("what's open here is offered; one click links it, and the task saves with the link", async () => {
    renderBar({ source: { ...source, offer: true } }, "Send the brief");
    const offer = screen.getByRole("button", { name: /^Link to: / });
    fireEvent.click(offer);
    expect(screen.queryByRole("button", { name: /^Link to: / })).toBeNull();
    const box = await ready("Send the brief");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(fake.links.length).toBe(1));
    expect(fake.links[0]).toMatchObject({ target: { type: "email_thread", id: "e-1" } });
  });

  it("what's open here, not made from it, starts as an offer", async () => {
    renderBar({ source }, "Read the brief");
    expect(screen.getByRole("button", { name: /^Link to: / })).toBeTruthy();
  });

  it("an offer left alone links nothing", async () => {
    renderBar({ source: { ...source, offer: true } }, "Send the brief");
    const box = await ready("Send the brief");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(fake.saved.length).toBe(1));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(fake.links).toEqual([]);
  });

  it("“from this” always links; taken off, it goes back to an offer instead of vanishing", async () => {
    renderBar({ source: { ...source, fromThis: true } }, "Answer Anna today");
    await ready("Answer Anna today");
    expect(screen.queryByRole("button", { name: /^Link to: / })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Don't link it" }));
    fireEvent.click(screen.getByRole("button", { name: /^Link to: / }));
    expect(screen.queryByRole("button", { name: /^Link to: / })).toBeNull();
    const box = await ready("Answer Anna today");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(fake.links.length).toBe(1));
  });
});

describe("the keys (AC23)", () => {
  it("↵ adds and closes", async () => {
    const { onDone } = renderBar({}, "Send Acme the quote");
    const box = await ready("Send Acme the quote");
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(fake.saved.length).toBe(1));
    expect(fake.saved[0].title).toBe("Send Acme the quote");
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it("⌘↵ adds and keeps the bar: the line clears, the destination stays, the date doesn't", async () => {
    const { onDone } = renderBar(
      { destination: { projectId: "p-acme", sectionId: null } },
      "Send Acme the quote fri",
    );
    const box = await ready("Send Acme the quote fri");
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await waitFor(() => expect(fake.saved.length).toBe(1));
    expect(fake.saved[0].bucketId).toBe("p-acme");
    expect(fake.saved[0].dueDate).toBeTruthy();
    await waitFor(() => expect(title().textContent).toBe(""));
    expect(onDone).not.toHaveBeenCalled();
    expect(destination().getAttribute("aria-label")).toBe("Destination: Acme website");
    // The trap: "Create more" keeps people and tags, never the due date.
    expect(screen.queryByRole("button", { name: /Fri/ })).toBeNull();
  });

  it("⌘↵ keeps the assignee, tags and priority for the next one", async () => {
    saveDraft(ME, WS, {
      segments: [{ text: "Brief the printer" }],
      keep: [],
      description: "",
      subtasks: [],
      fields: {
        ...EMPTY_FIELDS,
        assigneeId: "u-ana",
        priority: "high",
        tags: [{ id: "t-print", name: "print" }],
        destination: { projectId: "p-acme", sectionId: null },
      },
    });
    renderBar({}, "Brief the printer");
    const box = await ready("Brief the printer");
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await waitFor(() => expect(fake.saved.length).toBe(1));
    expect(fake.saved[0].assigneeId).toBe("u-ana");
    expect(fake.saved[0].priority).toBe("high");
    await waitFor(() => expect(title().textContent).toBe(""));
    // Still set for the next line: the pills show them.
    expect(screen.getByRole("button", { name: /Ana Kowalska/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /High/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /print/ })).toBeTruthy();
  });

  it("⇧↵ opens the description instead of adding", async () => {
    renderBar({}, "Send Acme the quote");
    expect(screen.queryByRole("textbox", { name: "Description" })).toBeNull();
    const box = await ready("Send Acme the quote");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Description" })).toBeTruthy());
    expect(fake.saved).toEqual([]);
  });
});

describe("a kept draft keeps its destination", () => {
  const keep = () =>
    saveDraft(ME, WS, {
      segments: [{ text: "Draft the brief" }],
      keep: [],
      description: "",
      subtasks: [],
      fields: { ...EMPTY_FIELDS, destination: { projectId: "p-acme", sectionId: null } },
    });

  it("opened again on Task, it lands where it was going", async () => {
    keep();
    renderBar({}, "Draft the brief");
    await waitFor(() =>
      expect(destination().getAttribute("aria-label")).toBe("Destination: Acme website"),
    );
  });

  it("the Inbox never takes the draft's project", async () => {
    keep();
    renderBar({ inbox: true }, "Draft the brief");
    await ready("Draft the brief");
    expect(destination().getAttribute("aria-label")).not.toBe("Destination: Acme website");
  });
});
