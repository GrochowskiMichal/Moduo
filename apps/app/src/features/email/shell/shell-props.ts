// The Mail shell's props and imperative API (ui/mail-shell.tsx), kept beside it so the
// shell stays readable in one piece.

import type { ReactNode } from "react";

import type {
  MailAsideOp,
  MailOpInput,
  MailThreadRow,
  MailView,
} from "@/lib/runtime.types.mail-engine";

import type { MailDensity } from "../engine/behavior";
import type { MailKeyId } from "../keys";
import type { MailStore, MailUndoEntry } from "../store/mail-store";
import type { MailConnectProvider } from "../ui/mail-states";
import type { V4AsideSlot } from "../v4/use-v4-aside";
import type { V4OutboxState } from "../v4/use-v4-outbox";
import type { V4ReaderSlot } from "../v4/use-v4-reader";
import type { LinkedKindsRead } from "./use-linked-kinds";

/** What the shell's `act` applies: an op, or Mail v4's Set aside and back (MV4-6). */
export type MailActKind = MailOpInput["kind"] | MailAsideOp;

/** `quiet`: no result toast (Send & Done: the undo-send toast speaks for it).
 *  `teach`: the key a pointer action could have used, said in the toast. */
export type MailActOptions = { quiet?: boolean; teach?: string };

/** What the page drives from outside the shell: pickers that finish an action
 * (snooze, move) go through `act` so they auto-advance like Done (AC14). */
export type MailShellApi = {
  /** Applies an op as one undoable action; answers with its undo entry (null if refused). */
  act(
    kind: MailActKind,
    threadIds: string[],
    args?: MailOpInput["args"],
    opts?: MailActOptions,
  ): Promise<MailUndoEntry | null>;
  /** Undoes that entry and selects and opens the first thread it restored. */
  undo(entry: MailUndoEntry): Promise<void>;
  /** The loaded row for a thread, when it is in the current window. */
  row(threadId: string): MailThreadRow | null;
  /** Selects and opens a thread. */
  open(threadId: string): void;
  /** Mail v4: opens Mail's search (on `query`, run at once). */
  search(query?: string): void;
};

export type MailShellProps = {
  store?: MailStore;
  now?: () => number;
  density?: MailDensity;
  previewLines?: 1 | 2;
  /** Shortcut hints after a click (X21): Settings → Keyboard's "Show keyboard hints". */
  showHints?: boolean;
  screenerOn?: boolean;
  customTabs?: readonly { id: string; label: string }[];
  /** The reader slot; with `listEmpty` it shows `empty` (inbox zero's next tabs) or
   *  stays blank (spec §4, specs/mail-improve.md AC22). */
  renderReader?: (
    threadId: string | null,
    ctx: { listEmpty: boolean; empty: ReactNode; v4?: V4ReaderSlot },
  ) => ReactNode;
  /** Runs before the undo key undoes triage: true when it undid something (a send). */
  onUndoFirst?: () => boolean;
  /** Actions beside "N selected" (multi-select), e.g. Labels. */
  renderSelectionActions?: (threadIds: string[]) => ReactNode;
  /** Connect an account; the first-run card names the provider it picked. */
  onConnect?: (provider?: MailConnectProvider) => void;
  /** Reconnect: the connect dialog in reconnect mode for that account (AC5). */
  onReconnect?: (accountId: string) => void;
  /** Retry now: Sync now for that account (AC5). */
  onRetryAccount?: (accountId: string) => void;
  /** A place the page renders itself instead of the thread list (the Outbox); null = the list. */
  renderPlace?: (view: MailView) => ReactNode | null;
  /** Above the list for a place (failed sends at the top of Drafts). */
  renderListTop?: (view: MailView) => ReactNode;
  /** Keys handed to sibling surfaces (snooze picker, move, compose, spine). */
  onIntent?: (intent: MailKeyId, threadIds: string[]) => void;
  initialView?: MailView;
  /** Opens with this thread selected (the `?thread=` deep link). */
  initialThreadId?: string | null;
  /** Filled with the shell's imperative API (see `MailShellApi`). */
  apiRef?: { current: MailShellApi | null };
  /** Shows Subscriptions in the rail; the page renders it in the reader slot. */
  onOpenSubscriptions?: () => void;
  subscriptionsActive?: boolean;
  /** Shows Attachments in the rail; the page renders it in the reader slot. */
  onOpenAttachments?: () => void;
  attachmentsActive?: boolean;
  /** The rail's Sync button: Sync now across accounts. */
  onSyncNow?: () => void;
  /** The rail's settings button; defaults to Settings → Mail. */
  onOpenSettings?: () => void;
  /** Called when a rail folder is picked (the page leaves Subscriptions). */
  onViewChange?: (view: MailView) => void;
  /** The open thread changed (the page's Today panel acts on it). */
  /** `follow`: whether an email is open, and the first row j would land on (call 159). */
  onCursorChange?: (
    threadId: string | null,
    follow?: { open: boolean; first: string | null },
  ) => void;
  /** The row flags' batched spine read (`MailSpinePort.linkedKindsFor`, decision 7). */
  linkedKindsFor?: LinkedKindsRead;
  /** Threads with a draft whose send failed: their rows say "Not sent". */
  notSentThreadIds?: ReadonlySet<string>;
  /**
   * Mail v4's frame (MV4-1, `moduo:mail:v4`): the shared shell's three cards, the
   * left panel in the left one, the list and reader in the centre and `right` in
   * the right one; no hint line. Off, the shell is today's.
   */
  v4?: boolean;
  /** v4: the right card's body (the side panel's views); shown while `panel` is set. */
  right?: ReactNode;
  /** v4: the reader slot holds something that isn't a conversation (a new email,
   *  Subscriptions, Attachments): in Full it takes the list's place. */
  readerTaken?: boolean;
  /** Mail v4: Esc after the selection closes the composer (keeping the draft); true if it did. */
  closeComposer?: () => boolean;
  /** v4: leaves Subscriptions or Attachments (Esc, the back button). */
  onCloseReaderSlot?: () => void;
  /** v4: the Outbox (MV4-7), read from the compose port: its rows and the place's count. */
  v4Outbox?: V4OutboxState | null;
  /** v4: Set aside's reply boxes (MV4-6), from the page while its page shows. */
  aside?: V4AsideSlot | null;
};
