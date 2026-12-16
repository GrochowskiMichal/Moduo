/**
 * HW-53 — Notes' own read and checklist write for Home's Pinned note, through
 * the runtime (`notesV2`). Loaded on demand by the Pinned note source, its
 * tick and its expanded view, so Lexical and Yjs never reach Home's first load.
 *
 * Read: each pinned note's row (title, page, archived, trashed), its page's
 * title, and its document from the server (snapshot and log), walked into
 * blocks. A note with a body but no document yet (made by an import or an
 * agent, never opened) is read from its stored markdown. One note that can't
 * be read is an error of its own; the others still show.
 *
 * Tick: one checklist item, found again in the freshly pulled document, set,
 * and pushed as the edit's own update with fresh bodies, under a client id of
 * its own (seq 1 can't collide with an earlier write). When another write
 * landed between the pull and the push, the bodies are derived again from the
 * whole log and saved on their own, as the connector does. A body-only note is
 * seeded first, through Notes' once-only seed (`repairNote`), never inside the
 * tick, and so is a note before its editor opens (NOTE-FIX-1: an editor on an
 * empty document would write an empty body over the stored one). Ticks on one
 * note run one after another.
 */

import type { ModuoRuntime } from "@/lib/runtime.types";

import { deriveNoteBody } from "./editor/doc-markdown";
import {
  type CheckTick,
  docFromPull,
  docHasContent,
  pinnedBlocksFromMarkdown,
  readPinnedBlocks,
  tickInDoc,
} from "./editor/pinned-doc";
import {
  type PinnedBlock,
  type PinnedNoteRead,
  type PinnedNotesRead,
  shapePinnedNote,
} from "./pinned";
import { repairNote } from "./repair";
import { encodeUint8ToBase64 } from "./utils/base64";

type NoteRow = Awaited<ReturnType<ModuoRuntime["notesV2"]["byIds"]>>[number];

async function pull(rt: ModuoRuntime, workspaceId: string, noteId: string) {
  const pulled = await rt.notesV2.pullDoc({ workspaceId, noteId });
  const doc = docFromPull(
    pulled.snapshotB64,
    pulled.updates.map((u) => u.updateB64),
  );
  const upto = pulled.updates.reduce((max, u) => Math.max(max, u.id), 0);
  return { doc, upto };
}

async function storedMarkdown(rt: ModuoRuntime, workspaceId: string, noteId: string) {
  const [row] = await rt.notesV2.fetchExportDocs({ workspaceId, ids: [noteId] });
  return row?.bodyMd ?? "";
}

async function noteBlocks(
  rt: ModuoRuntime,
  workspaceId: string,
  noteId: string,
): Promise<PinnedBlock[]> {
  const { doc } = await pull(rt, workspaceId, noteId);
  try {
    if (docHasContent(doc)) return readPinnedBlocks(doc);
  } finally {
    doc.destroy();
  }
  return pinnedBlocksFromMarkdown(await storedMarkdown(rt, workspaceId, noteId));
}

async function readOne(
  rt: ModuoRuntime,
  workspaceId: string,
  row: NoteRow | undefined,
  folder: (row: NoteRow) => string | null,
): Promise<PinnedNoteRead> {
  if (!row) return { state: "gone" };
  try {
    const blocks = await noteBlocks(rt, workspaceId, row.id);
    const note = shapePinnedNote({
      id: row.id,
      title: row.title,
      folder: folder(row),
      archived: row.isArchived,
      blocks,
    });
    return { state: "ok", note };
  } catch {
    return { state: "error" };
  }
}

/** The placed notes, each with its blocks, gone, or an error of its own. */
export async function readPinnedNotes(
  rt: ModuoRuntime,
  workspaceId: string,
  ids: readonly string[],
): Promise<PinnedNotesRead> {
  if (ids.length === 0) return { notes: {}, covered: [] };
  const rows = await rt.notesV2.byIds({ workspaceId, ids: [...ids] });
  const byId = new Map(rows.filter((r) => !r.deletedAt).map((r) => [r.id, r]));

  // The pages they sit in, for the title row (a failed read leaves them out).
  const parentIds = [
    ...new Set([...byId.values()].map((r) => r.parentId).filter((p): p is string => !!p)),
  ];
  const parents = parentIds.length
    ? await rt.notesV2.byIds({ workspaceId, ids: parentIds }).catch(() => [])
    : [];
  const parentTitle = new Map(parents.filter((p) => !p.deletedAt).map((p) => [p.id, p.title]));
  const folder = (row: NoteRow) => (row.parentId ? (parentTitle.get(row.parentId) ?? null) : null);

  const read = await Promise.all(
    ids.map(async (id) => [id, await readOne(rt, workspaceId, byId.get(id), folder)] as const),
  );
  return { notes: Object.fromEntries(read), covered: [...ids] };
}

/**
 * Make sure the note has a document before anything edits it: a body-only
 * note is seeded once from its stored markdown. "ready" when it has one (or
 * has nothing to seed), "failed" when the seed couldn't be written.
 */
export async function ensurePinnedDoc(
  rt: ModuoRuntime,
  workspaceId: string,
  noteId: string,
): Promise<"ready" | "failed"> {
  const { doc } = await pull(rt, workspaceId, noteId);
  const has = docHasContent(doc);
  doc.destroy();
  if (has) return "ready";
  const markdown = await storedMarkdown(rt, workspaceId, noteId);
  if (!markdown.trim()) return "ready";
  const seeded = await repairNote(rt, workspaceId, noteId, markdown);
  return seeded === "failed" ? "failed" : "ready";
}

/** "done", or "changed" when the item isn't in the note any more as read. */
export type TickOutcome = "done" | "changed";

const queues = new Map<string, Promise<unknown>>();

/** Run ticks on one note one after another. */
function queued<T>(noteId: string, run: () => Promise<T>): Promise<T> {
  const before = queues.get(noteId) ?? Promise.resolve();
  const next = before.catch(() => undefined).then(run);
  queues.set(noteId, next);
  void next
    .catch(() => undefined)
    .finally(() => {
      if (queues.get(noteId) === next) queues.delete(noteId);
    });
  return next;
}

/**
 * Another write landed between this tick's pull and its push: its bodies were
 * derived without that write, so derive them again from the whole log and
 * save them on their own (no update).
 */
async function resaveBodies(
  rt: ModuoRuntime,
  workspaceId: string,
  noteId: string,
  clientId: string,
  readUpto: number,
) {
  const since = await rt.notesV2.pullDoc({ workspaceId, noteId, sinceUpdateId: readUpto });
  if (!since.updates.some((u) => u.clientId !== clientId)) return;
  const { doc } = await pull(rt, workspaceId, noteId);
  try {
    const body = deriveNoteBody(doc);
    await rt.notesV2.pushUpdates({
      workspaceId,
      noteId,
      clientId,
      updates: [],
      bodyMd: body.md,
      bodyText: body.text,
    });
  } finally {
    doc.destroy();
  }
}

async function tickOnce(
  rt: ModuoRuntime,
  workspaceId: string,
  noteId: string,
  tick: CheckTick,
): Promise<TickOutcome> {
  let { doc, upto } = await pull(rt, workspaceId, noteId);
  if (!docHasContent(doc)) {
    // A body-only note: seed its document once, then tick on top.
    doc.destroy();
    if ((await ensurePinnedDoc(rt, workspaceId, noteId)) === "failed") {
      throw new Error("The note's document couldn't be made");
    }
    ({ doc, upto } = await pull(rt, workspaceId, noteId));
  }
  // A fresh client id per tick, as agent writes use: seq 1 never collides.
  const clientId = `home:${crypto.randomUUID()}`;
  try {
    const result = tickInDoc(doc, tick);
    if (!result.found) return "changed";
    if (!result.update) return "done";
    const pushed = await rt.notesV2.pushUpdates({
      workspaceId,
      noteId,
      clientId,
      updates: [{ clientSeq: 1, updateB64: encodeUint8ToBase64(result.update) }],
      bodyMd: result.bodyMd,
      bodyText: result.bodyText,
    });
    if (pushed.inserted < 1) throw new Error("The tick wasn't saved");
  } finally {
    doc.destroy();
  }
  // The tick is saved; fresher bodies are a nicety, never a failed tick.
  await resaveBodies(rt, workspaceId, noteId, clientId, upto).catch(() => undefined);
  return "done";
}

/** Tick or untick one checklist item of a pinned note. */
export function tickPinnedCheck(
  rt: ModuoRuntime,
  workspaceId: string,
  noteId: string,
  tick: CheckTick,
): Promise<TickOutcome> {
  return queued(noteId, () => tickOnce(rt, workspaceId, noteId, tick));
}
