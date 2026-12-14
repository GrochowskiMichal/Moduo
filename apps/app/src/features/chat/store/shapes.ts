// The chat store's shapes, timing and sizes (split out of `store.ts`, which
// re-exports them): what the screens read, and the knobs tests turn.

import type { ChatFileGate } from "../files/gate";
import type {
  ChatChannel,
  ChatKey,
  ChatMember,
  ChatMessage,
  ChatPerson,
  ChatUnread,
} from "../model";
import type { ChatLiveSource } from "../realtime";
import type { ChatDeviceCopy } from "./device-copy";

// ── Shapes ──────────────────────────────────────────────────────────────────

export type ChatStatus = "idle" | "loading" | "ready" | "error";

/** One conversation's stream as the screen draws it. */
export type ChatWindow = {
  /** Oldest first: server rows (with your writes on top), then your unsent sends. */
  rows: ChatMessage[];
  hasOlder: boolean;
  /** A jump window that doesn't reach the newest message (the jump bar). */
  hasNewer: boolean;
  loading: boolean;
  /** The server answered this session (rows from the device show before it does). */
  loaded: boolean;
  /** Where "New" sits: your read mark when the conversation opened. It never jumps. */
  newAfter: ChatKey | null;
  /** The message a jump landed on. */
  target: string | null;
};

/** A chain: its root and replies, oldest first. */
export type ChatChain = {
  root: ChatMessage | null;
  replies: ChatMessage[];
  loading: boolean;
  loaded: boolean;
};

export type ChatSnapshot = {
  status: ChatStatus;
  error: string | null;
  /** Showing the device copy: the server hasn't answered yet this session. */
  fromDevice: boolean;
  /** No network: "You're offline · reading from this device". */
  offline: boolean;
  /**
   * The workspace's plan doesn't include chat (CH4a, spec §1): every
   * conversation stays readable and searchable, writing waits for the plan.
   */
  paused: boolean;
  channels: Record<string, ChatChannel>;
  mine: Record<string, ChatMember>;
  people: Record<string, ChatPerson>;
  /** The badge slice: per-conversation counts, moved by the store as rows arrive. */
  unread: Record<string, ChatUnread>;
  windows: Record<string, ChatWindow>;
  chains: Record<string, ChatChain>;
  /** Sends not confirmed yet (waiting or failed). */
  waiting: number;
};

export type ChatWriteResult = { ok: true } | { ok: false; offline: boolean; message: string };

export const EMPTY_CHAT_SNAPSHOT: ChatSnapshot = {
  status: "idle",
  error: null,
  fromDevice: false,
  offline: false,
  paused: false,
  channels: {},
  mine: {},
  people: {},
  unread: {},
  windows: {},
  chains: {},
  waiting: 0,
};

export type Conv = {
  /** Server rows held in memory, by id. */
  rows: Map<string, ChatMessage>;
  /** The window's oldest edge (a server row's key); null: nothing paged yet. */
  lo: ChatKey | null;
  hasOlder: boolean;
  /** A jump window's newest edge; null: the window reaches the newest message. */
  hi: ChatKey | null;
  loading: boolean;
  loaded: boolean;
  newAfter: ChatKey | null;
  target: string | null;
};

/** A write shown over one message until its answer comes back. */
export type Overlay = { id: string; apply: (row: ChatMessage) => ChatMessage };

// ── Timing and sizes ────────────────────────────────────────────────────────

export type ChatStoreTiming = {
  /** A delta read starts this far before its cursor (a late commit is still read). */
  lagMs: number;
  /** The device copy is written this long after the last change. */
  persistMs: number;
  /** The read mark is sent this long after it last moved. */
  markReadMs: number;
  /** The access check runs at least this often. */
  accessCheckMs: number;
  /** The safety catch-up (events can be lost with the socket up): this often, from
   *  one tab per person while it shows (DP-2). */
  gapFillMs: number;
  /** Coming back to the window reads at most this often. */
  focusThrottleMs: number;
  /** While offline, the server is tried again this often. */
  retryMs: number;
  /** Catch-ups start at least this far apart, and a rejoin waits this long plus
   *  up to 1.5× more (jitter: every client rejoins at once after a server
   *  restart); joins that arrive meanwhile (four sources at once) fill one gap. */
  joinDebounceMs: number;
  /** The sending limit said "not now": the outbox goes on this much later. */
  sendLimitMs: number;
};

export const DEFAULT_CHAT_TIMING: ChatStoreTiming = {
  lagMs: 5 * 60_000,
  persistMs: 800,
  markReadMs: 600,
  accessCheckMs: 10 * 60_000,
  gapFillMs: 5 * 60_000,
  focusThrottleMs: 5_000,
  retryMs: 20_000,
  joinDebounceMs: 2_000,
  sendLimitMs: 10_000,
};

/** CV-9: why a message of files only whose files all stopped isn't sent. */
export const FILES_ALL_STOPPED = "its files didn't upload";

/** The stream's page: it draws 50 and needs one past the edge. */
export const PAGE = 51;
/** A jump loads this many on each side of its target (+1 to know there's more). */
export const JUMP_SPAN = 100;
/** Messages kept on the device per conversation (spike 2: ≤ ~500). */
export const DEVICE_KEEP = 500;
/** A conversation that isn't open keeps at most this many in memory (≤ ~1,500 in all). */
export const MEMORY_KEEP = PAGE;
/** PostgREST answers at most 1,000 rows: a delta reads in pages of this. */
export const DELTA_LIMIT = 1000;
/** A delta further behind than this many pages stops; open windows read their newest page again. */
export const DELTA_MAX_PAGES = 20;
/** At most this many conversations named in a delta (the request's URL); more: the workspace. */
export const DELTA_SCOPE_MAX = 100;

export type ChatStoreOptions = {
  copy?: ChatDeviceCopy;
  live?: ChatLiveSource;
  timing?: Partial<ChatStoreTiming>;
  /** Rows per delta page (tests page with fewer). */
  deltaLimit?: number;
  /** CV-9: whether a message's files are up (a send with files waits for them). */
  files?: ChatFileGate;
  /**
   * CV-21: whether replies to posts made through this key of yours reach you
   * (Settings' "Replies to posts by <key>"; on when unset).
   */
  keyRepliesOn?: (keyId: string) => boolean;
};
