// HW-18 — Mail's row on Home (REPLAN §12, H53 a): initials on the person's hue
// (automated senders grey), the unread dot left of the name, the name and its
// message count, the subject, the snippet, the flags, and the date slot that
// swaps for Done, Snooze, Set aside and Task on hover (or when a key reaches
// them). The account ring shows with two or more accounts. Only the name is
// strong (H53 a). Stacked under 560 px wide, the name in a 172 px column from
// 560, and one line when the tile allows it.

import { Bookmark, CalendarDays, Check, Clock3, ListPlus, Paperclip, Reply } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { avatarHue } from "@/components/ui/avatar";
import type { EmailInboxThreadRow, InboxFlag } from "@/features/email/widget";
import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";

import { Keep, ROW_FOCUS_RING, TileRow, TileRowControl, useRowClick } from "../../kit";
import type { InboxRowLayout } from "./inbox-fit";

/** What a row's one-step controls do; absent (a view member, a story) draws none. */
export type InboxRowActions = {
  done: (row: EmailInboxThreadRow) => void;
  snooze: (row: EmailInboxThreadRow, anchor: HTMLElement) => void;
  /** Only with an engine that has Set aside (Mail hides it otherwise). */
  setAside?: (row: EmailInboxThreadRow) => void;
  task: (row: EmailInboxThreadRow) => void;
};

const FLAG_ICONS: Record<InboxFlag["id"], typeof Check> = {
  attachment: Paperclip,
  invite: CalendarDays,
  followup: Reply,
};

function Avatar({ row, dot }: { row: EmailInboxThreadRow; dot: boolean }) {
  const circle = (
    <span
      aria-hidden
      data-label={
        row.automated ? "gray" : avatarHue(row.person.email.toLowerCase() || row.person.name)
      }
      className={cn(
        "flex items-center justify-center rounded-full bg-label-fill text-2xs leading-none font-semibold text-foreground",
        row.ring ? "size-4.5" : "size-5.5",
      )}
    >
      {initialsOf(row.person.name || row.person.email)}
    </span>
  );
  return (
    <span className="relative flex shrink-0">
      {row.ring ? (
        <span
          aria-hidden
          data-account-ring
          data-label={row.ring}
          className="tag-dot flex rounded-full p-0.5"
        >
          <span className="flex rounded-full bg-card p-px">{circle}</span>
        </span>
      ) : (
        circle
      )}
      {dot ? (
        <span
          aria-hidden
          data-unread-dot
          className="absolute top-2 -right-2.5 size-1.5 rounded-full bg-foreground"
        />
      ) : null}
    </span>
  );
}

function Who({ row, strong }: { row: EmailInboxThreadRow; strong: boolean }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1.5 overflow-hidden text-base whitespace-nowrap">
      <span
        className={cn(
          "truncate",
          strong ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
        )}
      >
        {row.fromName}
      </span>
      {row.messageCount > 1 ? (
        <Keep className="text-subtle-foreground tabular-nums">{row.messageCount}</Keep>
      ) : null}
    </span>
  );
}

function Subject({
  row,
  strong,
  className,
}: {
  row: EmailInboxThreadRow;
  strong: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "truncate text-base",
        strong ? "text-foreground" : "text-muted-foreground",
        className,
      )}
    >
      {row.subject}
    </span>
  );
}

function Snippet({ row, className }: { row: EmailInboxThreadRow; className?: string }) {
  if (!row.snippet) return null;
  return (
    <span className={cn("truncate text-base text-subtle-foreground", className)}>
      {row.snippet}
    </span>
  );
}

export function InboxFlags({ flags }: { flags: readonly InboxFlag[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="flex shrink-0 gap-1.5">
      {flags.map((f) => {
        const Icon = FLAG_ICONS[f.id];
        return (
          <span
            key={f.id}
            data-flag={f.id}
            className={cn(
              "inline-flex h-5 items-center gap-1 rounded-sm bg-state-hover px-2 text-2xs font-medium whitespace-nowrap",
              f.warn ? "text-warning-text" : "text-muted-foreground",
            )}
          >
            <Icon aria-hidden className="size-3 shrink-0" />
            <Keep>{f.text}</Keep>
          </span>
        );
      })}
    </span>
  );
}

function ActionButton({
  label,
  first,
  onClick,
  children,
}: {
  label: string;
  first?: boolean;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className={cn(
        "grid h-5.5 w-6 place-items-center rounded-sm hover:bg-state-hover hover:text-foreground",
        first ? "bg-state-hover text-foreground" : "text-muted-foreground",
        ROW_FOCUS_RING,
      )}
    >
      {children}
    </button>
  );
}

/** The date slot; on hover (or with a key inside) it gives way to the row's four actions. */
function WhenSlot({
  row,
  actions,
  wide,
}: {
  row: EmailInboxThreadRow;
  actions?: InboxRowActions;
  wide: boolean;
}) {
  const when = (
    <span
      className={cn(
        "text-right text-xs text-subtle-foreground tabular-nums",
        wide ? "min-w-18" : "min-w-16",
        actions && "group-focus-within/row:hidden group-hover/row:hidden",
      )}
    >
      <Keep>{row.slot}</Keep>
    </span>
  );
  if (!actions) return when;
  return (
    <span className="flex shrink-0 items-center justify-end">
      {when}
      <TileRowControl className="w-0 gap-0.5 overflow-hidden opacity-0 group-focus-within/row:w-auto group-focus-within/row:opacity-100 group-hover/row:w-auto group-hover/row:opacity-100">
        <ActionButton label="Done" first onClick={() => actions.done(row)}>
          <Check aria-hidden className="size-3" />
        </ActionButton>
        <ActionButton label="Snooze" onClick={(e) => actions.snooze(row, e.currentTarget)}>
          <Clock3 aria-hidden className="size-3" />
        </ActionButton>
        {actions.setAside ? (
          <ActionButton label="Set aside" onClick={() => actions.setAside?.(row)}>
            <Bookmark aria-hidden className="size-3" />
          </ActionButton>
        ) : null}
        <ActionButton label="Make a task in Mail" onClick={() => actions.task(row)}>
          <ListPlus aria-hidden className="size-3" />
        </ActionButton>
      </TileRowControl>
    </span>
  );
}

export type InboxRowProps = {
  row: EmailInboxThreadRow;
  layout: InboxRowLayout;
  /** Lines the row shows: stacked 1–3, wide 1–2. */
  lines: number;
  height: number;
  /** An Unread row: the dot, and the name strong. */
  unread: boolean;
  highlight?: boolean;
  noSnippet?: boolean;
  actions?: InboxRowActions;
  onOpen: (row: EmailInboxThreadRow) => void;
};

/** What a screen reader hears: "Ana Nowak, unread, 3 messages, Q1 hiring plan comments, 09:58". */
function spoken(row: EmailInboxThreadRow, unread: boolean): string {
  const parts = [row.fromName];
  if (unread) parts.push("unread");
  if (row.messageCount > 1) parts.push(`${row.messageCount} messages`);
  parts.push(row.subject, row.slot);
  return parts.join(", ");
}

export function InboxRow({
  row,
  layout,
  lines,
  height,
  unread,
  highlight,
  noSnippet,
  actions,
  onOpen,
}: InboxRowProps) {
  const rowClick = useRowClick();
  const shown = noSnippet ? { ...row, snippet: null } : row;
  return (
    <TileRow
      height={height}
      label={spoken(row, unread)}
      onClick={rowClick(row.refId, () => onOpen(row))}
      className={cn("group/row gap-3.5", highlight && "bg-state-active")}
    >
      <div
        data-inbox-row={row.refId}
        className={cn("flex min-w-0 flex-1 gap-3.5", lines === 1 ? "items-center" : "items-start")}
      >
        <Avatar row={row} dot={unread} />
        {layout === "line" ? (
          <LineBody row={shown} lines={lines} unread={unread} actions={actions} />
        ) : (
          <StackBody row={shown} lines={lines} unread={unread} actions={actions} />
        )}
      </div>
    </TileRow>
  );
}

type BodyProps = {
  row: EmailInboxThreadRow;
  lines: number;
  unread: boolean;
  actions?: InboxRowActions;
};

/** From 560 px wide: the name in its column, then the subject, the snippet and the flags. */
function LineBody({ row, lines, unread, actions }: BodyProps) {
  if (lines === 1) {
    return (
      <>
        <span className="flex w-43 shrink-0 overflow-hidden">
          <Who row={row} strong={unread} />
        </span>
        <span className="flex min-w-0 flex-1 items-baseline gap-2.5 overflow-hidden">
          <Subject row={row} strong={unread} className="max-w-1/2 shrink-0" />
          <Snippet row={row} className="flex-1" />
        </span>
        <InboxFlags flags={row.flags} />
        <WhenSlot row={row} actions={actions} wide />
      </>
    );
  }
  return (
    <>
      <span className="flex h-5.5 w-43 shrink-0 items-center overflow-hidden">
        <Who row={row} strong={unread} />
      </span>
      <span className="grid min-w-0 flex-1 overflow-hidden">
        <span className="flex h-5.5 min-w-0 items-center gap-2.5">
          <Subject row={row} strong={unread} className="flex-1" />
          <InboxFlags flags={row.flags} />
        </span>
        {row.snippet ? (
          <span className="flex h-5.5 min-w-0 items-center">
            <Snippet row={row} />
          </span>
        ) : null}
      </span>
      <span className="flex h-5.5 shrink-0 items-center">
        <WhenSlot row={row} actions={actions} wide />
      </span>
    </>
  );
}

/** Under 560 px wide: the name and the date on top, the subject and the snippet under it. */
function StackBody({ row, lines, unread, actions }: BodyProps) {
  if (lines === 1) {
    return (
      <>
        <span className="flex w-2/5 shrink-0 overflow-hidden">
          <Who row={row} strong={unread} />
        </span>
        <Subject row={row} strong={unread} className="min-w-0 flex-1" />
        <WhenSlot row={row} actions={actions} wide={false} />
      </>
    );
  }
  return (
    <span className="grid min-w-0 flex-1 overflow-hidden">
      <span className="flex h-5 min-w-0 items-center gap-2.5">
        <Who row={row} strong={unread} />
        <span className="flex-1" />
        <InboxFlags flags={row.flags.slice(0, 1)} />
        <WhenSlot row={row} actions={actions} wide={false} />
      </span>
      {lines === 2 ? (
        <span className="flex h-5 min-w-0 items-center gap-2 overflow-hidden">
          <Subject row={row} strong={unread} className="max-w-3/5 shrink-0" />
          <Snippet row={row} className="flex-1" />
        </span>
      ) : (
        <>
          <span className="flex h-5 min-w-0 items-center">
            <Subject row={row} strong={unread} />
          </span>
          {row.snippet ? (
            <span className="flex h-5 min-w-0 items-center">
              <Snippet row={row} />
            </span>
          ) : null}
        </>
      )}
    </span>
  );
}
