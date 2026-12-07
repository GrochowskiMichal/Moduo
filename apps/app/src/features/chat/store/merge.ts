// What the chat store merges from two sources (chat data fixes, 2026-12-08):
// a live update with fields left out over the held row, your local read mark
// over the server's echo, and this tab's draft changes over the device copy's.

import { micros } from "../../../lib/sync/kernel/stamps";
import type { ChatMember, ChatMessage } from "../model";
import { compareKeys, keyOf } from "./keys";

/**
 * A live update that left fields out (Realtime drops a long body it didn't
 * change): the held row fills them in. Only the body, and only when the held
 * row carries the same edit: an edit this copy missed would otherwise stick
 * under the newer stamp. Null: read the row again.
 */
export function fillMissing(
  row: ChatMessage,
  held: ChatMessage | undefined,
  missing: readonly (keyof ChatMessage)[],
): ChatMessage | null {
  // Realtime and PostgREST spell stamps differently: compared as times.
  if (!held || held.deletedAt || micros(held.editedAt, 0) !== micros(row.editedAt, 0)) return null;
  if (missing.some((field) => field !== "body")) return null;
  return { ...row, body: held.body };
}

/**
 * The server's copy of your membership while a mark of yours is still on its
 * way: the later of the two marks wins (an echo of an older mark would move
 * the badge back). Positions compare by key when both rows are held, else by time.
 */
export function laterMark(
  local: ChatMember,
  server: ChatMember,
  rowById: (id: string) => ChatMessage | undefined,
): ChatMember {
  const a = local.lastReadId ? rowById(local.lastReadId) : undefined;
  const b = server.lastReadId ? rowById(server.lastReadId) : undefined;
  const localLater =
    a && b
      ? compareKeys(keyOf(a), keyOf(b)) > 0
      : micros(local.lastReadAt, 0) > micros(server.lastReadAt, 0);
  return localLater
    ? { ...server, lastReadId: local.lastReadId, lastReadAt: local.lastReadAt }
    : server;
}

/**
 * The conversations to register: the copy's (another tab's stay, so the
 * access check sees every conversation the copy keeps rows for), less the
 * ones this tab dropped, with this tab's laid over them.
 */
export function keepHeld<T>(
  stored: Record<string, T>,
  dropped: ReadonlySet<string>,
  mine: Record<string, T>,
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, at] of Object.entries(stored)) if (!dropped.has(id)) out[id] = at;
  return Object.assign(out, mine);
}

/**
 * The drafts to write: the device copy's, with only the keys this tab changed
 * since its last write laid over them (set, or removed when cleared). Another
 * tab's newer draft is never overwritten by one this tab only read.
 */
export function mergeDrafts(
  stored: Record<string, string>,
  mine: Record<string, string>,
  changed: ReadonlySet<string>,
): Record<string, string> {
  const out = { ...stored };
  for (const key of changed) {
    if (mine[key]) out[key] = mine[key];
    else delete out[key];
  }
  return out;
}
