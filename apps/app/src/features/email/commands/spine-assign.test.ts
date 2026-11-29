// MV4-10: Mail v4's Assign (@, AC49) and the bare ref behind Discuss in chat, a drop and
// Quick capture's offer: the teammate's task carries the note, the excerpt and the due
// date, and the email's own text never leaves Mail.

import { describe, expect, it } from "@rstest/core";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { assignText, createMailSpineCommands, type MailSpinePort } from "./spine";

const thread: MailThreadRow = {
  threadId: "t4",
  accountId: "gmail:me@x.com",
  subject: "Re: Proposal for Q1 retainer",
  snippet: "SECRET BODY TEXT the teammate must never see",
  senders: [{ name: "Dana Whitfield", email: "dana@kestrel.example" }],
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

function port(opts: { assign?: boolean; failAssign?: boolean } = {}) {
  const log: string[] = [];
  const refs: MailThreadRow[] = [];
  const tasks = new Map<string, { description: string; dueDate: string | null }>();
  let n = 0;
  const p: MailSpinePort = {
    upsertRef: async (t) => (refs.push(t), { id: "ref1", created: true }),
    removeRef: async () => void log.push("-ref"),
    createTask: async (i) => {
      const id = `task${++n}`;
      tasks.set(id, { description: i.description, dueDate: i.dueDate ?? null });
      return { id };
    },
    deleteTask: async (id) => void (tasks.delete(id), log.push(`-${id}`)),
    createNote: async () => ({ id: "note1" }),
    deleteNote: async () => {},
    createEvent: async () => ({ id: "ev1" }),
    deleteEvent: async () => {},
    isLinked: async () => false,
    createLink: async (i) => (log.push(`link ${i.source.type}>${i.target.type}`), { id: "l1" }),
    deleteLink: async () => void log.push("-link"),
    resolveContactId: () => null,
  };
  if (opts.assign !== false)
    p.assignTask = async (taskId, who) => {
      if (opts.failAssign) throw new Error("not a member");
      log.push(`assign ${taskId} ${who}`);
    };
  return { p, log, refs, tasks };
}

describe("Assign (@, AC49)", () => {
  it("makes the teammate's task with the note, excerpt and due date, linked to the email", async () => {
    const f = port();
    const spine = createMailSpineCommands(f.p);
    const res = await spine.assign(thread, {
      assigneeId: "u-tom",
      note: "Can you draft the answer to her two questions?",
      excerpt: "1. Is the rate for phase 2 fixed?",
      dueDate: "2026-11-25",
    });
    const task = f.tasks.get("task1");
    expect(task?.dueDate).toBe("2026-11-25");
    expect(task?.description).toContain("Can you draft the answer to her two questions?");
    expect(task?.description).toContain("> 1. Is the rate for phase 2 fixed?");
    expect(f.log).toContain("assign task1 u-tom");
    expect(f.log).toContain("link task>email_thread");
    // The email's text stays on the computer: not in the task, not in the ref.
    expect(task?.description).not.toContain("SECRET");
    expect(f.refs.every((r) => r.snippet === "")).toBe(true);
    await res.undo();
    expect(f.tasks.size).toBe(0);
  });

  it("rolls the task back when Tasks refuses the assignment, and never makes one it can't assign", async () => {
    const failing = port({ failAssign: true });
    await expect(
      createMailSpineCommands(failing.p).assign(thread, {
        assigneeId: "u-x",
        note: "",
        excerpt: "",
        dueDate: null,
      }),
    ).rejects.toThrow();
    expect(failing.tasks.size).toBe(0);

    const none = port({ assign: false });
    await expect(
      createMailSpineCommands(none.p).assign(thread, {
        assigneeId: "u-x",
        note: "",
        excerpt: "",
        dueDate: null,
      }),
    ).rejects.toThrow();
    expect(none.tasks.size).toBe(0);
  });

  it("writes the note, then the excerpt quoted", () => {
    expect(assignText(" Note ", " quote ")).toBe("Note\n\n> quote");
    expect(assignText("", "")).toBe("");
  });
});

describe("the bare ref (Discuss in chat, a drop, Quick capture's offer)", () => {
  it("refFor and a bare link send the subject and sender, never the email's text", async () => {
    const f = port();
    const spine = createMailSpineCommands(f.p);
    expect(await spine.refFor(thread)).toMatchObject({ type: "email_thread", id: "ref1" });
    await spine.link(thread, { type: "task", id: "t9" }, { bare: true });
    expect(f.refs).toHaveLength(2);
    expect(f.refs.every((r) => r.snippet === "" && r.subject === thread.subject)).toBe(true);
  });
});
