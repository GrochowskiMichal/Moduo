// Lane hints (DP-6). The server no longer sends rows: after a commit it says,
// on a private topic (`ws:<workspace>` or `u:<person>`), only which lanes
// changed, and the client pulls those lanes through sync_pull. A hint is a
// nudge, never data, so a lost one costs only latency: every rejoin and every
// return to the window still catches up.

import type { RealtimeChannel } from "@supabase/supabase-js";

import { supabaseClient } from "@/lib/runtime.web.client";

import { onLifecycle, pageHidden } from "./lifecycle";

export type HintEvent = { type: "hint"; lanes: string[] } | { type: "rejoin" };

export const workspaceTopic = (workspaceId: string): string => `ws:${workspaceId}`;
export const personTopic = (userId: string): string => `u:${userId}`;

type Topic = { channel: RealtimeChannel; listeners: Set<{ fn: (e: HintEvent) => void }> };
const topics = new Map<string, Topic>();

/** Hear a topic's hints (and its rejoins) until the returned function is
 * called. Listeners of one topic share one channel; the last one closes it. */
export function listenHints(topic: string, fn: (e: HintEvent) => void): () => void {
  let entry = topics.get(topic);
  if (!entry) {
    const listeners: Topic["listeners"] = new Set();
    const emit = (e: HintEvent) => {
      for (const l of listeners) l.fn(e);
    };
    let joined = false;
    const channel = supabaseClient
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: "changed" }, (msg) => {
        const raw = (msg.payload as { lanes?: unknown } | null | undefined)?.lanes;
        const lanes = Array.isArray(raw)
          ? raw.filter((l): l is string => typeof l === "string")
          : [];
        if (lanes.length > 0) emit({ type: "hint", lanes });
      })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // What was said while the topic wasn't joined went to nobody: every
        // join after the first catches up (the first is the load's job).
        if (joined) emit({ type: "rejoin" });
        joined = true;
      });
    entry = { channel, listeners };
    topics.set(topic, entry);
  }
  const held = entry;
  const listener = { fn };
  held.listeners.add(listener);
  return () => {
    if (!held.listeners.delete(listener) || held.listeners.size > 0) return;
    if (topics.get(topic) === held) topics.delete(topic);
    void supabaseClient.removeChannel(held.channel);
  };
}

/**
 * Turn hints into pulls: the first at once, then at most one per `gapMs` with
 * every lane named meanwhile, never two at once. A hidden tab only remembers
 * the lanes and pulls them when shown; a failed pull's lanes go in the next.
 */
export function createHintPuller<L extends string>({
  pull,
  gapMs = 1000,
  hidden = pageHidden,
  onVisible = (fn) => onLifecycle((e) => e === "visible" && fn()),
}: {
  pull: (lanes: L[]) => Promise<unknown>;
  gapMs?: number;
  hidden?: () => boolean;
  onVisible?: (fn: () => void) => () => void;
}): { hint: (lanes: readonly L[]) => void; dispose: () => void } {
  const waiting = new Set<L>();
  let running = false;
  let disposed = false;
  let lastAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = (): void => {
    if (disposed || running || waiting.size === 0 || hidden()) return;
    const wait = lastAt + gapMs - Date.now();
    if (wait > 0) {
      timer ??= setTimeout(() => {
        timer = null;
        run();
      }, wait);
      return;
    }
    const lanes = [...waiting];
    waiting.clear();
    running = true;
    lastAt = Date.now();
    new Promise((resolve) => resolve(pull(lanes)))
      .catch(() => {
        for (const l of lanes) waiting.add(l);
      })
      .finally(() => {
        running = false;
        run();
      });
  };
  const stopVisible = onVisible(run);

  return {
    hint(lanes) {
      if (disposed) return;
      for (const l of lanes) waiting.add(l);
      run();
    },
    dispose() {
      disposed = true;
      waiting.clear();
      if (timer) clearTimeout(timer);
      timer = null;
      stopVisible();
    },
  };
}
