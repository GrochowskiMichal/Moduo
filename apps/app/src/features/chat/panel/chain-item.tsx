// A reply chain as a right-panel item (CV-12, spec §5, round 4 frame 4
// "chain"): "← Reply chain" with Wrap up (or Reopen) on the title row, a
// muted line "Sofia, Alex, Jana · You're following · Stop", the root, a
// "4 replies" divider, the replies in order (the settled one marked), and its
// own box: ⏎ replies to the root, Esc in the empty box goes back. Reading it
// here closes your Catch up items for the chain (`chainRead`), again when new
// replies arrive while it's open.

import { Check, RotateCcw } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { TitleActions } from "@/components/app/title-actions";
import { Button } from "@/components/ui/button";

import { useQuickReactions } from "../../spine/hooks/use-quick-reactions";
import { useCustomEmoji } from "../emoji/context";
import { quickRowUsable } from "../emoji/model";
import type { ChatMessage, ChatPerson, ChatRuntime } from "../model";
import type { ChatChain } from "../store/store";
import {
  HoverToolbar,
  keepsNativeMenu,
  type MessageVerbs,
  toolbarRow,
} from "../stream/message-actions";
import type { BodyContext } from "../stream/message-body";
import { authorName, firstName, MessageRow } from "../stream/rows";
import { GROUP_WINDOW_MS } from "../timeline";

/**
 * Which replies start a person's group in the chain (call 7): one person's
 * replies group while each comes within 5 minutes of the last, as in the
 * stream. A reply to another reply (it carries its quote), a deleted one, an
 * unsent one and the reply after the settled one start their own.
 */
export function chainGroupStarts(
  replies: readonly ChatMessage[],
  root: Pick<ChatMessage, "id" | "settledId" | "wrappedAt">,
): boolean[] {
  return replies.map((r, i) => {
    const prev = replies[i - 1];
    if (!prev) return true;
    return (
      prev.authorId !== r.authorId ||
      prev.authorKind !== r.authorKind ||
      prev.authorLabel !== r.authorLabel ||
      !!prev.deletedAt ||
      !!r.deletedAt ||
      !!r.sendState ||
      (!!root.wrappedAt && root.settledId === prev.id) ||
      (!!r.replyToId && r.replyToId !== root.id) ||
      Date.parse(r.createdAt) - Date.parse(prev.createdAt) >= GROUP_WINDOW_MS
    );
  });
}

export type ChainItemProps = {
  chat: ChatRuntime | null;
  rootId: string;
  chain: ChatChain | undefined;
  selfId: string;
  personOf: (id: string) => ChatPerson | undefined;
  /** Load the chain into the store (idempotent). */
  onLoad: (rootId: string) => void;
  /** Wrap up / Reopen on the title row (absent: you may not). */
  onWrapUp?: () => void;
  onReopen?: () => void;
  onPersonClick?: (userId: string) => void;
  /** Take back a decision in the chain (CV-14; absent: you can't post here). */
  onUnmarkDecision?: (m: ChatMessage) => void;
  /** The chain's own box (absent: you can't post here). */
  renderComposer?: (placeholder: string) => ReactNode;
  /** React, as in the stream (absent: the chips only say who reacted). */
  onReact?: (m: ChatMessage, key: string, on: boolean) => void;
  /** A reply that didn't go: Retry and Delete, as in the stream. */
  onRetry?: (m: ChatMessage) => void;
  onDiscard?: (m: ChatMessage) => void;
  /** A message's files (CV-9), drawn under its words as in the stream. */
  renderFiles?: (m: ChatMessage) => ReactNode;
  /** The message the link or hit names: a reply here opens the chain at it. */
  focusId?: string | null;
  /**
   * The full ⋯ menu, as in the stream (call 7: ⇧D, Remind me, Move to…);
   * Reply here goes to the chain's own box. Absent: no hover toolbar.
   */
  verbsFor?: (m: ChatMessage) => MessageVerbs;
  /** Ids deleted on this screen and still inside their Undo time. */
  hidden?: ReadonlySet<string>;
};

/** "At the end": within this of the list's bottom, a new reply keeps it there. */
const END_PX = 48;

/** What the chain list's scrolling reads. */
type ChainScrollInput = {
  rootId: string;
  hasRoot: boolean;
  replies: readonly ChatMessage[];
  selfId: string;
  focusId: string | null;
};

/**
 * The chain list's scrolling (chat fixes A, item 4): it opens at its newest
 * reply, or at the reply a hit or link names, and stays at the end while
 * you're there: a reply arriving, yours going, a picture loading under one,
 * the box below growing. Returns the list's scroll handler.
 */
function useChainScroll(
  listRef: RefObject<HTMLDivElement | null>,
  { rootId, hasRoot, replies, selfId, focusId }: ChainScrollInput,
): () => void {
  const atEnd = useRef(true);
  const toEnd = useCallback(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [listRef]);
  // A new chain (another root) opens at its end again.
  useLayoutEffect(() => {
    atEnd.current = true;
  }, [rootId]);
  const last = replies[replies.length - 1];
  const lastId = last?.id ?? null;
  const lastMine = !!last && last.authorId === selfId && !!last.sendState;
  const focused = useRef<string | null>(null);
  const focusTarget =
    focusId && focusId !== rootId && replies.some((r) => r.id === focusId) ? focusId : null;
  useLayoutEffect(() => {
    if (!hasRoot) return;
    // Sent here for one reply: open at it, once.
    if (focusTarget && focused.current !== focusTarget) {
      const list = listRef.current;
      const el = list?.querySelector<HTMLElement>(`[data-message-id="${focusTarget}"]`);
      if (list && el) {
        focused.current = focusTarget;
        atEnd.current = false;
        list.scrollTop = Math.max(0, el.offsetTop - list.clientHeight / 3);
        return;
      }
    }
    // Your own reply going: always into view (you just sent it).
    if (lastMine) atEnd.current = true;
    if (atEnd.current) toEnd();
  }, [hasRoot, lastId, lastMine, toEnd, focusTarget, listRef]);
  useEffect(() => {
    const list = listRef.current;
    const content = list?.firstElementChild;
    if (!hasRoot || !list || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (atEnd.current) toEnd();
    });
    observer.observe(content);
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasRoot, toEnd, listRef]);
  return useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    atEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight <= END_PX;
  }, [listRef]);
}

export function ChainItem({
  chat,
  rootId,
  chain,
  selfId,
  personOf,
  onLoad,
  onWrapUp,
  onReopen,
  onPersonClick,
  onUnmarkDecision,
  renderComposer,
  onReact,
  onRetry,
  onDiscard,
  renderFiles,
  focusId = null,
  verbsFor,
  hidden,
}: ChainItemProps) {
  useEffect(() => onLoad(rootId), [onLoad, rootId]);
  const tools = useChainTools(selfId, verbsFor);

  const root = chain?.root ?? null;
  // Ids deleted here and still inside their Undo leave at once, as in the stream.
  const replies = (chain?.replies ?? []).filter(
    (r) => (!r.deletedAt || r.replyCount > 0) && !hidden?.has(r.id),
  );
  const held = replies.filter((r) => !r.sendState).length;

  // Reading it here closes your Catch up items for it (on open, and as replies arrive).
  useEffect(() => {
    if (!chat || held === 0) return;
    void chat.chainRead(rootId);
  }, [chat, rootId, held]);

  // Following: no mute row means you follow it.
  const [following, setFollowing] = useState<boolean | null>(null);
  useEffect(() => {
    setFollowing(null);
    if (!chat) return;
    let live = true;
    chat
      .chainFollowing(rootId)
      .then((on) => live && setFollowing(on))
      .catch(() => live && setFollowing(true));
    return () => {
      live = false;
    };
  }, [chat, rootId]);
  const follow = (on: boolean) => {
    if (!chat) return;
    setFollowing(on);
    void chat.followChain(rootId, on).then((res) => {
      if (!res.error) return;
      setFollowing(!on);
      toast(res.error.message || "Couldn't change that.");
    });
  };

  const listRef = useRef<HTMLDivElement | null>(null);
  const jumpTo = (m: ChatMessage) => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-message-id="${m.id}"]`);
    // Only the list scrolls (scrollIntoView would move every scrolling ancestor).
    if (list && el) list.scrollTop = Math.max(0, el.offsetTop - list.clientHeight / 3);
  };

  const onListScroll = useChainScroll(listRef, {
    rootId,
    hasRoot: !!root,
    replies,
    selfId,
    focusId,
  });

  if (!root) {
    return (
      <p className="px-3 text-sm text-subtle-foreground">
        {chain?.loaded ? "That reply chain isn't available." : "Loading…"}
      </p>
    );
  }

  const ctx: BodyContext = { selfId, personOf, onPersonClick };
  const handlers = {
    onPersonClick,
    onJumpTo: jumpTo,
    onUnmarkDecision,
    onReact,
    onRetry,
    onDiscard,
    renderFiles,
  };
  const people = [root.authorId, ...replies.map((r) => r.authorId)].filter(
    (id, i, all): id is string => !!id && all.indexOf(id) === i,
  );
  const names = people.map((id) => firstName(id, selfId, personOf));
  const byId = new Map(replies.map((r) => [r.id, r]));
  const count = root.replyCount || replies.length;
  const starts = chainGroupStarts(replies, root);

  return (
    <div className="flex h-full min-h-0 flex-col" data-slot="chain-item" data-root={root.id}>
      <TitleActions>
        {root.wrappedAt && onReopen ? (
          <Button variant="secondary" size="sm" onClick={onReopen}>
            <RotateCcw aria-hidden />
            Reopen
          </Button>
        ) : null}
        {!root.wrappedAt && onWrapUp && replies.some((r) => !r.deletedAt && !r.sendState) ? (
          <Button variant="secondary" size="sm" onClick={onWrapUp}>
            <Check aria-hidden />
            Wrap up
          </Button>
        ) : null}
      </TitleActions>
      <p
        data-slot="chain-meta"
        className="flex min-w-0 shrink-0 items-center gap-1.5 px-3 pb-1.5 text-xs text-subtle-foreground"
      >
        <span className="min-w-0 truncate">{names.join(", ")}</span>
        {following === null ? null : following ? (
          <>
            <span className="ms-1.5 shrink-0">You're following</span>
            <button
              type="button"
              className="ms-1.5 shrink-0 rounded-sm text-muted-foreground hover:text-foreground hover:underline"
              aria-label="Stop following"
              onClick={() => follow(false)}
            >
              Stop
            </button>
          </>
        ) : (
          <>
            <span className="ms-1.5 shrink-0">You stopped following</span>
            <button
              type="button"
              className="ms-1.5 shrink-0 rounded-sm text-muted-foreground hover:text-foreground hover:underline"
              onClick={() => follow(true)}
            >
              Follow
            </button>
          </>
        )}
      </p>
      <div
        ref={listRef}
        onScroll={onListScroll}
        onPointerLeave={tools.clearHover}
        className="relative min-h-0 flex-1 overflow-y-auto px-1 pb-2"
      >
        <div data-slot="chain-list">
          {root.deletedAt ? (
            <p className="px-(--pad-x-sm) pt-2 text-md text-muted-foreground italic">
              Deleted message
            </p>
          ) : (
            <MessageRow
              message={root}
              first
              hideChainLine
              person={root.authorId ? personOf(root.authorId) : undefined}
              ctx={ctx}
              handlers={handlers}
              {...tools.rowProps(root)}
            />
          )}
          <div
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a separator that names its count can't be an <hr>
            role="separator"
            aria-label={count === 1 ? "1 reply" : `${count} replies`}
            className="mt-2 mb-0.5 flex h-(--row-h-sm) items-center gap-2.5 px-2 text-sm font-medium text-foreground after:h-px after:flex-1 after:bg-hairline"
          >
            <span aria-hidden>{count === 1 ? "1 reply" : `${count} replies`}</span>
          </div>
          {replies.map((r, i) => {
            // Inside the chain only a reply to another reply carries its quote.
            const quoted =
              r.replyToId && r.replyToId !== root.id ? byId.get(r.replyToId) : undefined;
            const quotedPerson = quoted?.authorId ? personOf(quoted.authorId) : undefined;
            const settled = !!root.wrappedAt && root.settledId === r.id;
            return (
              <div key={r.id} data-settled={settled ? "" : undefined}>
                <MessageRow
                  message={r}
                  first={starts[i] ?? true}
                  person={r.authorId ? personOf(r.authorId) : undefined}
                  quoted={quoted}
                  quotedName={quoted ? authorName(quoted, quotedPerson) : undefined}
                  ctx={ctx}
                  handlers={handlers}
                  {...tools.rowProps(r)}
                />
                {settled ? (
                  <p
                    data-slot="chain-settled"
                    className="flex items-center gap-1.5 pl-[calc(var(--pad-x-sm)*2+var(--avatar-feed))] text-xs font-medium text-muted-foreground"
                  >
                    <Check aria-hidden className="size-icon-xs" />
                    Settled it
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      {renderComposer ? (
        <div ref={tools.boxRef} className="shrink-0 px-2 pb-2">
          {renderComposer(`Reply to ${firstName(root.authorId, null, personOf)}`)}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The chain's hover toolbar and ⋯ menu (call 7): one row's at a time (an
 * open menu's, else the row under the pointer); Reply goes to the chain's box.
 */
function useChainTools(selfId: string, verbsFor: ((m: ChatMessage) => MessageVerbs) | undefined) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; reactions: boolean } | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const customEmoji = useCustomEmoji();
  const { row: quickRow } = useQuickReactions(selfId, quickRowUsable(customEmoji.byName));
  const shown = toolbarRow({ menu: menu?.id ?? null, picker, hovered, selected: null });
  const verbs = (m: ChatMessage): MessageVerbs | null => {
    const v = verbsFor?.(m);
    if (!v) return null;
    return {
      ...v,
      onReply: () =>
        boxRef.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus(),
      onAnyEmoji: () => {
        setMenu(null);
        setPicker(m.id);
      },
    };
  };
  return {
    boxRef,
    clearHover: () => setHovered(null),
    rowProps: (m: ChatMessage) => {
      const v = !m.sendState && !m.deletedAt ? verbs(m) : null;
      if (!v) return {};
      return {
        onPointerEnter: () => setHovered(m.id),
        onContextMenu: (e: React.MouseEvent) => {
          if (keepsNativeMenu(e.target)) return;
          e.preventDefault();
          setMenu({ id: m.id, reactions: true });
        },
        toolbar:
          shown === m.id ? (
            <HoverToolbar
              message={m}
              verbs={v}
              inset={null}
              menuOpen={menu?.id === m.id}
              menuWithReactions={menu?.id === m.id && menu.reactions}
              quickRow={quickRow}
              onMenuOpenChange={(open) => setMenu(open ? { id: m.id, reactions: false } : null)}
              emojiOpen={picker === m.id}
              onEmojiOpenChange={(open) => setPicker(open ? m.id : null)}
            />
          ) : undefined,
      };
    },
  };
}
