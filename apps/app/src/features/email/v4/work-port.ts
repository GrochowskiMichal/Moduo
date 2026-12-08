// Mail v4's links to the work that reach other people (specs/mail-v4.md §9, MV4-10):
// Assign (@), Discuss in chat (⇧D), a drop on the right panel's targets and Quick
// capture's offer. One port, two backends: the real one over Tasks' assign op, Chat's
// send and the spine (below), and the v4 fixture's stand-in (`testing/v4-work-world.ts`,
// loaded on demand). Only the excerpt you pick leaves Mail: refs are bare (subject and
// sender), a task holds your note and the excerpt, a chat message your words, the
// email's sender and subject and the excerpt.

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import { serializeBlocks } from "../../chat/markup-v2/serialize";
import type { ChatChannel, ChatRuntime } from "../../chat/model";
import type { MailSpineCommands, MailThreadLink } from "../commands/spine";

/** Someone in the workspace you can give a task to. `pronoun` words the Assign line
 *  ("he writes to Dana"); unknown reads "they". */
export type V4Teammate = { id: string; name: string; pronoun?: "he" | "she" | "they" };

/** Where Discuss in chat posts: a channel, or a person (their direct message). */
export type V4ChatPlace = { id: string; name: string; kind: "channel" | "person" };

export type V4DropKind = "task" | "project" | "note" | "chat" | "contact";

/** One of the right panel's "Drop to link" targets while rows are dragged (#drag). */
export type V4DropTarget = {
  kind: V4DropKind;
  /** The registry entity a drop links to; a chat target is a place instead. */
  entity: { type: string; id: string };
  label: string;
  meta: string;
  place?: V4ChatPlace;
};

export type V4AssignInput = {
  to: V4Teammate;
  note: string;
  excerpt: string;
  dueDate: string | null;
};

export type V4PostInput = {
  to: V4ChatPlace;
  message: string;
  excerpt: string;
  /** Minted once per sheet, so a Retry never posts twice. */
  messageId: string;
  /** Each email's sender as the card names them, in the rows' order. */
  senders: readonly string[];
};

export type V4LinkResult = {
  undo: () => Promise<void>;
  failed: number;
  /** How many emails this drop newly linked (one already linked there isn't counted);
   *  absent, every email that didn't fail. */
  linked?: number;
};

export type V4WorkPort = {
  teammates(): Promise<V4Teammate[]>;
  places(): Promise<V4ChatPlace[]>;
  /** The teammate's task, linked to the email; resolves with its Undo. */
  assign(row: MailThreadRow, input: V4AssignInput): Promise<() => Promise<void>>;
  post(rows: MailThreadRow[], input: V4PostInput): Promise<void>;
  /** Links every row to the target; resolves with one Undo for the rows it linked and how
   *  many it couldn't link, and throws when it linked none. */
  link(rows: MailThreadRow[], target: V4DropTarget): Promise<V4LinkResult>;
  /** The email as a registry item for Quick capture's offer (subject and sender only). */
  captureRef?(row: MailThreadRow): Promise<{ type: string; id: string } | null>;
  /** The lab's own targets for an email, when it draws them (the fixture). */
  dropTargets?(threadId: string): V4DropTarget[] | null;
  /** The place an email's sheet opens on (its project's or client's channel). */
  placeFor?(row: MailThreadRow): string | null;
  /** The workspace's channels, for the chat target linked to the email's project. */
  channels?(): Promise<Pick<ChatChannel, "id" | "name" | "link">[]>;
};

/** "Spring campaign: hero photos…": a subject cut at a word before `max` letters. */
export function shortSubject(subject: string, max = 30): string {
  const s = subject.trim() || "(no subject)";
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > 8 ? cut.slice(0, space) : cut).replace(/[\s,:;.-]+$/, "")}…`;
}

/** "Spring campaign: hero photos… and 1 more": the drag preview and a several-email card. */
export function emailsLabel(rows: readonly Pick<MailThreadRow, "subject">[]): string {
  const first = rows[0];
  if (!first) return "";
  if (rows.length === 1) return first.subject.trim() || "(no subject)";
  return `${shortSubject(first.subject)} and ${rows.length - 1} more`;
}

/** "Linked 2 emails to Hero photos". */
export function linkedToast(n: number, label: string, failed = 0): string {
  const linked = `Linked ${n === 1 ? "1 email" : `${n} emails`} to ${label}`;
  return failed > 0 ? `${linked}. Couldn't link ${failed} more.` : linked;
}

/** The newest sender who isn't you. */
export function senderOfRow(row: MailThreadRow, self: readonly string[]) {
  const mine = new Set(self.map((a) => a.toLowerCase()));
  return (
    [...row.senders].reverse().find((s) => !mine.has(s.email.toLowerCase())) ??
    row.senders[row.senders.length - 1] ??
    null
  );
}

/** One email as the chat message carries it. */
export type V4ChatEmail = { refId: string; subject: string; sender: string };

/** The chat message Discuss in chat posts: your words, then each email as a line with
 *  its sender and subject in words (an email's ref is yours alone, PERM-0, so teammates
 *  read the line) and its `moduo://email_thread/…` reference (it opens the email for
 *  you), the first followed by the excerpt you picked. Never the email's own text. */
export function chatBody(message: string, emails: readonly V4ChatEmail[], excerpt: string): string {
  const lines: string[] = [];
  const said = message.trim();
  if (said) lines.push(said, "");
  const q = plainLine(excerpt, 600);
  emails.forEach((e, i) => {
    const subject = plainLine(e.subject, 200) || "(no subject)";
    const sender = plainLine(e.sender, 100);
    lines.push(literal("p", sender ? `Email from ${sender}: ${subject}` : `Email: ${subject}`));
    lines.push(`moduo://email_thread/${e.refId}`);
    if (i === 0 && q) lines.push(literal("quote", `“${q}”`));
  });
  return lines.join("\n");
}

/** A stranger's words (subject, name, excerpt) on one line, capped, and never read as
 *  a room-wide `@channel` (Mail keeps the word but not the ping). */
function plainLine(s: string, max: number): string {
  const one = s
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ")
    .trim()
    .replace(/@(?=channel)/gi, "@⁠");
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Text that stays text in Chat's stored form, as a paragraph or a quote line. */
function literal(t: "p" | "quote", v: string): string {
  return serializeBlocks([{ t, c: [{ t: "text", v, m: 0 }] }]);
}

const DROP_KIND: Readonly<Record<string, V4DropKind>> = {
  task: "task",
  project: "project",
  bucket: "project",
  note: "note",
  contact: "contact",
};

/** The real panel's targets: what the email already links to, the sender as a contact,
 *  their first open task, and the chat channel linked to the email's project or client. */
export function dropTargetsFrom(input: {
  links: readonly MailThreadLink[];
  contact: { id: string; name: string } | null;
  openTask: { id: string; title: string; due: string | null } | null;
  channels: readonly Pick<ChatChannel, "id" | "name" | "link">[];
}): V4DropTarget[] {
  const out = new Map<V4DropKind, V4DropTarget>();
  const put = (t: V4DropTarget) => {
    if (!out.has(t.kind)) out.set(t.kind, t);
  };
  for (const l of input.links) {
    const kind = DROP_KIND[l.entity.type];
    if (kind) put({ kind, entity: l.entity, label: l.entity.label ?? kindWord(kind), meta: "" });
  }
  const t = input.openTask;
  if (t)
    put({ kind: "task", entity: { type: "task", id: t.id }, label: t.title, meta: t.due ?? "" });
  const c = input.contact;
  if (c) put({ kind: "contact", entity: { type: "contact", id: c.id }, label: c.name, meta: "" });
  const ids = new Set([...out.values()].map((x) => x.entity.id));
  const ch = input.channels.find((x) => x.link && ids.has(x.link.id) && x.name);
  if (ch?.name) {
    const place: V4ChatPlace = { id: ch.id, name: `#${ch.name}`, kind: "channel" };
    put({
      kind: "chat",
      entity: { type: "chat_channel", id: ch.id },
      label: place.name,
      meta: "channel",
      place,
    });
  }
  return ORDER.flatMap((k) => out.get(k) ?? []);
}

const ORDER: readonly V4DropKind[] = ["task", "project", "note", "chat", "contact"];

function kindWord(kind: V4DropKind): string {
  return { task: "Task", project: "Project", note: "Note", chat: "Chat", contact: "Contact" }[kind];
}

/** The real backend: Tasks through the spine's assign, Chat's send, the spine's links. */
export function createRuntimeWork(d: {
  spine: MailSpineCommands;
  chat: ChatRuntime | null;
  workspaceId: string | null;
  /** Who Assign offers (people who can work in Tasks). */
  teammates: readonly V4Teammate[];
  /** Who Discuss in chat offers a direct message to (everyone); absent, the teammates. */
  people?: readonly V4Teammate[];
}): V4WorkPort {
  const { spine, chat, workspaceId } = d;
  let channels: Promise<ChatChannel[]> | null = null;
  const loadChannels = () => {
    channels ??=
      chat && workspaceId
        ? chat.listChannels(workspaceId).catch(() => [] as ChatChannel[])
        : Promise.resolve([]);
    return channels;
  };
  return {
    teammates: async () => [...d.teammates],
    async places() {
      const list = await loadChannels();
      const named = list
        .filter((c) => c.kind === "channel" && !c.archivedAt && c.name)
        .map((c): V4ChatPlace => ({ id: c.id, name: `#${c.name}`, kind: "channel" }));
      const people = (d.people ?? d.teammates).map((t): V4ChatPlace => ({
        id: t.id,
        name: t.name,
        kind: "person",
      }));
      return [...named, ...people];
    },
    async assign(row, input) {
      const res = await spine.assign(row, {
        assigneeId: input.to.id,
        note: input.note,
        excerpt: input.excerpt,
        dueDate: input.dueDate,
      });
      return res.undo;
    },
    async post(rows, input) {
      if (!chat || !workspaceId) throw new Error("Chat isn't available here.");
      const channelId =
        input.to.kind === "person"
          ? (await chat.openDm({ workspaceId, userIds: [input.to.id] })).id
          : input.to.id;
      const refs = await Promise.all(rows.map((r) => spine.refFor(r)));
      const sent = await chat.send({
        id: input.messageId,
        channelId,
        body: chatBody(
          input.message,
          rows.map((r, i) => ({
            refId: refs[i]?.id ?? "",
            subject: r.subject,
            sender: input.senders[i] ?? "",
          })),
          input.excerpt,
        ),
        replyToId: null,
      });
      if (sent.error) throw new Error(sent.error.message);
    },
    async link(rows, target) {
      const label = target.label;
      const tries = await Promise.allSettled(
        rows.map((r) => spine.link(r, { ...target.entity, label }, { bare: true })),
      );
      const done = tries.flatMap((t) => (t.status === "fulfilled" ? [t.value] : []));
      const refused = tries.find((t) => t.status === "rejected");
      if (done.length === 0 && refused) throw refused.reason;
      return {
        undo: async () => void (await Promise.all(done.map((x) => x.undo()))),
        failed: tries.length - done.length,
        linked: done.filter((x) => x.plan.linkIds.length > 0).length,
      };
    },
    captureRef: (row) => spine.refFor(row),
    channels: loadChannels,
  };
}
