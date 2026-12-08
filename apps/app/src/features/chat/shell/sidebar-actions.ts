// What a sidebar row's hover actions do (call 12). Outside the store, which is
// at its size ratchet: they use its public reads and writes only.

import type { ChatNotifyLevel } from "../model";
import type { ChatStore } from "../store/store";
import type { SidebarRowHandlers } from "./sidebar-row-actions";

/**
 * Mark read from the row: up to the conversation's newest message, held or
 * not. A held one goes through the store's own read mark (the badge drops at
 * once); otherwise the server's, then the counts are read again.
 */
export async function markConversationRead(store: ChatStore, channelId: string): Promise<void> {
  const page = await store.transport.page({ channelId, limit: 1 });
  if (page.error) throw new Error(page.error.message || "Couldn't mark it as read.");
  const newest = page.data?.[page.data.length - 1];
  if (!newest) return;
  if (store.rowById(newest.id)) {
    store.markSeen(channelId, newest.id);
    return;
  }
  const res = await store.transport.markRead({ channelId, messageId: newest.id });
  if (res.error) throw new Error(res.error.message || "Couldn't mark it as read.");
  await store.sync("interval");
}

/** The row actions wired to the store; a refusal goes to `report` with its fallback words. */
export function sidebarRowHandlers(
  store: ChatStore,
  closeDm: (channelId: string, lastMessageAt: string | null) => void,
  report: (err: unknown, fallback: string) => void,
): SidebarRowHandlers {
  return {
    onMarkRead: (id) =>
      void markConversationRead(store, id).catch((err: unknown) =>
        report(err, "Couldn't mark it as read."),
      ),
    onMute: (id, muted) => {
      const kind = store.getSnapshot().channels[id]?.kind ?? "channel";
      void store
        .setPrefs(id, { notifyLevel: muteLevel(kind, muted) })
        .catch((err: unknown) => report(err, "Couldn't save that setting."));
    },
    onLeave: (id) =>
      void store.leave(id).catch((err: unknown) => report(err, "Couldn't leave the channel.")),
    // Close reads it too (an unread row would stay in the panel), and is
    // stamped no earlier than its newest message, whatever this device's clock says.
    onClose: (id) => {
      const snap = store.getSnapshot();
      if ((snap.unread[id]?.unread ?? 0) > 0) {
        void markConversationRead(store, id).catch((err: unknown) =>
          report(err, "Couldn't mark it as read."),
        );
      }
      closeDm(id, snap.channels[id]?.lastMessageAt ?? null);
    },
  };
}

/** Mute is "Nothing"; Unmute goes back to the default: every message in a DM, mentions and replies in a channel. */
export function muteLevel(kind: "channel" | "dm", muted: boolean): ChatNotifyLevel {
  if (muted) return "none";
  return kind === "dm" ? "all" : "mentions";
}
