// Mail v4's left panel (MV4-1, REPLAN calls 4 a, 62 b, design review 1): the
// shared shell's left card, built like Tasks' and Notes' sidebars. No title row,
// sync or settings button and no New message (New is the bottom bar's). The
// places you work in first, each with its count: Inbox, New senders (only while
// the Screener is on), Set aside (MV4-6, while the engine has it), Snoozed,
// Follow-ups, Drafts, Sent, then Outbox while it holds mail. Then Accounts (each account's folders folded, a click scopes the
// list as today) and Saved searches. Archived, Deleted and Spam sit in the
// pinned footer, as Tasks' Archived and Recently deleted do, with Recently seen
// (MV4-9) at its far end. Folders you made can be renamed and deleted from their
// menu (folder-menu.tsx); a saved search's menu makes it a tab, renames or deletes
// it (frame inbox-savedb). Subscriptions opens from the Newsletters tab's menu and
// Attachments is search's Files filter (call 63 a), so neither is a place here.

import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowUpFromLine,
  Bookmark,
  ChevronRight,
  Clock,
  FileText,
  Folder,
  Funnel,
  History,
  Inbox,
  type LucideIcon,
  Mails,
  OctagonAlert,
  PanelTop,
  PanelTopOpen,
  Pencil,
  Reply,
  Send,
  Trash2,
  UserPlus,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { SidebarFooter, type SidebarFooterItem } from "@/components/app/sidebar-footer";
import type { LabelColor } from "@/components/tag-colors";
import { Button } from "@/components/ui/button";
import { type MenuKit, NavRow, NavRowDot, NavSectionHeader } from "@/components/ui/nav-row";
import { Progress } from "@/components/ui/progress";
import { mailViewKey } from "@/lib/runtime.types";
import type {
  MailAccount,
  MailCounts,
  MailMailbox,
  MailView,
} from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";

import { addSavedSearch, deleteSavedSearch, renameSavedSearch } from "../hooks/use-saved-searches";
import type { SavedSearch } from "../search/palette";
import { useRoving } from "../shell/roving";
import { mailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { drafts } from "../ui/mail-rail";
import { RAIL_COUNT_READ, railAccounts, railCount, type RailViewCounts } from "../ui/rail-counts";
import { folderLabel, type FolderOps, useFolderMenu } from "./folder-menu";
import { forgetSearchTab, MAX_SEARCH_TABS, setSearchTab, useSearchTabs } from "./saved-tabs";

const INBOX: MailView = { kind: "unified", role: "inbox" };
const DRAFTS: MailView = { kind: "unified", role: "drafts" };
const SENT: MailView = { kind: "unified", role: "sent" };
const ARCHIVE: MailView = { kind: "unified", role: "archive" };
const TRASH: MailView = { kind: "unified", role: "trash" };
const SPAM: MailView = { kind: "unified", role: "spam" };
const RECENT: MailView = { kind: "recent" };

export type MailLeftPanelProps = {
  current: MailView;
  counts: MailCounts | null;
  accounts: readonly MailAccount[];
  mailboxes: Readonly<Record<string, readonly MailMailbox[]>>;
  hues: Readonly<Record<string, LabelColor>>;
  outboxCount: number;
  screenerOn: boolean;
  onSelect: (view: MailView) => void;
  /** The smart places' counts. */
  viewCounts?: RailViewCounts;
  /** Saved searches; each opens Mail's search on its query. */
  savedSearches?: readonly SavedSearch[];
  onOpenSearch?: (query: string) => void;
  /** The store is still loading: Saved searches stay hidden. */
  loading?: boolean;
  /** The account the list is scoped to (a click on its row), else null. */
  scope?: string | null;
  onScope?: (accountId: string) => void;
  onCancelBackfill?: (accountId: string) => void;
  /** "Load more history": walk below the synced floor (AC6). */
  onLoadHistory?: (accountId: string) => void;
  /** Set aside is a place (MV4-6): the engine has the verb. */
  setAside?: boolean;
  /** Outbox sends that failed (MV4-7): "1 failed" in amber in place of the count. */
  outboxFailed?: number;
  /** An account that needs reconnecting offers Reconnect under its row (MV4-12a). */
  onReconnect?: (accountId: string) => void;
  /** The Inbox shows Tabs: a saved search's menu offers Make a tab (default: the
   *  app's mail store says so). */
  inboxTabs?: boolean;
} & FolderOps;

/**
 * The places' counts. First run (no account yet, once the store has loaded) lists the
 * places without counts or the Follow-ups dot, and no Accounts or Saved searches (§1,
 * AC65); while it loads, Saved searches stay hidden too.
 */
function placeCounts(p: {
  loading: boolean;
  accounts: readonly MailAccount[];
  counts: MailCounts | null;
  mailboxes: Readonly<Record<string, readonly MailMailbox[]>>;
  c: RailViewCounts;
}) {
  const none = !p.loading && p.accounts.length === 0;
  // First sync (#first-sync): the counts are still coming, so each shows as a skeleton.
  const syncing = p.accounts.length > 0 && p.accounts.every((a) => a.syncState === "first_sync");
  const hidden = none || syncing;
  const inbox = p.counts?.byViewKey[mailViewKey(INBOX)] ?? 0;
  const due = none ? 0 : (p.c.followupsDue ?? 0);
  const pending = syncing ? <CountSkeleton /> : undefined;
  const n = (count: number | undefined) => (hidden ? undefined : count);
  return {
    /** Saved searches hide while loading and at first run. */
    hideSaved: p.loading || p.accounts.length === 0,
    n,
    /** A smart place's count, read at most RAIL_COUNT_READ rows: past it, "99+" (L12). */
    smart: (count: number | undefined, mark?: ReactNode) => {
      const shown = n(count);
      if (shown === undefined || shown < RAIL_COUNT_READ) return { count: shown, indicator: mark };
      return {
        count: undefined,
        indicator: (
          <>
            {mark}
            <ManyCount n={shown} />
          </>
        ),
      };
    },
    inbox,
    inboxLabel: hidden ? undefined : `${inbox} unread`,
    draftCount: drafts(p.counts, p.mailboxes),
    pending,
    followMark:
      due > 0 || pending ? (
        <>
          {due > 0 ? <DueDot due={due} /> : null}
          {pending}
        </>
      ) : undefined,
  };
}

export function MailLeftPanel({
  current,
  counts,
  accounts,
  mailboxes,
  hues,
  outboxCount,
  screenerOn,
  onSelect,
  viewCounts: c = {},
  savedSearches = [],
  onOpenSearch,
  loading = false,
  scope = null,
  onScope,
  onCancelBackfill,
  onLoadHistory,
  onReconnect,
  setAside = false,
  outboxFailed = 0,
  onRenameFolder,
  onDeleteFolder,
  inboxTabs,
}: MailLeftPanelProps) {
  const currentKey = mailViewKey(current);
  // A saved search shown as an Inbox tab carries the tab mark (MV4-2, 6 a).
  const tabbedSearches = new Set(useSearchTabs(savedSearches).map((s) => s.id));
  const storeTabs = useMailStore((s) => s.behavior.inbox === "tabs", mailStore);
  // One Tab stop with arrows inside, as Mail's rail has been (specs/mail-improve.md §6).
  const body = useRef<HTMLDivElement>(null);
  const roving = useRoving(body, { axis: "vertical" });
  const place = (view: MailView) => ({
    current: currentKey === mailViewKey(view),
    onSelect: () => onSelect(view),
  });
  const footer = (icon: LucideIcon, label: string, view: MailView): SidebarFooterItem => ({
    icon,
    label,
    active: currentKey === mailViewKey(view),
    onSelect: () => onSelect(view),
  });
  const { hideSaved, n, smart, inbox, inboxLabel, draftCount, pending, followMark } = placeCounts({
    loading,
    accounts,
    counts,
    mailboxes,
    c,
  });
  const shown = railAccounts(accounts);
  return (
    <div data-mail-pane="rail" className="flex h-full min-h-0 flex-col gap-3">
      <div
        ref={body}
        data-rail-body
        onKeyDown={roving.onKeyDown}
        onFocus={roving.onFocus}
        className="pane-scroll min-h-0 flex-1 overflow-auto"
      >
        <nav aria-label="Mail places" className="flex flex-col gap-px">
          <NavRow
            label="Inbox"
            icon={<Inbox aria-hidden />}
            count={n(inbox)}
            indicator={pending}
            countLabel={inboxLabel}
            {...place(INBOX)}
          />
          {screenerOn ? (
            <NavRow
              label="New senders"
              icon={<UserPlus aria-hidden />}
              {...smart(c.newSenders, pending)}
              {...place({ kind: "new_senders" })}
            />
          ) : null}
          {setAside ? (
            <NavRow
              label="Set aside"
              icon={<Bookmark aria-hidden />}
              {...smart(c.setAside, pending)}
              {...place({ kind: "set_aside" })}
            />
          ) : null}
          <NavRow
            label="Snoozed"
            icon={<Clock aria-hidden />}
            {...smart(c.snoozed, pending)}
            {...place({ kind: "snoozed" })}
          />
          <NavRow
            label="Follow-ups"
            icon={<Reply aria-hidden />}
            {...smart(c.followups, followMark)}
            {...place({ kind: "followups" })}
          />
          <NavRow
            label="Drafts"
            icon={<FileText aria-hidden />}
            count={n(draftCount)}
            indicator={pending}
            {...place(DRAFTS)}
          />
          <NavRow label="Sent" icon={<Send aria-hidden />} {...place(SENT)} />
          {/* Shown while it holds a message; it stays while you're on it (spec edge cases). */}
          {outboxCount > 0 || currentKey === "outbox" ? (
            <NavRow
              label="Outbox"
              icon={<ArrowUpFromLine aria-hidden />}
              count={outboxFailed > 0 ? undefined : outboxCount}
              countLabel={`${outboxCount} waiting to send`}
              indicator={
                outboxFailed > 0 ? (
                  <span data-outbox-failed className="text-xs text-warning tabular-nums">
                    <span className="sr-only">, </span>
                    {outboxFailed} failed
                  </span>
                ) : undefined
              }
              {...place({ kind: "outbox" })}
            />
          ) : null}

          {shown.length > 0 ? (
            <section aria-label="Accounts" className="mt-2 flex flex-col gap-px">
              <NavSectionHeader label="Accounts" />
              {shown.map((a) => (
                <AccountPlace
                  key={a.id}
                  account={a}
                  boxes={mailboxes[a.id] ?? []}
                  hue={hues[a.id] ?? "gray"}
                  multi={shown.length > 1}
                  scoped={scope === a.id}
                  currentKey={currentKey}
                  onScope={onScope}
                  onSelect={onSelect}
                  onCancelBackfill={onCancelBackfill}
                  onLoadHistory={onLoadHistory}
                  onReconnect={onReconnect}
                  folderOps={{ onRenameFolder, onDeleteFolder }}
                />
              ))}
            </section>
          ) : null}

          {hideSaved ? null : (
            <SavedSearches
              searches={savedSearches}
              tabbed={tabbedSearches}
              inboxTabs={inboxTabs ?? storeTabs}
              onOpenSearch={onOpenSearch}
            />
          )}
        </nav>
      </div>
      {/* Pinned under the scrolling rows, as Tasks' and Notes' (MOD-140). Spam is
          the icon alone, so Archived and Deleted keep their words. */}
      <SidebarFooter
        label="Archived, deleted, spam and recently seen"
        items={[
          footer(Archive, "Archived", ARCHIVE),
          footer(Trash2, "Deleted", TRASH),
          { ...footer(OctagonAlert, "Spam", SPAM), iconOnly: true },
          // Recently seen (MV4-9, g r): icon-only, at the right (§0.5).
          { ...footer(History, "Recently seen", RECENT), iconOnly: true, push: true },
        ]}
      />
    </div>
  );
}

/** A count past what the rail reads: "99+" where the number goes (L12). */
function ManyCount({ n }: { n: number }) {
  return (
    <span data-count-many className="font-sans text-xs text-muted-foreground tabular-nums">
      <span aria-hidden>{railCount(n)}</span>
      <span className="sr-only">, more than {RAIL_COUNT_READ - 1}</span>
    </span>
  );
}

/** A count still on its way: a skeleton where the number goes (§1 States). */
function CountSkeleton() {
  // A span (not Skeleton's div): it sits inside the account row's button too.
  return (
    <span
      aria-hidden
      data-count-pending
      className="h-2 w-5 shrink-0 animate-pulse rounded-full bg-state-active motion-reduce:animate-none"
    />
  );
}

/** Follow-ups that came due: the amber dot, read out as "N due". */
function DueDot({ due }: { due: number }) {
  return (
    <span data-slot="rail-due-dot" className="flex items-center">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
      <span className="sr-only">, {due} due</span>
    </span>
  );
}

/**
 * An account: the twist shows its folders (folded at first), the row scopes the
 * list and tab counts to it, and a second click unscopes (as today).
 */
function AccountPlace({
  account: a,
  boxes,
  hue,
  multi,
  scoped,
  currentKey,
  onScope,
  onSelect,
  onCancelBackfill,
  onLoadHistory,
  onReconnect,
  folderOps,
}: {
  account: MailAccount;
  boxes: readonly MailMailbox[];
  hue: LabelColor;
  /** More than one account: a dot tells them apart (one account needs none). */
  multi: boolean;
  scoped: boolean;
  currentKey: string;
  onScope?: (accountId: string) => void;
  onSelect: (view: MailView) => void;
  onCancelBackfill?: (accountId: string) => void;
  onLoadHistory?: (accountId: string) => void;
  onReconnect?: (accountId: string) => void;
  folderOps: FolderOps;
}) {
  const [open, setOpen] = useState(false);
  const label = a.displayName || a.address;
  const unread = boxes.find((b) => b.role === "inbox")?.unread ?? 0;
  return (
    <div className="flex flex-col gap-px">
      <div
        data-account-row={a.id}
        className={cn(
          "relative flex h-(--row-h) min-w-0 items-center gap-2.5 rounded-md pr-1.5 pl-2",
          "font-display text-base font-medium select-none",
          "transition-[color,background-color,box-shadow] duration-(--motion-fade) ease-(--ease-out)",
          "has-[[data-slot=nav-row-main]:focus-visible]:ring-2 has-[[data-slot=nav-row-main]:focus-visible]:ring-ring",
          scoped
            ? "bg-state-active text-foreground"
            : "text-muted-foreground hover:bg-state-hover hover:text-foreground",
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} folders for ${label}`}
          onClick={() => setOpen((o) => !o)}
          className="hit-min flex w-icon shrink-0 items-center justify-center self-stretch rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              "size-icon-xs transition-transform duration-(--motion-fade) ease-(--ease-out)",
              open && "rotate-90",
            )}
          />
        </button>
        <button
          type="button"
          data-slot="nav-row-main"
          aria-pressed={scoped}
          onClick={() => onScope?.(a.id)}
          className="flex h-full min-w-0 flex-1 items-center gap-2.5 text-left outline-none"
        >
          {multi ? <NavRowDot color={hue} /> : null}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <AccountStatus account={a} unread={unread} />
        </button>
      </div>
      <Backfill account={a} onCancel={onCancelBackfill} />
      <ReconnectLine account={a} onReconnect={onReconnect} />
      <SyncFailedLine account={a} />
      {open ? (
        <AccountFolders
          account={a}
          label={label}
          boxes={boxes}
          currentKey={currentKey}
          onSelect={onSelect}
          onLoadHistory={onLoadHistory}
          folderOps={folderOps}
        />
      ) : null}
    </div>
  );
}

/** A folder's icon by its role, as the places draw them (Mike's list 19); yours keep the folder. */
const ROLE_ICONS: Partial<Record<MailMailbox["role"], LucideIcon>> = {
  inbox: Inbox,
  sent: Send,
  drafts: FileText,
  archive: Archive,
  all: Mails,
  trash: Trash2,
  spam: OctagonAlert,
};

function FolderIcon({ role }: { role: MailMailbox["role"] }) {
  const Icon = ROLE_ICONS[role] ?? Folder;
  return <Icon aria-hidden />;
}

/** An account's folders, then "Load more history" (spec §1). */
function AccountFolders({
  account: a,
  label,
  boxes,
  currentKey,
  onSelect,
  onLoadHistory,
  folderOps,
}: {
  account: MailAccount;
  label: string;
  boxes: readonly MailMailbox[];
  currentKey: string;
  onSelect: (view: MailView) => void;
  onLoadHistory?: (accountId: string) => void;
  folderOps: FolderOps;
}) {
  const folders = useFolderMenu(folderOps, label);
  return (
    <div role="group" aria-label={`Folders in ${label}`} className="flex flex-col gap-px">
      {folders.dialog}
      {boxes.map((b) => {
        const view: MailView = { kind: "mailbox", mailboxId: b.id };
        return (
          <NavRow
            key={b.id}
            level={1}
            label={folderLabel(b)}
            icon={<FolderIcon role={b.role} />}
            count={b.unread}
            countLabel={`${b.unread} unread`}
            current={currentKey === mailViewKey(view)}
            onSelect={() => onSelect(view)}
            {...folders.rowProps(b)}
          />
        );
      })}
      {/* A quiet line under the folders, not another folder (Mike's list 11); it starts
          where their names do. */}
      {onLoadHistory && a.syncState !== "backfilling" ? (
        <button
          type="button"
          onClick={() => onLoadHistory(a.id)}
          className="flex h-(--row-h-sm) items-center rounded-md pr-1.5 pl-12.5 text-left text-xs text-subtle-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          Load more history
        </button>
      ) : null}
    </div>
  );
}

/** History coming in for an account, with Cancel (MR-14). */
function Backfill({
  account: a,
  onCancel,
}: {
  account: MailAccount;
  onCancel?: (accountId: string) => void;
}) {
  if (a.syncState !== "backfilling" || a.backfillProgress === null) return null;
  const pct = Math.round(a.backfillProgress * 100);
  return (
    <div
      role="status"
      className="flex items-center gap-2 pr-1.5 pl-6 text-xs text-muted-foreground"
    >
      <span className="shrink-0">Syncing history, {pct}%</span>
      <Progress value={pct} max={100} label="History sync" className="flex-1" />
      {onCancel ? (
        <Button size="sm" variant="ghost" onClick={() => onCancel(a.id)}>
          Cancel
        </Button>
      ) : null}
    </div>
  );
}

/** "Needs reconnecting" under an account Google (or its server) signed out, with
 *  Reconnect (Assumption 17), as Settings → Mail says it (2a:settings-reconnect). */
/** The account row's right end: the reconnect mark, then its count. Offline reads
 *  "Offline" in place of the count; a failed sync keeps the count it last knew ("last
 *  known 4"), as #offline and #error draw them. */
function AccountStatus({ account: a, unread }: { account: MailAccount; unread: number }) {
  const st = a.syncState;
  const failed = st === "error";
  let count: ReactNode = null;
  if (st === "offline")
    count = <span className="font-sans text-xs text-muted-foreground">Offline</span>;
  else if (unread && st !== "first_sync")
    count = (
      <span
        aria-hidden
        className={cn(
          "font-sans text-xs tabular-nums",
          failed ? "text-subtle-foreground" : "text-muted-foreground",
        )}
      >
        {failed ? `last known ${unread}` : unread}
      </span>
    );
  return (
    <>
      {st === "reconnect" ? (
        <AlertTriangle
          className="size-icon-xs shrink-0 text-warning"
          role="img"
          aria-label=", needs you to sign in again"
        />
      ) : null}
      {failed ? <span className="sr-only">, couldn't sync</span> : null}
      {st === "first_sync" ? <CountSkeleton /> : null}
      {count}
      {unread && st !== "offline" ? <span className="sr-only">, {unread} unread</span> : null}
    </>
  );
}

/** "Couldn't sync" under an account whose sync failed (#error). */
function SyncFailedLine({ account: a }: { account: MailAccount }) {
  if (a.syncState !== "error") return null;
  return (
    <div
      data-account-error={a.id}
      className="flex items-center gap-2 pr-1.5 pb-1 pl-8 text-xs text-muted-foreground"
    >
      <AlertCircle aria-hidden className="size-icon-xs shrink-0" />
      <span className="min-w-0 flex-1 truncate">Couldn't sync</span>
    </div>
  );
}

function ReconnectLine({
  account: a,
  onReconnect,
}: {
  account: MailAccount;
  onReconnect?: (accountId: string) => void;
}) {
  if (a.syncState !== "reconnect") return null;
  return (
    <div
      data-account-reconnect={a.id}
      className="flex items-center gap-2 pr-1.5 pb-1 pl-6 text-xs text-muted-foreground"
    >
      <span className="min-w-0 flex-1 truncate">Needs reconnecting</span>
      {onReconnect ? (
        <button
          type="button"
          onClick={() => onReconnect(a.id)}
          className="hit-min shrink-0 rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          Reconnect
        </button>
      ) : null}
    </div>
  );
}

/** Deletes a saved search (its tab goes with it), with Undo putting it back. */
function deleteSearch(s: SavedSearch, tab: boolean) {
  deleteSavedSearch(s);
  forgetSearchTab(s.id);
  undoToast(`Deleted the search ${s.name}`, {
    onUndo: () => void addSavedSearch(s.query, s.position, s.name, tab),
  });
}

/** A saved search's menu (frame inbox-savedb): Make a tab, Rename, Delete search. */
function savedMenu(s: SavedSearch, a: { tab: boolean; inboxTabs: boolean; used: number }) {
  const full = a.used >= MAX_SEARCH_TABS;
  return (kit: MenuKit) => (
    <>
      {/* Only while the Inbox shows Tabs, and not for a search that is one already. */}
      {a.inboxTabs && !a.tab ? (
        <kit.Item disabled={full} onSelect={() => setSearchTab(s, true)}>
          <PanelTopOpen aria-hidden />
          <span className="flex-1">Make a tab</span>
          <span className="text-2xs text-subtle-foreground">
            {a.used} of {MAX_SEARCH_TABS} used
          </span>
        </kit.Item>
      ) : null}
      <kit.Item onSelect={kit.rename}>
        <Pencil aria-hidden />
        Rename
      </kit.Item>
      <kit.Item variant="destructive" onSelect={() => deleteSearch(s, a.tab)}>
        <Trash2 aria-hidden />
        Delete search
      </kit.Item>
    </>
  );
}

/** Saved searches: each opens Mail's search on its query; one shown as a tab says so. */
function SavedSearches({
  searches,
  tabbed,
  inboxTabs,
  onOpenSearch,
}: {
  searches: readonly SavedSearch[];
  tabbed: ReadonlySet<string>;
  inboxTabs: boolean;
  onOpenSearch?: (query: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (searches.length === 0) return null;
  // Past six, the first four and "5 more" (#long); a click lists them all.
  const folded = !all && searches.length > SAVED_SHOWN_MAX;
  const shown = folded ? searches.slice(0, SAVED_SHOWN_FOLDED) : searches;
  return (
    <section aria-label="Saved searches" className="mt-2 flex flex-col gap-px">
      <NavSectionHeader label="Saved searches" />
      {shown.map((s) => {
        const tab = tabbed.has(s.id);
        return (
          <NavRow
            key={s.id}
            label={s.name}
            icon={<Funnel aria-hidden />}
            onSelect={() => onOpenSearch?.(s.query)}
            menuLabel={`${s.name} options`}
            menu={savedMenu(s, { tab, inboxTabs, used: tabbed.size })}
            onRename={(name) => renameSavedSearch(s, name, tab)}
            indicator={
              tab ? (
                <span title="Shown as a tab" className="flex text-muted-foreground">
                  <PanelTop aria-hidden className="size-icon-sm" />
                  <span className="sr-only">, shown as a tab</span>
                </span>
              ) : undefined
            }
          />
        );
      })}
      {folded ? (
        <NavRow
          label={`${searches.length - SAVED_SHOWN_FOLDED} more`}
          icon={<span aria-hidden className="size-icon-sm" />}
          className="text-subtle-foreground"
          onSelect={() => setAll(true)}
        />
      ) : null}
    </section>
  );
}

/** More saved searches than this fold to the first SAVED_SHOWN_FOLDED and "N more". */
const SAVED_SHOWN_MAX = 6;
const SAVED_SHOWN_FOLDED = 4;
