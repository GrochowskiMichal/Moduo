// Reading a message's files (CV-9): one request per burst of rows, cached by
// message, plus the stream window's prefetch (chat fixes D, U3). Light on
// purpose (no viewer, no drawing), so the stream can import it without
// pulling the file viewer into every screen that draws rows; the drawing is
// `./message-files.tsx`.

import { useEffect, useSyncExternalStore } from "react";

import { getRuntime } from "@/lib/runtime";

import type { ChatFile, ChatMessage, ChatRuntime } from "../model";
import { fileHintsGeneration, rememberBatch } from "./shape-hints";

const RETRY_MS = 5_000;

type Cache = {
  files: Map<string, ChatFile[]>;
  wanted: Set<string>;
  timer: ReturnType<typeof setTimeout> | null;
  listeners: Set<() => void>;
  version: number;
  /** The session's generation it was filled in (`fileHintsGeneration`): a new person empties it. */
  generation: object;
  /** One per cache: a stable function keeps useSyncExternalStore from resubscribing each render. */
  subscribe: (fn: () => void) => () => void;
};

const noSubscribe = () => () => {};

const caches = new WeakMap<ChatRuntime, Cache>();

function cacheFor(chat: ChatRuntime): Cache {
  let c = caches.get(chat);
  const generation = fileHintsGeneration();
  if (c && c.generation !== generation) {
    // Signed out, or someone else signed in: the last person's files go (as the hints do).
    c.files.clear();
    c.wanted.clear();
    c.generation = generation;
    c.version += 1;
  }
  if (!c) {
    const listeners = new Set<() => void>();
    c = {
      files: new Map(),
      wanted: new Set(),
      timer: null,
      listeners,
      version: 0,
      generation,
      subscribe: (fn) => {
        listeners.add(fn);
        return () => {
          listeners.delete(fn);
        };
      },
    };
    caches.set(chat, c);
  }
  return c;
}

function request(chat: ChatRuntime, messageId: string) {
  const c = cacheFor(chat);
  if (c.files.has(messageId) || c.wanted.has(messageId)) return;
  c.wanted.add(messageId);
  c.timer ??= setTimeout(() => {
    c.timer = null;
    const ids = [...c.wanted];
    c.wanted.clear();
    const asked = fileHintsGeneration();
    void chat.messageFiles?.(ids).then((res) => {
      if (res.error) {
        // Ask again in a moment while a row still shows them.
        setTimeout(() => {
          if (c.listeners.size === 0) return;
          for (const id of ids) request(chat, id);
        }, RETRY_MS);
        return;
      }
      // Asked for by the person before (signed out meanwhile): it doesn't land.
      if (asked !== fileHintsGeneration() || c.generation !== asked) return;
      const byMessage = new Map<string, ChatFile[]>(ids.map((id) => [id, []]));
      for (const f of res.data) byMessage.get(f.messageId)?.push(f);
      for (const [id, files] of byMessage) c.files.set(id, files);
      // Their shapes and sizes, for the stream's estimate and a remount (U3).
      rememberBatch(byMessage, asked);
      c.version += 1;
      for (const fn of c.listeners) fn();
    });
  }, 16);
}

/**
 * Ask for these sent messages' files in one batch ahead of drawing them (the
 * stream's window, U3): a row scrolled into view later already has its files
 * and its shape, so it draws at its height.
 */
export function prefetchMessageFiles(chat: ChatRuntime, messageIds: readonly string[]): void {
  for (const id of messageIds) request(chat, id);
}

/** The stream's window: its sent messages with files, asked for in one batch (U3). */
export function usePrefetchFiles(rows: readonly ChatMessage[]): void {
  const ids = rows
    .filter((r) => (r.fileCount ?? 0) > 0 && !r.sendState && !r.deletedAt)
    .map((r) => r.id)
    .join(",");
  useEffect(() => {
    const chat = getRuntime()?.chat;
    if (chat && ids) prefetchMessageFiles(chat, ids.split(","));
  }, [ids]);
}

/** A sent message's files (null while they load). */
export function useMessageFiles(chat: ChatRuntime | null, messageId: string): ChatFile[] | null {
  const c = chat ? cacheFor(chat) : null;
  // The snapshot is the message's files themselves: with the React Compiler on,
  // a read beside `useSyncExternalStore` is memoised away (gotchas/ui.md, RF-1).
  const files = useSyncExternalStore(
    c?.subscribe ?? noSubscribe,
    () => c?.files.get(messageId) ?? null,
    () => c?.files.get(messageId) ?? null,
  );
  useEffect(() => {
    if (chat) request(chat, messageId);
  }, [chat, messageId]);
  return files;
}

/** Tests only. */
export function clearMessageFilesCache(chat: ChatRuntime): void {
  caches.delete(chat);
}
