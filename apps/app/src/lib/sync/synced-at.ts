// When a workspace's shared store last showed the server's data (HW-10, AC13):
// Home's "Updated 10:31" while a read fails. Kept beside the store, not in it:
// each moment the store is in step with the server (it has answered this
// session, no read failed since, online) is stamped to the minute and kept on
// the device, so a Home that opens from the device copy and then can't reach
// the server still knows how old the copy is.

import type { StoreSnapshot } from "./store";

export type StoreHealth = Pick<
  StoreSnapshot,
  "loaded" | "fromCache" | "error" | "syncError" | "offline"
>;

const KEY = "moduo:store-synced-at:";
const known = new Map<string, number>();

/**
 * The stamp to show for a workspace: now (to the minute, so the sources keep
 * their identity within it) while in step, else the last one kept, or null.
 */
export function syncedAtFor(workspaceId: string, s: StoreHealth, now: number): number | null {
  const key = KEY + workspaceId;
  if (s.loaded && !s.fromCache && !s.error && !s.syncError && !s.offline) {
    const at = now - (now % 60_000);
    if (known.get(key) !== at) {
      known.set(key, at);
      try {
        localStorage.setItem(key, String(at));
      } catch {
        // Full or blocked storage: the stamp lasts this session only.
      }
    }
    return at;
  }
  if (!known.has(key)) {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      // Blocked storage: nothing kept on the device, so no stale line.
    }
    if (raw && Number.isFinite(Number(raw))) known.set(key, Number(raw));
  }
  return known.get(key) ?? null;
}

/** Tests only. */
export function forgetSyncedAt(): void {
  known.clear();
}
