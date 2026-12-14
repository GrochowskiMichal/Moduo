// Details: the right panel's first view (spec §12, call 8; prototype round 6
// frame 5 "a"). Top to bottom: About (the topic) · Linked to (the linked item
// and "Link to…", CV-13) · People (with presence and status, CV-17) · Pinned ·
// Decisions (CV-14) · Your notifications (Notify me, Pin to sidebar) · then
// "Channel settings…" for managers and admins and Leave. Everything a manager
// changes (rename, managers, who posts, Private, Archive, Delete, History) is
// in the Channel settings dialog; a manager's People rows keep "Remove". A
// viewer gets the same view without what they can't do. Reply chains have
// their own view.

import { Flag, MoreHorizontal, Pin, Plus, Settings } from "lucide-react";
import type * as React from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { GroupHeader } from "@/components/ui/group-header";
import { PropertyRow, PropertyValue } from "@/components/ui/property-row";
import { Switch } from "@/components/ui/switch";
import type { PresenceState } from "@/lib/statuses/model";
import { formatDate } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { messageTree, toBodyText } from "../markup-v2";
import type { ChatChannel, ChatMember, ChatMessage, ChatNotifyLevel, ChatPerson } from "../model";
import { NOTIFY_LEVEL_COPY } from "../shell/conversation-toolbar";
import { detailsPeople, keyReadersLine } from "./details-model";
import { PresenceAvatar } from "./person-card";

export type DetailsViewProps = {
  channel: ChatChannel;
  /** Your membership (null: you read it without being in it). */
  member: ChatMember | null;
  selfId: string;
  personOf: (id: string) => ChatPerson | undefined;
  online: (id: string) => boolean;
  /** The presence shape and the "now" line per person (CV-17). */
  stateOf?: (id: string) => PresenceState;
  statusOf?: (id: string) => string;
  members: readonly ChatMember[] | null;
  pinned: readonly ChatMessage[] | null;
  /** Marked decisions, newest first (CV-14); null while they load. */
  decisions?: readonly ChatMessage[] | null;
  /** CV-21: whose keys read this private channel. */
  keyReaders?: ReadonlyArray<{ userId: string; name: string }> | null;
  /** Unarchive (a manager or an admin, while the plan allows writing); Archive is in Channel settings. */
  canArchive: boolean;
  /** The channel's manager rows (null while they load). */
  managers?: readonly string[] | null;
  /** You manage it in effect (a manager or an admin) and may write: "Channel settings…" and Remove. */
  canManage?: boolean;
  /** + in People: managers for a private channel, anyone who posts for a public one. */
  canAddPeople?: boolean;
  onAddPeople?: () => void;
  onRemovePerson?: (userId: string) => void;
  /** Opens the Channel settings dialog (call 8). */
  onOpenSettings?: () => void;
  onNotify: (level: ChatNotifyLevel) => void;
  onPinToSidebar: (starred: boolean) => void;
  onArchive: (archived: boolean) => void;
  onLeave: () => void;
  onOpenPerson: (userId: string) => void;
  onOpenMessage: (message: ChatMessage) => void;
  /** "Linked to"'s body (CV-13's ChannelLinkSection); its empty line without one. */
  linkSection?: React.ReactNode;
  /** The notes and tasks that mention it (chat-final call 34), under "Linked to". */
  mentionedIn?: React.ReactNode;
};

export function DetailsView({
  channel,
  member,
  selfId,
  personOf,
  online,
  stateOf,
  statusOf,
  members,
  pinned,
  decisions = [],
  keyReaders = null,
  canArchive,
  managers = null,
  canManage = false,
  canAddPeople = false,
  onAddPeople,
  onRemovePerson,
  onOpenSettings,
  onNotify,
  onPinToSidebar,
  onArchive,
  onLeave,
  onOpenPerson,
  onOpenMessage,
  linkSection,
  mentionedIn,
}: DetailsViewProps) {
  const isChannel = channel.kind === "channel";
  const people = members ? detailsPeople(members, selfId, personOf, online, stateOf) : null;
  const appLine = keyReadersLine(keyReaders, selfId);
  const footer = detailsFooter({ channel, member, canManage, canArchive });
  const managerSet = new Set(managers ?? []);
  // A manager's People rows keep Remove (everything else is in Channel settings).
  const removable = isChannel && canManage && !channel.archivedAt && !!onRemovePerson;

  return (
    <div
      data-slot="chat-details"
      className="pane-scroll flex h-full min-h-0 flex-col gap-5 overflow-auto pb-4"
    >
      {channel.topic.trim() ? (
        <Section title="About">
          <p className="px-2 text-sm leading-relaxed break-words text-muted-foreground">
            {channel.topic}
          </p>
        </Section>
      ) : null}

      {isChannel ? (
        // The linked item, "Link to…" and the team offer (CV-13, link-section.tsx).
        <Section title="Linked to">
          {linkSection ?? (
            <Quiet data-slot="details-link">Not linked to a project, client or team yet.</Quiet>
          )}
        </Section>
      ) : null}

      {mentionedIn}

      <Section
        title="People"
        count={people?.length}
        action={
          isChannel && canAddPeople && !channel.archivedAt && onAddPeople ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-(--ctrl-h-xs)"
              aria-label="Add people"
              onClick={onAddPeople}
              data-slot="details-add-people"
            >
              <Plus aria-hidden className="size-icon-sm" />
            </Button>
          ) : null
        }
      >
        {people === null ? (
          <Quiet>Loading…</Quiet>
        ) : (
          <ul className="flex flex-col gap-px" data-slot="details-people">
            {people.map((p) => {
              const canRemove = removable && !p.self && !p.former;
              return (
                <li key={p.userId} className="group/person relative">
                  <button
                    type="button"
                    onClick={() => onOpenPerson(p.userId)}
                    data-person={p.userId}
                    className={ROW_BUTTON}
                  >
                    <PresenceAvatar name={p.name} id={p.userId} src={p.avatarUrl} state={p.state} />
                    <span className="min-w-0 flex-1 truncate text-foreground">{p.name}</span>
                    {isChannel && managerSet.has(p.userId) ? (
                      <span
                        data-slot="person-manager"
                        className="shrink-0 rounded-sm bg-muted px-1.5 text-2xs text-muted-foreground"
                      >
                        Manager
                      </span>
                    ) : null}
                    <span
                      data-slot="person-status"
                      className="min-w-0 max-w-1/2 shrink truncate text-xs text-subtle-foreground"
                    >
                      {p.self ? "you" : p.former ? "former member" : statusOf?.(p.userId) || null}
                    </span>
                    {canRemove ? <span aria-hidden className="w-5 shrink-0" /> : null}
                  </button>
                  {canRemove ? (
                    <PersonActions name={p.name} onRemove={() => onRemovePerson?.(p.userId)} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {/* CV-21: a key with "Include private channels I'm in" reads this channel. */}
        {isChannel && channel.isPrivate && appLine ? (
          <Quiet data-slot="details-key-readers">{appLine}</Quiet>
        ) : null}
      </Section>

      <Section title="Pinned" count={pinned?.length || undefined}>
        <MessageRows
          messages={pinned}
          slot="details-pinned"
          empty="Pin a message to keep it here."
          icon={Pin}
          dateOf={(m) => m.pinnedAt ?? m.createdAt}
          onOpen={onOpenMessage}
        />
      </Section>

      {/* Marked decisions (CV-14): the flag, the words, the day it was marked. */}
      <Section title="Decisions" count={decisions?.length || undefined}>
        <MessageRows
          messages={decisions}
          slot="details-decisions"
          empty="Nothing marked as a decision yet."
          icon={Flag}
          dateOf={(m) => m.decisionAt ?? m.createdAt}
          onOpen={onOpenMessage}
        />
      </Section>

      {member ? (
        <NotificationsSection
          channelId={channel.id}
          member={member}
          onNotify={onNotify}
          onPinToSidebar={onPinToSidebar}
        />
      ) : null}

      {footer.settings || footer.unarchive || footer.leave ? (
        <div className="flex flex-wrap gap-2 px-2" data-slot="details-actions">
          {footer.settings && onOpenSettings ? (
            <Button variant="outline" size="sm" onClick={onOpenSettings}>
              <Settings aria-hidden className="size-icon-sm" />
              Channel settings…
            </Button>
          ) : null}
          {footer.unarchive ? (
            <Button variant="outline" size="sm" onClick={() => onArchive(false)}>
              Unarchive channel
            </Button>
          ) : null}
          {footer.leave ? (
            <Button variant="outline" size="sm" onClick={onLeave}>
              Leave channel
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Details' closing buttons (call 8): "Channel settings…" for a manager or an
 * admin of a live channel, Unarchive for an archived one, Leave for a member
 * of any channel but General.
 */
export function detailsFooter(input: {
  channel: Pick<ChatChannel, "kind" | "archivedAt" | "isDefault">;
  member: ChatMember | null;
  canManage: boolean;
  canArchive: boolean;
}): { settings: boolean; unarchive: boolean; leave: boolean } {
  const { channel, member, canManage, canArchive } = input;
  const isChannel = channel.kind === "channel";
  return {
    settings: isChannel && canManage && !channel.archivedAt,
    unarchive: isChannel && canArchive && !!channel.archivedAt,
    leave: isChannel && !!member && !channel.isDefault,
  };
}

const ROW_BUTTON = cn(
  "flex h-(--row-h-sm) w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm outline-none",
  "transition-colors duration-(--motion-fade) ease-(--ease-out)",
  "hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring",
);

function excerpt(m: ChatMessage): string {
  return (
    toBodyText(messageTree(m.id, m.updatedAt, m.body))
      .replace(/\s+/g, " ")
      .trim() || "Message"
  );
}

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-0.5" aria-label={title}>
      <GroupHeader as="h3" label={title} count={count} persistentActions={action} />
      {children}
    </section>
  );
}

/** Pinned and Decisions: a message's words and a day, opening it in context. */
function MessageRows({
  messages,
  slot,
  empty,
  icon: Icon,
  dateOf,
  onOpen,
}: {
  messages: readonly ChatMessage[] | null;
  slot: string;
  empty: string;
  icon: typeof Pin;
  dateOf: (m: ChatMessage) => string;
  onOpen: (m: ChatMessage) => void;
}) {
  if (messages === null) return <Quiet>Loading…</Quiet>;
  if (messages.length === 0) return <Quiet data-slot={slot}>{empty}</Quiet>;
  return (
    <ul className="flex flex-col gap-px" data-slot={slot}>
      {messages.map((m) => (
        <li key={m.id}>
          <button
            type="button"
            onClick={() => onOpen(m)}
            data-message={m.id}
            className={ROW_BUTTON}
          >
            <Icon className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-foreground">{excerpt(m)}</span>
            <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
              {formatDate(dateOf(m))}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NotificationsSection({
  channelId,
  member,
  onNotify,
  onPinToSidebar,
}: {
  channelId: string;
  member: ChatMember;
  onNotify: (level: ChatNotifyLevel) => void;
  onPinToSidebar: (starred: boolean) => void;
}) {
  return (
    <Section title="Your notifications">
      <div className="flex flex-col px-2">
        <PropertyRow label="Notify me">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <PropertyValue aria-label={`Notify me: ${NOTIFY_LEVEL_COPY[member.notifyLevel]}`}>
                {NOTIFY_LEVEL_COPY[member.notifyLevel]}
              </PropertyValue>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-52">
              <DropdownMenuRadioGroup
                value={member.notifyLevel}
                onValueChange={(v) => onNotify(v as ChatNotifyLevel)}
              >
                {(Object.keys(NOTIFY_LEVEL_COPY) as ChatNotifyLevel[]).map((key) => (
                  <DropdownMenuRadioItem key={key} value={key}>
                    {NOTIFY_LEVEL_COPY[key]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </PropertyRow>
        <PropertyRow label="Pin to sidebar" htmlFor={`pin-${channelId}`}>
          <Switch
            id={`pin-${channelId}`}
            size="sm"
            checked={member.starred}
            onCheckedChange={(on) => onPinToSidebar(on)}
          />
        </PropertyRow>
      </div>
    </Section>
  );
}

/** A manager's action on someone in the channel: remove them (managers are in Channel settings). */
function PersonActions({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${name}: options`}
          className={cn(
            "absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none",
            "transition-opacity duration-(--motion-fade) ease-(--ease-out)",
            "group-hover/person:opacity-100 hover:bg-state-active hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100",
          )}
        >
          <MoreHorizontal className="size-icon-sm" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem variant="destructive" onSelect={onRemove}>
          Remove from channel
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Quiet({ children, ...props }: React.ComponentProps<"p">) {
  return (
    <p className="px-2 text-sm text-subtle-foreground" {...props}>
      {children}
    </p>
  );
}
