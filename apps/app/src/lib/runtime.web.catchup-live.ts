// Your own `chat_catchup` rows over Realtime (DP-0, specs/data-plane.md AC1):
// Chat's store and the app-wide counts both need them, so they share one
// channel per person and socket instead of opening one each. The last
// listener to stop removes it; the next one opens a fresh one.
//
// A removed row carries only its key (default replica identity), so a delete's
// workspace is unknown (null): a listener that recounts by workspace treats it
// as "could be mine".

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseClient } from "./runtime.web.client";

export type CatchupEvent =
  | { type: "change"; workspaceId: string | null }
  /** Realtime said "Subscribed to PostgreSQL": fill any gap. */
  | { type: "joined" }
  | { type: "lost" };

type Socket = Pick<SupabaseClient, "channel" | "removeChannel">;
type Listener = { fn: (event: CatchupEvent) => void };
type Feed = { listeners: Set<Listener>; joined: boolean; leave: () => void };

const feeds = new WeakMap<Socket, Map<string, Feed>>();

function openFeed(socket: Socket, userId: string): Feed {
  const feed: Feed = { listeners: new Set(), joined: false, leave: () => {} };
  const tell = (event: CatchupEvent) => {
    // Listeners used to have a channel each: one that throws must not silence the rest.
    for (const l of [...feed.listeners]) {
      try {
        l.fn(event);
      } catch (error) {
        console.error("listenCatchup: a listener failed", error);
      }
    }
  };
  // A random suffix: realtime-js hands back a channel still leaving when its
  // topic is asked for again, and that one never joins.
  const channel = socket
    .channel(`catchup-live:${userId}:${Math.random().toString(36).slice(2)}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "chat_catchup", filter: `user_id=eq.${userId}` },
      (payload: { new?: unknown }) => {
        const row = payload?.new as { workspace_id?: unknown } | undefined;
        const ws = typeof row?.workspace_id === "string" ? row.workspace_id : null;
        tell({ type: "change", workspaceId: ws });
      },
    )
    .on("system", {}, (msg: { extension?: string; status?: string }) => {
      if (msg?.extension !== "postgres_changes") return;
      feed.joined = msg.status === "ok";
      tell({ type: feed.joined ? "joined" : "lost" });
    })
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        feed.joined = false;
        tell({ type: "lost" });
      }
    });
  feed.leave = () => void socket.removeChannel(channel);
  return feed;
}

/** Hear your Catch up rows change; returns the stop (safe to call twice). */
export function listenCatchup(
  userId: string,
  listener: (event: CatchupEvent) => void,
  socket: Socket = supabaseClient,
): () => void {
  let byUser = feeds.get(socket);
  if (!byUser) {
    byUser = new Map();
    feeds.set(socket, byUser);
  }
  const users = byUser;
  let feed = users.get(userId);
  if (!feed) {
    feed = openFeed(socket, userId);
    users.set(userId, feed);
  }
  const held = feed;
  const entry: Listener = { fn: listener };
  held.listeners.add(entry);
  // A late listener missed the join: tell it, once it holds its stop.
  if (held.joined) {
    void Promise.resolve().then(() => {
      if (held.joined && held.listeners.has(entry)) listener({ type: "joined" });
    });
  }
  return () => {
    if (!held.listeners.delete(entry)) return;
    if (held.listeners.size > 0) return;
    if (users.get(userId) === held) users.delete(userId);
    held.leave();
  };
}
