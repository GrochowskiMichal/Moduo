// Spine gestures on the rebuilt mail engine (MR-14, AC33): `t` convert, `l`
// link, `n` private note, drag onto a task or a calendar day, and "Create event
// from this email". Convert stays client-orchestrated (the EM-8 decision), so
// every gesture is a sequence of shipped ops through one injected port. Each
// step records what it created; a mid-sequence failure and the gesture's Undo
// share one teardown that removes only those artifacts (never a ref, link or
// contact link that existed before).

import type { RelationKind } from "@contracts/vocabularies";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

import {
  defuseReferences,
  escapeMarkdownText,
} from "../../../../../../supabase/functions/_shared/description-markdown";
import { buildConvertDescription, cleanTaskTitle } from "../convert";

export type SpineEntity = { type: string; id: string; label?: string | null };

export type SpineLinkInput = {
  source: SpineEntity;
  target: SpineEntity;
  /** Closed vocabulary: `links_op_create` refuses anything outside it. */
  relationKind: RelationKind;
};

/** The ops a gesture runs. The app adapter maps these onto `getRuntime()`. */
/** The entity kinds a thread links to, for the row flags (specs/mail-v3.md decision 7). */
export type MailLinkedKind = "task" | "note" | "event" | "contact";

export type MailSpinePort = {
  /** Pull the thread into the tissue; `created` when this call made the ref. */
  upsertRef(thread: MailThreadRow): Promise<{ id: string; created: boolean }>;
  removeRef(refId: string): Promise<void>;
  createTask(input: {
    title: string;
    description: string;
    dueDate?: string | null;
  }): Promise<{ id: string }>;
  deleteTask(taskId: string): Promise<void>;
  /** A private note (only the author sees it). */
  createNote(input: { title: string; body: string }): Promise<{ id: string }>;
  deleteNote(noteId: string): Promise<void>;
  createEvent(input: {
    title: string;
    description: string;
    startMs: number;
    endMs: number;
    /** The email's people as guests (Mail v4's ⇧C, AC48); absent: no guests. */
    attendees?: { email: string; name?: string }[];
  }): Promise<{ id: string }>;
  deleteEvent(eventId: string): Promise<void>;
  /** True when the two entities are already linked, either direction. */
  isLinked(a: SpineEntity, b: SpineEntity): Promise<boolean>;
  createLink(input: SpineLinkInput): Promise<{ id: string } | null>;
  deleteLink(linkId: string): Promise<void>;
  /** The sender's contact, when one matches any of its addresses (never creates). */
  resolveContactId(address: string | null): string | null;
  /** "Also mark done": a Done op; returns its undo. */
  markDone?(threadId: string): Promise<(() => Promise<void>) | null>;
  /** One batched read per visible window: which kinds each thread links to. Threads
   *  with no links are absent from the answer. */
  linkedKindsFor?(threadIds: string[]): Promise<Record<string, MailLinkedKind[]>>;
  /** The open thread's links (the reader's chip row, MV-8): every live link where one
   *  side is this thread's `email_ref`. Empty when the thread has no ref yet. */
  linksFor?(threadId: string): Promise<MailThreadLink[]>;
  /** Mail v4's Assign (@, AC49): gives the task made to a teammate (Tasks' assign op). */
  assignTask?(taskId: string, assigneeId: string): Promise<void>;
  /** Your own addresses (accounts and aliases), so the email's person is never you. */
  selfAddresses?(): readonly string[];
};

/** The email's other person: the newest sender who isn't you, else the newest sender. */
export function otherSender(
  thread: Pick<MailThreadRow, "senders">,
  self: readonly string[] = [],
): MailThreadRow["senders"][number] | null {
  const mine = new Set(self.map((a) => a.trim().toLowerCase()));
  const senders = thread.senders ?? [];
  return (
    [...senders].reverse().find((s) => !mine.has(s.email.trim().toLowerCase())) ??
    senders[senders.length - 1] ??
    null
  );
}

/** One link of a thread, as the reader's chip row shows it (specs/mail-v3.md §8). */
export type MailThreadLink = {
  linkId: string;
  /** The other end (the task, note, event, contact or project). */
  entity: SpineEntity;
  /** The link as stored, so an unlink's Undo recreates it exactly. */
  source: SpineEntity;
  target: SpineEntity;
  relationKind: SpineLinkInput["relationKind"];
};

/** What a gesture made, so Undo removes exactly that. */
export type SpinePlan = {
  refId: string | null;
  refCreated: boolean;
  taskId: string | null;
  noteId: string | null;
  eventId: string | null;
  linkIds: string[];
  undoDone: (() => Promise<void>) | null;
};

export type SpineResult = { plan: SpinePlan; undo: () => Promise<void> };

export type MailDropTarget =
  { kind: "task"; taskId: string; label?: string } | { kind: "day"; date: string };

function emptyPlan(): SpinePlan {
  return {
    refId: null,
    refCreated: false,
    taskId: null,
    noteId: null,
    eventId: null,
    linkIds: [],
    undoDone: null,
  };
}

const subjectOf = (t: MailThreadRow) => t.subject || "(no subject)";

/** Fired on `window` after a gesture links or unlinks a thread, so the row flags
 *  re-read (`shell/use-linked-kinds.ts`). */
export const MAIL_LINKS_CHANGED_EVENT = "moduo:mail:links-changed";

function announceLinksChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(MAIL_LINKS_CHANGED_EVENT));
}

/** Assign's Undo can fail (see `strictUndo`). */
const ASSIGN_UNDO = { strict: true };

export function createMailSpineCommands(port: MailSpinePort) {
  /** The email's person: the newest sender who isn't you (you replied last, it's them). */
  const lastSender = (t: MailThreadRow) => otherSender(t, port.selfAddresses?.() ?? []);
  async function teardown(plan: SpinePlan) {
    // Reverse order, each step best-effort so one failure never strands the rest.
    const safe = (p: Promise<unknown> | undefined) => p?.catch(() => {});
    if (plan.undoDone) await safe(plan.undoDone());
    for (const id of [...plan.linkIds].reverse()) await safe(port.deleteLink(id));
    if (plan.eventId) await safe(port.deleteEvent(plan.eventId));
    if (plan.noteId) await safe(port.deleteNote(plan.noteId));
    if (plan.taskId) await safe(port.deleteTask(plan.taskId));
    if (plan.refId && plan.refCreated) await safe(port.removeRef(plan.refId));
  }

  /** Assign's Undo deletes the task first and fails when it can't (the task is the
   *  teammate's by then), leaving everything as it was so it can be tried again. */
  async function strictUndo(plan: SpinePlan) {
    if (plan.taskId) {
      await port.deleteTask(plan.taskId);
      plan.taskId = null;
    }
  }

  async function run(
    build: (plan: SpinePlan) => Promise<void>,
    opts: { strict?: boolean } = {},
  ): Promise<SpineResult> {
    const plan = emptyPlan();
    try {
      await build(plan);
    } catch (err) {
      await teardown(plan);
      throw err;
    }
    announceLinksChanged();
    let undone = false;
    return {
      plan,
      undo: async () => {
        if (undone) return;
        if (opts.strict) await strictUndo(plan);
        undone = true;
        await teardown(plan);
        announceLinksChanged();
      },
    };
  }

  async function ref(plan: SpinePlan, thread: MailThreadRow): Promise<SpineEntity> {
    const r = await port.upsertRef(thread);
    plan.refId = r.id;
    plan.refCreated = r.created;
    return { type: "email_thread", id: r.id, label: subjectOf(thread) };
  }

  /** Mail v4's gestures that reach teammates (Assign, Discuss in chat, a drop, Quick
   *  capture's offer) send no snippet with the ref: subject and sender only. Refs are the
   *  owner's alone (PERM-0); this keeps the email's text out of new ones as well. */
  async function bareRef(plan: SpinePlan, thread: MailThreadRow): Promise<SpineEntity> {
    return ref(plan, { ...thread, snippet: "" });
  }

  /** Link unless already linked; only a link this call made goes on the plan. */
  async function linkOnce(plan: SpinePlan, input: SpineLinkInput) {
    if (await port.isLinked(input.source, input.target)) return;
    const link = await port.createLink(input);
    if (link) plan.linkIds.push(link.id);
  }

  async function linkContact(plan: SpinePlan, threadRef: SpineEntity, thread: MailThreadRow) {
    const contactId = port.resolveContactId(lastSender(thread)?.email ?? null);
    if (!contactId) return;
    await linkOnce(plan, {
      source: threadRef,
      target: { type: "contact", id: contactId, label: lastSender(thread)?.name ?? null },
      relationKind: "references",
    });
  }

  async function convertInto(
    plan: SpinePlan,
    thread: MailThreadRow,
    opts: { dueDate?: string | null; alsoDone?: boolean },
  ) {
    const threadRef = await ref(plan, thread);
    const title = cleanTaskTitle(thread.subject);
    const task = await port.createTask({
      title,
      description: buildConvertDescription({
        snippet: thread.snippet,
        subject: thread.subject,
        refId: threadRef.id,
      }),
      dueDate: opts.dueDate ?? null,
    });
    plan.taskId = task.id;
    await linkOnce(plan, {
      source: { type: "task", id: task.id, label: title },
      target: threadRef,
      relationKind: "spawned-from",
    });
    await linkContact(plan, threadRef, thread);
    if (opts.alsoDone && port.markDone) plan.undoDone = await port.markDone(thread.threadId);
  }

  return {
    /** The row flags' one batched read per window (decision 7); absent when the
     *  port can't read links. */
    linkedKindsFor: port.linkedKindsFor?.bind(port),
    /** The thread's links for the reader's chips; empty when the port can't read them. */
    linksFor(threadId: string): Promise<MailThreadLink[]> {
      return port.linksFor ? port.linksFor(threadId) : Promise.resolve([]);
    },
    /** A chip's ✕: removes the link; Undo recreates it as it was. */
    async unlink(link: MailThreadLink): Promise<{ undo: () => Promise<void> }> {
      await port.deleteLink(link.linkId);
      let undone = false;
      return {
        undo: async () => {
          if (undone) return;
          undone = true;
          await port.createLink({
            source: link.source,
            target: link.target,
            relationKind: link.relationKind,
          });
        },
      };
    },
    /** `t`: a task spawned from the thread; the thread references the contact. */
    convert(thread: MailThreadRow, opts: { alsoDone?: boolean } = {}) {
      return run((plan) => convertInto(plan, thread, opts));
    },
    /**
     * "Also mark done" from the convert toast: Done on the thread, chained onto
     * the convert's plan so its one Undo reverts the Done and the task together.
     * False when Done isn't wired or already ran for this convert.
     */
    async alsoDone(result: SpineResult, thread: MailThreadRow): Promise<boolean> {
      if (!port.markDone || result.plan.undoDone) return false;
      result.plan.undoDone = await port.markDone(thread.threadId);
      return true;
    },
    /** `l`: link the thread to a task, contact, note or project. Mail v4's drop passes
     *  `bare`: the ref carries the subject and sender, never the email's text. */
    link(thread: MailThreadRow, target: SpineEntity, opts: { bare?: boolean } = {}) {
      return run(async (plan) => {
        const threadRef = await (opts.bare ? bareRef : ref)(plan, thread);
        await linkOnce(plan, { source: threadRef, target, relationKind: "references" });
      });
    },
    /** Mail v4's Assign (@, AC49): a teammate's task with your note, the excerpt you
     *  picked and the due date, spawned from the email. The email's own text stays out
     *  (the ref is bare, the description is the note and excerpt only). */
    assign(thread: MailThreadRow, input: AssignInput) {
      return run(async (plan) => {
        const assignTask = port.assignTask?.bind(port);
        if (!assignTask) throw new Error("Tasks can't assign from here yet.");
        const threadRef = await bareRef(plan, thread);
        const title = cleanTaskTitle(thread.subject);
        const task = await port.createTask({
          title,
          description: buildConvertDescription({
            snippet: assignText(input.note, descriptionWords(input.excerpt)),
            subject: descriptionWords(thread.subject),
            refId: threadRef.id,
          }),
          dueDate: input.dueDate,
        });
        plan.taskId = task.id;
        // Linked while the task is still yours, then handed over (Tasks lands an edit
        // before an assignment for the same reason).
        await linkOnce(plan, {
          source: { type: "task", id: task.id, label: title },
          target: threadRef,
          relationKind: "spawned-from",
        });
        await assignTask(task.id, input.assigneeId);
      }, ASSIGN_UNDO);
    },
    /** The email as a registry item (Discuss in chat's card, Quick capture's offer), with
     *  its subject and sender only. */
    async refFor(thread: MailThreadRow): Promise<SpineEntity> {
      return bareRef(emptyPlan(), thread);
    },
    /** `n`: a private note linked to the thread. Mail v4 passes its body (the quote of
     *  the text you had selected); today's Mail names the sender. */
    note(thread: MailThreadRow, opts: { body?: string } = {}) {
      return run(async (plan) => {
        const threadRef = await ref(plan, thread);
        const from = lastSender(thread);
        const note = await port.createNote({
          title: cleanTaskTitle(thread.subject),
          body: opts.body ?? (from ? `From ${from.name || from.email}` : ""),
        });
        plan.noteId = note.id;
        await linkOnce(plan, {
          source: { type: "note", id: note.id },
          target: threadRef,
          relationKind: "references",
        });
      });
    },
    /** Drag a thread onto a task (link) or a calendar day (a task due that day). */
    drop(thread: MailThreadRow, target: MailDropTarget) {
      if (target.kind === "day")
        return run((plan) => convertInto(plan, thread, { dueDate: target.date }));
      return run(async (plan) => {
        const threadRef = await ref(plan, thread);
        await linkOnce(plan, {
          source: { type: "task", id: target.taskId, label: target.label ?? null },
          target: threadRef,
          relationKind: "references",
        });
      });
    },
    /** "Create event from this email": the event references the thread. */
    /** A linked event; an invite passes its own title and location (AC18). */
    createEvent(
      thread: MailThreadRow,
      at: { startMs: number; endMs: number },
      from?: { title: string; location: string | null },
      /** Mail v4's ⇧C: the guests you checked (AC48). */
      attendees?: { email: string; name?: string }[],
      /** Leave the email's text out of the description (a guest outside your domains). */
      opts: { withText?: boolean } = {},
    ) {
      return run(async (plan) => {
        const threadRef = await ref(plan, thread);
        const title = from?.title.trim() || cleanTaskTitle(thread.subject);
        // The email's words reach the guests' calendars as words: escaped as Assign's are.
        const where = from?.location ? `Location: ${descriptionWords(from.location)}\n\n` : "";
        const event = await port.createEvent({
          title,
          description:
            where +
            buildConvertDescription({
              snippet: opts.withText === false ? "" : descriptionWords(thread.snippet),
              subject: descriptionWords(thread.subject),
              refId: threadRef.id,
            }),
          startMs: at.startMs,
          endMs: Math.max(at.endMs, at.startMs),
          ...(attendees?.length ? { attendees } : {}),
        });
        plan.eventId = event.id;
        await linkOnce(plan, {
          source: { type: "calendar_event", id: event.id, label: title },
          target: threadRef,
          relationKind: "references",
        });
        await linkContact(plan, threadRef, thread);
      });
    },
  };
}

/** What Assign sends: the teammate, your note, the excerpt you picked, the due day. */
export type AssignInput = {
  assigneeId: string;
  note: string;
  excerpt: string;
  dueDate: string | null;
};

/**
 * A stranger's words (an email's subject or excerpt) as the task description's Markdown
 * reads them back: as words. Formatting marks are escaped, every `](` is spelled
 * `]&#40;` so nothing reads as a web link or a `moduo://` reference, and `<` is escaped
 * so `<https://…>` isn't a link either. Your own note keeps its markup.
 */
export function descriptionWords(text: string): string {
  return defuseReferences(
    escapeMarkdownText(text.replace(/\s+/g, " ").trim())
      .replace(/\]\(/g, "]&#40;")
      .replace(/</g, "\\<"),
  );
}

/** The task's text from Assign: your note, then the excerpt quoted. */
export function assignText(note: string, excerpt: string): string {
  const q = excerpt.trim();
  return [note.trim(), q ? `> ${q}` : ""].filter(Boolean).join("\n\n");
}

export type MailSpineCommands = ReturnType<typeof createMailSpineCommands>;
