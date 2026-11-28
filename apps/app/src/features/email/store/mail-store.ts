// The mail front-end store (decision 11): one external store, read through
// `useSyncExternalStore` with selectors, written only by the provider's
// controller and `features/email/commands/`. The engine stays the truth for
// rows; this holds the app-wide facts (counts, accounts, failed ops, the undo
// stack, announcements) and a version that bumps when threads change.

import type { MailOpKind } from "@contracts/mail";

import type { MailComposeEngine } from "@/lib/runtime.types.mail-compose";
import type {
  MailAccount,
  MailAsideOp,
  MailCounts,
  MailEngine,
  MailOpRecord,
  MailThreadRow,
} from "@/lib/runtime.types.mail-engine";

import type { MailLinkedKind } from "../commands/spine";
import { DEFAULT_MAIL_BEHAVIOR, type MailBehavior } from "../engine/behavior";

export type MailUndoEntry = {
  opIds: string[];
  /** The op, or Mail v4's Set aside and back (MV4-6). */
  kind: MailOpKind | MailAsideOp;
  threadIds: string[];
  atMs: number;
};

/** The side panel's views (specs/mail-v3.md §10, decision 16): ⌥1 Today, ⌥2 Contact, ⌥3 Task.
 *  Mail v4 adds Details and Note (specs/mail-v4.md §8) and puts Contact first. */
export type MailPanelView = "today" | "contact" | "task" | "details" | "note";

export type MailStoreState = {
  engine: MailEngine | null;
  /** The compose port when the provider supplies one (the fixture's); the page
   *  otherwise reads the runtime's. */
  compose: MailComposeEngine | null;
  behavior: MailBehavior;
  counts: MailCounts | null;
  /** What the nav and Dock show (follows `behavior.badge`). */
  badge: number;
  accounts: MailAccount[];
  failedOps: MailOpRecord[];
  undoStack: MailUndoEntry[];
  /** Snoozes that came due while the app was closed, announced once at launch. */
  awayReturned: string[];
  /** Due follow-ups shown at the inbox top until dismissed. */
  followupsDue: MailThreadRow[];
  dismissedFollowups: string[];
  /** The spine kinds each thread links to, for the row flags (specs/mail-v3.md
   *  decision 7): one batched read per list window, refreshed when links change. */
  linkedKinds: Record<string, MailLinkedKind[]>;
  /** The side panel's view, or null while it is hidden: the person's setting only
   *  (⌥0, ⌥1–3, the panel button). Below 1180 px it shows as an icon strip
   *  (`panels/side-panel.tsx`). */
  panel: MailPanelView | null;
  /** Bumps each time the person asks for a view (⌥1–3, `t`): below 1180 px the strip
   *  opens that view over the reader. */
  panelAsked: number;
  /** Bumps on every `threads_changed`; list windows re-read on change. */
  threadsVersion: number;
  changedViewKeys: string[];
};

export type MailStore = {
  getState(): MailStoreState;
  setState(patch: Partial<MailStoreState> | ((s: MailStoreState) => Partial<MailStoreState>)): void;
  subscribe(listener: () => void): () => void;
};

export const UNDO_STACK_MAX = 20;

export function initialMailState(): MailStoreState {
  return {
    engine: null,
    compose: null,
    behavior: DEFAULT_MAIL_BEHAVIOR,
    counts: null,
    badge: 0,
    accounts: [],
    failedOps: [],
    undoStack: [],
    awayReturned: [],
    followupsDue: [],
    dismissedFollowups: [],
    linkedKinds: {},
    panel: "today",
    panelAsked: 0,
    threadsVersion: 0,
    changedViewKeys: [],
  };
}

export function createMailStore(init: Partial<MailStoreState> = {}): MailStore {
  let state: MailStoreState = { ...initialMailState(), ...init };
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    setState(patch) {
      const next = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...next };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The app's one mail store (the provider binds the engine to it). */
export const mailStore: MailStore = createMailStore();
