"use no memo";
// TanStack Virtual keeps its state on one mutable object; the React Compiler
// would cache what this component reads from it as if it never changed, so
// this file (and only this file, decision #16) opts out. The rows it draws
// (`rows.tsx`, `message-body.tsx`) stay compiled.

// The stream (chat v2 §3, CV-7a; spike 1's recommended configuration,
// docs/archive/chat-v2/CV-0-S1.md): one virtualized list that opens at the
// bottom, follows new messages while you're there, never pulls while you read
// history, loads older pages near the top and newer ones near the bottom of a
// jump window, keeps the reader's row still on prepends and size changes
// above it, and remembers measured heights per conversation so switching back
// is instant. The `feed` pattern: a polite live region names new messages
// without taking focus; ↑↓ step through messages and the message keys act on
// the selected one.

import { defaultRangeExtractor, type Range, useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown } from "lucide-react";
import {
  forwardRef,
  type ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import {
  type BottomBarAction,
  type BottomBarMode,
  itemActionRow,
  useBottomBarModeOwner,
} from "@/components/app/bottom-bar-mode";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FLOATING_SURFACE } from "@/components/ui/surface";
import type { ItemActionId } from "@/lib/actions/item-actions";
import { formatPastDay } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { useDiNames } from "../../anw/di-names";
import { useQuickReactions } from "../../spine/hooks/use-quick-reactions";
import { useCustomEmoji } from "../emoji/context";
import { quickRowUsable } from "../emoji/model";
import { usePrefetchFiles } from "../files/read-cache";
import { fileHintsVersion, subscribeFileHints } from "../files/shape-hints";
import type { ChatMessage, ChatPerson } from "../model";
import { removePreviewVerb } from "../previews/message-link-preview";
import { isMarkUnreadClick } from "../shell/escape-keys";
import type { ChatWindow } from "../store/store";
import { buildStream, countNewSince, lastSeenMessage, type StreamItem } from "../timeline";
import {
  currentDensity,
  EDGE_PX,
  END_PX,
  estimate,
  freshKeyOf,
  rememberSizes,
  sizeCache,
  STREAM_VIRTUAL,
  type StreamRow,
  TARGET_MS,
  withEnds,
} from "./estimate";
import { justArrived, type LiveState, liveState, liveStream } from "./live-arrivals";
import {
  hoverFromMove,
  HoverToolbar,
  keepsNativeMenu,
  type MessageVerbs,
  toolbarRow,
} from "./message-actions";
import type { BodyContext } from "./message-body";
import { useStreamMoreBelow } from "./more-below";
import { useStreamOverlays } from "./overlays";
import { useQuoted } from "./quoted";
import { authorName, DaySeparator, DeletedRow, EventLine, MessageRow, NewPill } from "./rows";
import { useStayAtEnd } from "./stay-at-end";
import { messageVerbs, type VerbHandlers } from "./verbs";

type Row = StreamRow;

export type MessageStreamHandle = {
  /** Select the newest message and focus the stream (from the composer). */
  focusLast: () => void;
  /** Go to the newest message (after you send, from anywhere in history). */
  showLatest: () => void;
  /** Bring a drawn message into view and light it (a quote line); false: not drawn. */
  jumpTo: (messageId: string) => boolean;
};

export type MessageStreamProps = VerbHandlers & {
  conversationId: string;
  window: ChatWindow;
  selfId: string | null;
  personOf: (id: string) => ChatPerson | undefined;
  /** A held message by id (a reply's quote line). */
  rowById: (id: string) => ChatMessage | undefined;
  /** Ids deleted here and still inside their Undo time. */
  hidden: ReadonlySet<string>;
  editingId: string | null;
  /** You may post here: edit, delete and typing into the composer (a viewer, a paused plan can't). */
  canWrite: boolean;
  /**
   * The message tools (react, mark unread, copy link, make a task, reply):
   * any reader of a live conversation has them (default: `canWrite`).
   */
  canUseTools?: boolean;
  /** The conversation's beginning (drawn above the oldest message). */
  intro?: ReactNode;
  /**
   * Drawn after the newest message, once the window reaches the present
   * (CF-8: your scheduled messages, grey, `schedule/scheduled-rows.tsx`).
   * Never a message: keys, reading and selection skip it.
   */
  tail?: ReactNode;
  onLoadOlder: () => void;
  onLoadNewer: () => void;
  onJumpToLatest: () => void;
  /** The last message that was on screen (the read mark; forward only in the store). */
  onSeen: (messageId: string) => void;
  onStartEdit: (m: ChatMessage) => void;
  /** The composer that edits `m` in place (CV-7b: the chat composer in edit mode). */
  renderEditor: (m: ChatMessage) => ReactNode;
  onDelete: (m: ChatMessage) => void;
  onReact: (m: ChatMessage, key: string, on: boolean) => void;
  onPin: (m: ChatMessage) => void;
  /** ⋯ → Mark as decision and ⇧D (CV-14): absent, no item. */
  onDecision?: (m: ChatMessage) => void;
  onTask: (m: ChatMessage) => void;
  /** ⋯ → Remind me… and H (CV-11): absent, no item. */
  onRemind?: (m: ChatMessage) => void;
  /** Announcement channels you can't post in: Reply privately to the author (CV-15). */
  onReplyPrivately?: (m: ChatMessage) => void;
  onCopyLink: (m: ChatMessage) => void;
  onMarkUnread: (m: ChatMessage) => void;
  onOpenChain: (m: ChatMessage) => void;
  /** Reply (R, the toolbar): the composer answers `m` (CV-12). */
  onReply: (m: ChatMessage) => void;
  /** A reply's quote line: go to the message it answers. */
  onJumpTo?: (m: ChatMessage) => void;
  /** ⋯ → Reply to… for `m`, when you may (absent: no item). */
  replyToFor?: (m: ChatMessage) => (() => void) | undefined;
  /** ⋯ → Wrap up for a root with replies, when you may. */
  wrapUpFor?: (m: ChatMessage) => (() => void) | undefined;
  onRetry: (m: ChatMessage) => void;
  onDiscard: (m: ChatMessage) => void;
  onPersonClick?: (userId: string) => void;
  /** A person's card for the hover preview on an author's name (CV-8b). */
  personPreview?: (userId: string) => ReactNode;
  /** CV-9: a message's files, drawn under its words. */
  renderFiles?: (m: ChatMessage) => ReactNode;
  /**
   * ⏎ on a message without replies, Esc, ↓ past the newest: back to typing.
   * A letter that isn't a message key comes along (`typed`): it goes into the
   * composer, so typing anywhere types there (§16).
   */
  onReturnToComposer: (typed?: string) => void;
  /**
   * The multi-select's verbs (CV-16): ⇧↑↓, ⌘-click and ⌘A pick messages and
   * the bottom bar shows Move `M` · Task `T` · Delete `⌫`. Absent: no item.
   */
  onMoveMany?: (ms: ChatMessage[]) => void;
  /** Managers and admins may move other people's messages too (else your own only). */
  canMoveOthers?: boolean;
  onTaskMany?: (ms: ChatMessage[]) => void;
  /** "Make a note" (CF-11): ⋯ on one message, Note on the mode row. Absent: no item. */
  onNoteMany?: (ms: ChatMessage[]) => void;
  /** Your own picked messages only (absent: Delete isn't offered). */
  onDeleteMany?: (ms: ChatMessage[]) => void;
};

export const MessageStream = forwardRef<MessageStreamHandle, MessageStreamProps>(
  function MessageStream(props, handleRef) {
    const {
      conversationId,
      window: win,
      selfId,
      personOf,
      rowById,
      hidden,
      editingId,
      canWrite,
      canUseTools = canWrite,
      intro,
      tail,
    } = props;
    // Handlers change identity every render; the effects read the latest.
    const live = useRef(props);
    live.current = props;
    // ANW-15: a D.I. mention is drawn by its name.
    const diName = useDiNames();

    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [density] = useState(currentDensity);

    const sizes = useRef<Map<string, number>>(
      sizeCache.get(`${conversationId}|${density}`) ?? new Map(),
    );

    // One rows array per change of the window: the virtualizer's measurement
    // memo is keyed on `estimateSize` / `getItemKey`, which are keyed on it.
    const hasIntro = !win.hasOlder && !!intro;
    // What landed while on screen: no pill for it at the end (call 3), a fade (call 5).
    const liveRef = useRef<LiveState>(liveState());
    const atEndRef = useRef(true);
    const pinEnd = useRef(false);
    const hasTail = !win.hasNewer && !!tail;
    const rows: Row[] = useMemo(() => {
      const { items, pinEnd: pin } = liveStream(liveRef.current, {
        conv: conversationId,
        win,
        atEnd: atEndRef.current,
        selfId,
        hidden,
      });
      // The pill left (you sent) while you were at the end: stay there.
      if (pin) pinEnd.current = true;
      return withEnds(items, hasIntro, hasTail);
    }, [
      conversationId,
      win.loaded,
      win.rows,
      win.hasOlder,
      win.hasNewer,
      win.newAfter,
      selfId,
      hidden,
      hasIntro,
      hasTail,
    ]);
    const rowsRef = useRef(rows);
    rowsRef.current = rows;
    const freshKey = freshKeyOf(rows);
    // A reply's quote: a held row, else its original fetched in one batch (U17).
    const quoteOf = useQuoted(win.rows, rowById);
    // The window's files in one batch: rows draw at their files' height (U3).
    usePrefetchFiles(win.rows);

    // ── sticky day separator ────────────────────────────────────────────────
    const activeSticky = useRef(-1);
    const stickyIndexes: number[] = [];
    for (let i = 0; i < rows.length; i++) if (rows[i]?.type === "day") stickyIndexes.push(i);
    const rangeExtractor = (range: Range) => {
      const shown = defaultRangeExtractor(range);
      let active = -1;
      let lo = 0;
      let hi = stickyIndexes.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if ((stickyIndexes[mid] as number) <= range.startIndex) {
          active = stickyIndexes[mid] as number;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      activeSticky.current = active;
      if (active >= 0 && !shown.includes(active)) shown.unshift(active);
      // The message being edited stays drawn wherever it is, so its box (and
      // what's typed in it) never unmounts while you scroll.
      // So does the row whose ⋯ menu or emoji picker is open: it never
      // unmounts under them (which would leave them stuck open).
      for (const keep of [editIndex.current, overlayIndex.current]) {
        if (keep >= 0 && !shown.includes(keep)) {
          shown.push(keep);
          shown.sort((a, b) => a - b);
        }
      }
      return shown;
    };
    const editIndex = useRef(-1);
    const overlayIndex = useRef(-1);
    editIndex.current = editingId ? rows.findIndex((r) => r.key === editingId) : -1;

    // Follow new messages only in a window that reaches the present: a newer
    // page landing in a jump window must never pull the reader to its end.
    const prevHasNewer = useRef(win.hasNewer);
    const follow = !win.hasNewer && !prevHasNewer.current;
    useLayoutEffect(() => {
      prevHasNewer.current = win.hasNewer;
    });

    // Stable per rows: the virtualizer's measurement memo is keyed on them.
    const hintsVersion = useSyncExternalStore(subscribeFileHints, fileHintsVersion);
    const estimateSize = useCallback(
      (index: number) => {
        const row = rows[index];
        return (row && sizes.current.get(row.key)) ?? estimate(row);
      },
      // A file shape that lands (U3) re-estimates the rows not measured yet.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the hints' version is the trigger
      [rows, hintsVersion],
    );
    const getItemKey = useCallback((index: number) => rows[index]?.key ?? index, [rows]);

    const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
      count: rows.length,
      getScrollElement: () => scrollRef.current,
      estimateSize,
      getItemKey,
      rangeExtractor,
      ...STREAM_VIRTUAL,
      followOnAppend: follow,
    });
    // Compensate every size change wholly above the viewport, whatever the
    // scroll direction (TanStack skips them while scrolling backward). Since
    // virtual-core 3.19 a correction is folded into scrollOffset at once
    // (scrollAdjustments is deprecated and always 0), so scrollOffset alone is the line.
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, v) =>
      item.start + item.size <= (v.scrollOffset ?? 0);

    const indexOfKey = useCallback((key: string) => {
      const list = rowsRef.current;
      for (let i = list.length - 1; i >= 0; i--) if (list[i]?.key === key) return i;
      return -1;
    }, []);

    // Remember what was measured, for switching back (the measurement cache).
    const densityRef = useRef(density);
    const saveSizes = useCallback(() => {
      const cache = sizes.current;
      for (const [key, size] of virtualizer.itemSizeCache) {
        if (typeof key === "string") cache.set(key, size);
      }
      rememberSizes(`${conversationId}|${densityRef.current}`, cache);
    }, [virtualizer, conversationId]);
    useEffect(() => saveSizes, [saveSizes]);

    // A density switch (CH27) re-anchors in the same task, before the frame
    // paints (spike 1's helper): the reader's row stays where it was while
    // every row takes its new height.
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      const root = document.documentElement;
      const observer = new MutationObserver(() => {
        const next = root.dataset.density ?? "comfortable";
        if (next === densityRef.current) return;
        const el = scrollRef.current;
        const prev = densityRef.current;
        saveSizes();
        densityRef.current = next;
        sizes.current = sizeCache.get(`${conversationId}|${next}`) ?? new Map();
        if (!el) return;
        // 1. The anchor: the first message wholly in view, by its text's top.
        //    The new density's styles already apply, but rows still sit at
        //    their old offsets; a row that starts a person had the old
        //    density's gap above its text, read from a probe.
        const probe = document.createElement("div");
        probe.dataset.density = prev;
        el.appendChild(probe);
        const gapRaw = getComputedStyle(probe).getPropertyValue("--feed-person-gap").trim();
        probe.remove();
        const rem = Number.parseFloat(getComputedStyle(root).fontSize) || 16;
        const oldGap = (Number.parseFloat(gapRaw) || 0) * (gapRaw.endsWith("rem") ? rem : 1);
        const top = el.getBoundingClientRect().top;
        let anchorKey: string | null = null;
        let anchorTop = 0;
        let anchorInner = 0;
        for (const node of el.querySelectorAll<HTMLElement>("[data-key]")) {
          if (node.dataset.sticky !== undefined) continue;
          const article = node.querySelector<HTMLElement>("[data-message-id]");
          if (!article) continue;
          const r = node.getBoundingClientRect();
          const inner = article.getBoundingClientRect().top - r.top;
          const t = r.top - top + (inner > 0.5 ? oldGap : 0);
          if (
            t >= 0 &&
            r.bottom - top <= el.clientHeight &&
            (anchorKey === null || t < anchorTop)
          ) {
            anchorKey = node.dataset.key ?? null;
            anchorTop = t;
            anchorInner = inner;
          }
        }
        // 2. Forget every size, re-measure what is drawn.
        virtualizer.measure();
        for (const node of el.querySelectorAll<HTMLDivElement>("[data-index]")) {
          virtualizer.measureElement(node);
        }
        virtualizer.getTotalSize();
        // 3. Put the anchor back where it was.
        if (anchorKey !== null) {
          const item = virtualizer.measurementsCache[indexOfKey(anchorKey)];
          if (item) {
            const target = Math.max(0, item.start + anchorInner - anchorTop);
            el.scrollTop = target;
            virtualizer.scrollOffset = target;
          }
        }
        flushSync(rerender);
      });
      observer.observe(root, { attributes: true, attributeFilter: ["data-density"] });
      return () => observer.disconnect();
    }, [virtualizer, conversationId, saveSizes, indexOfKey]);

    // ── opening, jumps, back to the present ─────────────────────────────────
    const [lit, setLit] = useState<string | null>(null);
    const opened = useRef(false);
    const landedOn = useRef<string | null>(null);
    const hadNewer = useRef(win.hasNewer);
    useLayoutEffect(() => {
      // Nothing to open on until the scroller and a message are there (the
      // intro alone, under the skeleton, isn't).
      if (win.rows.length === 0 || !scrollRef.current) return;
      const target = win.target;
      // The window let go of its target (back to the present): the next jump
      // to the same message lands again.
      if (!target) landedOn.current = null;
      if (target && landedOn.current !== target) {
        const i = indexOfKey(target);
        if (i >= 0) {
          landedOn.current = target;
          opened.current = true;
          atEndRef.current = false; // a resize mustn't pull it to the end
          setAtEnd(false);
          virtualizer.scrollToIndex(i, { align: "center" });
          setLit(target);
          return;
        }
      }
      if (!opened.current) {
        opened.current = true;
        virtualizer.scrollToEnd();
      } else if (hadNewer.current && !win.hasNewer && !target) {
        virtualizer.scrollToEnd();
      }
      hadNewer.current = win.hasNewer;
    });
    // A wider or narrower stream (the panel beside it resized) keeps its end.
    const toEnd = useCallback(() => virtualizer.scrollToEnd(), [virtualizer]);
    useStayAtEnd(scrollRef, atEndRef, toEnd, pinEnd);

    const loadingFirst = !win.loaded && win.rows.length === 0;
    // The bottom fade shows only while messages wait below (more-below.ts).
    const hasNewer = useCallback(() => live.current.window.hasNewer, []);
    const syncMoreBelow = useStreamMoreBelow(scrollRef, hasNewer, !loadingFirst);
    useEffect(() => {
      if (!lit) return;
      const t = setTimeout(() => setLit(null), TARGET_MS);
      return () => clearTimeout(t);
    }, [lit]);

    // ── where the reader is: the end, the edges, the read mark ──────────────
    const [atEnd, setAtEnd] = useState(true);
    const newestId = (() => {
      for (let i = win.rows.length - 1; i >= 0; i--) {
        const m = win.rows[i]!;
        if (!m.sendState) return m.id;
      }
      return null;
    })();
    const [baseline, setBaseline] = useState<string | null>(newestId);

    const reportSeen = useCallback(() => {
      const el = scrollRef.current;
      if (!el || (typeof document !== "undefined" && document.visibilityState === "hidden")) return;
      const bottom = el.scrollTop + el.clientHeight + 2;
      let last = -1;
      for (const v of virtualizer.getVirtualItems()) {
        if (v.start + v.size <= bottom && v.index > last) last = v.index;
      }
      if (last < 0) return;
      const list = rowsRef.current.filter(
        (r): r is StreamItem => r.type !== "intro" && r.type !== "tail",
      );
      // Only the intro comes before the items (the tail, after them, is clamped).
      const shift = rowsRef.current[0]?.type === "intro" ? 1 : 0;
      const seen = lastSeenMessage(list, last - shift);
      if (seen) live.current.onSeen(seen.id);
    }, [virtualizer]);

    const seenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const onScroll = useCallback(() => {
      const el = scrollRef.current;
      if (!el) return;
      const p = live.current;
      syncMoreBelow();
      const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      const end = fromBottom <= END_PX && !p.window.hasNewer;
      if (end !== atEndRef.current) {
        atEndRef.current = end;
        setAtEnd(end);
      }
      if (el.scrollTop < EDGE_PX && p.window.hasOlder && !p.window.loading) p.onLoadOlder();
      if (fromBottom < EDGE_PX && p.window.hasNewer && !p.window.loading) p.onLoadNewer();
      if (seenTimer.current) clearTimeout(seenTimer.current);
      seenTimer.current = setTimeout(reportSeen, 150);
    }, [reportSeen, syncMoreBelow]);
    useEffect(
      () => () => {
        if (seenTimer.current) clearTimeout(seenTimer.current);
      },
      [],
    );

    // At the end, every arrival is seen; the chip counts from where you left it.
    useEffect(() => {
      if (atEnd) {
        setBaseline(newestId);
        if (win.loaded) reportSeen();
      }
    }, [atEnd, newestId, win.loaded, reportSeen]);
    useEffect(() => {
      const onVisible = () => {
        if (document.visibilityState === "visible") reportSeen();
      };
      document.addEventListener("visibilitychange", onVisible);
      return () => document.removeEventListener("visibilitychange", onVisible);
    }, [reportSeen]);

    const fresh = atEnd || win.hasNewer ? 0 : countNewSince(win.rows, baseline, selfId, hidden);

    // The polite live region names a new message from someone else.
    const [announce, setAnnounce] = useState("");
    const lastAnnounced = useRef(newestId);
    useEffect(() => {
      if (!newestId || newestId === lastAnnounced.current) return;
      lastAnnounced.current = newestId;
      const m = win.rows.find((r) => r.id === newestId);
      if (!m || (m.authorId === selfId && m.authorKind === "user") || m.kind === "event") return;
      setAnnounce(
        `New message from ${authorName(m, m.authorId ? personOf(m.authorId) : undefined)}`,
      );
    }, [newestId, win.rows, selfId, personOf]);

    // ── pointer, selection, the menu ────────────────────────────────────────
    const [hovered, setHovered] = useState<string | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    // The ⋯ menu, the toolbar's picker and a reactions row's "Add reaction".
    const { menu, setMenu, picker, setPicker, chip, setChip, overlayKey } = useStreamOverlays(rows);
    overlayIndex.current = overlayKey ? rows.findIndex((r) => r.key === overlayKey) : -1;
    // Your quick row (CV-7c): the hover shows its first three, the menu all six.
    // A custom `:name:` in it shows only while it's live here (CV-20).
    const customEmoji = useCustomEmoji();
    const { row: quickRow } = useQuickReactions(selfId, quickRowUsable(customEmoji.byName));

    const messageKeys = (): string[] =>
      rowsRef.current.flatMap((r) => (r.type === "message" ? [r.key] : []));
    // The feed pattern's positions: each message's place among the drawn ones.
    const positions = useMemo(() => {
      const out = new Map<string, number>();
      for (const r of rows) if (r.type === "message") out.set(r.key, out.size + 1);
      return out;
    }, [rows]);

    const select = (key: string | null) => {
      setSelected(key);
      // The keyboard moved: its row's toolbar shows until the pointer moves again.
      setHovered(null);
      if (key) {
        const i = indexOfKey(key);
        if (i >= 0) virtualizer.scrollToIndex(i, { align: "auto" });
      }
    };

    useImperativeHandle(handleRef, () => ({
      focusLast: () => {
        const keys = messageKeys();
        const last = keys[keys.length - 1];
        if (!last) return;
        select(last);
        scrollRef.current?.focus({ preventScroll: true });
      },
      showLatest: () => {
        // Your own message is on screen right after ⏎, wherever you were reading.
        if (live.current.window.hasNewer) {
          live.current.onJumpToLatest();
          return;
        }
        requestAnimationFrame(() => virtualizer.scrollToEnd());
      },
      jumpTo: (id) => {
        const i = indexOfKey(id);
        if (i < 0) return false;
        virtualizer.scrollToIndex(i, { align: "center" });
        setLit(id);
        return true;
      },
    }));

    // Editing starts on a row that may be off screen (↑ from the composer): bring it in.
    useLayoutEffect(() => {
      if (!editingId) return;
      const i = indexOfKey(editingId);
      if (i >= 0) virtualizer.scrollToIndex(i, { align: "auto" });
    }, [editingId, indexOfKey, virtualizer]);

    const messageOf = (key: string | null): ChatMessage | null => {
      if (!key) return null;
      const r = rowsRef.current[indexOfKey(key)];
      return r && r.type === "message" ? r.message : null;
    };

    const own = (m: ChatMessage) => !!selfId && m.authorId === selfId && m.authorKind === "user";

    // ── the multi-select (CV-16, §16: ⇧↑↓ · ⌘-click · ⌘A) ──────────────────
    const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
    const anchor = useRef<string | null>(null);
    // A switch of conversation is the trigger.
    useEffect(() => {
      setPicked(new Set());
      anchor.current = null;
    }, [conversationId]);
    // Messages that leave the window (moved, deleted) leave the selection.
    useEffect(() => {
      setPicked((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set([...prev].filter((k) => pickable(messageOf(k))));
        return next.size === prev.size ? prev : next;
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the drawn rows are the trigger
    }, [rows]);
    const pickable = (m: ChatMessage | null): m is ChatMessage =>
      !!m && m.kind === "message" && !m.sendState && !m.deletedAt;
    const pickedMessages = (): ChatMessage[] =>
      messageKeys()
        .filter((k) => picked.has(k))
        .map((k) => messageOf(k))
        .filter(pickable);
    const clearPicked = () => {
      setPicked(new Set());
      anchor.current = null;
    };
    /** ⇧↑↓: from the anchor to `to`, every drawn message between. */
    const pickRange = (to: string) => {
      const keys = messageKeys();
      const from = anchor.current ?? selected ?? to;
      anchor.current = from;
      const a = keys.indexOf(from);
      const b = keys.indexOf(to);
      if (a < 0 || b < 0) return;
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setPicked(new Set(keys.slice(lo, hi + 1).filter((k) => pickable(messageOf(k)))));
    };
    const togglePicked = (key: string) => {
      if (!pickable(messageOf(key))) return;
      setPicked((prev) => {
        const next = new Set(prev);
        // The first ⌘-click also takes the message the cursor is on.
        if (next.size === 0 && selected && selected !== key && pickable(messageOf(selected))) {
          next.add(selected);
        }
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      anchor.current = key;
    };

    const manyVerbs = () => {
      const p = live.current;
      const ms = pickedMessages();
      const allOwn = ms.length > 0 && ms.every(own);
      return {
        move:
          p.onMoveMany && canWrite && (allOwn || p.canMoveOthers)
            ? () => p.onMoveMany?.(ms)
            : undefined,
        task: p.onTaskMany && canUseTools ? () => p.onTaskMany?.(ms) : undefined,
        note: p.onNoteMany && canUseTools ? () => p.onNoteMany?.(ms) : undefined,
        remove: p.onDeleteMany && canWrite && allOwn ? () => p.onDeleteMany?.(ms) : undefined,
      };
    };
    const pickedKey = [...picked].sort().join(",");
    // The bottom bar's mode row while something is picked: Move M · Task T · Delete ⌫.
    const mode = useMemo<BottomBarMode | null>(() => {
      if (picked.size === 0) return null;
      const v = manyVerbs();
      const after = () => {
        clearPicked();
        scrollRef.current?.focus({ preventScroll: true });
      };
      // Each action reads the picked messages and the verbs when it runs, so
      // an edit or a new callback since the pick isn't frozen in.
      const actions: BottomBarAction[] = [];
      // Names and keys from the one action list, as a row on several writes them (SN-11).
      const row = (
        action: ItemActionId,
        run: () => void,
        opts: { id?: string; disabled?: boolean } = {},
      ) => itemActionRow("message", action, run, { ...opts, on: "row" });
      if (v.move) actions.push(row("move-to", () => manyVerbs().move?.(), { id: "move" }));
      if (v.task)
        actions.push(
          row(
            "make-task",
            () => {
              manyVerbs().task?.();
              after();
            },
            { id: "task" },
          ),
        );
      if (v.note)
        actions.push(
          row(
            "make-note",
            () => {
              manyVerbs().note?.();
              after();
            },
            { id: "note" },
          ),
        );
      actions.push(
        row(
          "delete",
          () => {
            manyVerbs().remove?.();
            after();
          },
          { disabled: !v.remove },
        ),
      );
      return {
        id: `chat-select-${conversationId}`,
        label: "Selected messages",
        actions,
        note: `${picked.size} selected, Esc clears`,
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the selection (by its ids) and the rights are the triggers
    }, [
      pickedKey,
      canWrite,
      canUseTools,
      conversationId,
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the selection (by its ids) and the rights are the triggers
      !!props.onMoveMany,
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the selection (by its ids) and the rights are the triggers
      !!props.canMoveOthers,
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the selection (by its ids) and the rights are the triggers
      !!props.onNoteMany,
    ]);
    useBottomBarModeOwner(mode);

    // ⋯ → Make a note (CF-11): one message, as the mode row's Note does a pick.
    const noteFor = (m: ChatMessage) => {
      const p = live.current;
      return p.onNoteMany && canUseTools && pickable(m) ? () => p.onNoteMany?.([m]) : undefined;
    };
    const verbsFor = (m: ChatMessage): MessageVerbs =>
      messageVerbs(m, live.current, {
        selfId,
        canWrite,
        // Link previews: the sender can remove the preview (call 13).
        onRemovePreview: removePreviewVerb(m.id, canWrite, own(m)),
        onNote: noteFor(m),
        onAnyEmoji: () => {
          setMenu(null);
          setPicker(m.id);
        },
      });

    const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return; // a button, the edit box
      if (e.nativeEvent.isComposing) return;
      const keys = messageKeys();
      const p = live.current;
      const m = messageOf(selected);
      const mod = e.metaKey || e.ctrlKey;
      // ── the multi-select's keys (CV-16) ──
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.shiftKey && !mod && !e.altKey) {
        e.preventDefault();
        const i = selected ? keys.indexOf(selected) : keys.length;
        const next =
          keys[Math.max(0, Math.min(keys.length - 1, e.key === "ArrowUp" ? i - 1 : i + 1))];
        if (!next) return;
        if (!anchor.current && selected && pickable(messageOf(selected))) anchor.current = selected;
        select(next);
        pickRange(next);
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        setPicked(new Set(keys.filter((k) => pickable(messageOf(k)))));
        anchor.current = selected;
        return;
      }
      if (picked.size > 0) {
        if (e.key === "Escape") {
          e.preventDefault();
          clearPicked();
          return;
        }
        const v = manyVerbs();
        // Keymap rule 9: a bare ⌫ deletes only with two or more picked; ⌘⌫ any.
        if (e.key === "Backspace" && !e.altKey && (mod || picked.size >= 2)) {
          e.preventDefault();
          if (v.remove) {
            v.remove();
            clearPicked();
          }
          return;
        }
        if (!mod && !e.altKey && (e.key === "m" || e.key === "M") && v.move) {
          e.preventDefault();
          v.move();
          return;
        }
        if (!mod && !e.altKey && (e.key === "t" || e.key === "T") && v.task) {
          e.preventDefault();
          v.task();
          clearPicked();
          return;
        }
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        if (e.altKey || e.metaKey || e.ctrlKey) return; // ⌥↑↓ walk conversations (the page)
        e.preventDefault();
        const i = selected ? keys.indexOf(selected) : keys.length;
        const next = e.key === "ArrowUp" ? i - 1 : i + 1;
        if (next >= keys.length) {
          select(null);
          p.onReturnToComposer();
        } else select(keys[Math.max(0, next)] ?? null);
        return;
      }
      if (e.key === "Escape") {
        if (selected) {
          e.preventDefault();
          select(null);
          p.onReturnToComposer();
        }
        return;
      }
      if (!m || m.sendState) {
        if (canWrite) typeIntoComposer(e);
        return;
      }
      const verbs = verbsFor(m);
      if (mod && e.key === "Backspace") {
        if (verbs.onDelete) {
          e.preventDefault();
          verbs.onDelete();
        }
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (m.replyCount > 0) p.onOpenChain(m);
        else {
          select(null);
          p.onReturnToComposer();
        }
        return;
      }
      if (!canUseTools && e.key !== "r" && e.key !== "R") return;
      switch (e.key) {
        case "r":
        case "R":
          e.preventDefault();
          verbs.onReply();
          return;
        case "e":
        case "E":
          if (verbs.onEdit) {
            e.preventDefault();
            verbs.onEdit();
          }
          return;
        case "+":
        case "=":
          e.preventDefault();
          setMenu({ key: m.id, reactions: true });
          return;
        case "p":
        case "P":
          e.preventDefault();
          verbs.onPin?.();
          return;
        case "m":
        case "M":
          if (verbs.onMoveTo) {
            e.preventDefault();
            verbs.onMoveTo();
          } else if (canWrite) typeIntoComposer(e);
          return;
        case "t":
        case "T":
          e.preventDefault();
          verbs.onTask();
          return;
        // ⇧D marks a decision; a bare d stays unbound in Chat (spec §16), so it types.
        case "D":
          if (e.shiftKey && verbs.onDecision) {
            e.preventDefault();
            verbs.onDecision();
          } else if (canWrite) typeIntoComposer(e);
          return;
        case "h":
        case "H":
          if (verbs.onRemind) {
            e.preventDefault();
            verbs.onRemind();
          } else if (canWrite) typeIntoComposer(e);
          return;
        default:
          if (canWrite) typeIntoComposer(e);
          return;
      }
    };

    /** A printable key the stream doesn't use: back to the composer, with the key. */
    const typeIntoComposer = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === " ") return;
      e.preventDefault();
      select(null);
      live.current.onReturnToComposer(e.key);
    };

    // ── drawing ─────────────────────────────────────────────────────────────
    const ctx: BodyContext = { selfId, personOf, onPersonClick: props.onPersonClick, diName };
    const handlers = {
      // Reacting is a message tool: none in an archived conversation (the
      // chips then only say who reacted, with no "Add reaction").
      onReact: canUseTools
        ? (m: ChatMessage, key: string, on: boolean) => live.current.onReact(m, key, on)
        : undefined,
      onOpenChain: (m: ChatMessage) => live.current.onOpenChain(m),
      onJumpTo: (m: ChatMessage) => live.current.onJumpTo?.(m),
      onRetry: (m: ChatMessage) => live.current.onRetry(m),
      onDiscard: (m: ChatMessage) => live.current.onDiscard(m),
      onPersonClick: props.onPersonClick,
      personPreview: props.personPreview,
      renderFiles: props.renderFiles,
      // "Add reaction" at a reactions row's end: its picker is the stream's to know.
      reactionPickerOpen: (m: ChatMessage) => chip === m.id,
      onReactionPickerOpenChange: (m: ChatMessage, open: boolean) => setChip(open ? m.id : null),
    };

    // The one row whose toolbar shows (it finds its own place: U9, message-actions).
    const toolsKey = toolbarRow({ menu: overlayKey, picker: null, hovered, selected });
    const draw = (row: Row, stuck = false): ReactNode => {
      switch (row.type) {
        case "intro":
          return intro;
        case "tail":
          return tail;
        case "day":
          return <DaySeparator at={row.at} stuck={stuck} />;
        case "new":
          return <NewPill />;
        case "event":
          return (
            <EventLine
              message={row.message}
              actor={
                row.message.authorId === selfId
                  ? "You"
                  : authorName(
                      row.message,
                      row.message.authorId ? personOf(row.message.authorId) : undefined,
                    )
              }
            />
          );
        case "deleted":
          return (
            <DeletedRow
              message={row.message}
              settled={row.message.settledId ? rowById(row.message.settledId) : undefined}
              ctx={ctx}
              onOpenChain={handlers.onOpenChain}
            />
          );
        default: {
          const m = row.message;
          const person = m.authorId ? personOf(m.authorId) : undefined;
          const settled = m.settledId ? rowById(m.settledId) : undefined;
          const quoted = m.replyToId ? quoteOf(m.replyToId) : undefined;
          const quotedPerson = quoted?.authorId ? personOf(quoted.authorId) : undefined;
          const editing = editingId === m.id;
          const showTools = canUseTools && !editing && !m.sendState && toolsKey === row.key;
          return (
            <MessageRow
              message={m}
              first={row.first}
              person={person}
              quoted={quoted}
              quotedName={quoted ? authorName(quoted, quotedPerson) : undefined}
              settled={settled}
              ctx={ctx}
              selected={selected === row.key || chip === row.key}
              picked={picked.has(row.key)}
              fresh={row.key === freshKey}
              quoteStub
              inRun={row.inRun}
              arriving={justArrived(liveRef.current, m.id, Date.now())}
              onClick={(e) => {
                // A click inside something portaled out of the row (a picker) isn't the row's.
                if (!e.currentTarget.contains(e.target as Node)) return;
                // ⌥-click: mark unread from here (call 16).
                if (canUseTools && !m.sendState && isMarkUnreadClick(e)) {
                  e.preventDefault();
                  live.current.onMarkUnread(m);
                  return;
                }
                if (!(e.metaKey || e.ctrlKey) || m.sendState) return;
                // ⌘-click on a link, chip or button inside keeps its own meaning.
                const inner = (e.target as Element).closest(
                  'a, button, [role="button"], [contenteditable="true"]',
                );
                if (inner && e.currentTarget.contains(inner)) return;
                e.preventDefault();
                togglePicked(row.key);
                scrollRef.current?.focus({ preventScroll: true });
              }}
              target={lit === row.key}
              domId={`chat-msg-${row.key}`}
              position={positions.get(row.key)}
              setSize={win.hasOlder || win.hasNewer ? -1 : positions.size}
              handlers={handlers}
              onContextMenu={(e) => {
                if (!e.currentTarget.contains(e.target as Node)) return;
                // No toolbar can draw here (editing, sending, an archived
                // conversation), or the browser's menu is the useful one: keep it.
                if (!canUseTools || editing || m.sendState || keepsNativeMenu(e.target)) return;
                e.preventDefault();
                setMenu({ key: row.key, reactions: true });
              }}
              toolbar={
                showTools ? (
                  <HoverToolbar
                    message={m}
                    verbs={verbsFor(m)}
                    menuOpen={menu?.key === row.key}
                    menuWithReactions={menu?.key === row.key && menu.reactions}
                    quickRow={quickRow}
                    onMenuOpenChange={(open) =>
                      setMenu(open ? { key: row.key, reactions: false } : null)
                    }
                    emojiOpen={picker === row.key}
                    onEmojiOpenChange={(open) => setPicker(open ? row.key : null)}
                  />
                ) : undefined
              }
              editor={editing ? live.current.renderEditor(m) : undefined}
            />
          );
        }
      }
    };

    const onItemPointer = (key: string) => (e: React.PointerEvent<HTMLDivElement>) => {
      const next = hoverFromMove(e.currentTarget, e.target, key);
      if (next !== undefined) setHovered(next);
    };

    const virtualItems = virtualizer.getVirtualItems();
    const viewingFrom = win.hasNewer ? (win.rows[win.hasOlder ? 1 : 0]?.createdAt ?? null) : null;

    return (
      <div className="relative flex min-h-0 flex-1 flex-col">
        {loadingFirst ? (
          <div aria-busy className="flex flex-1 flex-col justify-end gap-4 px-(--pad-x-sm) pb-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="grid grid-cols-[var(--avatar-feed)_minmax(0,1fr)] gap-x-3">
                <Skeleton className="size-(--avatar-feed) rounded-full" />
                <div className="flex flex-col gap-2 pt-1">
                  <Skeleton className="h-3 w-1/4" />
                  <Skeleton className="h-3 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div
            ref={scrollRef}
            role="feed"
            aria-busy={win.loading}
            aria-label="Messages"
            aria-activedescendant={selected ? `chat-msg-${selected}` : undefined}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the feed takes focus to step through messages
            tabIndex={0}
            onScroll={onScroll}
            onKeyDown={onKeyDown}
            onPointerLeave={() => setHovered(null)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !overlayKey) {
                setSelected(null);
              }
            }}
            data-testid="message-stream"
            className="chat-stream flex min-h-0 flex-1 flex-col px-2 outline-none"
          >
            {/* A short conversation sits at the bottom, by the composer (frame 7). */}
            <div
              className="relative mt-auto w-full shrink-0"
              style={{ height: virtualizer.getTotalSize() }}
            >
              {virtualItems.map((v) => {
                const row = rows[v.index];
                if (!row) return null;
                const sticky = v.index === activeSticky.current;
                // Stuck (a pill) only once the stream has scrolled past its own place.
                const stuck = sticky && v.start < (virtualizer.scrollOffset ?? 0);
                return (
                  <div
                    key={v.key}
                    data-key={row.key}
                    data-index={v.index}
                    data-sticky={sticky ? "" : undefined}
                    data-stuck={stuck ? "" : undefined}
                    ref={virtualizer.measureElement}
                    className="chat-stream-item"
                    // Every item says what the pointer is over: a message, or
                    // nothing (a day line, an event, the gap before a person).
                    // `pointerover` too: a wheel scroll under a still pointer
                    // sends no move, only the boundary events.
                    onPointerMove={onItemPointer(row.key)}
                    onPointerOver={onItemPointer(row.key)}
                    style={sticky ? undefined : { transform: `translateY(${v.start}px)` }}
                  >
                    {draw(row, stuck)}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div aria-live="polite" className="sr-only">
          {announce}
        </div>
        {viewingFrom ? (
          <div
            className={cn(
              FLOATING_SURFACE,
              "absolute bottom-3 left-1/2 z-20 flex h-(--ctrl-h) -translate-x-1/2 items-center gap-2.5 rounded-full pr-1 pl-3 text-sm text-muted-foreground shadow-md",
            )}
          >
            <span>Viewing messages from {formatPastDay(viewingFrom)}</span>
            <Button
              size="sm"
              variant="secondary"
              className="rounded-full"
              onClick={() => live.current.onJumpToLatest()}
            >
              Jump to present
            </Button>
          </div>
        ) : fresh > 0 ? (
          <button
            type="button"
            onClick={() => virtualizer.scrollToEnd({ behavior: "smooth" })}
            className={cn(
              FLOATING_SURFACE,
              "absolute bottom-3 left-1/2 z-20 inline-flex h-(--ctrl-h) -translate-x-1/2 items-center gap-1.5 rounded-full px-3 text-sm text-foreground shadow-md hover:bg-state-hover",
            )}
          >
            {fresh} new
            <ArrowDown aria-hidden className="size-icon-sm" />
          </button>
        ) : null}
      </div>
    );
  },
);
