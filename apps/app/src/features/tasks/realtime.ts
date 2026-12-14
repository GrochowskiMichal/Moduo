// Tasks realtime (TV-D5, DP-6) — one shared connection per workspace.
//
// DP-6: rows no longer come over Postgres Changes. After a commit the server
// says on the workspace's private topic `ws:<id>` only which lanes changed
// (`lib/sync/conductor/hints.ts`), and the store pulls those lanes through
// sync_pull, so RLS is applied once, by the read, and a burst of writes costs
// one pull a second instead of a message per row. Every surface that runs a
// `TasksProvider` (Tasks, Calendar, Notes, Email) shares the link through a
// ref count, like chat's.
//
// Realtime is a latency layer, not the source of truth: after a rejoin, on
// coming back to the window or the network, listeners get a `resync` and
// refetch (the hook throttles it). A missed hint can never become a missing
// task for longer than that.
//
// Like chat and notes realtime (NO-6) this imports the Supabase client
// directly: Realtime is a socket concern, not an RPC, so it sits outside the
// runtime seam.
//
// The grant feed (`access_changes`, TV-D11b) keeps its own Postgres Changes
// channel until DP-8 moves it.

import { normalizeAccessChangeResource } from "@contracts/vocabularies";
import type { RealtimeChannel } from "@supabase/supabase-js";

import { supabaseClient } from "@/lib/runtime.web.client";
import { listenHints, workspaceTopic } from "@/lib/sync/conductor/hints";
import { onLifecycle } from "@/lib/sync/conductor/lifecycle";
import type { AccessChange } from "@/lib/sync/types";

import type { LiveChange, LivePayload } from "./live";

/** A grant feed row (`access_changes`) → the change, or null. */
export function parseAccessChange(payload: LivePayload): AccessChange | null {
  if (payload.eventType !== "INSERT") return null;
  const raw = payload.new as
    | { id?: unknown; resource_type?: unknown; resource_id?: unknown; changed_at?: unknown }
    | null
    | undefined;
  if (typeof raw?.resource_type !== "string" || typeof raw.resource_id !== "string") return null;
  return {
    id: raw.id === undefined || raw.id === null ? undefined : String(raw.id),
    // One this build doesn't know reads as the whole workspace: check everything.
    resourceType: normalizeAccessChangeResource(raw.resource_type),
    resourceId: raw.resource_id,
    changedAt: typeof raw.changed_at === "string" ? raw.changed_at : "",
  };
}

/**
 * `resync` asks for a refetch: `reconnect` after the socket rejoined or the
 * network came back (changes may have been missed), `return` when the window
 * comes back into view or focus (both fire on one return; the hook coalesces).
 */
export type TasksLiveEvent =
  | { type: "change"; change: LiveChange }
  /** Which lanes changed (DP-6): pull them. */
  | { type: "hint"; lanes: string[] }
  | { type: "resync"; reason: "reconnect" | "return" }
  /** Who can see a project or a task changed (the grant feed, TV-D11b). */
  | { type: "access"; change: AccessChange };
/**
 * `via` is "rejoin" when a `resync` comes from the socket rejoining (not the
 * network coming back, which reads the same): the store's catch-up waits out
 * the rejoin jitter for it (every client rejoins at once after a restart).
 */
export type ResyncVia = "rejoin";
type Listener = (event: TasksLiveEvent, via?: ResyncVia) => void;

class TasksLink {
  private refs = 0;
  private stopHints: (() => void) | null = null;
  /** The grant feed (see the header). */
  private accessChannel: RealtimeChannel | null = null;
  private stopLifecycle: (() => void) | null = null;
  private listeners = new Set<Listener>();

  constructor(
    readonly workspaceId: string,
    readonly selfId: string,
  ) {}

  get refCount(): number {
    return this.refs;
  }

  acquire(): void {
    this.refs += 1;
    if (this.refs === 1) this.open();
  }

  release(): void {
    this.refs -= 1;
    if (this.refs <= 0) this.close();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private open(): void {
    const ws = this.workspaceId;
    this.stopHints = listenHints(workspaceTopic(ws), (e) => {
      if (e.type === "hint") this.emit({ type: "hint", lanes: e.lanes });
      // A rejoin may have missed hints.
      else this.emit({ type: "resync", reason: "reconnect" }, "rejoin");
    });
    // The grant feed: rows for you or for everyone in the workspace (RLS).
    this.accessChannel = supabaseClient
      .channel(`tasks-access:${ws}:${this.selfId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "access_changes",
          filter: `workspace_id=eq.${ws}`,
        },
        (payload) => {
          const change = parseAccessChange(payload as LivePayload);
          if (change) this.emit({ type: "access", change });
        },
      )
      .subscribe();
    this.stopLifecycle = onLifecycle((event) => {
      if (event === "focus" || event === "visible") this.emit({ type: "resync", reason: "return" });
      if (event === "online") this.emit({ type: "resync", reason: "reconnect" });
    });
  }

  private close(): void {
    this.stopHints?.();
    this.stopHints = null;
    if (this.accessChannel) void supabaseClient.removeChannel(this.accessChannel);
    this.accessChannel = null;
    this.stopLifecycle?.();
    this.stopLifecycle = null;
  }

  private emit(event: TasksLiveEvent, via?: ResyncVia): void {
    for (const fn of this.listeners) fn(event, via);
  }
}

const links = new Map<string, TasksLink>();

/**
 * Listen to live Tasks changes in a workspace. Call the returned function on
 * unmount; the channel closes when the last listener lets go.
 */
export function listenTasksLive(
  workspaceId: string,
  selfId: string,
  listener: Listener,
): () => void {
  const key = `${workspaceId}:${selfId}`;
  let link = links.get(key);
  if (!link) {
    link = new TasksLink(workspaceId, selfId);
    links.set(key, link);
  }
  const held = link;
  const unsubscribe = held.subscribe(listener);
  held.acquire();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    unsubscribe();
    held.release();
    if (held.refCount <= 0) links.delete(key);
  };
}
