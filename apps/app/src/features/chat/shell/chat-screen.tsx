// Chat's screen (specs/chat-v2.md §2–§3, §12, prototype frames 1, 3–7), on
// the v2 store (CV-3). Three panels, nothing else (Tasks 48b): left =
// conversations, centre = the open conversation (or Browse channels), right =
// the panel's views (Details, Reply chains; Files with CV-9) with its
// "← item" stack (a person, a message in context, a reply chain). The page
// (`routes/pages/chat-page.tsx`) is a thin adapter for `/chat?c=&m=&t=&view=`.
//
// Page-level keys: ⌥↑ / ⌥↓ previous / next conversation, ⌥⇧↑ / ⌥⇧↓ previous /
// next unread one.

import type { WorkspaceRole } from "@contracts/vocabularies";
import { CornerUpLeft, Loader2, MessageSquareText, MessagesSquare, User, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "sonner";

import { onCreateNew } from "@/components/app/create-events";
import { FeaturePanelsShell } from "@/components/app/feature-panels-shell";
import { type PanelItem, RightPanel, usePanelStack } from "@/components/app/right-panel";
import { onSearchRequest } from "@/components/app/search-events";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useAnw } from "@/features/anw/use-anw";
import { dragHasFiles, filesFromDataTransfer } from "@/features/attachments/files";
import { dispatchLayoutPanelsSet, readFeaturePanelState } from "@/features/layout/panel-events";
import { dispatchOpenSettings } from "@/features/settings/settings-events";
import { dispatchOpenCapture } from "@/lib/capture-open";
import type { ModuoRuntime } from "@/lib/runtime.types";
import {
  composerHoldLine,
  nowLine,
  type PresenceState,
  presenceStateOf,
} from "@/lib/statuses/model";
import { usePeopleNow } from "@/lib/statuses/store";
import { useTimeRegion } from "@/lib/time-region";

import { useAppHotkeys } from "../../../lib/hotkeys";
import { publicConfig } from "../../../lib/public-config";
import { catchupStoreFor } from "../catchup/catchup-store";
import { useCatchupScreen } from "../catchup/catchup-view";
import { LaterDialog } from "../catchup/later-dialog";
import { laterHint } from "../catchup/later-times";
import {
  chainGroups,
  type ChainRights,
  chainsStamp,
  excerptOf,
  mayAttach,
  mayWrap,
  replyToChoices,
} from "../chains";
import { ChatComposer, type ChatComposerHandle } from "../composer/chat-composer";
import { CHANNEL_REFUSED_COPY } from "../composer/grammar";
import { ReplyToDialog, WrapUpDialog } from "../dialogs/chain-dialogs";
import {
  AddPeopleDialog,
  ConfirmDialog,
  EditChannelDialog,
  makePrivateCopy,
  RecentlyDeletedDialog,
} from "../dialogs/channel-dialogs";
import { type MoveStep, moveTargets, MoveToDialog } from "../dialogs/move-dialog";
import { NewConversationDialog } from "../dialogs/new-conversation-dialog";
import { CustomEmojiProvider } from "../emoji/context";
import { noteEmojiUse } from "../emoji/frequent";
import { useComposerFiles } from "../files/composer-files";
import { FilesView } from "../files/files-view";
import { MessageFiles } from "../files/message-files";
import { hasSendableFiles } from "../files/model";
import { ChatSearchView } from "../find/chat-search-view";
import { FindBar } from "../find/find-bar";
import type { SearchParams } from "../find/model";
import { inFilterConversations, rememberSearch, reopenSearch } from "../find/model";
import { captureDestination, useLinkFilesHere } from "../linking";
import { mentionsOf, parseStored } from "../markup-v2";
import type {
  ChatChannel,
  ChatMessage,
  ChatNotifyLevel,
  ChatPerson,
  ChatScheduledMessage,
  ChatSearchHit,
} from "../model";
import { ChainItem } from "../panel/chain-item";
import { detailsStamp } from "../panel/details-model";
import { DetailsView } from "../panel/details-view";
import { ChannelLinkSection, LinkChip } from "../panel/link-section";
import { MessageInContext } from "../panel/message-in-context";
import { PersonCard } from "../panel/person-card";
import { ReplyChainsView } from "../panel/reply-chains-view";
import { useConversationDetails } from "../panel/use-conversation-details";
import { useReplyChains } from "../panel/use-reply-chains";
import { ScheduledRows } from "../schedule/scheduled-rows";
import { useScheduled } from "../schedule/scheduled-store";
import {
  chatTypingStore,
  useChatPresence,
  useChatSnapshot,
  useChatStore,
  useChatTypingSnapshot,
} from "../store/react";
import type { ChatWindow, ChatWriteResult } from "../store/store";
import { MadeFromScope, useMadeFrom } from "../stream/made-from";
import { MessageStream, type MessageStreamHandle } from "../stream/message-stream";
import { authorName, viaKey } from "../stream/rows";
import { readThroughHidden, wrappedReplyIds } from "../timeline";
import { hideAnwRoom } from "./anw-room";
import { BrowseChannels } from "./browse-channels";
import { useChainFocus } from "./chain-focus";
import { ChatSidebar, useCollapsedSections } from "./chat-sidebar";
import { composerLine, newestPost } from "./composer-state";
import { ComposerLineView, ConversationStart, HoldLine, OfflineLine } from "./conversation-states";
import { ConversationToolbar } from "./conversation-toolbar";
import { buildChatSidebar, conversationTitle, dmPeople, sidebarOrder } from "./sidebar-model";
import { wordsOf, wordsOfMany } from "./task-words";
import {
  managesChannel,
  mergePeople,
  personPosts,
  rightsFrom,
  useChannelManagers,
  useChatCapsRows,
} from "./use-chat-rights";

/** "Deleted · Undo" stays this long; then the server deletes (§6 #10). */
const DELETE_UNDO_MS = 8000;
/** "Wrapped up · Undo" stays this long (§5). */
const WRAP_UNDO_MS = 8000;

const EMPTY_WINDOW: ChatWindow = {
  rows: [],
  hasOlder: false,
  hasNewer: false,
  loading: true,
  loaded: false,
  newAfter: null,
  target: null,
};

/** Someone in the workspace, as the composer's @ and the names read them. */
export type ChatScreenPerson = ChatPerson;

/** What the right panel's "← item" stack holds (spec #10): items, not views. */
type ChatPanelEntry =
  | { key: string; type: "person"; id: string }
  | { key: string; type: "message"; id: string; channelId: string; author: string }
  | { key: string; type: "chain"; id: string };

function typingLine(names: string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

function webOrigin(): string {
  const configured = publicConfig().webOrigin.replace(/\/+$/, "");
  return configured || window.location.origin;
}

/** How long "Moved to …" offers Undo (the op accepts it for 10 s). */
const MOVE_UNDO_MS = 8_000;

function failed(res: ChatWriteResult, fallback: string): boolean {
  if (res.ok) return false;
  toast(res.offline ? "Offline" : res.message || fallback);
  return true;
}

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

export type ChatScreenProps = {
  runtime: ModuoRuntime | null;
  userId: string | null;
  workspaceId: string | null;
  workspaceName: string | null;
  role: WorkspaceRole | null;
  /** Chat is view-only for your role. */
  readOnly: boolean;
  /** Everyone in the workspace (the composer's @, names of people not in chat yet). */
  members: readonly ChatPerson[];
  /** The owner's name, for the paused line. */
  ownerName: string | null;
  /** The conversation the link names (`c`). */
  conversationId: string | null;
  /** A message the link names (`m`): the stream lands on it. */
  messageId: string | null;
  /** A reply chain the link names (`t`): it opens on the right (CV-12). */
  chainId?: string | null;
  /** The centre shows Browse channels (`view=browse`). */
  browsing?: boolean;
  /** Catch up is the page's mode (`view=catchup`, CV-11). */
  catchup?: boolean;
  /** Open Catch up (the left panel's row). */
  onOpenCatchup?: () => void;
  /** Leave Catch up (Esc). */
  onLeaveCatchup?: () => void;
  /** Open Browse channels. */
  onBrowse?: () => void;
  /** The centre shows Chat's Search with these words and filters (`view=search`, CV-19). */
  search?: SearchParams | null;
  /** Open Chat's Search, or change its words and filters (`replace` while typing). */
  onSearch?: (params: SearchParams, opts?: { replace?: boolean }) => void;
  /** Open a conversation (null: none named, so Chat lands on General). */
  onOpen: (
    conversationId: string | null,
    /** `chainId`: a reply chain's root (the link's `t`: it opens on the right). */
    opts?: { messageId?: string; chainId?: string; replace?: boolean },
  ) => void;
};

export function ChatScreen({
  runtime,
  userId,
  workspaceId,
  workspaceName,
  role,
  readOnly,
  members,
  ownerName,
  conversationId,
  messageId,
  chainId = null,
  browsing = false,
  catchup = false,
  onOpen,
  onBrowse,
  search = null,
  onSearch,
  onOpenCatchup,
  onLeaveCatchup,
}: ChatScreenProps) {
  const selfId = userId ?? "";
  const store = useChatStore(runtime, userId, workspaceId);
  const rawSnap = useChatSnapshot(store);
  // ANW-7: the D.I. channel is hidden while ANW is off.
  const anwOn = useAnw().enabled;
  const snap = useMemo(() => hideAnwRoom(rawSnap, anwOn), [rawSnap, anwOn]);
  const ready = snap.status === "ready";
  const presence = useChatPresence(workspaceId, userId, ready);
  const typingStore = useMemo(
    () => (runtime && userId ? chatTypingStore(runtime, userId) : null),
    [runtime, userId],
  );
  const typing = useChatTypingSnapshot(typingStore);
  const capsRows = useChatCapsRows(workspaceId);
  const rights = rightsFrom(capsRows, role, readOnly);

  // ── people ────────────────────────────────────────────────────────────────
  const peopleById = useMemo(
    () => mergePeople(members, Object.values(snap.people)),
    [members, snap.people],
  );
  const personOf = useCallback((id: string) => peopleById[id], [peopleById]);
  // Only someone whose role posts can be made a manager (the server's rule).
  const canBeManager = useCallback(
    (id: string) => personPosts(capsRows, peopleById[id]),
    [capsRows, peopleById],
  );
  const people = useMemo(
    () =>
      Object.values(peopleById)
        .filter((p) => !p.former)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [peopleById],
  );
  const online = useCallback((id: string) => presence.online.has(id), [presence.online]);
  // CV-17: the shapes and "now" lines from presence plus chat_now.
  const peopleNow = usePeopleNow(userId, workspaceId);
  const nowOf = useCallback((id: string) => peopleNow.people.get(id), [peopleNow.people]);
  const stateOf = useCallback(
    (id: string): PresenceState => {
      const n = peopleNow.people.get(id);
      return presenceStateOf({
        online: presence.online.has(id),
        away: presence.away.has(id),
        dnd: n?.dnd,
        focusing: n?.focusing,
      });
    },
    [peopleNow.people, presence.online, presence.away],
  );
  const statusOf = useCallback(
    (id: string) => nowLine(peopleNow.people.get(id), stateOf(id)),
    [peopleNow.people, stateOf],
  );

  // ── the left panel ────────────────────────────────────────────────────────
  const model = useMemo(
    () =>
      buildChatSidebar({
        channels: snap.channels,
        mine: snap.mine,
        unread: snap.unread,
        selfId,
        personOf,
      }),
    [snap.channels, snap.mine, snap.unread, selfId, personOf],
  );
  const [collapsed, toggleSection] = useCollapsedSections();

  // ── search (CV-19) ──────────────────────────────────────────────────────────
  // The bottom bar's Search opens Chat's Search while Chat is open (⌘K stays ⌘K),
  // with the words and filters it last had.
  const searchNow = useRef(search);
  searchNow.current = search;
  useEffect(() => {
    if (userId && workspaceId && search) rememberSearch(userId, workspaceId, search);
  }, [userId, workspaceId, search]);
  useEffect(() => {
    if (!onSearch) return;
    return onSearchRequest(() => {
      onSearch(reopenSearch(userId, workspaceId, searchNow.current));
      return true;
    });
  }, [onSearch, userId, workspaceId]);
  // "In": every conversation you can read (the store holds only those), starred,
  // unjoined public and archived ones included.
  const searchConversations = useMemo(
    () =>
      inFilterConversations(snap.channels, (id) => {
        const c = snap.channels[id];
        return c ? conversationTitle(c, selfId, personOf) : "";
      }),
    [snap.channels, selfId, personOf],
  );
  const hitConversation = useCallback(
    (hit: ChatSearchHit) => {
      const known = snap.channels[hit.channelId];
      if (known) return conversationTitle(known, selfId, personOf);
      return hit.channelName ?? "Direct message";
    },
    [snap.channels, selfId, personOf],
  );
  // Each "go to this message" from inside Chat: the same message again (the
  // link unchanged) still lands, scrolls and lights up.
  const [jumpNonce, bumpNonce] = useReducer((n: number) => n + 1, 0);
  // The jump asked for, until the link names it: the router updates the link
  // in a transition, after the nonce, so the landing waits rather than land
  // again on the link's previous message.
  const pendingJump = useRef<{ id: string; from: string | null } | null>(null);
  const linkMessage = useRef(messageId);
  linkMessage.current = messageId;
  const linkConversation = useRef(conversationId);
  linkConversation.current = conversationId;
  // `openChain` is declared further down; the landing reaches it through this.
  const openChainLater = useRef<((rootId: string, replyId?: string) => void) | null>(null);
  const bumpJump = useCallback((id: string) => {
    pendingJump.current = { id, from: linkMessage.current };
    bumpNonce();
  }, []);
  const openHit = useCallback(
    (hit: ChatSearchHit, replace = false) => {
      bumpJump(hit.messageId);
      onOpen(hit.channelId, {
        messageId: hit.messageId,
        ...(hit.parentId ? { chainId: hit.parentId } : {}),
        replace,
      });
    },
    [onOpen, bumpJump],
  );
  // A conversation's own Search: the find bar under its toolbar (frame 2 "find").
  const [finding, setFinding] = useState(false);
  // A new conversation closes it.
  useEffect(() => setFinding(false), [conversationId]);
  const ordered = useMemo(() => sidebarOrder(model, collapsed), [model, collapsed]);

  const channel = conversationId ? snap.channels[conversationId] : undefined;
  const member = conversationId ? snap.mine[conversationId] : undefined;
  const streamWin = conversationId ? snap.windows[conversationId] : undefined;
  const managers = useChannelManagers(
    channel?.id ?? null,
    channel?.kind ?? null,
    channel?.rosterAt ?? null,
  );
  // A manager in effect (in it, a role that posts) or an admin; someone demoted loses it at once.
  const { canManage: managesIt, isManager } = managesChannel({
    selfId,
    managers,
    inChannel: !!member,
    rights,
  });
  const canManage = !!channel && managesIt;
  // An announcement channel's line waits for its managers (a manager never sees "Only managers post").
  const managersPending = managers === null && !!channel?.managersOnly;

  // ── landing ───────────────────────────────────────────────────────────────
  // No conversation named: General (or the first one in the panel).
  useEffect(() => {
    if (!ready || conversationId || browsing || catchup || search) return;
    const general = Object.values(snap.channels).find((c) => c.isDefault && !c.archivedAt);
    const first = general ?? ordered[0]?.channel;
    if (first) onOpen(first.id, { replace: true });
  }, [ready, conversationId, browsing, catchup, search, snap.channels, ordered, onOpen]);

  // Open once per conversation (re-opening would drop a window around a linked message).
  const known = !!conversationId && !!snap.channels[conversationId];
  useEffect(() => {
    if (store && ready && conversationId && known) void store.open(conversationId);
  }, [store, ready, conversationId, known]);

  // Leaving Chat closes the open conversation, so coming back counts as a return (the "New" pill).
  useEffect(() => () => store?.close(), [store]);

  // A message named by the link: drawn already, the stream brings it into view
  // and lights it; else the window loads around it. Keyed on each jump, so the
  // same message twice lands twice.
  const landed = useRef<string | null>(null);
  useEffect(() => {
    if (!store || !ready || !conversationId || !messageId || !streamWin?.loaded) return;
    const pending = pendingJump.current;
    if (pending) {
      // Still the old link (the new one is on its way): wait for it.
      if (pending.id !== messageId && pending.from === messageId) return;
      pendingJump.current = null;
    }
    const key = `${conversationId}|${messageId}|${jumpNonce}`;
    if (landed.current === key) return;
    landed.current = key;
    const load = () =>
      void store.openAt(conversationId, messageId).then((at) => {
        if (!at) toast("That message isn't available.");
      });
    const held = streamWin.rows.find((m) => m.id === messageId);
    if (!held) {
      load();
      return;
    }
    // After the stream has laid out (and made its own first move to the end).
    requestAnimationFrame(() => {
      // Moved on before the frame (another conversation or message): not ours.
      if (linkConversation.current !== conversationId || linkMessage.current !== messageId) return;
      if (streamRef.current?.jumpTo(messageId)) return;
      // Held but not drawn: a wrapped chain's reply opens in its chain (the
      // link's `t` does that already); the row past the window's edge loads
      // the window around it.
      if (held.parentId) {
        if (!chainId) openChainLater.current?.(held.parentId, messageId);
      } else load();
    });
  }, [store, ready, conversationId, messageId, streamWin, jumpNonce, chainId]);

  // Who's typing: join the open conversation's topic only as a member (CV-1).
  useEffect(() => {
    if (!typingStore || !ready || !conversationId || !member) return;
    return typingStore.watch(conversationId);
  }, [typingStore, ready, conversationId, member]);

  // ── the right panel (CV-8b) ───────────────────────────────────────────────
  const [panelView, setPanelView] = useState("details");
  const panelStack = usePanelStack<ChatPanelEntry>();
  const clearPanelItems = panelStack.clear;
  // Another conversation: its own panel, from its view (items belong to the last one).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a switch of conversation is the trigger
  useEffect(() => clearPanelItems(), [conversationId]);
  const pushPanelItem = panelStack.push;
  const openInPanel = useCallback(
    (entry: ChatPanelEntry) => {
      pushPanelItem(entry);
      const state = readFeaturePanelState("chat");
      if (!state.right) dispatchLayoutPanelsSet({ feature: "chat", left: state.left, right: true });
    },
    [pushPanelItem],
  );
  const openPerson = useCallback(
    (id: string) => openInPanel({ key: `person:${id}`, type: "person", id }),
    [openInPanel],
  );
  const openMessageInPanel = useCallback(
    (m: ChatMessage) =>
      openInPanel({
        key: `message:${m.id}`,
        type: "message",
        id: m.id,
        channelId: m.channelId,
        author: authorName(m, m.authorId ? personOf(m.authorId) : undefined),
      }),
    [openInPanel, personOf],
  );
  // A chain opens at a reply only when opened for it (a link, a hit, a jump).
  const chainFocus = useChainFocus();
  const noteChainFocus = chainFocus.note;
  const openChain = useCallback(
    (rootId: string, replyId?: string | null) => {
      noteChainFocus(rootId, replyId);
      openInPanel({ key: `chain:${rootId}`, type: "chain", id: rootId });
    },
    [openInPanel, noteChainFocus],
  );
  openChainLater.current = openChain;
  const loadChain = useCallback((rootId: string) => void store?.openChain(rootId), [store]);
  const rowById = useCallback((id: string) => store?.rowById(id), [store]);
  // A link's chain (`t`) opens on the right once the conversation is there.
  const openedChain = useRef<string | null>(null);
  useEffect(() => {
    // The link let go of its chain: the same `t` opens it again later.
    if (!chainId) openedChain.current = null;
    if (!ready || !known || !chainId || openedChain.current === chainId) return;
    openedChain.current = chainId;
    openChain(chainId, messageId);
    // Let go of `t` once it's open, so the next link to this chain opens it again.
    if (conversationId)
      onOpen(conversationId, { messageId: messageId ?? undefined, replace: true });
  }, [ready, known, chainId, openChain, conversationId, messageId, onOpen]);
  const chainRoots = useReplyChains(
    runtime?.chat ?? null,
    channel?.id ?? null,
    chainsStamp(streamWin?.rows),
    rowById,
  );
  const chainList = useMemo(() => {
    if (!chainRoots) return null;
    const held = new Map<string, ChatMessage[]>();
    for (const m of streamWin?.rows ?? []) {
      if (!m.parentId) continue;
      const list = held.get(m.parentId) ?? [];
      list.push(m);
      held.set(m.parentId, list);
    }
    return chainGroups(chainRoots, {
      selfId,
      lastReadAt: member?.lastReadAt ?? null,
      repliesOf: (id) => held.get(id) ?? [],
    });
  }, [chainRoots, streamWin?.rows, selfId, member?.lastReadAt]);
  const details = useConversationDetails(
    runtime?.chat ?? null,
    workspaceId,
    channel?.id ?? null,
    [
      channel?.name,
      channel?.topic,
      channel?.archivedAt,
      channel?.isPrivate,
      channel?.managersOnly,
      channel?.rosterAt,
      member ? member.joinedAt : "-",
      detailsStamp(streamWin?.rows),
    ].join("|"),
  );

  // ── New conversation (⌘N, the bottom bar's +, the left panel's row) ───────
  const [newOpen, setNewOpen] = useState(false);
  // ── A manager's dialogs (CV-15) ─────────────────────────────────────────────
  const [lifecycleDialog, setLifecycleDialog] = useState<
    "add" | "edit" | "private" | "delete" | "deleted" | null
  >(null);
  const closeLifecycle = (open: boolean) => {
    if (!open) setLifecycleDialog(null);
  };
  const canStart = rights.canPost && !snap.paused;
  useEffect(
    () =>
      onCreateNew(() => {
        if (canStart) setNewOpen(true);
      }),
    [canStart],
  );

  // ── keyboard: ⌥↑/⌥↓ walk the conversations, ⌥⇧ only the unread ones ─────
  // Registry bindings in the "chat" scope (lib/hotkeys).
  const walk = (dir: 1 | -1, unreadOnly: boolean) => () => {
    if (document.querySelector("[role='dialog'], [role='menu']")) return false;
    const list = unreadOnly
      ? ordered.filter((r) => r.unread || r.channel.id === conversationId)
      : ordered;
    if (list.length === 0) return false;
    const i = list.findIndex((r) => r.channel.id === conversationId);
    const next = list[(i + dir + list.length) % list.length];
    if (next) onOpen(next.channel.id);
  };
  useAppHotkeys({
    "chat.prev": walk(-1, false),
    "chat.next": walk(1, false),
    "chat.prev-unread": walk(-1, true),
    "chat.next-unread": walk(1, true),
  });

  // ── writes ────────────────────────────────────────────────────────────────
  const [editingId, setEditingId] = useState<string | null>(null);
  // A switch of conversation is the trigger.
  useEffect(() => setEditingId(null), [conversationId]);

  const streamRef = useRef<MessageStreamHandle | null>(null);
  const composerRef = useRef<ChatComposerHandle | null>(null);
  // CV-9: the files going with the next message, and a message's files in the stream.
  const composerFiles = useComposerFiles({
    runtime,
    workspaceId,
    userId: selfId,
    channelId: conversationId ?? "",
  });
  const renderFiles = useCallback(
    (m: ChatMessage) => <MessageFiles message={m} runtime={runtime} />,
    [runtime],
  );
  // The stream's and the reply chain's reactions, Retry and Delete: one each.
  const reactTo = useCallback(
    (m: ChatMessage, key: string, on: boolean) => {
      if (!store || m.sendState) return;
      if (on) noteEmojiUse(selfId, [key]);
      void store.react(m.id, key, on).then((res) => failed(res, "Couldn't add the reaction."));
    },
    [store, selfId],
  );
  const retrySend = useCallback((m: ChatMessage) => store?.retry(m.id), [store]);
  const discardSend = useCallback((m: ChatMessage) => store?.discard(m.id), [store]);
  const filesStamp = (streamWin?.rows ?? [])
    .filter((r) => (r.fileCount ?? 0) > 0 && !r.deletedAt && !r.sendState)
    .map((r) => r.id)
    .join(",");
  const returnToComposer = useCallback((typed?: string) => {
    if (typed) composerRef.current?.insertText(typed);
    else composerRef.current?.focus();
  }, []);

  /** ↑ in an empty composer edits your last message; with none, it steps into the stream. */
  const editLast = useCallback(
    (items: ChatMessage[], skip: ReadonlySet<string>) => {
      const mine = [...items].reverse().find(
        (m) =>
          !skip.has(m.id) &&
          m.authorId === selfId &&
          // A post through your key (CV-21) is yours, but not one ↑ edits.
          m.authorKind === "user" &&
          m.kind !== "event" &&
          !m.deletedAt &&
          !m.sendState,
      );
      if (mine) setEditingId(mine.id);
      else streamRef.current?.focusLast();
    },
    [selfId],
  );

  // `@channel` from a role that may not mention everyone is sent as text; the
  // server decides (CV-2a) and the composer says so once the message is back.
  const [channelNote, setChannelNote] = useState<{ id: string; note: string | null } | null>(null);
  // A switch of conversation is the trigger.
  useEffect(() => setChannelNote(null), [conversationId]);
  useEffect(() => {
    if (!channelNote || channelNote.note) return;
    const row = store?.rowById(channelNote.id);
    if (row && !row.mentionsEveryone)
      setChannelNote({ ...channelNote, note: CHANNEL_REFUSED_COPY });
    else if (row) setChannelNote(null);
  });

  // Delete hides the message at once with "Deleted · Undo" for 8 s, no
  // confirm (§6 #10); the server deletes it when the toast's time is up.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const pendingDeletes = useRef(new Map<string, ChatMessage>());
  const unhide = useCallback((id: string) => {
    setHidden((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);
  const commitDelete = useCallback(
    (id: string) => {
      const message = pendingDeletes.current.get(id);
      if (!message || !store) return;
      pendingDeletes.current.delete(id);
      toast.dismiss(`chat-delete-${id}`);
      void store
        .remove(message.id)
        .then((res) => failed(res, "Couldn't delete the message."))
        .finally(() => unhide(id));
    },
    [store, unhide],
  );
  const commitRef = useRef(commitDelete);
  commitRef.current = commitDelete;
  // Leaving the page (or Chat) sends the deletes still waiting for their time.
  useEffect(() => {
    const flush = () => {
      for (const id of [...pendingDeletes.current.keys()]) commitRef.current(id);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const deleteWithUndo = useCallback(
    (m: ChatMessage) => {
      if (m.sendState) {
        store?.discard(m.id);
        return;
      }
      if (pendingDeletes.current.has(m.id)) return;
      setHidden((prev) => new Set(prev).add(m.id));
      pendingDeletes.current.set(m.id, m);
      toast("Deleted", {
        id: `chat-delete-${m.id}`,
        duration: DELETE_UNDO_MS,
        onAutoClose: () => commitRef.current(m.id),
        onDismiss: () => commitRef.current(m.id),
        action: {
          label: "Undo",
          onClick: () => {
            pendingDeletes.current.delete(m.id);
            unhide(m.id);
          },
        },
      });
    },
    [store, unhide],
  );

  // The multi-select's Delete (CV-16): one toast and one Undo for them all;
  // each is sent when the toast goes, like a single delete.
  const deleteManyWithUndo = useCallback(
    (ms: ChatMessage[]) => {
      const fresh = ms.filter((m) => !m.sendState && !pendingDeletes.current.has(m.id));
      if (fresh.length === 0) return;
      if (fresh.length === 1 && fresh[0]) {
        deleteWithUndo(fresh[0]);
        return;
      }
      setHidden((prev) => {
        const next = new Set(prev);
        for (const m of fresh) next.add(m.id);
        return next;
      });
      for (const m of fresh) pendingDeletes.current.set(m.id, m);
      const commitAll = () => {
        for (const m of fresh) commitRef.current(m.id);
      };
      toast(`Deleted ${fresh.length} messages`, {
        id: `chat-delete-many-${fresh[0]?.id}`,
        duration: DELETE_UNDO_MS,
        onAutoClose: commitAll,
        onDismiss: commitAll,
        action: {
          label: "Undo",
          onClick: () => {
            for (const m of fresh) {
              pendingDeletes.current.delete(m.id);
              unhide(m.id);
            }
          },
        },
      });
    },
    [deleteWithUndo, unhide],
  );

  // Move to… (CV-16): pick a conversation; the audience warning first when
  // people there couldn't read this one; then "Moved to …" with Undo for 8 s.
  const [moveFor, setMoveFor] = useState<ChatMessage[] | null>(null);
  const [moveStep, setMoveStep] = useState<MoveStep>({ step: "pick" });
  const [moveBusy, setMoveBusy] = useState(false);
  // A switch of conversation is the trigger.
  useEffect(() => setMoveFor(null), [conversationId]);
  const moveTargetsFor = useCallback(
    (query: string) =>
      moveTargets(
        Object.values(snap.channels),
        people,
        selfId,
        conversationId ?? "",
        new Set(Object.keys(snap.mine)),
        query,
      ),
    [snap.channels, snap.mine, people, selfId, conversationId],
  );
  const askMove = useCallback((ms: ChatMessage[]) => {
    if (ms.length === 0) return;
    setMoveStep({ step: "pick" });
    setMoveFor(ms);
  }, []);
  const runMove = useCallback(
    async (target: ChatChannel, title: string, confirm: boolean) => {
      const ms = moveFor;
      if (!store || !ms || moveBusy) return;
      setMoveBusy(true);
      const res = await store.moveMessages(
        ms.map((m) => m.id),
        target.id,
        confirm,
      );
      setMoveBusy(false);
      if (!res.ok) {
        toast(res.offline ? "Offline" : res.message || "Couldn't move the messages.");
        return;
      }
      const answer = res.answer;
      if (answer.status === "confirm") {
        setMoveStep({ step: "confirm", target, targetTitle: title, newly: answer.newly });
        return;
      }
      setMoveFor(null);
      if (answer.status !== "moved") return;
      toast(`Moved to ${title}`, {
        id: `chat-move-${answer.ids[0]}`,
        duration: MOVE_UNDO_MS,
        action: {
          label: "Undo",
          onClick: () =>
            void store.moveMessages(answer.ids, answer.from, false, true).then((r) => {
              if (!r.ok) toast(r.offline ? "Offline" : r.message || "Couldn't undo the move.");
              else if (r.answer.status !== "undone") toast("Couldn't undo the move.");
            }),
        },
      });
    },
    [store, moveFor, moveBusy],
  );

  // Wrapped-up chains: their replies leave the stream (a drawing rule, CV-12),
  // on the same path as the deletes inside their Undo.
  const streamHidden = useMemo(
    () => wrappedReplyIds(streamWin?.rows ?? [], rowById, hidden),
    [streamWin?.rows, rowById, hidden],
  );

  // Reply (R, the toolbar): the main box answers a message ("Replying to …").
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  // A switch of conversation is the trigger.
  useEffect(() => setReplyingTo(null), [conversationId]);

  // ── CF-8: Send later and your scheduled messages here ─────────────────────
  const { scheduled, rows: scheduledRows } = useScheduled(store, conversationId ?? null);
  const [editingScheduledId, setEditingScheduledId] = useState<string | null>(null);
  useEffect(() => setEditingScheduledId(null), [conversationId]);
  // One that went is in the stream now: never both.
  const scheduledHere = useMemo(() => {
    if (scheduledRows.length === 0) return scheduledRows;
    const sent = new Set((streamWin?.rows ?? []).map((r) => r.id));
    return scheduledRows.filter((s) => !sent.has(s.id));
  }, [scheduledRows, streamWin?.rows]);
  const sendLater = useCallback(
    async (body: string, at: string): Promise<boolean> => {
      if (!scheduled || !conversationId) return false;
      const res = await scheduled.schedule({
        channelId: conversationId,
        body,
        sendAt: at,
        replyToId: replyingTo?.id ?? null,
      });
      if (!res.ok) {
        toast(res.offline ? "You're offline. Send later needs a connection." : res.message);
        return false;
      }
      setReplyingTo(null);
      streamRef.current?.showLatest();
      return true;
    },
    [scheduled, conversationId, replyingTo],
  );
  const scheduledFailed = useCallback((res: ChatWriteResult, fallback: string) => {
    if (res.ok) return false;
    toast(res.offline ? "Offline" : res.message || fallback);
    return true;
  }, []);
  const sendScheduledNow = useCallback(
    (row: ChatScheduledMessage) => {
      void scheduled?.sendNow(row).then((res) => {
        if (!scheduledFailed(res, "Couldn't send it.")) streamRef.current?.showLatest();
      });
    },
    [scheduled, scheduledFailed],
  );
  const editScheduled = useCallback(
    (row: ChatScheduledMessage) => {
      if (!row.failedAt) {
        setEditingScheduledId(row.id);
        return;
      }
      // One that couldn't go comes back to the composer as a draft.
      if ((store?.draft(row.channelId) ?? "").trim()) {
        toast("Send or clear what you're writing first.");
        return;
      }
      composerRef.current?.restore(row.body);
      void scheduled?.cancel(row).then((res) => scheduledFailed(res, "Couldn't move it."));
    },
    [scheduled, scheduledFailed, store],
  );
  const cancelScheduled = useCallback(
    (row: ChatScheduledMessage) => {
      void scheduled?.cancel(row).then((res) => {
        if (scheduledFailed(res, "Couldn't cancel it.")) return;
        if ("gone" in res && res.gone) toast("It was already sent.");
      });
    },
    [scheduled, scheduledFailed],
  );

  // Wrap up ("Which reply settled it?") and Reply to… (CV-12).
  const [wrapFor, setWrapFor] = useState<string | null>(null);
  const [attachFor, setAttachFor] = useState<ChatMessage | null>(null);
  const askWrapUp = useCallback(
    (rootId: string) => {
      void store?.openChain(rootId);
      setWrapFor(rootId);
    },
    [store],
  );
  // Mark as decision / Unmark (CV-14): ⋯ and ⇧D in the stream, "Unmark" in a chain.
  const toggleDecision = useCallback(
    (m: ChatMessage) => {
      if (!store) return;
      const on = !m.decisionAt;
      void store.markDecision(m.id, on).then((res) => {
        if (!failed(res, "Couldn't update the decision.")) {
          toast(on ? "Marked as a decision" : "No longer a decision");
        }
      });
    },
    [store],
  );
  const wrapUp = useCallback(
    (rootId: string, settledId: string, markDecision: boolean) => {
      if (!store) return;
      setWrapFor(null);
      // "Also mark as decision" (CV-14): Undo takes back only a decision this wrap-up made
      // (the server tells them apart; the toast only reads it back).
      const prior =
        store.rowById(settledId) ??
        store.getSnapshot().chains[rootId]?.replies.find((r) => r.id === settledId);
      const newDecision = markDecision && !!prior && !prior.decisionAt;
      void store.wrapUp(rootId, settledId, markDecision).then((res) => {
        if (failed(res, "Couldn't wrap it up.")) return;
        toast(newDecision ? "Wrapped up, marked as a decision" : "Wrapped up", {
          id: `chat-wrap-${rootId}`,
          duration: WRAP_UNDO_MS,
          action: {
            label: "Undo",
            onClick: () =>
              // One op: the server takes back the decision this wrap-up made with it.
              void store.reopen(rootId).then((r) => failed(r, "Couldn't undo the wrap-up.")),
          },
        });
      });
    },
    [store],
  );
  const reopen = useCallback(
    (rootId: string) =>
      void store?.reopen(rootId).then((res) => {
        if (!failed(res, "Couldn't reopen it.")) toast("Reopened");
      }),
    [store],
  );

  // T / "Make a task": the app's capture opens as Task with the message's words (AC2.7).
  // With a removable "From: Sofia's message in Acme" chip that links the task
  // to the message, and "Became a task" under the message once made (CV-10).
  // The messages on screen: the stream's and the open reply chains' (a wrapped
  // chain's replies show only in the panel).
  const madeFromIds = useMemo(() => {
    const ids = new Set<string>();
    const take = (m: ChatMessage | null | undefined) => {
      if (m && !m.sendState && m.kind === "message") ids.add(m.id);
    };
    for (const m of streamWin?.rows ?? []) take(m);
    for (const chain of Object.values(snap.chains)) {
      if (chain.root?.channelId !== conversationId) continue;
      take(chain.root);
      for (const r of chain.replies) take(r);
    }
    return [...ids];
  }, [streamWin?.rows, snap.chains, conversationId]);
  const madeFrom = useMadeFrom(runtime?.chat ?? null, madeFromIds);
  const addMadeFrom = madeFrom.add;
  // A linked project you may add to is capture's destination (CV-13), else the Inbox.
  const filesHere = useLinkFilesHere(runtime?.chat ?? null, channel ?? null);
  const makeTaskWith = useCallback(
    (m: ChatMessage, words: string) => {
      const text = words.slice(0, 200);
      const chat = runtime?.chat;
      const from = snap.channels[m.channelId];
      dispatchOpenCapture({
        type: "task",
        draft: text,
        destination: captureDestination(from, filesHere && from?.id === channel?.id),
        source:
          chat && !m.sendState
            ? {
                kind: "message",
                label: messageSourceLabel(m, snap.channels[m.channelId], selfId, personOf),
                resolve: () => chat.registerMessage(m.id).catch(() => null),
              }
            : null,
        // Only a task carries the From link; the line drops one the server
        // never shows (the chip removed, a template, a failed link).
        onCreated: (ref) => {
          if (ref.type === "task") addMadeFrom(m.id, { type: ref.type, id: ref.id });
        },
      });
    },
    [runtime, snap.channels, selfId, personOf, addMadeFrom, filesHere, channel?.id],
  );
  const makeTaskFrom = useCallback((m: ChatMessage) => makeTaskWith(m, wordsOf(m)), [makeTaskWith]);
  // T on a multi-select (CV-16): one task with the picked messages' words in
  // order, From the first of them.
  const makeTaskFromMany = useCallback(
    (ms: ChatMessage[]) => {
      const first = ms[0];
      if (first) makeTaskWith(first, wordsOfMany(ms));
    },
    [makeTaskWith],
  );

  // ── Remind me (CV-11): a message's ⋯ / H, and `/remind` for the conversation ──
  const [remindFor, setRemindFor] = useState<{ messageId: string } | { channelId: string } | null>(
    null,
  );
  const remindRegion = useTimeRegion();
  const remind = useCallback(
    (target: { messageId: string } | { channelId: string }, at: string) => {
      setRemindFor(null);
      if (!store) return;
      void catchupStoreFor(store)
        .remind(target, at)
        .then((res) => {
          if (failed(res, "Couldn't set the reminder.")) return;
          const when = laterHint(
            new Date(at),
            new Date(),
            remindRegion.timeZone,
            remindRegion.hour12,
          );
          toast(`I'll bring it back to Catch up ${when}`);
        });
    },
    [store, remindRegion.timeZone, remindRegion.hour12],
  );

  // ── Catch up (CV-11): the page's mode ─────────────────────────────────────
  const catchupReplyRef = useRef<ChatComposerHandle | null>(null);
  const catchupUi = useCatchupScreen({
    active: catchup && ready,
    store,
    chat: runtime?.chat ?? null,
    channels: snap.channels,
    mine: snap.mine,
    unread: snap.unread,
    selfId,
    personOf,
    onPersonClick: undefined,
    onOpenConversation: (channelId, messageId) => {
      if (messageId) bumpJump(messageId);
      onOpen(channelId, messageId ? { messageId } : {});
    },
    onLeave: () => onLeaveCatchup?.(),
    onMakeTask: makeTaskFrom,
    // The panel may be opening: try for a few frames until the box is there.
    onFocusReply: () => {
      let tries = 0;
      const attempt = () => {
        if (catchupReplyRef.current) {
          catchupReplyRef.current.focus();
          return;
        }
        tries += 1;
        if (tries < 20) requestAnimationFrame(attempt);
      };
      attempt();
    },
    // A reply from Catch up joins the message's chain, like Reply in the stream.
    renderReply: (m) => {
      // The stream's rule (composerLine). Managers of an announcement channel
      // aren't loaded here, so its box stays hidden (Open conversation posts).
      const c = snap.channels[m.channelId];
      const canReply =
        !!c &&
        composerLine({
          channel: c,
          member: snap.mine[m.channelId],
          selfId,
          personOf,
          paused: snap.paused,
          isOwner: role === "owner",
          ownerName,
          canPost: rights.canPost,
          canManage: false,
          isManager: false,
        }) === null;
      if (!canReply) return null;
      const rootId = m.parentId ?? m.id;
      const who = authorName(m, m.authorId ? personOf(m.authorId) : undefined);
      return (
        <ChatComposer
          ref={catchupReplyRef}
          key={`catchup:${m.id}`}
          runtime={runtime}
          workspaceId={workspaceId}
          selfId={selfId}
          people={people}
          placeholder={`Reply to ${who}`}
          initial={store?.draft(m.channelId, rootId) ?? ""}
          onSend={(body) => {
            if (!store || !body.trim()) return false;
            store.send({ channelId: m.channelId, body, replyToId: rootId });
            toast("Replied");
            return true;
          }}
          onDraftChange={(stored) => store?.setDraft(m.channelId, rootId, stored)}
        />
      );
    },
  });

  const copyLink = useCallback((m: ChatMessage) => {
    const params = new URLSearchParams({ c: m.channelId, m: m.id });
    void navigator.clipboard
      ?.writeText(`${webOrigin()}/chat?${params.toString()}`)
      .then(() => toast("Link copied"))
      .catch(() => toast("Couldn't copy the link."));
  }, []);

  const openDmWith = useCallback(
    (ids: string[]) => {
      const others = ids.filter((id) => id !== selfId).slice(0, 8);
      if (!store || others.length === 0) return;
      void store
        .openDm(others)
        .then((c) => onOpen(c.id))
        .catch((err: unknown) => toast(errorText(err, "Couldn't open the conversation.")));
    },
    [store, selfId, onOpen],
  );

  // Reply privately (CH50): a direct message to the author with the post in
  // the draft, as its link (CV-10 draws it as a card), ready to add your words.
  const replyPrivately = useCallback(
    (m: ChatMessage) => {
      if (!store || !m.authorId || m.authorId === selfId) return;
      void store
        .openDm([m.authorId])
        .then((dm) => {
          const quote = `moduo://chat_message/${m.id} `;
          const draft = store.draft(dm.id);
          if (!draft.includes(quote.trim())) store.setDraft(dm.id, null, `${quote}${draft}`);
          onOpen(dm.id);
        })
        .catch((err: unknown) => toast(errorText(err, "Couldn't open the conversation.")));
    },
    [store, selfId, onOpen],
  );

  const markRead = useCallback(() => {
    if (!store || !conversationId) return;
    const rows = store.getSnapshot().windows[conversationId]?.rows ?? [];
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const m = rows[i];
      if (!m || m.sendState) continue;
      store.markSeen(conversationId, m.id);
      return;
    }
  }, [store, conversationId]);

  const guarded = useCallback(
    (run: () => Promise<unknown>, fallback: string) =>
      void run().catch((err: unknown) => toast(errorText(err, fallback))),
    [],
  );

  // ── render: before the store answers ──────────────────────────────────────
  if (!workspaceId || snap.status === "idle" || snap.status === "loading") {
    return (
      <FeaturePanelsShell
        feature="chat"
        hideRight
        center={
          <div className="grid h-full place-items-center text-muted-foreground">
            <Loader2 className="size-icon animate-spin" aria-label="Loading chat" />
          </div>
        }
      />
    );
  }
  if (snap.status === "error") {
    return (
      <FeaturePanelsShell
        feature="chat"
        hideRight
        center={
          <EmptyState
            icon={MessagesSquare}
            title="Chat couldn't load"
            description={snap.error ?? "Check your connection and try again."}
            action={
              <Button size="sm" onClick={() => void store?.sync("manual")}>
                Try again
              </Button>
            }
          />
        }
      />
    );
  }

  const left = (
    <ChatSidebar
      model={model}
      activeId={browsing || catchup || search ? null : conversationId}
      personOf={personOf}
      online={stateOf}
      collapsed={collapsed}
      onToggleSection={toggleSection}
      onOpen={(id) => onOpen(id)}
      onNewConversation={canStart ? () => setNewOpen(true) : undefined}
      onBrowse={onBrowse}
      catchupCurrent={catchup}
      onOpenCatchup={() => onOpenCatchup?.()}
      onRecentlyDeleted={
        rights.canPost && !snap.paused ? () => setLifecycleDialog("deleted") : undefined
      }
    />
  );

  // Who may wrap up and Reply to… (a mirror of the ops' rules; the server decides).
  // Role, plan and archive decide. "Manage any channel" works from outside a public
  // channel; a listed manager manages only while a member (the server's rule).
  // The chain's own box still needs the main box's rule.
  const chainManage =
    !!channel && (rights.manageAny || (!!member && (managers ?? []).includes(selfId)));
  const chainRights: ChainRights = {
    canPost: rights.canPost && (!channel?.managersOnly || chainManage),
    paused: snap.paused,
    canManage: chainManage,
    selfId,
  };
  // The box's line (why you can't write here, if you can't): one rule for both boxes.
  const composerRefusal = channel
    ? composerLine({
        channel,
        member,
        selfId,
        personOf,
        paused: snap.paused,
        isOwner: role === "owner",
        ownerName,
        canPost: rights.canPost,
        canManage,
        isManager,
      })
    : null;
  const canWriteHere = !!channel && composerRefusal === null && !managersPending;
  const canWrapUp = (root: ChatMessage) => !!channel && mayWrap(root, channel, chainRights);

  let center: React.ReactNode;
  if (search && onSearch) {
    center = (
      <ChatSearchView
        chat={runtime?.chat ?? null}
        workspaceId={workspaceId}
        params={search}
        onParamsChange={(next) => onSearch(next, { replace: true })}
        people={members}
        conversations={searchConversations}
        personOf={personOf}
        conversationLabel={hitConversation}
        onOpenHit={(hit) => openHit(hit)}
        onOpenPerson={(uid) => openDmWith([uid])}
        selfId={selfId}
      />
    );
  } else if (catchup) {
    center = catchupUi.center;
  } else if (browsing) {
    center = (
      <BrowseChannels
        chat={runtime?.chat ?? null}
        channels={snap.channels}
        mine={snap.mine}
        canJoin={!snap.paused}
        onNewChannel={
          canStart && (rights.createPublic || rights.createPrivate)
            ? () => setNewOpen(true)
            : undefined
        }
        onOpen={(id) => onOpen(id)}
        onJoin={async (id) => {
          try {
            await store?.join(id);
            onOpen(id);
          } catch (err) {
            toast(errorText(err, "Couldn't join the channel."));
          }
        }}
      />
    );
  } else if (!channel && conversationId && snap.fromDevice) {
    // The device copy may not hold a newer conversation yet: wait for the server.
    center = (
      <div className="grid h-full place-items-center text-muted-foreground">
        <Loader2 className="size-icon animate-spin" aria-label="Loading chat" />
      </div>
    );
  } else if (!channel) {
    // A link to a conversation this workspace doesn't hold: say so, don't bounce
    // (a notice from another workspace switches there; CV-6b's landing).
    center = conversationId ? (
      <EmptyState
        icon={MessagesSquare}
        title="That conversation isn't available"
        description="It may have been deleted, or you're not in it."
      />
    ) : (
      <EmptyState
        icon={MessagesSquare}
        title="No conversation open"
        description="Pick a conversation on the left."
      />
    );
  } else {
    const title = conversationTitle(channel, selfId, personOf);
    const others = channel.kind === "dm" ? dmPeople(channel, selfId) : [];
    // CV-17: a one-to-one direct message to someone on do not disturb.
    const other = others.length === 1 ? others[0]! : null;
    const holdLine = other
      ? composerHoldLine((personOf(other)?.name ?? "They").split(/\s+/)[0]!, nowOf(other))
      : null;
    const line = composerRefusal;
    const canWrite = canWriteHere;
    const typingNames = typing.entries
      .filter((t) => t.channelId === channel.id && t.parentId === null && t.userId !== selfId)
      .map((t) => personOf(t.userId)?.name ?? "Someone");
    const peopleCount =
      channel.kind === "dm"
        ? others.length + 1
        : (details.members?.length ?? (channel.isDefault ? members.length || null : null));
    // CV-9: files dropped anywhere on the conversation go to the composer.
    const takesDrop = !line && !managersPending && !!composerFiles;
    center = (
      <div
        className="flex h-full min-h-0 flex-col"
        data-conversation={channel.id}
        onDragOver={(e) => {
          if (!takesDrop || !dragHasFiles(e.dataTransfer)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(e) => {
          if (!takesDrop || !dragHasFiles(e.dataTransfer)) return;
          e.preventDefault();
          composerFiles?.add(filesFromDataTransfer(e.dataTransfer));
          composerRef.current?.focus();
        }}
      >
        <ConversationToolbar
          row={{ channel, people: others, title }}
          member={member}
          personOf={personOf}
          online={stateOf}
          statusText={
            channel.kind === "dm" && others.length === 1
              ? nowLine(nowOf(others[0]!), stateOf(others[0]!), new Date(), { task: true })
              : undefined
          }
          peopleCount={peopleCount}
          canManage={canManage}
          paused={snap.paused}
          linked={channel.link ? <LinkChip channel={channel} runtime={runtime} /> : undefined}
          onSearch={() => setFinding((v) => !v)}
          onPin={(starred) =>
            guarded(
              () => store?.setPrefs(channel.id, { starred }) ?? Promise.resolve(),
              "Couldn't pin it.",
            )
          }
          onNotify={(notifyLevel: ChatNotifyLevel) =>
            guarded(
              () => store?.setPrefs(channel.id, { notifyLevel }) ?? Promise.resolve(),
              "Couldn't save that setting.",
            )
          }
          onMarkRead={markRead}
          onLeave={() =>
            guarded(async () => {
              await store?.leave(channel.id);
              onOpen(null, { replace: true });
            }, "Couldn't leave the channel.")
          }
          onArchive={(archived) =>
            guarded(
              () => store?.archiveChannel(channel.id, archived) ?? Promise.resolve(),
              "Couldn't archive the channel.",
            )
          }
        />
        {finding && workspaceId ? (
          <FindBar
            chat={runtime?.chat ?? null}
            workspaceId={workspaceId}
            channelId={channel.id}
            onJump={(hit) => openHit(hit, true)}
            onClose={() => setFinding(false)}
            onSeeAll={(q) => onSearch?.({ q, in: channel.id })}
          />
        ) : null}
        <MadeFromScope value={madeFrom}>
          <MessageStream
            key={channel.id}
            ref={streamRef}
            conversationId={channel.id}
            window={streamWin ?? EMPTY_WINDOW}
            selfId={selfId}
            personOf={personOf}
            rowById={rowById}
            hidden={streamHidden}
            editingId={editingId}
            canWrite={canWrite}
            // Readers keep the message tools (AC10.9, §1 paused); the server decides each.
            canUseTools={!channel.archivedAt}
            intro={
              <ConversationStart
                channel={channel}
                title={title}
                people={others}
                personOf={personOf}
                workspaceName={workspaceName}
              />
            }
            tail={
              scheduledHere.length > 0 ? (
                <ScheduledRows
                  rows={scheduledHere}
                  self={personOf(selfId)}
                  selfName={personOf(selfId)?.name ?? "You"}
                  ctx={{ selfId, personOf, onPersonClick: openPerson }}
                  editingId={editingScheduledId}
                  renderEditor={(row) => (
                    <ChatComposer
                      mode="edit"
                      className="mt-0.5"
                      runtime={runtime}
                      workspaceId={workspaceId}
                      selfId={selfId}
                      people={people}
                      placeholder="Edit scheduled message"
                      initial={row.body}
                      autoFocus
                      onCancel={() => {
                        setEditingScheduledId(null);
                        returnToComposer();
                      }}
                      onSend={(body) => {
                        setEditingScheduledId(null);
                        returnToComposer();
                        void scheduled
                          ?.edit(row, body)
                          .then((res) => scheduledFailed(res, "Couldn't save it."));
                      }}
                    />
                  )}
                  onSendNow={sendScheduledNow}
                  onEdit={editScheduled}
                  onCancel={cancelScheduled}
                />
              ) : undefined
            }
            onLoadOlder={() => void store?.loadOlder(channel.id)}
            onLoadNewer={() => void store?.loadNewer(channel.id)}
            onJumpToLatest={() => void store?.jumpToLatest(channel.id)}
            onSeen={(id) =>
              store?.markSeen(
                channel.id,
                readThroughHidden(streamWin?.rows ?? [], id, streamHidden),
              )
            }
            onStartEdit={(m) => setEditingId(m.id)}
            renderEditor={(m) => (
              <ChatComposer
                mode="edit"
                className="mt-0.5"
                runtime={runtime}
                workspaceId={workspaceId}
                selfId={selfId}
                people={people}
                placeholder="Edit message"
                initial={m.body}
                autoFocus
                onCancel={() => {
                  setEditingId(null);
                  returnToComposer();
                }}
                onSend={(body) => {
                  setEditingId(null);
                  returnToComposer();
                  void store?.edit(m.id, body).then((res) => {
                    if (!res.ok) toast(res.offline ? "Offline" : res.message);
                  });
                }}
              />
            )}
            onDelete={deleteWithUndo}
            onReact={reactTo}
            onPin={(m) => {
              if (!store) return;
              const pinned = !m.pinnedAt;
              void store.pin(m.id, pinned).then((res) => {
                if (!failed(res, "Couldn't update the pin.")) {
                  toast(pinned ? "Pinned to the conversation" : "Unpinned");
                }
              });
            }}
            onDecision={toggleDecision}
            onTask={makeTaskFrom}
            onRemind={(m) => setRemindFor({ messageId: m.id })}
            onReplyPrivately={
              channel.kind === "channel" && channel.managersOnly && !isManager && rights.canPost
                ? replyPrivately
                : undefined
            }
            onCopyLink={copyLink}
            onMarkUnread={(m) => {
              void store
                ?.markUnread(m.channelId, m.id)
                .then((res) => failed(res, "Couldn't mark as unread."));
            }}
            onOpenChain={(m) => openChain(m.parentId ?? m.id)}
            onReply={(m) => {
              if (!canWrite) {
                openChain(m.parentId ?? m.id);
                return;
              }
              setReplyingTo(m);
              composerRef.current?.focus();
            }}
            onJumpTo={(m) => {
              // A reply of a wrapped chain isn't drawn: its chain opens instead.
              if (streamHidden.has(m.id)) {
                openChain(m.parentId ?? m.id, m.id);
                return;
              }
              if (streamRef.current?.jumpTo(m.id)) return;
              void store?.openAt(m.channelId, m.id).then((at) => {
                if (!at) toast("That message isn't available.");
              });
            }}
            wrapUpFor={(m) =>
              !m.parentId && m.replyCount > 0 && !m.wrappedAt && canWrapUp(m)
                ? () => askWrapUp(m.id)
                : undefined
            }
            replyToFor={(m) =>
              mayAttach(m, channel, chainRights) ? () => setAttachFor(m) : undefined
            }
            onRetry={retrySend}
            onDiscard={discardSend}
            onMoveMany={channel.archivedAt ? undefined : askMove}
            canMoveOthers={canManage}
            onTaskMany={makeTaskFromMany}
            onDeleteMany={deleteManyWithUndo}
            onPersonClick={openPerson}
            personPreview={(id) => (
              <PersonCard
                compact
                userId={id}
                person={personOf(id)}
                self={id === selfId}
                state={stateOf(id)}
                now={nowOf(id)}
                canMessage={canStart}
                onMessage={(uid) => openDmWith([uid])}
              />
            )}
            onReturnToComposer={returnToComposer}
            renderFiles={renderFiles}
          />
        </MadeFromScope>
        <div data-chat-composer className="shrink-0 px-3 pb-3">
          {snap.offline ? <OfflineLine /> : null}
          {holdLine ? <HoldLine text={holdLine} /> : null}
          {managersPending ? null : line ? (
            <ComposerLineView
              line={line}
              onUnarchive={() =>
                guarded(
                  () => store?.archiveChannel(channel.id, false) ?? Promise.resolve(),
                  "Couldn't unarchive the channel.",
                )
              }
              onChoosePlan={() => dispatchOpenSettings({ section: "billing" })}
              onReplyPrivately={(() => {
                // The newest post in view: Reply privately goes to its author with it in the draft (CH50).
                const post = newestPost(streamWin?.rows, selfId);
                if (post) return () => replyPrivately(post);
                const manager = managers?.find((id) => id !== selfId);
                return manager ? () => openDmWith([manager]) : undefined;
              })()}
              onJoin={() =>
                guarded(
                  () => store?.join(channel.id) ?? Promise.resolve(),
                  "Couldn't join the channel.",
                )
              }
            />
          ) : (
            <>
              <p
                className="h-5 truncate px-3 pt-0.5 text-xs text-muted-foreground"
                aria-live="polite"
              >
                {typingLine(typingNames)}
              </p>
              {replyingTo ? (
                <div
                  data-slot="replying-to"
                  className="flex h-(--row-h-sm) min-w-0 items-center gap-2 px-3 text-xs text-muted-foreground"
                >
                  <CornerUpLeft aria-hidden className="size-icon-xs shrink-0" />
                  <span className="shrink-0">
                    Replying to{" "}
                    <b className="font-medium text-foreground">
                      {authorName(
                        replyingTo,
                        replyingTo.authorId ? personOf(replyingTo.authorId) : undefined,
                      )}
                    </b>
                  </span>
                  <span className="min-w-0 flex-1 truncate">{excerptOf(replyingTo)}</span>
                  <button
                    type="button"
                    aria-label="Cancel reply"
                    className="shrink-0 rounded-sm p-0.5 hover:bg-state-hover hover:text-foreground"
                    onClick={() => {
                      setReplyingTo(null);
                      returnToComposer();
                    }}
                  >
                    <X aria-hidden className="size-icon-xs" />
                  </button>
                </div>
              ) : null}
              <ChatComposer
                key={channel.id}
                ref={composerRef}
                runtime={runtime}
                workspaceId={workspaceId}
                selfId={selfId}
                people={people}
                placeholder={`Message ${title}`}
                initial={store?.draft(channel.id) ?? ""}
                autoFocus
                note={channelNote?.note ?? null}
                files={composerFiles}
                onSend={(body) => {
                  if (!store) return false;
                  // CV-9: upload first, send after: the files went up under this id.
                  // Files that waited past the server's day are taken out first, with a line.
                  if (composerFiles?.dropStale()) return false;
                  const going = hasSendableFiles(composerFiles?.files);
                  if (!body.trim() && !going) return false;
                  const withFiles = composerFiles?.take() ?? null;
                  if (!body.trim() && !withFiles) return false;
                  const replyRoot = replyingTo ? (replyingTo.parentId ?? replyingTo.id) : null;
                  const id = store.send({
                    channelId: channel.id,
                    body,
                    replyToId: replyingTo?.id ?? null,
                    ...(withFiles ? { id: withFiles.id, files: withFiles.files } : {}),
                  });
                  setReplyingTo(null);
                  typingStore?.send(channel.id, replyRoot, true);
                  setChannelNote(mentionsOf(parseStored(body)).channel ? { id, note: null } : null);
                  streamRef.current?.showLatest();
                  return true;
                }}
                onSendLater={scheduled ? sendLater : undefined}
                onDraftChange={(stored) => store?.setDraft(channel.id, null, stored)}
                onTyping={(active) =>
                  typingStore?.send(
                    channel.id,
                    replyingTo ? (replyingTo.parentId ?? replyingTo.id) : null,
                    !active,
                  )
                }
                onRemind={() => setRemindFor({ channelId: channel.id })}
                onEditLast={() =>
                  editLast(
                    // The row past the window's edge isn't drawn; ids inside their Undo are gone.
                    (streamWin?.hasOlder ? streamWin.rows.slice(1) : streamWin?.rows) ?? [],
                    streamHidden,
                  )
                }
                onEscapeEmpty={() => {
                  // Esc first lets go of the reply, then steps into the stream.
                  if (replyingTo) setReplyingTo(null);
                  else streamRef.current?.focusLast();
                }}
              />
            </>
          )}
        </div>
      </div>
    );
  }

  // ── the right panel ───────────────────────────────────────────────────────
  const items: PanelItem[] = panelStack.stack.map((entry) => {
    if (entry.type === "person") {
      const person = personOf(entry.id);
      return {
        key: entry.key,
        title: person?.name ?? "Former member",
        icon: User,
        render: () => (
          <PersonCard
            userId={entry.id}
            person={person}
            self={entry.id === selfId}
            state={stateOf(entry.id)}
            now={nowOf(entry.id)}
            canMessage={canStart}
            onMessage={(uid) => openDmWith([uid])}
          />
        ),
      };
    }
    if (entry.type === "chain") {
      const chain = snap.chains[entry.id];
      const root = chain?.root;
      return {
        key: entry.key,
        title: "Reply chain",
        icon: MessagesSquare,
        render: () => (
          <MadeFromScope value={madeFrom}>
            <ChainItem
              chat={runtime?.chat ?? null}
              rootId={entry.id}
              chain={chain}
              selfId={selfId}
              personOf={personOf}
              onLoad={loadChain}
              onPersonClick={openPerson}
              // As in the stream: its files, reactions (in a live conversation
              // open here), and Retry / Delete on a reply that didn't go.
              renderFiles={renderFiles}
              focusId={chainFocus.focusFor(entry.id)}
              onReact={
                channel && !channel.archivedAt && root?.channelId === channel.id
                  ? reactTo
                  : undefined
              }
              onRetry={retrySend}
              onDiscard={discardSend}
              onWrapUp={root && canWrapUp(root) ? () => askWrapUp(entry.id) : undefined}
              onReopen={root && canWrapUp(root) ? () => reopen(entry.id) : undefined}
              onUnmarkDecision={
                channel && canWriteHere && root?.channelId === channel.id
                  ? toggleDecision
                  : undefined
              }
              renderComposer={
                channel && canWriteHere && root?.channelId === channel.id
                  ? (placeholder) => (
                      <ChatComposer
                        key={`chain:${entry.id}`}
                        runtime={runtime}
                        workspaceId={workspaceId}
                        selfId={selfId}
                        people={people}
                        placeholder={placeholder}
                        initial={store?.draft(channel.id, entry.id) ?? ""}
                        onSend={(body) => {
                          if (!store || !body.trim()) return false;
                          store.send({
                            channelId: channel.id,
                            body,
                            replyToId: entry.id,
                          });
                          typingStore?.send(channel.id, entry.id, true);
                          return true;
                        }}
                        onDraftChange={(stored) => store?.setDraft(channel.id, entry.id, stored)}
                        onTyping={(active) => typingStore?.send(channel.id, entry.id, !active)}
                        onEscapeEmpty={panelStack.back}
                      />
                    )
                  : undefined
              }
            />
          </MadeFromScope>
        ),
      };
    }
    return {
      key: entry.key,
      title: `Message from ${entry.author}`,
      icon: MessageSquareText,
      open: {
        label: "Open in conversation",
        onOpen: () => {
          panelStack.clear();
          bumpJump(entry.id);
          onOpen(entry.channelId, { messageId: entry.id });
        },
      },
      render: () => (
        <MessageInContext
          chat={runtime?.chat ?? null}
          messageId={entry.id}
          selfId={selfId}
          personOf={personOf}
          onPersonClick={openPerson}
        />
      ),
    };
  });
  const channelTitle = channel ? conversationTitle(channel, selfId, personOf) : "";
  const right = catchup ? (
    (catchupUi.right ?? undefined)
  ) : channel ? (
    <RightPanel
      module="chat"
      viewKeysInFields
      views={{
        details: () => (
          <DetailsView
            canBeManager={canBeManager}
            channel={channel}
            member={member ?? null}
            selfId={selfId}
            personOf={personOf}
            online={online}
            stateOf={stateOf}
            statusOf={statusOf}
            members={details.members}
            pinned={details.pinned}
            decisions={details.decisions}
            keyReaders={details.keyReaders}
            history={details.history}
            canArchive={
              channel.kind === "channel" &&
              canManage &&
              !snap.paused &&
              (!channel.isDefault || !!channel.archivedAt)
            }
            managers={managers}
            canManage={canManage && !snap.paused}
            canAddPeople={
              !snap.paused &&
              (channel.isPrivate ? canManage : rights.canPost && (canManage || !!member))
            }
            onAddPeople={() => setLifecycleDialog("add")}
            onRemovePerson={(userId) =>
              guarded(async () => {
                await store?.removeMember(channel.id, userId);
                toast(`Removed ${personOf(userId)?.name ?? "them"} from ${channelTitle}`);
              }, "Couldn't remove them.")
            }
            onSetManager={(userId, on) =>
              guarded(
                () => store?.setManager(channel.id, userId, on) ?? Promise.resolve(),
                "Couldn't change the managers.",
              )
            }
            onSetAnnouncement={(on) =>
              guarded(
                () => store?.setAnnouncement(channel.id, on) ?? Promise.resolve(),
                "Couldn't change who posts.",
              )
            }
            onMakePrivate={() => setLifecycleDialog("private")}
            onEditChannel={() => setLifecycleDialog("edit")}
            onDelete={channel.isDefault ? undefined : () => setLifecycleDialog("delete")}
            onNotify={(notifyLevel) =>
              guarded(
                () => store?.setPrefs(channel.id, { notifyLevel }) ?? Promise.resolve(),
                "Couldn't save that setting.",
              )
            }
            onPinToSidebar={(starred) =>
              guarded(
                () => store?.setPrefs(channel.id, { starred }) ?? Promise.resolve(),
                "Couldn't pin it.",
              )
            }
            onArchive={(archived) =>
              guarded(
                () => store?.archiveChannel(channel.id, archived) ?? Promise.resolve(),
                "Couldn't archive the channel.",
              )
            }
            onLeave={() =>
              guarded(async () => {
                await store?.leave(channel.id);
                onOpen(null, { replace: true });
              }, "Couldn't leave the channel.")
            }
            onOpenPerson={openPerson}
            onOpenMessage={openMessageInPanel}
            chains={chainList}
            onOpenChain={(root) => openChain(root.id)}
            linkSection={
              <ChannelLinkSection
                key={channel.id}
                channel={channel}
                runtime={runtime}
                canLink={
                  !!member &&
                  rights.canPost &&
                  (!channel.managersOnly || canManage) &&
                  !channel.archivedAt &&
                  !snap.paused
                }
                canAddPeople={
                  !channel.archivedAt &&
                  !snap.paused &&
                  (channel.isPrivate ? canManage : rights.canPost)
                }
                memberIds={new Set((details.members ?? []).map((m) => m.userId))}
                onLink={(link) => store?.linkChannel(channel.id, link) ?? Promise.resolve()}
                onAddPeople={(ids) => store?.addMembers(channel.id, ids) ?? Promise.resolve()}
              />
            }
          />
        ),
        chains: () => (
          <ReplyChainsView
            groups={chainList}
            selfId={selfId}
            personOf={personOf}
            rowById={rowById}
            onOpen={(root) => openChain(root.id)}
          />
        ),
        files: () => (
          <FilesView
            runtime={runtime}
            channelId={channel.id}
            selfId={selfId}
            personOf={personOf}
            refreshKey={filesStamp}
          />
        ),
      }}
      activeId={panelView}
      onChange={setPanelView}
      items={items}
      onBack={panelStack.back}
      onClearItems={panelStack.clear}
    />
  ) : undefined;

  const wrapReplies = (wrapFor ? snap.chains[wrapFor]?.replies : undefined)?.filter(
    (r) => !r.deletedAt && !r.sendState,
  );

  return (
    <CustomEmojiProvider workspaceId={workspaceId} canAdd={rights.addEmoji && !snap.paused}>
      <FeaturePanelsShell
        feature="chat"
        hideRight={!right}
        left={left}
        flushCenter
        center={center}
        right={right}
      />
      <WrapUpDialog
        open={!!wrapFor}
        onOpenChange={(open) => {
          if (!open) setWrapFor(null);
        }}
        replies={wrapReplies ?? []}
        loaded={!!wrapFor && !!snap.chains[wrapFor]?.loaded}
        linked={!!channel?.link}
        canDecide={canWriteHere}
        personOf={personOf}
        onConfirm={(settledId, markDecision) => wrapFor && wrapUp(wrapFor, settledId, markDecision)}
      />
      <ReplyToDialog
        open={!!attachFor}
        onOpenChange={(open) => {
          if (!open) setAttachFor(null);
        }}
        choices={
          attachFor
            ? replyToChoices(
                attachFor,
                // Only what the stream draws (no wrapped replies, no deletes inside their Undo).
                (streamWin?.rows ?? []).filter((m) => !streamHidden.has(m.id)),
              )
            : []
        }
        personOf={personOf}
        onPick={(target) => {
          const m = attachFor;
          setAttachFor(null);
          if (!store || !m) return;
          void store.attachToChain(m.id, target.id).then((res) => {
            if (!failed(res, "Couldn't add it to the chain.")) toast("Added to the chain");
          });
        }}
      />
      <MoveToDialog
        open={!!moveFor}
        onOpenChange={(open) => {
          if (!open) setMoveFor(null);
        }}
        count={moveFor?.length ?? 0}
        sourceTitle={channel ? conversationTitle(channel, selfId, personOf) : ""}
        targets={moveTargetsFor}
        step={moveStep}
        busy={moveBusy}
        onPick={(target, title) => void runMove(target, title, false)}
        onConfirm={() => {
          if (moveStep.step === "confirm") {
            void runMove(moveStep.target, moveStep.targetTitle, true);
          }
        }}
      />
      <NewConversationDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        selfId={selfId}
        people={people}
        canCreatePublic={rights.createPublic}
        canCreatePrivate={rights.createPrivate}
        onCreateChannel={async (input) => {
          if (!store) return;
          const created = await store.createChannel(input);
          onOpen(created.id);
        }}
        onOpenDm={async (userIds) => {
          if (!store) return;
          const dm = await store.openDm(userIds);
          onOpen(dm.id);
        }}
        onCaptureNote={() => dispatchOpenCapture({ type: "note" })}
        onBrowse={() => onBrowse?.()}
        runtime={runtime}
        workspaceId={workspaceId}
      />
      {catchupUi.dialogs}
      <LaterDialog
        open={!!remindFor}
        title={
          remindFor && "channelId" in remindFor
            ? "Remind me about this conversation"
            : "Remind me about this message"
        }
        description="It comes back to the top of Catch up at that time, with one notice."
        onPick={(at) => remindFor && remind(remindFor, at)}
        onClose={() => setRemindFor(null)}
      />
      {channel && channel.kind === "channel" ? (
        <>
          <AddPeopleDialog
            open={lifecycleDialog === "add"}
            onOpenChange={closeLifecycle}
            channelName={channelTitle}
            people={people.filter(
              (p) => !(details.members ?? []).some((m) => m.userId === p.userId),
            )}
            onAdd={async (ids) => {
              const added = (await store?.addMembers(channel.id, ids)) ?? 0;
              // The server skips anyone already in it or no longer in the workspace,
              // and (for someone who isn't a manager) anyone a manager removed.
              if (added < ids.length) {
                const why = canManage
                  ? "the rest are already in it or have left the workspace."
                  : "only a manager can add back someone who was removed.";
                toast(
                  added === 0
                    ? `Nobody was added: ${why}`
                    : `Added ${added} of ${ids.length}: ${why}`,
                );
              }
            }}
          />
          <EditChannelDialog
            open={lifecycleDialog === "edit"}
            onOpenChange={closeLifecycle}
            channel={channel}
            canRename={canManage}
            onSave={async (patch) => {
              if (patch.name === undefined && patch.topic === undefined) return;
              await store?.updateChannel(channel.id, patch);
            }}
          />
          <ConfirmDialog
            slot="make-private"
            open={lifecycleDialog === "private"}
            onOpenChange={closeLifecycle}
            {...(() => {
              const copy = makePrivateCopy(channelTitle, details.members?.length ?? 0);
              return { title: copy.title, body: copy.body };
            })()}
            action="Make private"
            onConfirm={() =>
              guarded(
                () => store?.makePrivate(channel.id) ?? Promise.resolve(),
                "Couldn't make it private.",
              )
            }
          />
          <ConfirmDialog
            slot="delete-channel"
            open={lifecycleDialog === "delete"}
            onOpenChange={closeLifecycle}
            title={`Delete ${channelTitle}?`}
            body="It goes to Recently deleted for 30 days, where its managers and admins can restore it. After that it's gone for good."
            action="Delete"
            destructive
            onConfirm={() =>
              guarded(async () => {
                await store?.deleteChannel(channel.id);
                onOpen(null, { replace: true });
                toast(`Deleted ${channelTitle}`);
              }, "Couldn't delete the channel.")
            }
          />
        </>
      ) : null}
      <RecentlyDeletedDialog
        open={lifecycleDialog === "deleted"}
        onOpenChange={closeLifecycle}
        load={() => store?.recentlyDeleted() ?? Promise.resolve([])}
        onRestore={async (id) => {
          if (!store) return;
          const restored = await store.restoreChannel(id);
          toast(`Restored ${restored.name ?? "the channel"}`);
        }}
      />
    </CustomEmojiProvider>
  );
}

/** The capture's "From:" chip for a message: "Sofia's message in Acme". */
export function messageSourceLabel(
  m: ChatMessage,
  where: ChatChannel | undefined,
  selfId: string,
  personOf: (id: string) => ChatPerson | undefined,
): string {
  const person = m.authorId ? personOf(m.authorId) : undefined;
  const author =
    m.authorId && m.authorId === selfId
      ? "Your"
      : viaKey(m)
        ? `${person?.name ?? "Former member"}'s`
        : `${authorName(m, person)}'s`;
  return where
    ? `${author} message in ${conversationTitle(where, selfId, personOf)}`
    : `${author} message`;
}
