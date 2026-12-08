// What a message's files look like before they load (chat fixes D, U3): each
// file's shape and stored size, by message id, so a message with files keeps
// its height while they load and a sent picture never flickers. Two sources:
// the composer at send (your own message keeps the id its files went up under,
// with a local picture of each image until the stored one is signed), and the
// files batch (anyone's message, once read). The stream's estimate reads it too.

import { sessionResources } from "@/lib/resource-cache";

import type { ChatFile } from "../model";
import { FEED_MEDIA, type FileShape, fileShape, fitMedia } from "./model";

/**
 * The session's generation in `sessionResources`: cleared with it when the
 * signed-in person changes, which forgets every hint (names and local
 * pictures are that person's), and a batch read before then doesn't land.
 */
const GENERATION = "chat:file-hints:generation";
let watching = false;

export function fileHintsGeneration(): object {
  const held = sessionResources.peek<object>(GENERATION).data;
  if (held) return held;
  const fresh = {};
  sessionResources.set(GENERATION, fresh);
  if (!watching) {
    watching = true;
    let mine = fresh;
    sessionResources.subscribe(GENERATION, () => {
      const now = sessionResources.peek<object>(GENERATION).data;
      if (now === mine) return;
      if (now) {
        mine = now;
        return;
      }
      // Cleared: the person changed.
      forgetFileHints();
      mine = fileHintsGeneration();
    });
  }
  return fresh;
}

export type FileHint = {
  fileName: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  /** A local picture of it (an object URL, yours only), until the stored one shows. */
  local: string | null;
};

/** Messages remembered; the oldest go first (their local pictures let go). */
const KEEP = 400;
const hints = new Map<string, FileHint[]>();
const listeners = new Set<() => void>();
let version = 0;

function revoke(list: readonly FileHint[] | undefined) {
  if (!list || typeof URL === "undefined" || !URL.revokeObjectURL) return;
  for (const h of list) if (h.local) URL.revokeObjectURL(h.local);
}

function emit() {
  version += 1;
  for (const fn of listeners) fn();
}

/** A local picture's size, read once it decodes (a send faster than the queue's prepare). */
function readLocalSize(messageId: string, hint: FileHint) {
  if (!hint.local || hint.width || typeof Image === "undefined") return;
  const img = new Image();
  img.onload = () => {
    const list = hints.get(messageId);
    const h = list?.find((x) => x.local === hint.local);
    if (!list || !h || h.width || !img.naturalWidth) return;
    // A new list, so whoever reads it as a snapshot sees the change.
    const sized = { ...h, width: img.naturalWidth, height: img.naturalHeight };
    hints.set(
      messageId,
      list.map((x) => (x === h ? sized : x)),
    );
    emit();
  };
  img.src = hint.local;
}

/**
 * Remember a message's files. A later call (the batch, after your send) keeps
 * the local pictures it already holds, matched by name and type.
 */
export function rememberFileHints(messageId: string, next: readonly FileHint[]): void {
  fileHintsGeneration();
  const prev = hints.get(messageId);
  // Matched by name, type and which one of that name it is: two pasted
  // "image.png" are two pictures.
  const merged = next.map((h, i) => {
    if (h.local) return { ...h };
    const same = prev ? nthNamed(prev, h, occurrence(next, i)) : undefined;
    return { ...h, local: same?.local ?? null };
  });
  // Local pictures the new list no longer holds are let go.
  revoke(prev?.filter((p) => p.local && !merged.some((m) => m.local === p.local)));
  hints.delete(messageId);
  hints.set(messageId, merged);
  while (hints.size > KEEP) {
    const oldest = hints.keys().next().value;
    if (oldest === undefined) break;
    revoke(hints.get(oldest));
    hints.delete(oldest);
  }
  for (const h of merged) if (fileShape(h) === "image") readLocalSize(messageId, h);
  emit();
}

/**
 * The files batch's answer, remembered for each message it read; dropped when
 * the person changed since it was asked (`asked`: the generation then).
 */
export function rememberBatch(
  byMessage: ReadonlyMap<string, readonly ChatFile[]>,
  asked: object,
): void {
  if (asked !== fileHintsGeneration()) return;
  for (const [id, files] of byMessage) {
    rememberFileHints(
      id,
      files.map((f) => ({
        fileName: f.fileName,
        mime: f.mime,
        sizeBytes: f.sizeBytes,
        width: f.width,
        height: f.height,
        local: null,
      })),
    );
  }
}

export function fileHintsOf(messageId: string): readonly FileHint[] | undefined {
  return hints.get(messageId);
}

/** A local picture for this stored file, while its signed one is on the way. */
export function localPictureOf(
  messageId: string,
  file: Pick<ChatFile, "fileName" | "mime">,
  /** Which file of that name and type it is in its message (0: the first). */
  nth = 0,
): string | null {
  const list = hints.get(messageId);
  return (list ? nthNamed(list, file, nth)?.local : null) ?? null;
}

type Named = Pick<FileHint, "fileName" | "mime">;
const sameFile = (a: Named, b: Named) => a.fileName === b.fileName && a.mime === b.mime;

/** How many files before `list[i]` share its name and type. */
export function occurrence(list: readonly Named[], i: number): number {
  const f = list[i];
  return f ? list.slice(0, i).filter((x) => sameFile(x, f)).length : 0;
}

function nthNamed(list: readonly FileHint[], file: Named, nth: number): FileHint | undefined {
  return list.filter((h) => sameFile(h, file))[nth];
}

/**
 * The stored picture has loaded: its local copy is let go (memory), and the
 * row draws the stored one from now on, already decoded, so nothing flickers.
 */
export function releaseLocalPicture(messageId: string, local: string): void {
  const list = hints.get(messageId);
  if (!list?.some((h) => h.local === local)) return;
  revoke([{ ...(list.find((h) => h.local === local) as FileHint) }]);
  hints.set(
    messageId,
    list.map((h) => (h.local === local ? { ...h, local: null } : h)),
  );
  emit();
}

export function subscribeFileHints(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function fileHintsVersion(): number {
  return version;
}

/** Tests only. */
export function forgetFileHints(): void {
  for (const list of hints.values()) revoke(list);
  hints.clear();
  emit();
}

/** The box each shape takes in a message (the stream's media box, a chip's 48 px). */
export function hintBox(h: FileHint): { shape: FileShape; width: number; height: number } {
  const shape = fileShape(h);
  if (shape === "image") return { shape, ...fitMedia(h.width, h.height) };
  if (shape === "pdf") return { shape, width: FEED_MEDIA.w, height: FEED_MEDIA.h };
  return { shape, width: FEED_MEDIA.w, height: 48 };
}

/**
 * The height a message's files take, with their space (`my-2`, `gap-2`):
 * media stacked, then the chips (one per line in the stream's column).
 * Unknown (nothing read yet): one media box, as before.
 */
export function filesHeight(list: readonly FileHint[] | undefined): number {
  if (!list || list.length === 0) return FEED_MEDIA.h + 16;
  const boxes = list.map(hintBox);
  const media = boxes.filter((b) => b.shape !== "chip").map((b) => b.height);
  const chips = boxes.filter((b) => b.shape === "chip").length;
  const parts = [...media, ...(chips > 0 ? [chips * 48 + (chips - 1) * 8] : [])];
  return 16 + parts.reduce((a, b) => a + b, 0) + Math.max(0, parts.length - 1) * 8;
}
