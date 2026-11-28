// Pieces of the Mail shell (MR-9) split out of mail-shell.tsx: the list pane's
// body, the triage toast, the place heading and the per-account mailbox read.
// Shared by today's shell and Mail v4's centre (specs/mail-v4.md MV4-2).

import { type ComponentProps, type ReactNode, useEffect, useState } from "react";

import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { mailViewKey } from "@/lib/runtime.types";
import type {
  MailAsideOp,
  MailMailbox,
  MailOpInput,
  MailTab,
  MailView,
} from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";

import type { MailStore } from "../store/mail-store";
import { triageToastLabel } from "./hint-line";
import { MailBulkReader } from "./mail-bulk-reader";
import { UNIFIED_FOLDERS } from "./mail-rail";
import {
  type MailConnectProvider,
  MailFirstSync,
  type mailListState,
  MailListStateView,
  type MailTabUnread,
} from "./mail-states";
import { type MailTabDef, sameTab } from "./mail-tabs";
import { KEYED_TOAST } from "./mail-toast";

/** The scoped account's inbox, where its tab counts are keyed (`mailbox:<id>|<tab>`). */
export function scopedInboxView(
  mailboxes: Record<string, MailMailbox[]>,
  accountId: string | null,
): MailView | undefined {
  const box = accountId ? mailboxes[accountId]?.find((b) => b.role === "inbox") : undefined;
  return box ? { kind: "mailbox", mailboxId: box.id } : undefined;
}

/** The other tabs with unread mail, offered from a clear tab (spec §4). */
export function otherTabsWithUnread(
  tabs: readonly MailTabDef[],
  current: MailTab,
  counts: ReturnType<MailStore["getState"]>["counts"],
  countView: MailView,
): MailTabUnread[] {
  return tabs
    .filter((t) => !sameTab(t.tab, current))
    .map((t) => ({ ...t, unread: counts?.byViewKey[mailViewKey(countView, t.tab)] ?? 0 }))
    .filter((t) => t.unread > 0);
}

/** The list pane's body: a place the page renders (the Outbox), the rows, or the list state. */
export function MailListBody({
  place,
  view,
  state,
  onConnect,
  onTab,
  onBackToInbox,
  children,
}: {
  place?: (view: MailView) => ReactNode | null;
  view: MailView;
  state: ReturnType<typeof mailListState>;
  onConnect: (provider?: MailConnectProvider) => void;
  onTab: (tab: MailTab) => void;
  onBackToInbox: () => void;
  children: ReactNode;
}) {
  const own = place?.(view);
  if (own != null) return own;
  if (state.kind === "rows") return children;
  if (state.kind === "first_sync") return <MailFirstSync />;
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-4">
      <MailListStateView
        state={state}
        onConnect={onConnect}
        onTab={onTab}
        onBackToInbox={onBackToInbox}
      />
    </div>
  );
}

/**
 * One toast for every triage action (specs/mail-improve.md §3, AC10): where the threads
 * went, Undo and its key. A click's toast teaches the key. One at a time: the latest
 * action's replaces the last.
 */
export function showTriageToast(t: {
  kind: MailOpInput["kind"] | MailAsideOp;
  count: number;
  args: MailOpInput["args"] | undefined;
  boxes: Record<string, MailMailbox[]>;
  teach: string | undefined;
  onUndo: () => void;
  /** Mail v4: no middle dot ("Done, in Archive", §0.8). */
  v4?: boolean;
}) {
  const boxId = (t.args as { mailboxId?: string } | undefined)?.mailboxId;
  const target = boxId
    ? Object.values(t.boxes)
        .flat()
        .find((b) => b.id === boxId)?.name
    : null;
  undoToast(triageToastLabel(t.kind, t.count, t.args, target, t.v4 ? ", " : " · "), {
    onUndo: t.onUndo,
    undoKey: isMacPlatform() ? "⌘Z" : "Ctrl+Z",
    id: MAIL_TRIAGE_TOAST,
    className: KEYED_TOAST,
    description: t.teach ? `Next time press ${t.teach}` : undefined,
  });
}

/** The reader slot: the bulk summary while two or more threads are picked (spec §6). */
export function ReaderSlot({
  bulk,
  reader,
}: {
  bulk: ComponentProps<typeof MailBulkReader> | null;
  reader: () => ReactNode;
}) {
  if (bulk) return <MailBulkReader {...bulk} />;
  return reader() ?? null;
}

/** Mail's triage toasts share one id: the latest action's replaces the last. */
export const MAIL_TRIAGE_TOAST = "mail-triage";

export const SMART_VIEW_NAMES: Partial<Record<MailView["kind"], string>> = {
  snoozed: "Snoozed",
  followups: "Follow-ups",
  new_senders: "New senders",
  outbox: "Outbox",
};

/** The folder name the empty state names. */
export function viewFolderName(view: MailView, mailboxes: Record<string, MailMailbox[]>): string {
  if (view.kind === "unified") {
    return UNIFIED_FOLDERS.find((f) => f.role === view.role)?.label ?? "this folder";
  }
  if (view.kind === "mailbox") {
    return (
      Object.values(mailboxes)
        .flat()
        .find((b) => b.id === view.mailboxId)?.name ?? "this folder"
    );
  }
  return "this view";
}

/** Outside Inbox, the place's name sits where the tabs would be (spec §3). */
export function PlaceHeading({
  view,
  mailboxes,
  hidden,
  accountCount,
}: {
  view: MailView;
  mailboxes: Record<string, MailMailbox[]>;
  hidden: boolean;
  accountCount: number;
}) {
  if (hidden || accountCount === 0) return null;
  return (
    <h2 className="truncate px-4 pt-3 text-sm font-semibold text-foreground">
      {SMART_VIEW_NAMES[view.kind] ?? viewFolderName(view, mailboxes)}
    </h2>
  );
}

/** Each account's mailboxes, refetched when the engine's threads change. */
export function useAccountMailboxes(
  engine: ReturnType<MailStore["getState"]>["engine"],
  accounts: readonly { id: string }[],
  version: unknown,
): Record<string, MailMailbox[]> {
  const [mailboxes, setMailboxes] = useState<Record<string, MailMailbox[]>>({});
  useEffect(() => {
    if (!engine) return;
    let gone = false;
    void Promise.all(
      accounts.map(async (a) => [a.id, await engine.listMailboxes(a.id)] as const),
    ).then(
      (pairs) => {
        if (!gone) setMailboxes(Object.fromEntries(pairs));
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [engine, accounts, version]);
  return mailboxes;
}
