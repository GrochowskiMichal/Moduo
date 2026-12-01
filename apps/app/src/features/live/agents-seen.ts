// The Ready and Failed reports you've opened from the Agents card (DI21 a:
// they drop out once opened). Kept on this device, per person, by report
// (`agentSeenKey`): a new report from the same session shows again. No
// server state: the spec adds no backend (assumption 8).

import { useCallback, useState } from "react";

const KEY = (userId: string) => `moduo:live:agents-seen:${userId}`;
/** The newest this many are kept; an older one is long gone from the card. */
const KEEP = 200;

function read(userId: string | null): string[] {
  if (!userId) return [];
  try {
    const raw = localStorage.getItem(KEY(userId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

function write(userId: string, keys: readonly string[]): void {
  try {
    localStorage.setItem(KEY(userId), JSON.stringify(keys));
  } catch {
    // Storage full or off: it's remembered until the app reloads.
  }
}

/** The reports you've opened here, and a way to add one. */
export function useAgentsSeen(userId: string | null): [ReadonlySet<string>, (key: string) => void] {
  const [state, setState] = useState(() => ({ userId, keys: read(userId) }));
  const keys = state.userId === userId ? state.keys : read(userId);
  if (state.userId !== userId) setState({ userId, keys });
  const seen = new Set(keys);
  const markSeen = useCallback(
    (key: string) => {
      if (!userId) return;
      setState((prev) => {
        const base = prev.userId === userId ? prev.keys : read(userId);
        if (base.includes(key)) return prev;
        const next = [...base, key].slice(-KEEP);
        write(userId, next);
        return { userId, keys: next };
      });
    },
    [userId],
  );
  return [seen, markSeen];
}
