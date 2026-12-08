// What a sidebar row's hover actions do (call 12). Outside the store, which is
// at its size ratchet: they use its public reads and writes only.

import { isChatNotifyLevel } from "@contracts/vocabularies";
import { toast } from "sonner";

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
  /** A private channel asks first: only a manager can add you back. */
  confirmLeave?: (name: string, leave: () => void) => void,
  /** You left it: the screen moves off it when it was open. */
  onLeft?: (channelId: string) => void,
): SidebarRowHandlers {
  return {
    onMarkRead: (id) =>
      void markConversationRead(store, id).catch((err: unknown) =>
        report(err, "Couldn't mark it as read."),
      ),
    onMute: (id, muted) => {
      const snap = store.getSnapshot();
      const kind = snap.channels[id]?.kind ?? "channel";
      // Unmute goes back to the level you had before muting (kept on this device).
      if (muted) rememberLevel(id, snap.mine[id]?.notifyLevel);
      const level = muted ? "none" : (levelBeforeMute(id) ?? muteLevel(kind, false));
      void store
        .setPrefs(id, { notifyLevel: level })
        .then(() => {
          if (!muted) forgetLevel(id);
        })
        .catch((err: unknown) => report(err, "Couldn't save that setting."));
    },
    onLeave: (id) => {
      const channel = store.getSnapshot().channels[id];
      const name = channel?.name ?? "the channel";
      const leave = () =>
        void store
          .leave(id)
          .then(() => {
            onLeft?.(id);
            // A private channel asked first; elsewhere you can take it back.
            if (channel?.isPrivate) return;
            toast(`Left ${name}`, {
              action: {
                label: "Undo",
                onClick: () =>
                  void store.join(id).catch((err: unknown) => report(err, "Couldn't rejoin it.")),
              },
            });
          })
          .catch((err: unknown) => report(err, "Couldn't leave the channel."));
      if (channel?.isPrivate && confirmLeave) confirmLeave(name, leave);
      else leave();
    },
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

const MUTED_FROM = "moduo:chat-muted-from:";

/** The level a conversation had before you muted it from its row (this device). */
export function levelBeforeMute(channelId: string): ChatNotifyLevel | null {
  try {
    const v = window.localStorage.getItem(MUTED_FROM + channelId);
    return isChatNotifyLevel(v) && v !== "none" ? v : null;
  } catch {
    return null;
  }
}

function rememberLevel(channelId: string, level: ChatNotifyLevel | undefined): void {
  if (!level || level === "none") return;
  try {
    window.localStorage.setItem(MUTED_FROM + channelId, level);
  } catch {
    /* storage off: Unmute falls back to the default */
  }
}

function forgetLevel(channelId: string): void {
  try {
    window.localStorage.removeItem(MUTED_FROM + channelId);
  } catch {
    /* nothing kept */
  }
}

/** Mute is "Nothing"; Unmute's fallback is the default: every message in a DM, mentions and replies in a channel. */
export function muteLevel(kind: "channel" | "dm", muted: boolean): ChatNotifyLevel {
  if (muted) return "none";
  return kind === "dm" ? "all" : "mentions";
}
