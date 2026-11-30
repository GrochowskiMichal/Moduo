/**
 * Reads that answer the same for the whole of one tool call (the workspace's
 * members, its task key, the tasks its person can see), read once per call.
 * server.ts builds a fresh ToolContext for every call, so keying on it scopes
 * a value to that call: the next call reads again.
 *
 * The value is the read's promise, so callers that ask at the same time share
 * one request. A failed read is forgotten, so a later ask tries again.
 */

import type { ToolContext } from "./registry.ts";

const perCall = new WeakMap<ToolContext, Map<string, Promise<unknown>>>();

function slots(ctx: ToolContext): Map<string, Promise<unknown>> {
  let found = perCall.get(ctx);
  if (!found) {
    found = new Map();
    perCall.set(ctx, found);
  }
  return found;
}

/** `load()`'s answer, read once for this call under `key`. */
export function once<T>(ctx: ToolContext, key: string, load: () => Promise<T>): Promise<T> {
  const memo = slots(ctx);
  const held = memo.get(key) as Promise<T> | undefined;
  if (held) return held;
  const loading = load();
  memo.set(key, loading);
  loading.catch(() => {
    if (memo.get(key) === loading) memo.delete(key);
  });
  return loading;
}

/** The value already read (or being read) under `key` in this call, if any. */
export function held<T>(ctx: ToolContext, key: string): Promise<T> | undefined {
  return perCall.get(ctx)?.get(key) as Promise<T> | undefined;
}

/** Forget `key` for this call: a write may have changed what it answers. */
export function forget(ctx: ToolContext, key: string): void {
  perCall.get(ctx)?.delete(key);
}
