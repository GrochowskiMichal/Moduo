// MV4-10: the real backend behind Discuss in chat and a drop (`createRuntimeWork`): a post
// to a person opens their direct message, the message carries your words, the email's
// sender and subject, its reference and the excerpt (never the email's text), a refused
// post throws so the sheet keeps the message, and one Undo takes back every link a drop
// made.

import { describe, expect, it } from "@rstest/core";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { ChatRuntime } from "../../chat/model";
import { createMailSpineCommands, type MailSpinePort } from "../commands/spine";
import { createRuntimeWork, linkedToast } from "./work-port";

const row = (id: string): MailThreadRow => ({
  threadId: id,
  accountId: "acc",
  subject: "Spring campaign",
  snippet: "SECRET BODY",
  senders: [{ name: "Ana Ruiz", email: "ana@fjordline.example" }],
  lastDateMs: 1,
  messageCount: 1,
  unread: false,
  pinned: false,
  hasAttachments: false,
  hasInvite: false,
  tab: "personal",
  priority: false,
  muted: false,
  snoozedUntilMs: null,
});

function spineWith(log: string[], refuse: readonly string[] = []) {
  let n = 0;
  const port: MailSpinePort = {
    upsertRef: async (t) => ({ id: `ref-${t.threadId}`, created: true }),
    removeRef: async () => {},
    createTask: async () => ({ id: "t" }),
    deleteTask: async () => {},
    createNote: async () => ({ id: "n" }),
    deleteNote: async () => {},
    createEvent: async () => ({ id: "e" }),
    deleteEvent: async () => {},
    isLinked: async () => false,
    createLink: async (i) => {
      if (refuse.includes(i.source.id)) throw new Error("refused");
      log.push(`link ${i.source.id}>${i.target.id}`);
      return { id: `l${++n}` };
    },
    deleteLink: async (id) => void log.push(`-${id}`),
    resolveContactId: () => null,
  };
  return createMailSpineCommands(port);
}

function chatWith(sent: unknown[], fail = false) {
  return {
    listChannels: async () => [],
    openDm: async () => ({ id: "dm-1" }),
    send: async (a: unknown) => {
      sent.push(a);
      return fail
        ? { data: null, error: { code: null, message: "refused" } }
        : { data: {}, error: null };
    },
  } as unknown as ChatRuntime;
}

const HERO = {
  kind: "task" as const,
  entity: { type: "task", id: "hero" },
  label: "Hero photos",
  meta: "Fri",
};

describe("the real Discuss in chat and drop", () => {
  it("posts to a person's direct message with the sender, subject, reference and excerpt", async () => {
    const sent: { channelId: string; body: string; id: string }[] = [];
    const work = createRuntimeWork({
      spine: spineWith([]),
      chat: chatWith(sent),
      workspaceId: "ws",
      teammates: [],
    });
    await work.post([row("t1")], {
      to: { id: "u-tom", name: "Tomasz Nowak", kind: "person" },
      message: "Which crop?",
      excerpt: "the harbour shot",
      messageId: "m-1",
      senders: ["Ana Ruiz"],
    });
    expect(sent[0]).toMatchObject({ id: "m-1", channelId: "dm-1" });
    expect(sent[0]?.body).toBe(
      "Which crop?\n\nEmail from Ana Ruiz: Spring campaign\nmoduo://email_thread/ref-t1\n> “the harbour shot”",
    );
    expect(sent[0]?.body).not.toContain("SECRET");
  });

  it("throws when Chat refuses, so the sheet keeps the message", async () => {
    const work = createRuntimeWork({
      spine: spineWith([]),
      chat: chatWith([], true),
      workspaceId: "ws",
      teammates: [],
    });
    await expect(
      work.post([row("t1")], {
        to: { id: "c1", name: "#kestrel", kind: "channel" },
        message: "",
        excerpt: "",
        messageId: "m-2",
        senders: [""],
      }),
    ).rejects.toThrow("refused");
  });

  it("links every dragged email and one Undo takes them all back", async () => {
    const log: string[] = [];
    const work = createRuntimeWork({
      spine: spineWith(log),
      chat: null,
      workspaceId: "ws",
      teammates: [],
    });
    const { undo, failed } = await work.link([row("a"), row("b")], HERO);
    expect(failed).toBe(0);
    expect(log).toEqual(["link ref-a>hero", "link ref-b>hero"]);
    await undo();
    expect(log.filter((l) => l.startsWith("-"))).toHaveLength(2);
  });

  it("a drop that links only some emails keeps their Undo and counts the rest", async () => {
    const log: string[] = [];
    const work = createRuntimeWork({
      spine: spineWith(log, ["ref-b"]),
      chat: null,
      workspaceId: "ws",
      teammates: [],
    });
    const { undo, failed } = await work.link([row("a"), row("b"), row("c")], HERO);
    expect(failed).toBe(1);
    expect(log).toEqual(["link ref-a>hero", "link ref-c>hero"]);
    await undo();
    expect(log.filter((l) => l.startsWith("-"))).toHaveLength(2);
    // Nothing linked: it throws, as a drop that failed outright does.
    await expect(
      createRuntimeWork({
        spine: spineWith([], ["ref-a"]),
        chat: null,
        workspaceId: "ws",
        teammates: [],
      }).link([row("a")], HERO),
    ).rejects.toThrow("refused");
  });

  it("says what linked and what didn't", () => {
    expect(linkedToast(2, "Hero photos")).toBe("Linked 2 emails to Hero photos");
    expect(linkedToast(2, "Hero photos", 1)).toBe(
      "Linked 2 emails to Hero photos. Couldn't link 1 more.",
    );
  });

  it("P19: a drop on a target the email already links to counts nothing as linked", async () => {
    const log: string[] = [];
    const spine = createMailSpineCommands({
      upsertRef: async (t) => ({ id: `ref-${t.threadId}`, created: false }),
      removeRef: async () => {},
      createTask: async () => ({ id: "t" }),
      deleteTask: async () => {},
      createNote: async () => ({ id: "n" }),
      deleteNote: async () => {},
      createEvent: async () => ({ id: "e" }),
      deleteEvent: async () => {},
      // "a" is linked to Hero photos already.
      isLinked: async (x) => x.id === "ref-a",
      createLink: async (i) => (log.push(`link ${i.source.id}`), { id: "l1" }),
      deleteLink: async () => {},
      resolveContactId: () => null,
    });
    const work = createRuntimeWork({ spine, chat: null, workspaceId: "ws", teammates: [] });
    expect(await work.link([row("a")], HERO)).toMatchObject({ linked: 0, failed: 0 });
    expect(await work.link([row("a"), row("b")], HERO)).toMatchObject({ linked: 1, failed: 0 });
    expect(log).toEqual(["link ref-b"]);
  });

  it("P12: Discuss offers everyone a direct message, Assign only who can work in Tasks", async () => {
    const work = createRuntimeWork({
      spine: spineWith([]),
      chat: chatWith([]),
      workspaceId: "ws",
      teammates: [{ id: "tom", name: "Tomasz" }],
      people: [
        { id: "tom", name: "Tomasz" },
        { id: "vic", name: "Viv the viewer" },
      ],
    });
    expect((await work.teammates()).map((t) => t.id)).toEqual(["tom"]);
    expect((await work.places()).filter((p) => p.kind === "person").map((p) => p.id)).toEqual([
      "tom",
      "vic",
    ]);
  });
});
