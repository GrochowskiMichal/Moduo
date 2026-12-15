// SN-8 · New's parts: each add hides once its part is set (AC24, Task and Project),
// a pill's click undoes it, the date pill says the time it was given, and the Inbox
// offers "Make it an event" without ever switching by itself (AC25).

import { afterEach, beforeAll, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";

import { barPills, taskAdds } from "../../../features/tasks/capture/bar-pills";
import { EMPTY_FIELDS, saveDraft } from "../../../features/tasks/capture/capture-draft";
import type { PillValues } from "../../../features/tasks/capture/capture-pills";
import type { Bucket, Task } from "../../../features/tasks/model";
import { undoWordSpans } from "../../../features/tasks/parse/capture-tokens";

const ME = "u-me";
const WS = "w1";

const h = rs.hoisted(() => ({
  bundle: null as unknown,
  store: null as unknown,
  workspace: { selectedWorkspaceId: "w1", modulePermissions: { tasks: "edit" } },
  auth: { runtime: null as unknown, userId: "u-me" },
  templates: { templates: [] as unknown[], loaded: true, supported: true },
  applyTemplate: null as null | ((...args: unknown[]) => Promise<{ ok: boolean }>),
  assignees: {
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
  },
}));

rs.mock("../../../lib/sync/react", () => ({
  useWorkspaceStore: () => h.store,
  useStoreSnapshot: () => ({ loaded: true, bundle: h.bundle }),
}));
rs.mock("../../../providers/auth-provider", () => ({ useAuth: () => h.auth }));
rs.mock("../../../providers/workspace-provider", () => ({ useWorkspace: () => h.workspace }));
rs.mock("../../../features/tasks/assignees", () => ({ useAssignees: () => h.assignees }));
rs.mock("../../../features/tasks/templates/templates-store", () => ({
  useTemplates: () => h.templates,
}));

import * as actualTemplateOps from "../../../features/tasks/templates/ops" with {
  rstest: "importActual",
};
rs.mock("../../../features/tasks/templates/ops", () => ({
  ...actualTemplateOps,
  applyProjectTemplate: (...args: unknown[]) =>
    h.applyTemplate ? h.applyTemplate(...args) : Promise.resolve({ ok: true }),
}));

import { TaskCaptureBody } from "../../../features/tasks/capture/task-capture";
import { ProjectNewBody, readProjectLine } from "./new/project-body";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  // jsdom has no Range geometry; the title editor's caret asks for it after a test ends
  // (an unhandled error that failed the file under load), as new-top.test.tsx stubs it.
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

beforeEach(() => {
  const runtime = {
    tasks: {
      seedInbox: rs.fn(async () => bucket("inbox-me", "Inbox", { isSystem: true })),
      upsertTask: rs.fn(async (task: Task) => task),
      createProject: rs.fn(async () => ({})),
    },
    spine: { createLink: rs.fn(async () => ({})), searchEntities: rs.fn(async () => []) },
  };
  h.auth.runtime = runtime;
  h.bundle = {
    buckets: [bucket("inbox-me", "Inbox", { isSystem: true }), bucket("p-acme", "Acme website")],
    tasks: [],
    tags: [],
    tagLinks: [],
    taskRelations: [],
    sections: [],
    teams: [],
    teamMembers: [],
    truncated: [],
  };
});
afterEach(() => {
  h.store = null;
  h.templates = { templates: [], loaded: true, supported: true };
  h.applyTemplate = null;
  cleanup();
  window.localStorage.clear();
});

const values = (over: Partial<PillValues> = {}): PillValues => ({
  assigneeId: undefined,
  teamId: null,
  dueDay: null,
  scheduledAt: null,
  recurrence: null,
  priority: null,
  estimateMinutes: null,
  remindAt: null,
  tags: [],
  waitingOn: [],
  ...over,
});

describe("Task: each add hides once set (AC24)", () => {
  it("nothing set offers every add", () => {
    expect(taskAdds(values())).toEqual({ due: true, priority: true, assignee: true, tags: true });
  });

  it("a date, a time or a repeat hides Due; a person or team hides Assignee", () => {
    expect(taskAdds(values({ dueDay: "2026-12-18" })).due).toBe(false);
    expect(taskAdds(values({ scheduledAt: "2026-12-18T14:00:00.000Z" })).due).toBe(false);
    expect(taskAdds(values({ assigneeId: "u-ana" })).assignee).toBe(false);
    expect(taskAdds(values({ assigneeId: null })).assignee).toBe(false);
    expect(taskAdds(values({ teamId: "t-1" })).assignee).toBe(false);
  });

  it("a priority hides Priority; a tag hides Tags", () => {
    const set = taskAdds(values({ priority: "high", tags: [{ id: "g", name: "billing" }] }));
    expect(set.priority).toBe(false);
    expect(set.tags).toBe(false);
  });
});

describe("Task: the pills", () => {
  const segments = [{ text: "Send the offer do piątku o 15" }];
  const highlights = [{ index: 0, start: 15, end: 29 }];
  const pills = (dueTime: string | null) =>
    barPills({
      segments,
      highlights,
      fields: EMPTY_FIELDS,
      values: values({ dueDay: "2026-12-18" }),
      personName: () => "",
      teamName: () => "",
      dueTime,
    });

  it("the date words are one pill, with the time they gave (frame #new-polish)", () => {
    const [words] = pills("15:00");
    expect(words.kind).toBe("due");
    expect(words.label).toMatch(/15:00$/);
    expect(pills(null)[0].label).not.toMatch(/15:00/);
  });

  it("clicking it keeps the words as words, not a date", () => {
    const [words] = pills("15:00");
    if (words.undo.kind !== "words") throw new Error("expected a words pill");
    const back = undoWordSpans(segments, words.undo.spans);
    expect(back.map((s) => ("text" in s ? s.text : "")).join("")).toBe(segments[0].text);
    expect(back.some((s) => "text" in s && s.literal)).toBe(true);
  });
});

describe("Project: what the line reads, and its adds (AC24)", () => {
  const people = [
    { userId: "u-ana", name: "Ana Kowalska" },
    { userId: "u-me", name: "Alex Rivera" },
  ];

  it("@name makes the lead and a date makes the due day; the rest is the name", () => {
    const read = readProjectLine("Spring launch @ana do 20.12.", people, {
      lead: false,
      due: false,
    });
    expect(read.lead?.userId).toBe("u-ana");
    expect(read.dueDay).toMatch(/-12-20$/);
    expect(read.name).toBe("Spring launch");
  });

  it("the lead's words are cut where they were found, not from an email address", () => {
    const read = readProjectLine("Mail x@ana.com @ana", people, { lead: false, due: false });
    expect(read.lead?.userId).toBe("u-ana");
    expect(read.name).toBe("Mail x@ana.com");
  });

  it("a pill clicked back to words stays words", () => {
    const read = readProjectLine("Spring launch @ana do 20.12.", people, { lead: true, due: true });
    expect(read.lead).toBeNull();
    expect(read.dueDay).toBeNull();
  });

  it("a lead and a date hide Lead and Due; Colour stays", async () => {
    render(
      <ProjectNewBody
        token={<span>Project</span>}
        tabsRow={<div>tabs</div>}
        draft="Spring launch @ana do 20.12."
        onDraftChange={() => {}}
        onDone={() => {}}
        registerEscape={() => {}}
      />,
    );
    const adds = () => document.querySelector('[data-slot="bar-adds"]')?.textContent ?? "";
    await waitFor(() => expect(adds()).toContain("Colour"));
    expect(adds()).not.toContain("Lead");
    expect(adds()).not.toContain("Due");
    // A pill clicked keeps its words, and its add comes back.
    fireEvent.click(screen.getByRole("button", { name: /Ana Kowalska/ }));
    await waitFor(() => expect(adds()).toContain("Lead"));
  });

  it("an empty line offers Start from: Blank project first", () => {
    render(
      <ProjectNewBody
        token={<span>Project</span>}
        tabsRow={<div>tabs</div>}
        draft=""
        onDraftChange={() => {}}
        onDone={() => {}}
        registerEscape={() => {}}
      />,
    );
    const rows = document.querySelectorAll('[data-slot="bar-start-from"] button');
    expect(rows[0]?.textContent).toBe("Blank project");
    expect(rows[0]?.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Inbox: Make it an event (AC25)", () => {
  function renderInbox(words: string) {
    const take = rs.fn();
    render(
      <TaskCaptureBody
        draft={words}
        onDraftChange={() => {}}
        writable
        onDone={() => {}}
        context={{ source: null, openId: 1, inbox: true }}
        typeChip={<span>Task</span>}
        bar={{
          token: <span>Task</span>,
          tabs: <div>tabs</div>,
          placeholder: "Task name, then a date, @person or #tag",
          makeEvent: { key: "⌘4", take },
        }}
      />,
    );
    return take;
  }
  const offer = () => document.querySelector('[data-slot="bar-make-event"]');

  it("a time and a person offer it; it waits to be taken", async () => {
    // The person is picked from the @ menu: a token, kept in the draft.
    saveDraft(ME, WS, {
      segments: [
        { text: "Lunch with " },
        { token: { kind: "person", userId: "u-ana", label: "Ana Kowalska" } },
        { text: " fri 1pm" },
      ],
      keep: [],
      description: "",
      subtasks: [],
      fields: EMPTY_FIELDS,
    });
    const take = renderInbox("");
    await waitFor(() => expect(offer()).toBeTruthy());
    expect(offer()?.textContent).toContain("Make it an event");
    expect(offer()?.textContent).toContain("⌘4");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(take).not.toHaveBeenCalled();
    fireEvent.click(offer() as Element);
    expect(take).toHaveBeenCalledTimes(1);
  });

  it("a time alone, no person, doesn't offer it", async () => {
    renderInbox("Dentist fri 1pm");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(offer()).toBeNull();
  });
});

describe("Project: making it, and Undo", () => {
  type Write = {
    changes: unknown[];
    settle: ReturnType<typeof rs.fn>;
    fail: ReturnType<typeof rs.fn>;
  };
  function fakeStore() {
    const writes: Write[] = [];
    h.store = {
      begin: (changes: unknown[]) => {
        const w = { changes, settle: rs.fn(), fail: rs.fn() };
        writes.push(w);
        return w;
      },
      syncNow: rs.fn(async () => {}),
      forget: rs.fn(),
    };
    return writes;
  }
  const tasksApi = () =>
    (h.auth.runtime as { tasks: Record<string, ReturnType<typeof rs.fn>> }).tasks;

  function make(line: string) {
    const onDone = rs.fn();
    render(
      <>
        <ProjectNewBody
          token={<span>Project</span>}
          tabsRow={<div>tabs</div>}
          draft={line}
          onDraftChange={() => {}}
          onDone={onDone}
          registerEscape={() => {}}
        />
        <Toaster />
      </>,
    );
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Project name" }), { key: "Enter" });
    return onDone;
  }

  it("↵ makes it with its lead and date, and Undo takes it out of the lists, then off the server", async () => {
    const writes = fakeStore();
    tasksApi().createProject.mockImplementation(async () => ({ id: "x" }));
    tasksApi().deleteProject = rs.fn(async () => {});
    const onDone = make("Spring launch @ana do 20.12.");
    expect(onDone).toHaveBeenCalled();
    expect(tasksApi().createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        fields: expect.objectContaining({ name: "Spring launch", leadId: "u-ana" }),
      }),
    );
    tasksApi().purgeTrash = rs.fn(async () => {});
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    const removal = writes.find((w) => JSON.stringify(w.changes).includes('"remove"'));
    expect(removal).toBeTruthy();
    await waitFor(() => expect(tasksApi().deleteProject).toHaveBeenCalled());
    await waitFor(() => expect(removal?.settle).toHaveBeenCalled());
    // Deleted: it leaves this device's copy at once, not at the next sync.
    expect((h.store as { forget: ReturnType<typeof rs.fn> }).forget).toHaveBeenCalledWith(
      "buckets",
      expect.any(Array),
    );
    // Taken back without a trace: not left in Recently deleted.
    expect(tasksApi().purgeTrash).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "bucket" }),
    );
  });

  it("one made from a template offers Open only: deleting it would send its tasks to people's Inboxes", async () => {
    fakeStore();
    h.templates = {
      templates: [{ id: "tpl-1", kind: "project", name: "Client website", deletedAt: null }],
      loaded: true,
      supported: true,
    };
    h.applyTemplate = rs.fn(async () => ({ ok: true }));
    const onDone = rs.fn();
    render(
      <>
        <ProjectNewBody
          token={<span>Project</span>}
          tabsRow={<div>tabs</div>}
          draft=""
          onDraftChange={() => {}}
          onDone={onDone}
          registerEscape={() => {}}
        />
        <Toaster />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Client website/ }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Project name" }), { key: "Enter" });
    expect(h.applyTemplate).toHaveBeenCalled();
    // Its own toast (sonner keeps earlier tests' toasts around): Open, and no Undo.
    const made = (await screen.findByText("Project from Client website")).closest(
      "[data-sonner-toast]",
    );
    const buttons = [...(made?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
    expect(buttons).toContain("Open");
    expect(buttons).not.toContain("Undo");
  });

  it("a create the server refuses takes its toast away and says why", async () => {
    const writes = fakeStore();
    tasksApi().createProject.mockImplementation(async () => {
      throw new Error("no");
    });
    make("Refused launch");
    // It showed first, then went.
    await screen.findByText("Refused launch");
    await waitFor(() => expect(screen.getByText("Couldn't make the project.")).toBeTruthy());
    expect(writes[0].fail).toHaveBeenCalled();
    // Sonner keeps a dismissed toast for its exit, marked removed.
    await waitFor(() => {
      const made = [...document.querySelectorAll("[data-sonner-toast]")].find((t) =>
        t.textContent?.includes("Refused launch"),
      );
      expect(!made || made.getAttribute("data-removed") === "true").toBe(true);
    });
  });
});
