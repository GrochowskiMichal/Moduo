// A send that isn't confirmed yet, drawn as a message (the stream and chains
// show it under its client-minted id until the server's row replaces it).

import type { ChatMessage } from "../model";
import type { ChatOutboxEntry } from "./device-copy";

export function unsentMessage(
  entry: ChatOutboxEntry,
  at: {
    workspaceId: string;
    userId: string;
    sendState: "failed" | "waiting" | "sending";
    parentId: string | null;
  },
): ChatMessage {
  return {
    id: entry.id,
    workspaceId: at.workspaceId,
    channelId: entry.channelId,
    parentId: at.parentId,
    replyToId: entry.replyToId,
    kind: "message",
    event: null,
    formatVersion: 2,
    authorId: at.userId,
    authorKind: "user",
    authorLabel: null,
    body: entry.edited ?? entry.body,
    mentionedUserIds: [],
    mentionedTeamIds: [],
    mentionsEveryone: false,
    reactions: {},
    replyCount: 0,
    lastReplyAt: null,
    replyUserIds: [],
    wrappedAt: null,
    wrappedBy: null,
    settledId: null,
    reopenedAt: null,
    reopenedBy: null,
    pinnedAt: null,
    pinnedBy: null,
    decisionAt: null,
    decisionBy: null,
    editedAt: null,
    deletedAt: null,
    clientId: null,
    createdAt: entry.createdAt,
    updatedAt: entry.createdAt,
    fileCount: entry.files ?? 0,
    sendState: at.sendState,
    ...(entry.failed ? { sendError: entry.failed } : {}),
    ...(entry.dead ? { sendRetry: false as const } : {}),
  };
}
