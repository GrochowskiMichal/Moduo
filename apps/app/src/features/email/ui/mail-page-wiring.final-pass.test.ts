// Mail v4 final pass (the real backend's adapter): Assign's due day is the local day you
// picked west of UTC (P5), the ref names the other person when you replied last (P10),
// and the row flags' batched read gives v4's rows each email's task (P4).
// Run: bun run --cwd apps/app test src/features/email/ui/mail-page-wiring.final-pass.test.ts

process.env.TZ = "America/New_York";

import { afterEach, describe, expect, it } from "@rstest/core";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { taskCreateOpInput } from "../../../lib/task-rows";
import { makeTask } from "../../tasks/helpers";
import type { Task } from "../../tasks/model";
import { createMailSpineCommands } from "../commands/spine";
import { resetRowLinksForTest, rowExtrasFromLinks, useLinkedRowExtras } from "../v4/row-links";
import { createRuntimeSpinePort, type SpineLinkRow, type SpineRuntime } from "./mail-page-wiring";

const thread: MailThreadRow = {
  threadId: "t1",
  accountId: "gmail:me@x.com",
  subject: "Contract draft",
  snippet: "Please review",
  senders: [
    { name: "Anna", email: "anna@acme.com" },
    { name: "Me", email: "me@x.com" },
  ],
  lastDateMs: 1,
  messageCount: 2,
  unread: false,
  pinned: false,
  hasAttachments: false,
  hasInvite: false,
  tab: "personal",
  priority: false,
  muted: false,
  snoozedUntilMs: null,
};

function runtime(saved: Task[], refs: Record<string, unknown>[], links: SpineLinkRow[] = []) {
  return {
    email: {
      upsertRef: async (i: Record<string, unknown>) => (refs.push(i), { id: "ref1" }),
      removeRef: async () => {},
    },
    tasks: {
      upsertTask: async (task: Task) => (saved.push(task), { id: "task1" }),
      deleteTask: async () => {},
      opAssign: async () => ({}),
    },
    notesV2: { create: async () => ({ id: "n1" }), trash: async () => {} },
    calendar: { createEvent: async () => ({ id: "e1" }), removeEvent: async () => {} },
    spine: {
      listLinks: async () => links,
      createLink: async () => ({ id: "l1" }),
      deleteLink: async () => {},
    },
  } as unknown as SpineRuntime;
}

const portFor = (rt: SpineRuntime, extra: Partial<Parameters<typeof createRuntimeSpinePort>[0]>) =>
  createRuntimeSpinePort({
    runtime: rt,
    workspaceId: "w",
    hasRef: () => false,
    contacts: [],
    makeTask: ({ title, description, dueDate }) =>
      makeTask({ workspaceId: "w", bucketId: "inbox", title, description, dueDate, position: "a" }),
    ...extra,
  });

afterEach(() => resetRowLinksForTest());

describe("Mail v4 final pass: the spine adapter", () => {
  it("P5: Assign's due day is the local day picked, west of UTC too", async () => {
    expect(new Date(2026, 11, 1).getTimezoneOffset()).toBeGreaterThan(0);
    const saved: Task[] = [];
    const spine = createMailSpineCommands(portFor(runtime(saved, []), {}));
    // What the Assign sheet sends for Tue 1 Dec (its dayKey of the local date).
    await spine.assign(thread, {
      assigneeId: "u-tom",
      note: "",
      excerpt: "",
      dueDate: "2026-12-01",
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.dueOn).toBe("2026-12-01");
    expect(taskCreateOpInput(saved[0] as Task).due_on).toBe("2026-12-01");
  });

  it("P10: the ref names the other person when you replied last", async () => {
    const refs: Record<string, unknown>[] = [];
    const port = portFor(runtime([], refs), { selfAddresses: () => ["Me@X.com"] });
    await port.upsertRef(thread);
    expect(refs[0]).toMatchObject({ fromAddr: "anna@acme.com", fromName: "Anna" });
  });

  it("P4: the row flags' read gives each email's linked task ids to v4's rows", async () => {
    const links: SpineLinkRow[] = [
      {
        id: "l1",
        sourceType: "task",
        sourceId: "task-9",
        targetType: "email_thread",
        targetId: "ref1",
      },
      {
        id: "l2",
        sourceType: "email_thread",
        sourceId: "ref1",
        targetType: "note",
        targetId: "n1",
      },
    ];
    const port = portFor(runtime([], [], links), {
      refIdFor: (key) => (key === "t1" ? "ref1" : null),
    });
    expect(await port.linkedKindsFor?.(["t1", "t2"])).toEqual({ t1: ["task", "note"] });
    const { renderHook } = await import("@testing-library/react");
    const { publishTaskFacts } = await import("../v4/row-links");
    publishTaskFacts("w", new Map([["task-9", { due: "2026-12-04", open: true, assignee: null }]]));
    const { result } = renderHook(() => useLinkedRowExtras(true, "w"));
    expect(result.current).toEqual({ t1: { task: { due: "2026-12-04" } } });
    // Another workspace sees none of it.
    expect(renderHook(() => useLinkedRowExtras(true, "other")).result.current).toEqual({});
  });

  it("P4: an email given its ref this session (t on a new email) is read too", async () => {
    const links: SpineLinkRow[] = [
      {
        id: "l1",
        sourceType: "task",
        sourceId: "task-1",
        targetType: "email_thread",
        targetId: "ref1",
      },
    ];
    // The tissue read at load doesn't know the new ref.
    const port = portFor(runtime([], [], links), { refIdFor: () => null });
    expect(await port.linkedKindsFor?.(["fresh"])).toEqual({});
    await port.upsertRef({ ...thread, threadId: "fresh" });
    expect(await port.linkedKindsFor?.(["fresh"])).toEqual({ fresh: ["task"] });
  });

  it("P4: a done task says nothing; a teammate's open task names them", () => {
    const tasks = new Map([
      ["a", { due: null, open: false, assignee: null }],
      ["b", { due: "2026-12-05", open: true, assignee: "Tomasz" }],
    ]);
    expect(rowExtrasFromLinks({ t1: ["a"], t2: ["a", "b"] }, tasks)).toEqual({
      t2: { task: { due: "2026-12-05" }, assignedTo: "Tomasz" },
    });
  });
});
