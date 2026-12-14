// MV4-10: Mail v4's Assign (@, AC49) and the bare ref behind Discuss in chat, a drop and
// Quick capture's offer: the teammate's task carries the note, the excerpt and the due
// date, and the email's own text never leaves Mail.

import { createHeadlessEditor } from "@lexical/headless";
import { $isLinkNode } from "@lexical/link";
import { describe, expect, it } from "@rstest/core";
import { $getRoot, $isElementNode, $isTextNode, type LexicalNode } from "lexical";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { descriptionReferences } from "../../../../../../supabase/functions/_shared/description-markdown";
import {
  $importDescription,
  DESCRIPTION_MARKDOWN_NODES,
} from "../../spine/editor/description-markdown";
import { $isReferenceNode } from "../../spine/editor/entity-ref-schema";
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

function port(opts: { assign?: boolean; failAssign?: boolean; failDelete?: boolean } = {}) {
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
    deleteTask: async (id) => {
      if (opts.failDelete) throw new Error("not yours any more");
      tasks.delete(id);
      log.push(`-${id}`);
    },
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
    // Linked first, then handed over.
    expect(f.log.filter((l) => l.startsWith("link") || l.startsWith("assign"))).toEqual([
      "link task>email_thread",
      "assign task1 u-tom",
    ]);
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

  it("keeps a stranger's subject and excerpt as words in the description: no links, references or formatting", async () => {
    const f = port();
    const spine = createMailSpineCommands(f.p);
    const task = "11111111-1111-4111-8111-111111111111";
    const note = "22222222-2222-4222-8222-222222222222";
    await spine.assign(
      {
        ...thread,
        subject: `Re: [click](https://evil.example) **now** [task](moduo://task/${task})`,
      },
      {
        assigneeId: "u-tom",
        note: "Have a look",
        excerpt: `See [the note](moduo://note/${note}) at <https://evil.example> or [here]( moduo://task/${task}) _soon_`,
        dueDate: null,
      },
    );
    const description = f.tasks.get("task1")?.description ?? "";
    expect(descriptionReferences(description)).toEqual([]);
    const editor = createHeadlessEditor({
      nodes: DESCRIPTION_MARKDOWN_NODES,
      onError: (error) => {
        throw error;
      },
    });
    editor.update(() => $importDescription(description), { discrete: true });
    const found: string[] = [];
    let text = "";
    editor.getEditorState().read(() => {
      const walk = (node: LexicalNode) => {
        if ($isLinkNode(node)) found.push(`link ${node.getURL()}`);
        if ($isReferenceNode(node)) found.push("reference");
        if ($isTextNode(node) && node.getFormat() !== 0)
          found.push(`format ${node.getTextContent()}`);
        if ($isElementNode(node)) node.getChildren().forEach(walk);
      };
      walk($getRoot());
      text = $getRoot().getTextContent();
    });
    expect(found).toEqual([]);
    expect(text).toContain("[click](https://evil.example) **now**");
    expect(text).toContain(`[the note](moduo://note/${note}) at <https://evil.example>`);
    expect(text).toContain("_soon_");
  });

  it("an Undo that can't delete the task fails and changes nothing, so it can be tried again", async () => {
    const opts = { failDelete: true };
    const f = port(opts);
    const spine = createMailSpineCommands(f.p);
    const res = await spine.assign(thread, {
      assigneeId: "u-tom",
      note: "",
      excerpt: "",
      dueDate: null,
    });
    await expect(res.undo()).rejects.toThrow("not yours any more");
    expect(f.tasks.has("task1")).toBe(true);
    expect(f.log).not.toContain("-link");
    expect(f.log).not.toContain("-ref");
    opts.failDelete = false;
    await res.undo();
    expect(f.tasks.has("task1")).toBe(false);
    expect(f.log).toContain("-link");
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

describe("the runtime's assign (Tasks' assign op)", () => {
  it("hands the task over through tasks_op_assign, and is absent where Tasks can't assign", async () => {
    const { createRuntimeSpinePort } = await import("../ui/mail-page-wiring");
    const calls: unknown[] = [];
    const runtime = {
      email: { upsertRef: async () => ({ id: "r" }), removeRef: async () => {} },
      tasks: {
        upsertTask: async () => ({ id: "t" }),
        deleteTask: async () => {},
        opAssign: async (i: unknown) => void calls.push(i),
      },
      notesV2: { create: async () => ({ id: "n" }), trash: async () => {} },
      calendar: { createEvent: async () => ({ id: "e" }), removeEvent: async () => {} },
      spine: {
        listLinks: async () => [],
        createLink: async () => null,
        deleteLink: async () => {},
      },
    };
    const deps = { workspaceId: "ws", makeTask: () => ({}), hasRef: () => false, contacts: [] };
    const port = createRuntimeSpinePort({ ...deps, runtime: runtime as never });
    await port.assignTask?.("t1", "u-tom");
    expect(calls).toEqual([{ workspaceId: "ws", taskId: "t1", assigneeId: "u-tom" }]);
    const { opAssign: _none, ...tasks } = runtime.tasks;
    const without = createRuntimeSpinePort({ ...deps, runtime: { ...runtime, tasks } as never });
    expect(without.assignTask).toBeUndefined();
  });
});
