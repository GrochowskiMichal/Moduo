// Chat's left panel (spec §2, prototype round 6 frame 8 "a"), on the kit's
// NavRow and the rail's section header: Catch up (with its count) · hairline
// (the panel's ⋯: Archived channels, Recently deleted) · Pinned (only when
// something is pinned) · Channels (alphabetical), then the quiet "Browse
// channels" row · Direct messages (most recent first) · "+ New conversation"
// (New message or New channel, call 11). Sections collapse and are remembered
// on this device; a collapsed one still shows its unread rows and the open
// conversation (call 12). Hovering a row offers Mark read, Mute and Leave
// (Close for a direct message). Unread is weight; a number only for what is
// addressed to you. Each row keeps an empty trailing mark beside its count for
// a live huddle (§18, `huddleOf`).

import { Compass, Inbox, Lock, MessageCircle, MoreHorizontal, Plus } from "lucide-react";
import type * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { PersonAvatar, PresenceBadge } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { focusNavRow, NavRow, NavSectionHeader } from "@/components/ui/nav-row";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { PresenceState } from "@/lib/statuses/model";

import type { ChatPerson } from "../model";
import {
  type ChatRow,
  type ChatSidebarModel,
  type ClosedConversations,
  closeStamp,
  visibleRows,
} from "./sidebar-model";
import { SidebarRowActions, type SidebarRowHandlers } from "./sidebar-row-actions";

export type ChatSection = "pinned" | "channels" | "dms";

const COLLAPSED_KEY = "moduo.chat.sidebar.collapsed";

function readCollapsed(): Set<string> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_KEY);
    const value: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);
  } catch {
    return new Set();
  }
}

/** Collapsed sections, remembered on this device. */
export function useCollapsedSections(): [ReadonlySet<string>, (section: ChatSection) => void] {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(readCollapsed);
  const toggle = useCallback((section: ChatSection) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // A full or blocked store: the panel still collapses for now.
      }
      return next;
    });
  }, []);
  return [collapsed, toggle];
}

/** A conversation's glyph: one bubble for every channel, a lock for a private one (AC10.3). */
export function ConversationGlyph({
  row,
  personOf,
  online,
}: {
  row: Pick<ChatRow, "channel" | "people">;
  personOf: (id: string) => ChatPerson | undefined;
  /** The presence shape for a person (CV-17); a group DM shows none. */
  online?: (id: string) => PresenceState;
}) {
  const { channel } = row;
  if (channel.kind === "channel") {
    return channel.isPrivate ? (
      <Lock aria-label="Private" data-glyph="private" />
    ) : (
      <MessageCircle aria-hidden data-glyph="channel" />
    );
  }
  const first = row.people[0];
  const person = first ? personOf(first) : undefined;
  const state: PresenceState =
    first && row.people.length === 1 && online ? online(first) : "offline";
  return (
    <span className="relative flex size-icon items-center justify-center">
      <PersonAvatar
        name={person?.name ?? "Former member"}
        id={first}
        src={person?.avatarUrl}
        size="icon"
      />
      <PresenceBadge state={state} />
    </span>
  );
}

const CLOSED_KEY = "moduo.chat.sidebar.closed";

function readClosed(key: string): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
  } catch {
    return {};
  }
}

/**
 * Direct messages closed from their row (call 12), remembered on this device
 * per workspace: each until something new lands in it, or until you open it.
 */
export function useClosedConversations(
  workspaceId: string | null,
  activeId: string | null,
): [ClosedConversations, (channelId: string, lastMessageAt: string | null) => void] {
  const key = `${CLOSED_KEY}.${workspaceId ?? "none"}`;
  const [state, setState] = useState(() => ({ key, closed: readClosed(key) }));
  const closed = state.key === key ? state.closed : readClosed(key);
  const write = useCallback(
    (next: Record<string, string>) => {
      setState({ key, closed: next });
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // A full or blocked store: it stays closed for this visit.
      }
    },
    [key],
  );
  // Opening a closed one keeps it in the panel again.
  useEffect(() => {
    if (!activeId || !(activeId in closed)) return;
    const { [activeId]: _opened, ...rest } = closed;
    write(rest);
  }, [activeId, closed, write]);
  const close = useCallback(
    (channelId: string, lastMessageAt: string | null) =>
      write({ ...closed, [channelId]: closeStamp(new Date(), lastMessageAt) }),
    [closed, write],
  );
  return [closed, close];
}

export type ChatSidebarProps = {
  model: ChatSidebarModel;
  activeId: string | null;
  /** Catch up is open (CV-11's view). */
  catchupCurrent?: boolean;
  personOf: (id: string) => ChatPerson | undefined;
  online?: (id: string) => PresenceState;
  collapsed: ReadonlySet<string>;
  onToggleSection: (section: ChatSection) => void;
  /** Direct messages closed from their row (call 12). */
  closed?: ClosedConversations;
  onOpen: (channelId: string) => void;
  onOpenCatchup: () => void;
  /** "New message" (call 11): a person search. */
  onNewMessage?: () => void;
  /** "New channel" (call 11): a name and Private. */
  onNewChannel?: () => void;
  /** Browse channels (CV-8b): a quiet row under Channels (call 12). */
  onBrowse?: () => void;
  /** Recently deleted (CV-15), from the hairline's ⋯: managers and admins. */
  onRecentlyDeleted?: () => void;
  /** A row's hover actions (call 12); none while chat is paused or view-only. */
  rowHandlers?: SidebarRowHandlers;
  /** §18: a live huddle's mark (who's in it) beside a row's count. Empty until calls exist. */
  huddleOf?: (channelId: string) => React.ReactNode;
};

export function ChatSidebar({
  model,
  activeId,
  catchupCurrent = false,
  personOf,
  online,
  collapsed,
  onToggleSection,
  closed,
  onOpen,
  onOpenCatchup,
  onNewMessage,
  onNewChannel,
  onBrowse,
  onRecentlyDeleted,
  rowHandlers,
  huddleOf,
}: ChatSidebarProps) {
  const row = (r: ChatRow, closable: boolean) => {
    const current = r.channel.id === activeId;
    return (
      <div key={r.channel.id} className="group/row relative">
        <NavRow
          navId={r.channel.id}
          data-conversation={r.channel.id}
          label={r.title}
          icon={<ConversationGlyph row={r} personOf={personOf} online={online} />}
          current={current}
          unread={r.unread}
          count={r.count}
          countLabel={`${r.count} for you`}
          indicator={huddleOf?.(r.channel.id) ?? undefined}
          onSelect={() => onOpen(r.channel.id)}
        />
        {rowHandlers && !current ? (
          <SidebarRowActions row={r} handlers={rowHandlers} closable={closable} />
        ) : null}
      </div>
    );
  };

  const section = (key: ChatSection, label: string, rows: ChatRow[], after?: React.ReactNode) => {
    const isCollapsed = collapsed.has(key);
    return (
      <div className="mt-2 flex flex-col gap-px" data-section={key}>
        <NavSectionHeader
          label={label}
          collapsed={isCollapsed}
          onToggle={() => onToggleSection(key)}
        />
        {/* A pinned conversation stays in Pinned: no Close there. */}
        {visibleRows(rows, {
          collapsed: isCollapsed,
          activeId,
          closed: key === "pinned" ? undefined : closed,
        }).map((r) => row(r, key !== "pinned"))}
        {isCollapsed ? null : after}
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="pane-scroll min-h-0 flex-1 overflow-auto">
        <nav aria-label="Conversations" className="flex flex-col gap-px">
          <NavRow
            navId="catchup"
            label="Catch up"
            icon={<Inbox aria-hidden />}
            count={model.catchup}
            countLabel={`${model.catchup} waiting for you`}
            current={catchupCurrent}
            onSelect={onOpenCatchup}
          />
          <PanelHairline
            archived={model.archived}
            personOf={personOf}
            onOpen={onOpen}
            onRecentlyDeleted={onRecentlyDeleted}
          />
          {model.pinned.length > 0 ? section("pinned", "Pinned", model.pinned) : null}
          {section(
            "channels",
            "Channels",
            model.channels,
            onBrowse ? (
              <NavRow
                navId="browse"
                label="Browse channels"
                icon={<Compass aria-hidden />}
                className="font-normal text-subtle-foreground"
                onSelect={onBrowse}
              />
            ) : null,
          )}
          {section("dms", "Direct messages", model.dms)}
          {onNewMessage ? (
            <NewConversationRow onNewMessage={onNewMessage} onNewChannel={onNewChannel} />
          ) : null}
        </nav>
      </div>
    </div>
  );
}

/**
 * "+ New conversation": New message, or New channel when your role makes
 * channels (call 11). Without channels it goes straight to New message.
 */
function NewConversationRow({
  onNewMessage,
  onNewChannel,
}: {
  onNewMessage: () => void;
  onNewChannel?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative mt-2" data-slot="new-conversation">
      <NavRow
        navId="new"
        label="New conversation"
        icon={<Plus aria-hidden />}
        onSelect={onNewChannel ? () => setOpen((v) => !v) : onNewMessage}
      />
      {onNewChannel ? (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          {/* The menu hangs from the row; the row's own button opens it. */}
          <DropdownMenuTrigger asChild>
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="min-w-52"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              focusNavRow(document, "new");
            }}
          >
            <DropdownMenuItem onSelect={onNewMessage}>
              New message
              <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onNewChannel}>New channel</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

/** The hairline under Catch up, with the panel's ⋯ (archived channels open from here, never as rows). */
function PanelHairline({
  archived,
  personOf,
  onOpen,
  onRecentlyDeleted,
}: {
  archived: ChatRow[];
  personOf: (id: string) => ChatPerson | undefined;
  onOpen: (channelId: string) => void;
  onRecentlyDeleted?: () => void;
}) {
  return (
    <div
      data-slot="sidebar-hairline"
      className="group/hair relative my-1 flex h-3 shrink-0 items-center px-2"
    >
      <span aria-hidden className="h-px flex-1 bg-hairline" />
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Conversations options"
                className="absolute right-1.5 flex size-5 items-center justify-center rounded-sm bg-card text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-fade) ease-(--ease-out) group-hover/hair:opacity-100 hover:bg-state-active hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100"
              >
                <MoreHorizontal className="size-icon-sm" aria-hidden />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Conversations options</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={archived.length === 0}>
              Archived channels
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 min-w-52 overflow-auto">
              <DropdownMenuLabel>Readable and searchable</DropdownMenuLabel>
              {archived.map((r) => (
                <DropdownMenuItem key={r.channel.id} onSelect={() => onOpen(r.channel.id)}>
                  <ConversationGlyph row={r} personOf={personOf} />
                  <span className="min-w-0 truncate">{r.title}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {onRecentlyDeleted ? (
            <DropdownMenuItem onSelect={onRecentlyDeleted}>Recently deleted</DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
