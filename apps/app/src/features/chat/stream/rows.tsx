// The stream's rows (CH29–CH29f, round 5 frames 5–6): the message row, the
// centred day separator, the "New" pill, the event line (§18: one renderer
// for every event type) and "Deleted message". Slack-calm: flat rows, a
// see-through fill on hover; a 32 / 28 / 24 px avatar (`--avatar-feed`); the
// name at the body size but heavier, the time small and grey; 24 / 20 / 16 px
// before a new person (`--feed-person-gap` + the line's 3 px), 6 px between
// one person's lines; one left edge for text, reactions and the reply line.

import { canonicalReactionKey } from "@contracts/vocabularies";
import {
  AlertCircle,
  ArrowRightLeft,
  Check,
  ChevronRight,
  Clock,
  Flag,
  MessageSquare,
  SmilePlus,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { chipClasses } from "@/components/ui/chip";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Reactions } from "@/components/ui/reactions";
import { AgentAvatar, AgentName } from "@/features/anw/agent-avatar";
import type { Crew } from "@/features/anw/crew-label";
import { useCrew } from "@/features/anw/di-names";
import { LazyApprovalMessage, LazyQuestionCard } from "@/features/anw/lazy";
import { RunWatchLine } from "@/features/anw/runner/watch-line";
import { Reference } from "@/features/spine/references/ui/reference";
import { formatPastDay, formatShortTime, formatStamp, formatTime } from "@/lib/time-format";
import { cn } from "@/lib/utils";

import { groupMessageReactions, reactedBy, reactionName } from "../../spine/reactions";
import { excerptOf } from "../chains";
import { LazyChatEmojiPicker } from "../composer/emoji-picker-lazy";
import { customGlyph, useCustomEmoji } from "../emoji/context";
import type { ChatMessage, ChatPerson } from "../model";
import { MessageLinkPreview } from "../previews/message-link-preview";
import { authorName, firstName, viaDi, viaKey } from "./author";
import { MadeFromLine } from "./made-from";
import { type BodyContext, MessageBody } from "./message-body";
import { ReplyQuote, ReplyRunLink } from "./quote-line";

export { authorName, firstName, viaDi, viaKey } from "./author";

/** A centred day separator on a hairline: Today · Yesterday · Mon · Oct 9 · Oct 9, 2025. */
export function DaySeparator({ at, stuck = false }: { at: string; stuck?: boolean }) {
  // Stuck at the top of the stream it is a backed pill alone (no hairlines, no
  // band): the same box, so the row's measured height never changes.
  // Drawn for the eye only: a feed holds only its articles (axe, CF-12), and
  // each message's own name says its day.
  return (
    <div
      aria-hidden
      className="pt-3.5"
      data-slot="day-separator"
      data-stuck={stuck ? "" : undefined}
    >
      <div
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a separator that names its day can't be an <hr>
        role="separator"
        aria-label={formatPastDay(at)}
        className={cn(
          "flex h-(--row-h-sm) items-center gap-2.5 px-3 text-xs font-medium text-muted-foreground",
          stuck
            ? "justify-center"
            : "bg-card before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline",
        )}
      >
        <span
          aria-hidden
          className={
            stuck
              ? "inline-flex h-5 items-center rounded-full border border-hairline bg-card px-2.5 shadow-sm"
              : undefined
          }
        >
          {formatPastDay(at)}
        </span>
      </div>
    </div>
  );
}

/**
 * "New" since you last looked: a small pill centred on a hairline at the read
 * mark (CH29d). For the eye only (a feed holds only its articles): the first
 * new message's own name starts with "New".
 */
export function NewPill() {
  return (
    <div
      aria-hidden
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- the pill is drawn inside the separator
      role="separator"
      aria-label="New messages"
      className="mx-3 mt-3 mb-1.5 flex h-4.5 items-center gap-2.5 before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline"
    >
      <span className="inline-flex h-4.5 items-center rounded-full bg-primary px-2 text-2xs font-semibold text-primary-foreground">
        New
      </span>
    </div>
  );
}

/**
 * Every `kind = 'event'` row draws here (§18): a quiet line with an icon and
 * words per type. Moves are CV-16's; a call's line (Calls) is a new entry in
 * this table, never a new row design.
 */
const messages = (n: number) => (n === 1 ? "a message" : `${n} messages`);

const EVENT_LINES: Record<
  string,
  { icon: typeof ArrowRightLeft; text: (who: string, n: number) => string; refKey: string }
> = {
  // CV-16's two lines: who moved how many, and where to / from (a reference:
  // "Private item" for whoever can't read that conversation).
  moved_out: {
    icon: ArrowRightLeft,
    text: (who, n) => `${who} moved ${messages(n)} to`,
    refKey: "to",
  },
  moved_in: {
    icon: ArrowRightLeft,
    text: (who, n) => `${who} moved ${messages(n)} here from`,
    refKey: "from",
  },
};

/** The conversation a move line names, from its `moduo://chat_channel/<id>`. */
export function eventConversationId(event: ChatMessage["event"], key: string): string | null {
  const ref = event?.[key];
  if (typeof ref !== "string") return null;
  const m = /^moduo:\/\/chat_channel\/([0-9a-f-]{36})$/i.exec(ref);
  return m?.[1] ?? null;
}

/** The words of an event line, without its reference (also its accessible name). */
export function eventLineText(message: ChatMessage, actor: string): string | null {
  const type = typeof message.event?.type === "string" ? message.event.type : "";
  const line = EVENT_LINES[type];
  if (!line) return null;
  const count = message.event?.count;
  const ids = message.event?.ids;
  const n = typeof count === "number" ? count : Array.isArray(ids) ? ids.length : 1;
  return line.text(actor, n);
}

export function EventLine({ message, actor }: { message: ChatMessage; actor?: string }) {
  const type = typeof message.event?.type === "string" ? message.event.type : "";
  const line = EVENT_LINES[type];
  const Icon = line?.icon ?? Clock;
  const text = eventLineText(message, actor ?? "Someone");
  const where = line ? eventConversationId(message.event, line.refKey) : null;
  // An article of the feed (which holds only articles, CF-12), holding the note;
  // read by its words and the conversation it names.
  return (
    // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a feed's items are articles
    <div role="article">
      <EventNote message={message} text={text} where={where} Icon={Icon} />
    </div>
  );
}

function EventNote({
  message,
  text,
  where,
  Icon,
}: {
  message: ChatMessage;
  text: string | null;
  where: string | null;
  Icon: typeof ArrowRightLeft;
}) {
  return (
    <div
      role="note"
      className="flex min-h-(--ctrl-h-xs) items-center gap-2 py-0.75 pl-[calc(var(--pad-x-sm)*2+var(--avatar-feed))] text-xs text-muted-foreground"
    >
      <Icon aria-hidden className="size-icon-xs shrink-0" />
      <span className="flex min-w-0 items-center gap-1">
        <span>{text ?? "Something changed in this conversation"}</span>
        {where ? <Reference type="chat_channel" id={where} display="chip" /> : null}
      </span>
      <time className="ms-1 text-subtle-foreground tabular-nums" dateTime={message.createdAt}>
        {formatTime(message.createdAt)}
      </time>
    </div>
  );
}

function SendState({
  message,
  onRetry,
  onDiscard,
}: {
  message: ChatMessage;
  onRetry?: () => void;
  onDiscard?: () => void;
}) {
  if (message.sendState === "waiting") {
    return (
      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Clock aria-hidden className="size-icon-xs" />
        Waiting to send
      </p>
    );
  }
  if (message.sendState === "failed" && message.sendRetry === false) {
    // Nothing left to send (its files all stopped): say why; Delete only.
    return (
      <div className="mt-1 flex items-center gap-2 text-sm text-foreground">
        <AlertCircle aria-hidden className="size-icon-sm text-muted-foreground" />
        <span className="shrink-0">Not sent</span>
        <span className="min-w-0 truncate text-muted-foreground">{message.sendError}</span>
        <Button size="sm" variant="ghost" onClick={onDiscard}>
          Delete
        </Button>
      </div>
    );
  }
  if (message.sendState === "failed") {
    return (
      <div className="mt-1 flex items-center gap-2 text-sm text-foreground">
        <AlertCircle aria-hidden className="size-icon-sm text-muted-foreground" />
        <span title={message.sendError}>Not sent</span>
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
        <Button size="sm" variant="ghost" onClick={onDiscard}>
          Delete
        </Button>
      </div>
    );
  }
  return null;
}

/** An "Add reaction" picker's open state, when its owner (the stream) holds it. */
type PickerState = { open: boolean; onOpenChange: (open: boolean) => void };

/**
 * "Add reaction": the full emoji picker (the composer's), from a reactions
 * row's end. The stream holds its open state (`state`), so the row stays
 * drawn and selected while it's open; elsewhere (the chain panel) it's local.
 */
function AddReaction({ onPick, state }: { onPick: (emoji: string) => void; state?: PickerState }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = state ? state.open : localOpen;
  const setOpen = state ? state.onOpenChange : setLocalOpen;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {/* A chip's size, so the reactions row keeps its height. */}
        <button
          type="button"
          aria-label="Add reaction"
          title="Add reaction"
          data-slot="add-reaction"
          className={cn(
            chipClasses({ size: "xs", interactive: true }),
            "hit-min cursor-pointer bg-state-hover text-muted-foreground ring-0 hover:bg-state-active opacity-0 transition-opacity duration-(--motion-fade) group-hover/msg:opacity-100 group-data-[selected]/msg:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
          )}
        >
          <SmilePlus aria-hidden className="size-icon-xs" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-auto p-0">
        <LazyChatEmojiPicker
          onPick={(emoji) => {
            setOpen(false);
            onPick(emoji);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The kit's reaction chips (CV-7c): yours on the active fill, who on hover. */
function MessageReactions({
  message,
  selfId,
  personOf,
  onReact,
  picker,
}: {
  message: ChatMessage;
  selfId: string | null;
  personOf: (id: string) => ChatPerson | undefined;
  /** Absent: nobody may react here (the chips only say who did). */
  onReact?: (m: ChatMessage, key: string, on: boolean) => void;
  /** The "Add reaction" picker's state, held by the stream (absent: local). */
  picker?: PickerState;
}) {
  const groups = groupMessageReactions(
    message.reactions,
    selfId,
    (id) => personOf(id)?.name ?? null,
  );
  const emoji = useCustomEmoji();
  if (groups.length === 0) return null;
  return (
    <Reactions
      className="mt-1.5"
      onToggle={onReact ? (key, on) => onReact(message, key, on) : undefined}
      // Nobody may react here (no `onReact`): the chips only say who did.
      disabled={!onReact}
      // CH29b's "any emoji", at the end of a row that has reactions: shown on
      // the row's hover (or while its picker is open).
      trailing={
        onReact ? (
          <AddReaction
            onPick={(picked) => {
              const key = canonicalReactionKey(picked);
              const mine = !!selfId && (message.reactions[key] ?? []).includes(selfId);
              onReact(message, key, !mine);
            }}
            state={picker}
          />
        ) : undefined
      }
      glyph={customGlyph(emoji)}
      items={groups.map((g) => ({
        key: g.key,
        count: g.count,
        mine: g.mine,
        label: reactionName(g.key),
        who: reactedBy(g.people),
      }))}
    />
  );
}

const repliesText = (n: number) => (n === 1 ? "1 reply" : `${n} replies`);

/**
 * Under a chain's root (round 4 frame 4 "stream", round 5 frame 5): up to
 * three faces · "4 replies" · "Alex, Jana, Mike" · ›, and "· Reopened by
 * Mike" after a reopen. A wrapped root says instead (frame 4 "wrapped"):
 * "✓ Wrapped up by Sofia: Jana "Got them…" · 4 replies ›".
 */
export function ChainLine({
  message,
  settled,
  ctx,
  onOpenChain,
}: {
  message: ChatMessage;
  /** The reply that settled it, when the store holds it. */
  settled?: ChatMessage;
  ctx: Pick<BodyContext, "selfId" | "personOf">;
  onOpenChain?: () => void;
}) {
  if (message.replyCount <= 0) return null;
  const name = (id: string | null) => firstName(id, ctx.selfId, ctx.personOf);
  if (message.wrappedAt) {
    const by = message.wrappedBy === ctx.selfId ? "you" : name(message.wrappedBy);
    return (
      <button
        type="button"
        data-slot="chain-wrapped"
        onClick={onOpenChain}
        className="-ml-1 mt-1.5 inline-flex h-(--ctrl-h-sm) max-w-full items-center gap-2 rounded-md border border-hairline px-1.5 text-sm text-muted-foreground hover:bg-state-hover"
      >
        <Check aria-hidden className="size-icon-xs shrink-0" />
        <span className="shrink-0 font-medium text-foreground">
          Wrapped up by {by}
          {settled ? ":" : ""}
        </span>
        {settled ? (
          <span className="min-w-0 truncate">
            {name(settled.authorId)} “{excerptOf(settled, 80)}”
          </span>
        ) : null}
        <span className="ms-1 shrink-0">{repliesText(message.replyCount)} ›</span>
      </button>
    );
  }
  const faces = message.replyUserIds.slice(0, 3);
  return (
    <button
      type="button"
      data-slot="chain-replies"
      onClick={onOpenChain}
      className="-ml-1 mt-1.5 inline-flex h-(--ctrl-h-sm) max-w-full items-center gap-2 rounded-md px-1.5 text-sm hover:bg-state-hover"
    >
      {faces.length > 0 ? (
        <span aria-hidden className="flex shrink-0 -space-x-1">
          {faces.map((id) => {
            const p = ctx.personOf(id);
            return (
              <PersonAvatar
                key={id}
                name={p?.name ?? "Former member"}
                id={id}
                src={p?.avatarUrl}
                size="icon"
                className="ring-2 ring-card"
              />
            );
          })}
        </span>
      ) : (
        <MessageSquare aria-hidden className="size-icon-xs text-subtle-foreground" />
      )}
      <span className="shrink-0 font-medium text-foreground">
        {repliesText(message.replyCount)}
      </span>
      {faces.length > 0 ? (
        <span className="min-w-0 truncate text-muted-foreground">
          {faces.map((id) => name(id)).join(", ")}
        </span>
      ) : null}
      {message.reopenedAt && message.reopenedBy ? (
        <span data-slot="chain-reopened" className="ms-1 shrink-0 text-muted-foreground">
          Reopened by {message.reopenedBy === ctx.selfId ? "you" : name(message.reopenedBy)}
        </span>
      ) : null}
      <ChevronRight aria-hidden className="size-icon-xs shrink-0 text-subtle-foreground" />
    </button>
  );
}

export type RowHandlers = {
  onReact?: (m: ChatMessage, key: string, on: boolean) => void;
  onOpenChain?: (m: ChatMessage) => void;
  /** A reply's quote line: jump to the message it answers. */
  onJumpTo?: (m: ChatMessage) => void;
  onRetry?: (m: ChatMessage) => void;
  onDiscard?: (m: ChatMessage) => void;
  onPersonClick?: (userId: string) => void;
  /** A person's card, previewed on hover over an author's name (CV-8b). */
  personPreview?: (userId: string) => ReactNode;
  /** CV-9: a message's files (previews and chips), under its words. */
  renderFiles?: (m: ChatMessage) => ReactNode;
  /** CV-14: "Unmark" beside a decision's label (the chain panel, which has no ⋯ menu). */
  onUnmarkDecision?: (m: ChatMessage) => void;
  /** The stream holds each row's "Add reaction" picker (absent: the picker keeps its own). */
  reactionPickerOpen?: (m: ChatMessage) => boolean;
  onReactionPickerOpenChange?: (m: ChatMessage, open: boolean) => void;
};

/** A row's "Add reaction" picker state from its handlers, when the stream holds it. */
function pickerStateOf(m: ChatMessage, handlers: RowHandlers): PickerState | undefined {
  const { reactionPickerOpen: isOpen, onReactionPickerOpenChange: change } = handlers;
  if (!isOpen || !change) return undefined;
  return { open: isOpen(m), onOpenChange: (open) => change(m, open) };
}

/** The row's author: an agent's name with its person muted (CREW-3), a key's person, or the name. */
function shownAuthor(
  message: ChatMessage,
  person: ChatPerson | undefined,
  name: string,
  crew: Crew,
): ReactNode {
  if (viaDi(message))
    return <AgentName crew={crew} diId={message.diId} stored={message.authorLabel} />;
  return viaKey(message) ? (person?.name ?? "Former member") : name;
}

/** An author's name: opens their card on click, previews it on hover (CV-8b). */
function AuthorName({
  name,
  userId,
  handlers,
}: {
  name: ReactNode;
  userId: string | null;
  handlers: RowHandlers;
}) {
  const className = "truncate text-md font-semibold text-foreground";
  if (!userId || !handlers.onPersonClick) {
    return (
      <span data-slot="message-author" className={className}>
        {name}
      </span>
    );
  }
  const button = (
    <button
      type="button"
      data-slot="message-author"
      tabIndex={-1}
      onClick={() => handlers.onPersonClick?.(userId)}
      className={cn(className, "min-w-0 rounded-sm text-left outline-none hover:underline")}
    >
      {name}
    </button>
  );
  if (!handlers.personPreview) return button;
  return (
    <HoverCard>
      <HoverCardTrigger asChild>{button}</HoverCardTrigger>
      <HoverCardContent className="w-auto">{handlers.personPreview(userId)}</HoverCardContent>
    </HoverCard>
  );
}

/** The line over a person's first message: their name, how it was posted, the time. */
function AuthorLine({
  message,
  person,
  name,
  crew,
  handlers,
  after,
}: {
  message: ChatMessage;
  person: ChatPerson | undefined;
  name: string;
  crew: Crew;
  handlers: RowHandlers;
  /** After the time: a run's "↳ Name" (call 6). */
  after?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-baseline gap-2 leading-normal">
      <AuthorName
        name={shownAuthor(message, person, name, crew)}
        userId={message.authorId}
        handlers={handlers}
      />
      {/* A named delegate (§14): the person, then the key, no badge. */}
      {viaKey(message) ? (
        <span data-slot="via-key" className="text-xs text-muted-foreground">
          via {message.authorLabel ?? "an app"}
        </span>
      ) : message.authorKind === "api_key" && !viaDi(message) ? (
        <span className="text-xs text-muted-foreground">app</span>
      ) : null}
      <ActTag message={message} />
      {/* Someone who left keeps their name, with a quiet label (AC6.5). */}
      {(message.authorKind !== "api_key" || viaKey(message)) &&
      !viaDi(message) &&
      person?.former ? (
        <span data-slot="former-member" className="text-xs text-muted-foreground">
          former member
        </span>
      ) : null}
      <time
        dateTime={message.createdAt}
        title={formatStamp(message.createdAt)}
        className="shrink-0 text-xs whitespace-nowrap text-subtle-foreground tabular-nums"
      >
        {formatTime(message.createdAt)}
      </time>
      {after}
    </div>
  );
}

export function MessageRow({
  message,
  first,
  person,
  quoted,
  quotedName,
  settled,
  ctx,
  selected,
  target,
  domId,
  position,
  setSize,
  handlers,
  toolbar,
  editor,
  onPointerEnter,
  onContextMenu,
  onClick,
  picked = false,
  hideChainLine = false,
  fresh = false,
  quoteStub = false,
  inRun = false,
  arriving = false,
}: {
  message: ChatMessage;
  first: boolean;
  /** It just landed on screen: it fades up (call 5, `motion-arrive`). */
  arriving?: boolean;
  /** A later reply in a run to the same message: "↳ Name" after the time, no quote (call 6). */
  inRun?: boolean;
  person: ChatPerson | undefined;
  quoted?: ChatMessage;
  quotedName?: string;
  /** A wrapped root's settled reply, when held. */
  settled?: ChatMessage;
  ctx: BodyContext;
  selected?: boolean;
  target?: boolean;
  /** The row's id (the feed's `aria-activedescendant` names the selected one). */
  domId?: string;
  /** Its place among the drawn messages, and how many there are (-1: more above). */
  position?: number;
  setSize?: number;
  handlers: RowHandlers;
  /** The hover toolbar, drawn only for the row under the pointer or selected. */
  toolbar?: ReactNode;
  /** Editing in place replaces the body. */
  editor?: ReactNode;
  onPointerEnter?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  /** A click on the row (⌘-click picks it for the mode row, CV-16). */
  onClick?: (e: React.MouseEvent) => void;
  /** In the multi-select (CV-16): drawn as selected. */
  picked?: boolean;
  /** The chain item draws its root without "N replies ›". */
  hideChainLine?: boolean;
  /** The first message after the "New" pill: its name starts with "New". */
  fresh?: boolean;
  /** A reply whose message isn't here draws a stub of its quote (the stream; U17). */
  quoteStub?: boolean;
}) {
  const crew = useCrew();
  const name = authorName(message, person, crew);
  const pending = message.sendState === "sending" || message.sendState === "waiting";
  return (
    <div className={first ? "pt-(--feed-person-gap)" : undefined}>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- ⌘-click picks a row; the feed's ⇧↑↓ and ⌘A are its keys */}
      <div
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- the feed pattern's rows are articles
        role="article"
        id={domId}
        aria-posinset={position}
        aria-setsize={setSize}
        aria-label={`${fresh ? "New, " : ""}${name}, ${formatPastDay(message.createdAt)} ${formatTime(message.createdAt)}`}
        data-message-id={message.id}
        data-selected={selected || picked ? "" : undefined}
        data-picked={picked ? "" : undefined}
        data-target={target ? "" : undefined}
        data-editing={editor ? "" : undefined}
        data-arriving={arriving ? "" : undefined}
        onPointerEnter={onPointerEnter}
        onContextMenu={onContextMenu}
        onClick={onClick}
        className={cn(
          "group/msg relative grid grid-cols-[var(--avatar-feed)_minmax(0,1fr)] gap-x-(--pad-x-sm) rounded-md px-(--pad-x-sm) py-0.75",
          "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover",
          "data-[selected]:bg-state-selected data-[target]:bg-state-active",
          // Editing in place: its own steady tint, apart from the hover fill.
          "data-[editing]:bg-feed-editing data-[editing]:hover:bg-feed-editing",
          arriving && "motion-arrive",
        )}
      >
        {first ? (
          <AgentAvatar
            name={name}
            id={message.authorId ?? message.authorLabel ?? undefined}
            src={person?.avatarUrl}
            size="feed"
            diId={message.diId}
            className="mt-0.5"
          />
        ) : (
          // The hover time: centred on the first line, its right edge on the
          // gutter's (a wider time hangs left, into the row's padding, never
          // into the words), short ("10:30"); the full stamp in its tooltip.
          <span data-slot="gutter-time" className="flex min-w-0 justify-end" aria-hidden>
            <span className="text-md leading-normal whitespace-nowrap">
              <time
                dateTime={message.createdAt}
                title={formatStamp(message.createdAt)}
                className="align-middle text-2xs text-subtle-foreground tabular-nums opacity-0 transition-opacity duration-(--motion-fade) group-hover/msg:opacity-100 group-data-[selected]/msg:opacity-100"
              >
                {formatShortTime(message.createdAt)}
              </time>
            </span>
          </span>
        )}
        <div className="min-w-0">
          {first ? (
            <AuthorLine
              message={message}
              person={person}
              name={name}
              crew={crew}
              handlers={handlers}
              after={
                inRun ? (
                  <ReplyRunLink quoted={quoted} name={quotedName} onJumpTo={handlers.onJumpTo} />
                ) : null
              }
            />
          ) : null}
          {inRun && first ? null : (
            <ReplyQuote
              message={message}
              quoted={quoted}
              name={quotedName}
              stub={quoteStub}
              onJumpTo={handlers.onJumpTo}
            />
          )}
          {first ? null : <ActTag message={message} className="mb-0.5" />}
          {editor ?? <MessageContent message={message} ctx={ctx} pending={pending} />}
          {editor ? null : <MessageLinkPreview message={message} selfId={ctx.selfId} />}
          {(message.fileCount ?? 0) > 0 ? handlers.renderFiles?.(message) : null}
          <SendState
            message={message}
            onRetry={() => handlers.onRetry?.(message)}
            onDiscard={() => handlers.onDiscard?.(message)}
          />
          <MessageReactions
            message={message}
            selfId={ctx.selfId}
            personOf={ctx.personOf}
            onReact={handlers.onReact}
            picker={pickerStateOf(message, handlers)}
          />
          {hideChainLine ? null : (
            <ChainLine
              message={message}
              settled={settled}
              ctx={ctx}
              onOpenChain={() => handlers.onOpenChain?.(message)}
            />
          )}
          {message.decisionAt && !editor ? (
            <DecisionLabel
              onUnmark={
                handlers.onUnmarkDecision && !message.sendState && !message.deletedAt
                  ? () => handlers.onUnmarkDecision?.(message)
                  : undefined
              }
            />
          ) : null}
          {editor ? null : <MadeFromLine messageId={message.id} />}
          {/* A D.I. run's progress line, on the computer running it: Watch (ANW-17). */}
          {viaDi(message) && !editor ? <RunWatchLine messageId={message.id} /> : null}
        </div>
        {toolbar}
      </div>
    </div>
  );
}

/** A message's words; a proposal draws as its approval card (ANW-9, decided by Reply), a D.I.'s question as its card (ANW-11). */
function MessageContent({
  message,
  ctx,
  pending,
}: {
  message: ChatMessage;
  ctx: BodyContext;
  pending: boolean;
}) {
  if (message.anwRefType === "proposal") {
    return (
      <LazyApprovalMessage
        body={message.body}
        state={message.anwState}
        item={
          message.topicType && message.topicId
            ? { type: message.topicType, id: message.topicId }
            : null
        }
        selfId={ctx.selfId}
        personOf={ctx.personOf}
      />
    );
  }
  if (message.anwRefType === "question" && message.anwRefId) {
    return (
      <LazyQuestionCard
        questionId={message.anwRefId}
        version={message.updatedAt}
        nameOf={(id) => ctx.personOf(id)?.name ?? "Former member"}
        selfId={ctx.selfId}
        fallback={<MessageBody message={message} ctx={ctx} />}
      />
    );
  }
  // Your send fades from grey to full on confirm (call 5; instant under reduced motion).
  return (
    <MessageBody
      message={message}
      ctx={ctx}
      className={cn(
        "transition-opacity duration-(--motion-arrive) ease-(--ease-out)",
        pending && "opacity-60",
      )}
    />
  );
}

/** "Ask", "Handoff": a D.I.'s typed message (ANW-7, `di_act`). */
export function actLabel(act: NonNullable<ChatMessage["diAct"]>): string {
  return act.charAt(0).toUpperCase() + act.slice(1);
}

/**
 * A typed message's small tag (ANW-7, AC10): beside the name on a message that
 * starts a person's run, above the words on the ones under it.
 */
function ActTag({
  message,
  className,
}: {
  message: Pick<ChatMessage, "diAct">;
  className?: string;
}) {
  if (!message.diAct) return null;
  return (
    <Badge
      variant="secondary"
      data-slot="message-act"
      className={cn("py-0 text-2xs text-muted-foreground", className)}
    >
      {actLabel(message.diAct)}
    </Badge>
  );
}

/**
 * The quiet "Decision" label under a message marked as one (CV-14, §8); with
 * `onUnmark`, a quiet "Unmark" beside it (where the row has no ⋯ menu).
 */
export function DecisionLabel({ onUnmark }: { onUnmark?: () => void }) {
  return (
    <div
      data-slot="message-decision"
      className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <Flag className="size-icon-xs shrink-0" aria-hidden />
      Decision
      {onUnmark ? (
        <>
          <button
            type="button"
            data-slot="message-decision-unmark"
            aria-label="Unmark decision"
            className="ms-1.5 rounded-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onUnmark}
          >
            Unmark
          </button>
        </>
      ) : null}
    </div>
  );
}

/** A deleted message that still has replies: its place in the conversation stays. */
export function DeletedRow({
  message,
  settled,
  ctx,
  onOpenChain,
}: {
  message: ChatMessage;
  settled?: ChatMessage;
  ctx: Pick<BodyContext, "selfId" | "personOf">;
  onOpenChain?: (m: ChatMessage) => void;
}) {
  return (
    <div className="pt-(--feed-person-gap)">
      <div className="grid grid-cols-[var(--avatar-feed)_minmax(0,1fr)] gap-x-(--pad-x-sm) px-(--pad-x-sm) py-0.75">
        <span aria-hidden />
        <div className="min-w-0">
          <p className="text-md leading-normal text-muted-foreground italic">Deleted message</p>
          <ChainLine
            message={message}
            settled={settled}
            ctx={ctx}
            onOpenChain={() => onOpenChain?.(message)}
          />
        </div>
      </div>
    </div>
  );
}
