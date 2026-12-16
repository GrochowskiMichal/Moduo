// Chat module — domain model (specs/chat.md, specs/chat-v2.md).
//
// Rows come from three tables (chat_channels / chat_members / chat_messages,
// migration 20261006150000_chat_module, v2 columns from CV-1). Closed
// vocabularies live in @contracts/vocabularies; this file shapes rows for the
// UI and names the transport the chat store (`store/store.ts`) reads through.

import type {
  AnwMessageType,
  AnwProposalState,
  AnwRefType,
  AnwTopicType,
  ChatCatchupReason,
  ChatChannelKind,
  ChatLinkTarget,
  ChatMessageKind,
  ChatNotifyLevel,
  ContentAuthorKind,
  RelationKind,
} from "@contracts/vocabularies";

import type { CustomEmoji } from "./emoji/model";

export type { CustomEmoji };

/** What `chat_op_custom_emoji_add` takes (the adder is the session, never sent). */
export type CustomEmojiInput = {
  /** The upload slot from `beginCustomEmoji` (the server names the paths). */
  uploadId: string;
  name: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  animated: boolean;
};

export type {
  ChatCatchupReason,
  ChatChannelKind,
  ChatLinkTarget,
  ChatMessageKind,
  ChatNotifyLevel,
  ContentAuthorKind,
};

/** A channel's link (CV-13): a project (`bucket`), a client or a team. */
export type ChatLink = { type: ChatLinkTarget; id: string };

/** What "Start a conversation for X" takes: a project or a client, never a team. */
export type ChatStartableTarget = Exclude<ChatLinkTarget, "team">;

export type ChatChannel = {
  id: string;
  workspaceId: string;
  kind: ChatChannelKind;
  /** Channel name without the `#` (null for DMs). */
  name: string | null;
  topic: string;
  isPrivate: boolean;
  /** Sorted, comma-joined member ids — DMs only. */
  dmKey: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  lastMessageAt: string | null;
  /** General: everyone in the workspace is put in it (v2). */
  isDefault?: boolean;
  /** An announcement channel: only its managers post (CH23a). */
  managersOnly?: boolean;
  /** What the channel links to (CV-13), null when nothing. */
  link?: ChatLink | null;
  /** ANW-7: the workspace's one D.I. channel (hidden while ANW is off). */
  anwRoom?: boolean;
  /** When its people or managers last changed (CV-15): People and managers are re-read on it. */
  rosterAt?: string | null;
};

/** A channel in Recently deleted (CV-15): restorable until `purgeAt`. */
export type ChatDeletedChannel = {
  id: string;
  name: string;
  isPrivate: boolean;
  deletedAt: string;
  deletedBy: string | null;
  purgeAt: string;
};

/** The current user's own state in a channel (or another member's row). */
export type ChatMember = {
  channelId: string;
  userId: string;
  workspaceId: string;
  notifyLevel: ChatNotifyLevel;
  starred: boolean;
  lastReadAt: string;
  /** The read mark: the last message that was on screen (v2; null before conversion). */
  lastReadId: string | null;
  joinedAt: string;
  /** The server's stamp when the conversation's readers changed (deleted, restored; CV-15). */
  accessAt?: string | null;
};

export type ChatReactions = Record<string, string[]>;

/** Where an unconfirmed send of yours is (the store's outbox, CH64). */
export type ChatSendState = "sending" | "waiting" | "failed";

export type ChatMessage = {
  id: string;
  workspaceId: string;
  channelId: string;
  /** The chain's root (v2: a reply posts in the stream and joins its root's chain). */
  parentId: string | null;
  /** The message this one answers (v2), when it's a reply. */
  replyToId: string | null;
  /** "event": a quiet line the server writes (a move); never drawn as a message. */
  kind: ChatMessageKind;
  event: Record<string, unknown> | null;
  /** 1: v1 markup, 2: the v2 stored form. */
  formatVersion: number;
  authorId: string | null;
  /** "api_key" = posted through an API key: since CV-21 authorId is the key's creator ("Alex · via <key>"); v1 rows have a null authorId. */
  authorKind: ContentAuthorKind;
  /** The app's name at post time, for api_key authors. */
  authorLabel: string | null;
  /** CV-21: the key a post went through (absent on rows copied before CV-21). */
  apiKeyId?: string | null;
  /**
   * ANW-3: the D.I. a post was written as, through a key bound to it. Then
   * `authorLabel` is the D.I.'s name ("D.I. Mike") and the row shows that
   * name and the round "D.I." avatar, never the person.
   */
  diId?: string | null;
  /** ANW-7: a D.I.'s typed message in the D.I. channel (drawn as a tag); null on others. */
  diAct?: AnwMessageType | null;
  /** ANW-7: the one item a D.I. thread is about (set together). */
  topicType?: AnwTopicType | null;
  topicId?: string | null;
  /** ANW-7: the D.I. a typed message is addressed to. */
  addressedDi?: string | null;
  /** ANW-8/11: what the message stands for ("proposal": an approval message; "question": a D.I.'s question) and its id. */
  anwRefType?: AnwRefType | null;
  anwRefId?: string | null;
  /** ANW-8: the proposal's state, mirrored by the server (the approval card's outcome). */
  anwState?: AnwProposalState | null;
  body: string;
  mentionedUserIds: string[];
  mentionedTeamIds: string[];
  mentionsEveryone: boolean;
  reactions: ChatReactions;
  replyCount: number;
  lastReplyAt: string | null;
  replyUserIds: string[];
  /** A chain's root, wrapped up (CV-12): its replies leave the stream (a drawing rule). */
  wrappedAt: string | null;
  wrappedBy: string | null;
  /** The reply that settled it (always a reply of this chain). */
  settledId: string | null;
  /** The last reopen ("Reopened by Mike"); cleared by the next Wrap up. */
  reopenedAt: string | null;
  reopenedBy: string | null;
  pinnedAt: string | null;
  pinnedBy: string | null;
  /** Marked as a decision (CV-14): a quiet label, Details' Decisions, the items it's linked to. */
  decisionAt: string | null;
  decisionBy: string | null;
  /** CF-7: the sender removed the link preview (absent on rows read before it). */
  linkPreviewHiddenAt?: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  /** v1 only; the store never reads it (it equals `id` until CV-23). */
  clientId: string | null;
  createdAt: string;
  /** The server's stamp of the row's last change (the delta cursor and the live merge). */
  updatedAt: string;
  /** CV-9: how many files it holds (absent on rows written before CV-9's columns). */
  fileCount?: number;
  /** Client-only (the store): an unconfirmed send of yours. */
  sendState?: ChatSendState;
  /** Client-only: why the server refused it ("Not sent · Retry"). */
  sendError?: string;
  /** Client-only (CV-9): false when Retry can't help (a message of files only whose files all stopped). */
  sendRetry?: false;
  /** Client-only, v1's screens: an optimistic send that hasn't been confirmed yet. */
  pending?: boolean;
  /** Client-only, v1's screens: an optimistic send the server refused — offer retry. */
  failed?: boolean;
};

/** Per conversation (`chat_unread_counts`): `unread` makes it bold, `addressed` is the number. */
export type ChatUnread = {
  channelId: string;
  unread: number;
  mentions: number;
  addressed: number;
  catchup: number;
};

/**
 * One open Catch up item (`chat_catchup_open`, CV-11): showing now, in a
 * conversation you can still read. A grouped item (a chain, an Every-message
 * line) names its newest message; a conversation reminder that found no
 * message has none.
 */
export type ChatCatchupItem = {
  id: string;
  channelId: string;
  messageId: string | null;
  chainRootId: string | null;
  reason: ChatCatchupReason;
  actorId: string | null;
  createdAt: string;
  /** Set when it was put off (Later / Remind me). */
  laterUntil: string | null;
  /** When it came back from Later (it sorts on top from then). */
  returnedAt: string | null;
  /** The list's order: its newest message, or when it came back. */
  at: string;
  /** The conversation's name as stored with the item (a "removed you" line's private channel you can no longer read). */
  channelName?: string | null;
};

/** Done on one Catch up item: the message the list showed it on (null: none). */
export type ChatCatchupDone = { id: string; seenMessageId: string | null };

/** A workspace person as chat renders them. */
export type ChatPerson = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  role: string | null;
  /** Their role is read-only (a custom read-only role): chat is view-only for them. */
  readOnly?: boolean;
  /** No longer in the workspace (`chat_people.former`): their messages stay. */
  former?: boolean;
};

/**
 * The ops a conversation's history lists (Details, AC15.5): every change to
 * the conversation and its messages. Not the bell rows (`chat.mention`,
 * `chat.reply`, `chat.announcement`: who was told, not what changed) and not
 * reactions (a wall, not a history).
 */
export const CHAT_HISTORY_OPS = [
  "chat.channel_create",
  "chat.channel_rename",
  "chat.channel_topic",
  "chat.channel_archive",
  "chat.channel_unarchive",
  "chat.join",
  "chat.leave",
  "chat.member_add",
  "chat.member_remove",
  "chat.channel_link",
  "chat.manager_add",
  "chat.manager_remove",
  "chat.announcement_switch",
  "chat.channel_private",
  "chat.channel_delete",
  "chat.channel_restore",
  "chat.pin",
  "chat.message_edit",
  "chat.message_delete",
  "chat.message_restore",
  "chat.wrap_up",
  "chat.reopen",
  "chat.decision",
  "chat.move",
] as const;

/** One line of a conversation's history (a `module_activity` row). */
export type ChatHistoryEntry = {
  id: string;
  op: string;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
};

/** A position in a conversation's stream: pages key on (created_at, id). */
export type ChatKey = { at: string; id: string };

/** One file on a sent message (CV-9): readable by whoever reads its conversation. */
export type ChatFile = {
  id: string;
  messageId: string;
  /** The message's author (also the uploader); null once their account is deleted. */
  authorId: string | null;
  fileName: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  /** Paths in the private `attachments` bucket: signed links only. */
  objectPath: string;
  previewPath: string | null;
  previewMime: string | null;
  /** When its message was sent (the Files view's order). */
  sentAt: string;
};

/** What the server said when it didn't answer with data. Never thrown. */
export type ChatError = { code: string | null; message: string };

/** A store read or write: its data, or the error (supabase-js reports on `error`). */
export type ChatResult<T> = { data: T; error: null } | { data: null; error: ChatError };

/**
 * A message of yours waiting to be sent (CF-8, `chat_scheduled_messages`):
 * only you read it. Sent ones leave the table (the message has the same id);
 * one the server couldn't send stays with `failedAt` and the reason, its text
 * kept.
 */
export type ChatScheduledMessage = {
  id: string;
  workspaceId: string;
  channelId: string;
  authorId: string;
  replyToId: string | null;
  /** The stored form, as a message's. */
  body: string;
  sendAt: string;
  failedAt: string | null;
  failedReason: string | null;
  createdAt: string;
  updatedAt: string;
};

/** What `chat_op_move_messages` answers (CV-16). */
export type ChatMoveAnswer =
  | { status: "confirm"; newly: number }
  | { status: "moved" | "undone"; ids: string[]; from: string; to: string };

/** One hit of `chat_search` (CV-19): a message you can read now, newest first. */
export type ChatSearchHit = {
  messageId: string;
  channelId: string;
  channelKind: ChatChannelKind;
  /** The channel's name; null for a direct message (name it from its people). */
  channelName: string | null;
  /** The chain's root when the hit is a reply in a chain. */
  parentId: string | null;
  replyToId: string | null;
  authorId: string | null;
  /** An app's post names the app (`author_kind` "api_key"). */
  authorLabel: string | null;
  /**
   * ANW-3: the D.I. a post was written as; then `authorLabel` is its name and
   * the hit reads as the D.I. alone, never "Alex · via D.I. Alex".
   */
  diId?: string | null;
  createdAt: string;
  /** Plain text; matches sit between U+E000 and U+E001 (`splitSnippet`). */
  snippet: string;
};

/** One of ⌘K's Conversations (`chat_find_conversations`, CV-19): a conversation you can read now. */
export type ChatConversationFound = {
  channelId: string;
  kind: ChatChannelKind;
  /** The channel's name; null for a direct message (name it from `people`). */
  name: string | null;
  /** A direct message's people besides you: everyone it was opened with (its key), so one
   *  someone left keeps their name; empty for a note-to-self. */
  people: string[];
  archived: boolean;
};

/** What Chat's Search asks for: the words, and the FilterBar's from · in · has a file · date. */
export type ChatSearchQuery = {
  workspaceId: string;
  query: string;
  channelId?: string | null;
  fromId?: string | null;
  /** Only messages at or after this instant (the date filter). */
  after?: string | null;
  /** Only messages strictly before this instant: the end of days you picked (CF-9). */
  until?: string | null;
  hasFile?: boolean;
  /** The last hit of the previous page: the next page is strictly older. */
  before?: { createdAt: string; messageId: string } | null;
  /** At most 50 (the server caps it). */
  limit?: number;
};

/** One row of `chat_sync_ids` (CV-2b): what the access check reads. */
export type ChatSyncRow = {
  kind: "conversation" | "member" | "moved_away" | "checked";
  id: string | null;
  conversationId: string | null;
  checkedAt: string;
};

export type ChatRuntime = {
  // ── The store's transport (CV-3): every call checks `error`, none throws ──
  /** One page of a conversation's stream, oldest first. `before`: strictly older
   *  than the key (newest first on the wire); `after`: strictly newer. */
  page(args: {
    channelId: string;
    before?: ChatKey | null;
    after?: ChatKey | null;
    limit: number;
  }): Promise<ChatResult<ChatMessage[]>>;
  /** A chain: its root and every reply, oldest first. */
  chain(rootId: string): Promise<ChatResult<ChatMessage[]>>;
  message(id: string): Promise<ChatResult<ChatMessage | null>>;
  /** Rows changed since `since` (server stamps, soft deletes included), in
   *  (updated_at, id) order; `after` continues a page. */
  delta(args: {
    workspaceId: string;
    since: string;
    after?: { updatedAt: string; id: string } | null;
    limit: number;
    /** Only these conversations (omitted: the whole workspace). */
    channelIds?: readonly string[];
  }): Promise<ChatResult<ChatMessage[]>>;
  /** The access check: what this person may read now (CV-2b). */
  syncIds(workspaceId: string, since: string | null): Promise<ChatResult<ChatSyncRow[]>>;
  people(workspaceId: string): Promise<ChatResult<ChatPerson[]>>;
  /** Server search over the messages you can read now (CV-19: ⌘K, Chat's Search, find in a conversation). */
  search(args: ChatSearchQuery): Promise<ChatResult<ChatSearchHit[]>>;
  /** ⌘K's Conversations: readable conversations by name, without diacritics (CV-19). */
  findConversations(args: {
    workspaceId: string;
    query: string;
    limit?: number;
  }): Promise<ChatResult<ChatConversationFound[]>>;
  counts(workspaceId: string): Promise<ChatResult<ChatUnread[]>>;
  /** Send under a client-minted id: a resend returns the stored row. */
  send(args: {
    id: string;
    channelId: string;
    body: string;
    replyToId: string | null;
  }): Promise<ChatResult<ChatMessage>>;
  edit(args: { id: string; body: string }): Promise<ChatResult<ChatMessage>>;
  remove(id: string): Promise<ChatResult<ChatMessage>>;
  react(args: { id: string; key: string; on: boolean }): Promise<ChatResult<ChatMessage>>;
  pin(args: { id: string; pinned: boolean }): Promise<ChatResult<ChatMessage>>;
  /** Mark or unmark a message as a decision (CV-14). */
  markDecision(args: { id: string; on: boolean }): Promise<ChatResult<ChatMessage>>;
  /** Wrap up a chain (CV-12): `settledId` is the reply that settled it. */
  wrapUp(args: {
    rootId: string;
    settledId: string;
    markDecision?: boolean;
  }): Promise<ChatResult<ChatMessage>>;
  /** Reopen a wrapped chain (the wrapper within 10 s: the toast's Undo). */
  reopen(rootId: string): Promise<ChatResult<ChatMessage>>;
  /** "Reply to…": the message joins the chain of an earlier message. */
  attachToChain(args: { messageId: string; replyToId: string }): Promise<ChatResult<ChatMessage>>;
  /**
   * "Move to…" (CV-16): the messages (a root brings its chain) go to `targetId`.
   * Into a wider audience your own messages first answer `confirm` with how
   * many people would newly see them. With `undo`, the moved ids and the
   * source as the target, by you within 10 s: the Undo (answers `undone`, or
   * refuses when it's too late; never a fresh move).
   */
  moveMessages(args: {
    ids: string[];
    targetId: string;
    confirm: boolean;
    undo?: boolean;
  }): Promise<ChatResult<ChatMoveAnswer>>;
  /**
   * "Forward to…" (chat final, call 10): how many people in `targetId` couldn't
   * read the message's conversation (Move's audience warning shows first).
   */
  forwardAudience(args: { messageId: string; targetId: string }): Promise<ChatResult<number>>;
  /** Several messages by id (what you can read of them). */
  messages(ids: readonly string[]): Promise<ChatResult<ChatMessage[]>>;
  /** Catch up's open items in this workspace (CV-11). */
  catchupOpen(workspaceId: string): Promise<ChatResult<ChatCatchupItem[]>>;
  /**
   * Hear your Catch up rows change (the app's one feed per person, DP-0):
   * `workspaceId` is the row's, or null when a gap may have been missed.
   * Returns the stop. Optional: a runtime without live rows reads on focus.
   * (HW-21: Home's On my plate.)
   */
  onCatchupChange?(userId: string, listener: (workspaceId: string | null) => void): () => void;
  /**
   * Done: your items close (and their bell rows), each only while the message
   * it was shown on still covers it: a chain or line that moved past it stays
   * open. Up to 1,000 items.
   */
  catchupDone(items: readonly ChatCatchupDone[]): Promise<ChatResult<number>>;
  /** Undo Done. */
  catchupReopen(ids: readonly string[]): Promise<ChatResult<number>>;
  /**
   * Later / Remind me on a message, `/remind` on a conversation, or Later on
   * Catch up items by id (one of the three); `at` null clears.
   */
  remind(args: {
    messageId?: string | null;
    channelId?: string | null;
    itemIds?: readonly string[] | null;
    at: string | null;
  }): Promise<ChatResult<number>>;
  /** You read the chain on the right: its Catch up items close. */
  chainRead(rootId: string): Promise<ChatResult<null>>;
  // ── Scheduled send (CF-8): your own messages waiting to go ──
  /** Your scheduled (and failed) messages in a conversation, soonest first. */
  scheduled(channelId: string): Promise<ChatResult<ChatScheduledMessage[]>>;
  /** Schedule a message under an id you mint (the id it is sent under). */
  schedule(args: {
    id: string;
    channelId: string;
    body: string;
    sendAt: string;
    replyToId?: string | null;
  }): Promise<ChatResult<ChatScheduledMessage>>;
  /** A waiting message's new text (its time stays). */
  scheduleEdit(id: string, body: string): Promise<ChatResult<ChatScheduledMessage>>;
  /** False: nothing of yours by that id (already sent). */
  scheduleCancel(id: string): Promise<ChatResult<boolean>>;
  /** Send it now, as a send: the server's refusal comes back. */
  scheduleSendNow(id: string): Promise<ChatResult<ChatMessage>>;
  /** A conversation's reply chains (roots with replies), newest activity first. */
  chains(channelId: string): Promise<ChatResult<ChatMessage[]>>;
  /** CV-9: a conversation's files, newest message first; `before` = the last file of the previous page. */
  files?(args: {
    channelId: string;
    before?: { sentAt: string; id: string } | null;
    limit?: number;
  }): Promise<ChatResult<ChatFile[]>>;
  /** CV-9: the files of these sent messages that you may read. */
  messageFiles?(messageIds: readonly string[]): Promise<ChatResult<ChatFile[]>>;
  /** Whether you follow a chain (no mute row = following). */
  chainFollowing(rootId: string): Promise<boolean>;
  followChain(rootId: string, following: boolean): Promise<ChatResult<null>>;
  markRead(args: { channelId: string; messageId: string }): Promise<ChatResult<null>>;
  /**
   * The page is hiding or closing: send these marks at once, on requests that
   * outlive the page (fetch `keepalive`), with no answer. False: they couldn't
   * go this way (no session held), and the store sends them as usual.
   */
  markReadOnExit?(marks: { channelId: string; messageId: string }[]): boolean;
  markUnread(args: { channelId: string; messageId: string }): Promise<ChatResult<null>>;
  /** "I'm typing" (or stopped): the server broadcasts it under the session's id. Best effort. */
  typing(args: { channelId: string; parentId: string | null; stop: boolean }): Promise<void>;

  // ── Conversation reads and ops (throw on failure; v1's surfaces and the store's actions) ──
  /** Whether this workspace's plan includes chat (owner's tier ≥ Duo). */
  isEnabled(workspaceId: string): Promise<boolean>;
  /** Idempotent: makes sure General exists. */
  bootstrap(workspaceId: string): Promise<void>;
  listChannels(workspaceId: string): Promise<ChatChannel[]>;
  /** The current user's memberships in this workspace (left ones excluded). */
  listMyMemberships(workspaceId: string, userId: string): Promise<ChatMember[]>;
  listChannelMembers(channelId: string): Promise<ChatMember[]>;
  unreadCounts(workspaceId: string): Promise<ChatUnread[]>;
  /**
   * Each named workspace's open Catch up count in one call (`chat_catchup_counts`;
   * a workspace left out of the answer counts 0). Throws when the call fails.
   */
  catchupCounts(workspaceIds: readonly string[]): Promise<Record<string, number>>;
  listPinned(channelId: string): Promise<ChatMessage[]>;
  /** The conversation's decisions (Details), newest marked first. */
  listDecisions(channelId: string): Promise<ChatMessage[]>;
  /**
   * CV-21: whose API keys read this private channel ("An app of Alex's can
   * read this"); empty for a public channel or one you can't read.
   */
  listKeyReaders(channelId: string): Promise<Array<{ userId: string; name: string }>>;
  /** A conversation's quiet history (Details, AC15.5): its logged changes, newest first. */
  history(args: {
    workspaceId: string;
    channelId: string;
    limit?: number;
  }): Promise<ChatHistoryEntry[]>;
  /** How many people are in each of these conversations (Browse channels). */
  memberCounts(channelIds: readonly string[]): Promise<Record<string, number>>;

  createChannel(args: {
    workspaceId: string;
    name: string;
    topic?: string;
    isPrivate?: boolean;
    memberIds?: string[];
    /** Only managers post (CH23a); the creator is the first manager. */
    announcement?: boolean;
    /** The optional link (CV-13): needs edit rights on the item. */
    link?: ChatLink | null;
  }): Promise<ChatChannel>;
  /** "Start a conversation for X" (CH56): named after X, public or private by who sees X. */
  startConversation(args: {
    workspaceId: string;
    type: ChatStartableTarget;
    id: string;
  }): Promise<ChatChannel>;
  /** Links the channel to one item, or unlinks it (null). */
  linkChannel(args: { channelId: string; link: ChatLink | null }): Promise<ChatChannel>;
  /** Whether capture from the channel files into its linked project for you (else the Inbox). */
  linkFilesHere(channelId: string): Promise<boolean>;
  openDm(args: { workspaceId: string; userIds: string[] }): Promise<ChatChannel>;
  updateChannel(args: { channelId: string; name?: string; topic?: string }): Promise<ChatChannel>;
  archiveChannel(args: { channelId: string; archived: boolean }): Promise<ChatChannel>;
  join(channelId: string): Promise<ChatMember>;
  leave(channelId: string): Promise<void>;
  addMembers(args: { channelId: string; userIds: string[] }): Promise<number>;
  removeMember(args: { channelId: string; userId: string }): Promise<void>;
  /** Make someone in the channel a manager, or not (the last manager stays). */
  setManager(args: { channelId: string; userId: string; on: boolean }): Promise<void>;
  /** The announcement switch: only managers post (CH23a). */
  setAnnouncement(args: { channelId: string; on: boolean }): Promise<ChatChannel>;
  /** Public → private, one way (CH59). */
  makePrivate(channelId: string): Promise<ChatChannel>;
  /** To Recently deleted for 30 days (CH62). */
  deleteChannel(channelId: string): Promise<void>;
  restoreChannel(channelId: string): Promise<ChatChannel>;
  /** The deleted channels you may restore, newest first. */
  recentlyDeleted(workspaceId: string): Promise<ChatDeletedChannel[]>;
  setPrefs(args: {
    channelId: string;
    notifyLevel?: ChatNotifyLevel;
    starred?: boolean;
  }): Promise<ChatMember>;

  // ── Your chat settings, one row per person for every workspace (CV-6a's
  //    user_chat_prefs / user_op_set_chat_prefs; throw on failure) ──
  myPrefs(): Promise<UserChatPrefs>;
  /** Changes only what the patch names; answers the whole set. */
  setMyPrefs(patch: Partial<UserChatPrefs>): Promise<UserChatPrefs>;

  // ── Custom emoji (CV-20; throw on failure). Reads go through the table's
  //    rule (members of the workspace); writes only through the ops. ──
  /** The workspace's live custom emoji. */
  customEmoji(workspaceId: string): Promise<CustomEmoji[]>;
  /** A slot to upload one emoji's two images into (server-minted, yours, an hour). */
  beginCustomEmoji(workspaceId: string): Promise<string>;
  /** Puts one image in the private `chat-emoji` bucket, under your slot. */
  uploadEmojiImage(path: string, image: Blob, mime: string): Promise<void>;
  addCustomEmoji(input: CustomEmojiInput): Promise<CustomEmoji>;
  /** A soft delete: its adder or an admin. */
  removeCustomEmoji(id: string): Promise<CustomEmoji>;
  /** Short-lived links to emoji images the reader may see (path → link). */
  emojiUrls(paths: readonly string[], ttlSeconds: number): Promise<Map<string, string>>;

  // ── References (CV-10; throw on failure) ──
  /** Makes a message linkable (no label), only for someone who can read it. */
  registerMessage(messageId: string): Promise<{ type: "chat_message"; id: string }>;
  /** Chips and cards for the messages you can read; the rest don't answer. */
  messageRefs(ids: readonly string[]): Promise<ChatMessageRef[]>;
  /** The "Mentioned in" lines you can read for an item you can open. */
  conversationsForItem(type: string, id: string): Promise<ChatItemConversation[]>;
  /** The decisions an item shows to this reader (CV-14, CH52). */
  decisionsForItem(type: string, id: string): Promise<ChatItemDecision[]>;
  /** The tasks, notes and events made from these messages ("Became a task"). */
  madeFrom(messageIds: readonly string[]): Promise<ChatMadeFrom[]>;

  // ── Link previews (CF-7; throw on failure) ──
  /** The previews of messages' first outside links (Edge Function `chat-link-preview`).
   *  `base` is the Supabase URL the answer's signed image paths go after. */
  linkPreviews(
    items: readonly { messageId: string; url: string }[],
  ): Promise<{ previews: Record<string, unknown>; limited: string[]; base: string }>;
  /** Removes your own message's preview, for everyone. */
  removeLinkPreview(messageId: string): Promise<void>;
  /**
   * "Make a note" (CF-11, call 22): a note in your Notes Inbox from messages of
   * one conversation you read, with the content built here, linked
   * `spawned-from` the first of them. Private to you when the conversation is
   * private. A retry with the same `noteId` returns that note (`created` false).
   */
  makeNote(
    input: ChatMakeNoteInput,
  ): Promise<{ id: string; workspaceId: string; created: boolean }>;
};

/** What {@link ChatRuntime.makeNote} stores: the note's id, title and built doc. */
export type ChatMakeNoteInput = {
  noteId: string;
  messageIds: readonly string[];
  title: string;
  docStateB64: string;
  bodyText: string;
  bodyMd: string;
};

/** A message as a reference (chat_message_refs): no words when it's deleted. */
export type ChatMessageRef = {
  id: string;
  workspaceId: string;
  channelId: string;
  channelKind: ChatChannelKind;
  /** Null for a direct message. */
  channelName: string | null;
  channelPrivate: boolean;
  parentId: string | null;
  authorId: string | null;
  authorKind: string | null;
  authorLabel: string | null;
  /** ANW-3: the D.I. it was written as (`authorLabel` is its name); null when deleted. */
  diId?: string | null;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  excerpt: string | null;
};

/** One line of an item's conversations (chat_conversations_for_item): a
 *  "Mentioned in" line, or a conversation linked to it (CV-13). */
export type ChatItemConversation = {
  channelId: string;
  workspaceId: string;
  channelKind: ChatChannelKind;
  channelName: string | null;
  channelPrivate: boolean;
  relation: Extract<RelationKind, "mentions" | "conversation-of">;
  since: string;
  /** Your unread messages in a linked conversation (0 when you aren't in it). */
  unread: number;
  archived: boolean;
};

/**
 * A decision shown on an item ("Decided with Mike · Oct 12: …", CV-14): from a
 * conversation linked to the item, or one whose decision refers to it. Only
 * conversations the reader can read.
 */
export type ChatItemDecision = {
  messageId: string;
  /** Its chain's root when it's a reply (opens the chain beside the conversation). */
  parentId: string | null;
  channelId: string;
  workspaceId: string;
  channelKind: ChatChannelKind;
  /** Null for a direct message. */
  channelName: string | null;
  /** A direct message's other people, by name (empty for a channel). */
  withNames: string[];
  decisionAt: string;
  /** The stored-form excerpt (`format_version` 2). */
  excerpt: string;
  createdAt: string;
};

/** An item made from a message (a `spawned-from` link to it). */
export type ChatMadeFrom = { messageId: string; type: string; id: string; createdAt: string };

/** Your chat settings. `reactionRow` null = Moduo's six (CH16a). */
export type UserChatPrefs = {
  reactionRow: string[] | null;
  showOnline: boolean;
  showFocusTask: boolean;
  noticeShowText: boolean;
  emailWhenAway: boolean;
};
