// Your scheduled messages (CF-8, call 14), per conversation. Not the chat
// store's rows: they live in their own table only you read
// (`chat_scheduled_messages`), so they never enter anyone's stream, a device
// copy or the sync; each conversation reads its own when it opens, again when
// the window comes back into focus, and just after the soonest one is due (it
// leaves the list once sent; the message itself arrives with the stream).
// One per chat store (a person and a workspace), so signing out takes the
// list with the store.

import { useEffect, useSyncExternalStore } from "react";

import { browserOffline } from "../../../lib/sync/network";
import type { ChatScheduledMessage } from "../model";
import { classifyChatError, newMessageId } from "../store/outbox";
import type { ChatStore, ChatWriteResult } from "../store/store";

export type ScheduleResult = ChatWriteResult;

const NONE: readonly ChatScheduledMessage[] = Object.freeze([]);

/** A read after the soonest is due: the job runs each minute. */
const AFTER_DUE_MS = 65_000;

function bySendAt(a: ChatScheduledMessage, b: ChatScheduledMessage): number {
  if (a.sendAt !== b.sendAt) return a.sendAt < b.sendAt ? -1 : 1;
  // Same time: the order they were scheduled in, as the job sends them.
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

export class ScheduledStore {
  private lists = new Map<string, readonly ChatScheduledMessage[]>();
  private listeners = new Set<() => void>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private stopLive: (() => void) | null = null;

  constructor(private readonly store: ChatStore) {
    // The message arrived: its scheduled row is done (the job sent it).
    this.stopLive = store.onLiveMessage((row) => {
      if (!row) return;
      const list = this.lists.get(row.channelId);
      if (list?.some((s) => s.id === row.id)) {
        this.set(
          row.channelId,
          list.filter((s) => s.id !== row.id),
        );
      }
    });
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  list(channelId: string): readonly ChatScheduledMessage[] {
    return this.lists.get(channelId) ?? NONE;
  }

  /** Each conversation's list changes count up: a read answered after a newer change is stale. */
  private versions = new Map<string, number>();

  private set(channelId: string, rows: readonly ChatScheduledMessage[]): void {
    this.versions.set(channelId, (this.versions.get(channelId) ?? 0) + 1);
    const sorted = [...rows].sort(bySendAt);
    this.lists.set(channelId, sorted.length ? sorted : NONE);
    this.armTimer(channelId);
    for (const fn of this.listeners) fn();
  }

  /** Read again just after the soonest waiting one is due. */
  private armTimer(channelId: string): void {
    const old = this.timers.get(channelId);
    if (old) clearTimeout(old);
    this.timers.delete(channelId);
    const next = this.list(channelId).find((s) => !s.failedAt);
    if (!next) return;
    const wait = Math.max(Date.parse(next.sendAt) - Date.now(), 0) + AFTER_DUE_MS;
    // Timers past ~24 days overflow; a day's wait re-arms on the next read.
    const timer = setTimeout(() => void this.load(channelId), Math.min(wait, 86_400_000));
    this.timers.set(channelId, timer);
  }

  /** Read a conversation's list from the server. */
  async load(channelId: string): Promise<void> {
    const asked = this.versions.get(channelId) ?? 0;
    const res = await this.store.transport.scheduled(channelId);
    if (res.error) return;
    // A schedule, an edit or a cancel landed while this read was out: it wins.
    if ((this.versions.get(channelId) ?? 0) !== asked) return;
    this.set(channelId, res.data);
  }

  private failed(error: { code: string | null; message: string }): ScheduleResult {
    const network = classifyChatError(error) === "network";
    return { ok: false, offline: network, message: network ? "Offline" : error.message };
  }

  /**
   * The id each schedule went out under, until its answer: a retry after a
   * lost answer goes under the same id, and the server answers with the row
   * it already made (no second scheduled message).
   */
  private tries = new Map<string, string>();

  /** Schedule a message (online only: it never waits in the outbox). */
  async schedule(args: {
    channelId: string;
    body: string;
    sendAt: string;
    replyToId?: string | null;
  }): Promise<ScheduleResult> {
    if (browserOffline()) return { ok: false, offline: true, message: "Offline" };
    const key = [args.channelId, args.replyToId ?? "", args.sendAt, args.body].join("\u0000");
    const id = this.tries.get(key) ?? newMessageId();
    this.tries.set(key, id);
    const res = await this.store.transport.schedule({ id, ...args });
    if (res.error) {
      // Only a lost answer keeps the id; a refusal is final for that try.
      if (classifyChatError(res.error) !== "network") this.tries.delete(key);
      return this.failed(res.error);
    }
    this.tries.delete(key);
    this.set(args.channelId, [
      ...this.list(args.channelId).filter((s) => s.id !== res.data.id),
      res.data,
    ]);
    return { ok: true };
  }

  async edit(row: ChatScheduledMessage, body: string): Promise<ScheduleResult> {
    if (browserOffline()) return { ok: false, offline: true, message: "Offline" };
    const res = await this.store.transport.scheduleEdit(row.id, body);
    if (res.error) {
      // Gone meanwhile (sent or cancelled elsewhere): the list catches up.
      if (res.error.code === "P0002") void this.load(row.channelId);
      return this.failed(res.error);
    }
    this.set(
      row.channelId,
      this.list(row.channelId).map((s) => (s.id === row.id ? res.data : s)),
    );
    return { ok: true };
  }

  /** Cancel: the row leaves. `false` data: it had already gone. */
  async cancel(row: ChatScheduledMessage): Promise<ScheduleResult & { gone?: boolean }> {
    if (browserOffline()) return { ok: false, offline: true, message: "Offline" };
    const res = await this.store.transport.scheduleCancel(row.id);
    if (res.error) return this.failed(res.error);
    this.set(
      row.channelId,
      this.list(row.channelId).filter((s) => s.id !== row.id),
    );
    if (!res.data) void this.load(row.channelId);
    return { ok: true, gone: !res.data };
  }

  /** Send now: the message goes through the send op; the row leaves. */
  async sendNow(row: ChatScheduledMessage): Promise<ScheduleResult> {
    if (browserOffline()) return { ok: false, offline: true, message: "Offline" };
    const res = await this.store.transport.scheduleSendNow(row.id);
    if (res.error) return this.failed(res.error);
    this.set(
      row.channelId,
      this.list(row.channelId).filter((s) => s.id !== row.id),
    );
    return { ok: true };
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.stopLive?.();
    this.stopLive = null;
    this.listeners.clear();
  }
}

const stores = new WeakMap<ChatStore, ScheduledStore>();

/** The scheduled messages of a chat store's person and workspace (made once). */
export function scheduledStoreFor(store: ChatStore): ScheduledStore {
  let found = stores.get(store);
  if (!found) {
    const made = new ScheduledStore(store);
    found = made;
    stores.set(store, made);
    // Its timers and live subscription go when the chat store does.
    store.onDispose(() => {
      made.dispose();
      stores.delete(store);
    });
  }
  return found;
}

const noopSubscribe = () => () => {};

/**
 * Your scheduled messages in one conversation, read while mounted: on open,
 * when the window comes back, and after the soonest is due. This is the hook
 * the conversation draws its grey rows from (`ScheduledRows`).
 */
export function useScheduled(
  store: ChatStore | null,
  channelId: string | null,
): { scheduled: ScheduledStore | null; rows: readonly ChatScheduledMessage[] } {
  const scheduled = store ? scheduledStoreFor(store) : null;
  useEffect(() => {
    if (!scheduled || !channelId) return;
    void scheduled.load(channelId);
    const again = () => {
      if (document.visibilityState === "visible") void scheduled.load(channelId);
    };
    document.addEventListener("visibilitychange", again);
    window.addEventListener("focus", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("focus", again);
    };
  }, [scheduled, channelId]);
  const rows = useSyncExternalStore(
    scheduled?.subscribe ?? noopSubscribe,
    () => (scheduled && channelId ? scheduled.list(channelId) : NONE),
    () => NONE,
  );
  return { scheduled, rows };
}
