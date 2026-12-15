// New → Note in the bar (specs/search-and-new.md AC26, SN-9): where a new note goes, the
// hand-off that opens it in Notes' editor, and the quick save ⌘↵ makes. Both ride the
// device-draft path (NR-2, docs/decisions/notes.md): the note is a draft on this device
// first, its doc is queued durably, and its create goes through the FIFO meta-outbox, so
// offline it waits on this device and goes out when the connection is back.

import * as Y from "yjs";

import type { ModuoRuntime } from "../../lib/runtime.types";
import { endPosition } from "../tasks/helpers";
import type { Draft } from "./draft-note";
import { buildDocStateFromMarkdown } from "./editor/materialize";
import { titleAsMarkdown } from "./editor/note-link";
import type { Note } from "./model";
import { NotesSyncEngineV2 } from "./sync/engine-v2";
import { decodeBase64ToUint8 } from "./utils/base64";

/** Where a new note lands: your Inbox, Pages, or under a page (a folder). */
export type NoteFolder = { parentId: string | null; toPages: boolean; label: string };

export const INBOX_FOLDER: NoteFolder = { parentId: null, toPages: false, label: "Inbox" };
export const PAGES_FOLDER: NoteFolder = { parentId: null, toPages: true, label: "Pages" };

/**
 * The folder you're in, from the note that's open (frame #new-note): a new note goes beside
 * it, so under its parent page; a root note's place is its section (Inbox or Pages).
 * Nothing open: your Inbox.
 */
export function folderBeside(open: Note | null, notes: readonly Note[]): NoteFolder {
  if (!open) return INBOX_FOLDER;
  if (open.parentId) {
    const parent = notes.find((n) => n.id === open.parentId);
    return { parentId: open.parentId, toPages: false, label: parent?.title.trim() || "Untitled" };
  }
  return open.inInbox ? INBOX_FOLDER : PAGES_FOLDER;
}

/** What a new note's doc says: its title line, then the body line under it (⇧↵). */
export function noteMarkdown(title: string, body: string): string {
  const head = titleAsMarkdown(title.trim());
  const rest = body
    .split("\n")
    .map((line) => titleAsMarkdown(line.trim()))
    .filter(Boolean)
    .join("\n\n");
  return [head, rest].filter(Boolean).join("\n\n");
}

/**
 * Open a draft on `engine` and write the title and body into it. Returns its id; the draft
 * stays a draft (nothing sent) until it is materialized.
 */
export function startNoteDraft(
  engine: Pick<NotesSyncEngineV2, "openDraft">,
  words: { title: string; body: string },
): string {
  const id = crypto.randomUUID();
  const session = engine.openDraft(id);
  const markdown = noteMarkdown(words.title, words.body);
  const built = markdown ? buildDocStateFromMarkdown(id, markdown) : null;
  if (built) Y.applyUpdate(session.doc, decodeBase64ToUint8(built.docStateB64), "notes:bar-new");
  return id;
}

// ── ↵: open it in Notes' editor ────────────────────────────────────────────────

export type PendingNewNote = { folder: NoteFolder; title: string; body: string };

/** A request older than this was never taken (Notes couldn't open it): it's dropped. */
const PENDING_FOR_MS = 60_000;

let pending: { note: PendingNewNote; at: number } | null = null;

/**
 * Ask Notes to open a new note (the bar's ↵). Notes takes it when it handles
 * `?action=new`; one request at a time, the newest wins.
 */
export function requestNewNote(next: PendingNewNote): void {
  pending = { note: next, at: Date.now() };
}

/** The request the bar left for Notes, once (null: a plain new note in the Inbox). */
export function takePendingNewNote(): PendingNewNote | null {
  const hit = pending;
  pending = null;
  return hit && Date.now() - hit.at < PENDING_FOR_MS ? hit.note : null;
}

/** Whether the bar left a request Notes hasn't taken yet. */
export function hasPendingNewNote(): boolean {
  return pending !== null && Date.now() - pending.at < PENDING_FOR_MS;
}

/** A save whose failure Notes has already told the person about (its own toast). */
export class NoteSaveRefused extends Error {}

// ── ⌘↵: save it and keep the bar ─────────────────────────────────────────────

/** How the Notes page saves a note when it's open: its own lists show it at once. */
export type NotesSaver = (n: PendingNewNote) => { id: string; created: Promise<boolean> } | null;

let saver: NotesSaver | null = null;

/** Notes, while it's open, saves the bar's notes itself; returns the clean-up. */
export function provideNotesSaver(next: NotesSaver): () => void {
  saver = next;
  return () => {
    if (saver === next) saver = null;
  };
}

export type QuickSaveOutcome = { id: string; saved: Promise<"applied" | "queued"> };

/**
 * Save a note without opening it. With Notes open, through its page (its lists update);
 * otherwise through this person's notes engine for the workspace (one already running, or
 * one made for it), straight into the Inbox. Null when there's nothing to save.
 */
export function quickSaveNote(input: {
  runtime: ModuoRuntime;
  workspaceId: string;
  userId: string;
  note: PendingNewNote;
}): QuickSaveOutcome | null {
  if (!input.note.title.trim()) return null;
  if (saver) {
    const made = saver(input.note);
    if (!made) return null;
    return {
      id: made.id,
      saved: made.created.then((ok) => {
        // Notes' `materializeDraft` has said so already.
        if (!ok) throw new NoteSaveRefused("Couldn't save this new note.");
        return navigator.onLine === false ? "queued" : "applied";
      }),
    };
  }
  // An engine of its own (another page's engine, such as Mail's side-panel editor, can be
  // torn down mid-save). It stays up until its sync dot clears: offline, its own reconnect
  // pass sends the queued create and then the open doc, which carries the body (a headless
  // replay would send the doc without one).
  const engine = new NotesSyncEngineV2(input.runtime, input.workspaceId, undefined, input.userId);
  const id = startNoteDraft(engine, input.note);
  const saved = materializeAlone(engine, input.workspaceId, id, input.note.title.trim());
  void saved.then(
    () => stopWhenSynced(engine, id),
    () => engine.destroy(),
  );
  return { id, saved };
}

/** How long an engine stuck on "pending" (another note's update waiting on this device) waits. */
export const PENDING_STOP_MS = 60_000;

/**
 * Push the note now; once the engine's sync dot clears (at once, or after a reconnect), close
 * the note and stop. Offline it waits for the connection; stuck on "pending" (some other note's
 * queue) it gives up after `PENDING_STOP_MS`, leaving what waits on the device for the next
 * engine.
 */
export async function stopWhenSynced(
  engine: Pick<NotesSyncEngineV2, "flushNote" | "onStatus" | "closeNote" | "destroy">,
  id: string,
): Promise<void> {
  await engine.flushNote(id).catch(() => {});
  await new Promise<void>((resolve) => {
    let stop: (() => void) | null = null;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      stop?.();
      resolve();
    };
    stop = engine.onStatus((status) => {
      if (status === "synced") return finish();
      if (timer) clearTimeout(timer);
      timer = status === "pending" ? setTimeout(finish, PENDING_STOP_MS) : null;
    });
    if (done) stop();
  });
  await engine.closeNote(id);
  await engine.destroy();
}

/**
 * A draft's create without the Notes page (the page's `materializeDraft`, minus its lists):
 * queue the doc durably, send the create through the meta-outbox, then let the doc push.
 * A refused create makes it a draft again and throws.
 */
export async function materializeAlone(
  engine: Pick<NotesSyncEngineV2, "promoteDraft" | "runMetaOp" | "releasePush" | "revertToDraft">,
  workspaceId: string,
  id: string,
  title: string,
): Promise<"applied" | "queued"> {
  await engine.promoteDraft(id);
  let outcome: "applied" | "queued";
  try {
    // An Inbox note sorts by when it was made: its position is never read.
    outcome = await engine.runMetaOp("create", {
      workspaceId,
      id,
      parentId: null,
      title,
      position: endPosition([]),
    });
  } catch (e) {
    await engine.revertToDraft(id);
    throw e;
  }
  engine.releasePush(id);
  return outcome;
}

/** The draft the Notes page opens for a pending request. */
export function draftFor(id: string, n: PendingNewNote): Draft {
  return {
    id,
    parentId: n.folder.parentId,
    ...(n.folder.toPages ? { toPages: true } : {}),
    ...(n.title.trim() ? { title: n.title.trim() } : {}),
  };
}
