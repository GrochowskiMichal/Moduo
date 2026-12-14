// The v4 reader's conversation (specs/mail-v4.md §3; #reader, #reader-long, 2a:reader-*):
// each message a card. Older ones fold to a row (name, first line of substance, date);
// the newest and unread ones open with Reply, Forward and ⋯. Past five messages the
// middle folds to "26 earlier" (a click or `o` opens everything). A body still on its
// way shows the headers and a skeleton; a failed download says so with Retry; a body
// that isn't on this computer while offline says it comes in when you're online, under
// the snippet. Bodies render as today's reader renders them (sanitized HTML in the
// sandboxed iframe, or text with the quote folded).

import { ChevronDown, Forward, MoreHorizontal, Reply, ReplyAll, WifiOff } from "lucide-react";
import { useEffect, useImperativeHandle, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import type { MailAttachment, MailMessage } from "@/lib/runtime.types.mail-engine";
import { useTimeRegion } from "@/lib/time-region";
import { cn } from "@/lib/utils";

import type { MailtoPrefill } from "../compose/mailto";
import { AttachmentStrip } from "../reader/attachments";
import { bodyIsPending } from "../reader/body-pending";
import { HtmlBody, type MessageAction, Original, TextBody } from "../reader/message-card";
import type { ReaderImagesInput } from "../reader/sanitize";
import { clearFrameSelection, leaveFrameSelection, setFrameSelection } from "./frame-selection";
import { keyAria } from "./keys-platform";
import { BodyErrorLine, SenderWarningLine, V4Banner } from "./reader-lines";
import { messageWhen, peopleLine, toLineV4, v4StackItems } from "./reader-model";

export type V4ConversationApi = { expandAll(): void };

export type V4ConversationProps = {
  threadId: string;
  messages: readonly MailMessage[];
  nowMs: number;
  self: ReadonlySet<string>;
  images: (m: MailMessage) => ReaderImagesInput;
  trackerBlocking: boolean;
  /** The account is offline: a body that isn't here says when it comes. */
  offline: boolean;
  darkSurface: boolean;
  /** A newsletter: no per-message actions, the reader says what was blocked. */
  newsletter: boolean;
  /** The engine proxies images, so the reader's own line names the trackers. */
  proxied: boolean;
  onAction?: (action: MessageAction, messageId: string) => void;
  onRetryBody?: () => void;
  loadOriginal?: (messageId: string) => Promise<string>;
  files: {
    fileUrl?: (a: MailAttachment) => string | null;
    previewUrl?: (a: MailAttachment) => string | null;
    onAttachment?: (a: MailAttachment) => void;
    /** Shows the file in Finder from the preview (desktop only). */
    onReveal?: (a: MailAttachment) => Promise<void>;
  };
  apiRef?: { current: V4ConversationApi | null };
  /** A notification or newsletter: its sender's initials stay gray, as in the list. */
  automated?: boolean;
  /** "Always" on the images bar: this sender's images load from now on (W12). */
  onAlwaysImages?: (address: string) => void;
  /** A mailto: link in an email opens a new email (E1); absent, the system's mail app. */
  onMailto?: (prefill: MailtoPrefill) => void;
};

const senderName = (m: MailMessage) => m.from.name.trim() || m.from.email;
/** Your own messages read "You", as the frames name them (#sent-late). */
const shownName = (m: MailMessage, self: ReadonlySet<string>) =>
  self.has(m.from.email.toLowerCase()) ? "You" : senderName(m);

/** The sender's initials on their hue, as the list draws them (automated senders gray). */
function MessageAvatar({
  m,
  automated,
  size,
}: {
  m: MailMessage;
  automated: boolean;
  size: "sm" | "default";
}) {
  return automated ? (
    <PersonAvatar name={senderName(m)} size={size} data-label="gray" />
  ) : (
    <PersonAvatar name={senderName(m)} id={m.from.email.toLowerCase() || undefined} size={size} />
  );
}

function Collapsed({
  m,
  nowMs,
  self,
  automated,
  onOpen,
}: {
  m: MailMessage;
  nowMs: number;
  self: ReadonlySet<string>;
  automated: boolean;
  onOpen: () => void;
}) {
  useTimeRegion();
  return (
    <button
      type="button"
      aria-expanded={false}
      data-message-id={m.id}
      onClick={onOpen}
      className="flex w-full min-w-0 items-center gap-3 rounded-lg border border-border bg-card px-3.5 py-2 text-left text-sm text-muted-foreground outline-none hover:bg-state-active focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="sr-only">{`${shownName(m, self)}, ${messageWhen(m.dateMs, nowMs)}: ${m.snippet}, collapsed`}</span>
      <span aria-hidden className="contents">
        <MessageAvatar m={m} automated={automated} size="sm" />
        <span className="shrink-0 font-medium whitespace-nowrap text-foreground">
          {shownName(m, self)}
        </span>
        <span className="min-w-0 flex-1 truncate">{m.snippet}</span>
        <span className="shrink-0 text-xs text-subtle-foreground tabular-nums">
          {messageWhen(m.dateMs, nowMs)}
        </span>
      </span>
    </button>
  );
}

function PendingBody({ lines = [11, 12, 9, 10, 5] }: { lines?: number[] }) {
  // Widths in twelfths, shaped like the frame's 90/96/72/84/40 %.
  const width: Record<number, string> = {
    5: "w-5/12",
    9: "w-9/12",
    10: "w-10/12",
    11: "w-11/12",
    12: "w-full",
  };
  return (
    <div aria-busy="true" aria-label="Downloading this email" className="flex flex-col gap-2.5">
      {lines.map((w, i) => (
        <Skeleton key={`${w}-${i}`} className={cn("h-3", width[w])} />
      ))}
    </div>
  );
}

function Body(p: V4ConversationProps & { m: MailMessage; newest: boolean }) {
  const { m } = p;
  const error = p.newest ? m.bodyError : null;
  if (error) return <BodyErrorLine reason={error} onRetry={p.onRetryBody} />;
  if (bodyIsPending(m)) {
    if (!p.offline) return <PendingBody />;
    return (
      <div className="flex flex-col gap-2.5">
        <V4Banner icon={<WifiOff aria-hidden />}>
          This email's text isn't on this computer yet. It comes in when you're online.
        </V4Banner>
        {m.snippet ? <p className="text-sm text-subtle-foreground">{m.snippet}</p> : null}
      </div>
    );
  }
  if (m.html)
    return (
      <HtmlBody
        message={m}
        images={p.images(m)}
        trackerBlocking={p.trackerBlocking}
        darkSurface={p.darkSurface}
        chrome={p.proxied ? "colours" : "bar"}
        colourKey={p.threadId}
        onAlwaysImages={p.onAlwaysImages}
        onMailto={p.onMailto}
        onSelection={(text, left) =>
          left
            ? leaveFrameSelection(p.threadId, m.id, text)
            : setFrameSelection(p.threadId, m.id, text)
        }
      />
    );
  return <TextBody text={m.text ?? m.snippet} quoteOffset={m.quoteOffset} />;
}

function Opened(
  p: V4ConversationProps & {
    m: MailMessage;
    newest: boolean;
    original: boolean;
    onShowOriginal?: () => void;
    onCollapse: () => void;
  },
) {
  const { m } = p;
  useTimeRegion();
  const name = shownName(m, p.self);
  const act = p.onAction;
  return (
    <article
      aria-label={`Message from ${name}`}
      data-message-id={m.id}
      className="flex flex-col rounded-lg border border-border bg-card"
    >
      <header className="flex items-center gap-3 px-3.5 pt-3">
        <MessageAvatar m={m} automated={!!p.automated} size="default" />
        <div className="flex min-w-0 flex-1 flex-col">
          <button
            type="button"
            aria-expanded
            onClick={p.onCollapse}
            className="min-w-0 truncate text-left text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {name}
            {m.from.name ? (
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                {m.from.email}
              </span>
            ) : null}
          </button>
          <span className="truncate text-xs text-muted-foreground">{toLineV4(m, p.self)}</span>
        </div>
        <time className="shrink-0 text-xs text-subtle-foreground tabular-nums">
          {messageWhen(m.dateMs, p.nowMs)}
        </time>
      </header>
      <div
        data-message-body
        className="flex max-w-(--measure-reading) min-w-0 flex-col gap-3 pt-2.5 pr-3.5 pb-3.5 pl-14 text-base leading-relaxed"
      >
        <Body {...p} />
        {bodyIsPending(m) ? null : (
          <AttachmentStrip
            attachments={m.attachments}
            threadId={p.threadId}
            messageId={m.id}
            fileUrl={p.files.fileUrl}
            previewUrl={p.files.previewUrl}
            onPreview={p.files.onAttachment}
            onReveal={p.files.onReveal}
          />
        )}
        {p.original && p.loadOriginal ? (
          <Original messageId={m.id} loadOriginal={p.loadOriginal} />
        ) : null}
      </div>
      {p.newsletter || !act ? null : (
        <div className="flex gap-0.5 pr-2.5 pb-2.5 pl-12" role="group" aria-label="Message actions">
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => act("reply", m.id)}>
            <Reply aria-hidden />
            Reply
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5"
            onClick={() => act("forward", m.id)}
          >
            <Forward aria-hidden />
            Forward
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton icon={MoreHorizontal} label="More for this message" tooltip={null} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => act("reply-all", m.id)}>
                <ReplyAll aria-hidden />
                Reply all
              </DropdownMenuItem>
              {p.onShowOriginal ? (
                <DropdownMenuItem onSelect={p.onShowOriginal}>Show original</DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </article>
  );
}

/**
 * The messages that were unread when this conversation opened (W6), plus any that arrive
 * unread while it's open. Opening marks them read a moment later; they stay open (and out
 * of the fold) until you close them or open another conversation.
 */
function useUnreadOnOpen(threadId: string, messages: readonly MailMessage[]): ReadonlySet<string> {
  const [seen, setSeen] = useState<{ threadId: string; ids: Set<string>; known: Set<string> }>(
    () => ({
      threadId,
      ids: new Set(messages.filter((m) => m.unread).map((m) => m.id)),
      known: new Set(messages.map((m) => m.id)),
    }),
  );
  const fresh = seen.threadId !== threadId;
  const arrived = messages.filter((m) => !seen.known.has(m.id));
  if (fresh || arrived.length > 0) {
    // Derived during render (React's "storing information from previous renders").
    const base = fresh ? { ids: new Set<string>(), known: new Set<string>() } : seen;
    const ids = new Set(base.ids);
    const known = new Set(base.known);
    for (const m of fresh ? messages : arrived) {
      known.add(m.id);
      if (m.unread) ids.add(m.id);
    }
    const next = { threadId, ids, known };
    setSeen(next);
    return next.ids;
  }
  return seen.ids;
}

export function V4Conversation(p: V4ConversationProps) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [unfolded, setUnfolded] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const [original, setOriginal] = useState<string | null>(null);
  useImperativeHandle(
    p.apiRef as React.Ref<V4ConversationApi> | undefined,
    () => ({
      expandAll: () => {
        setUnfolded(true);
        setAllOpen(true);
      },
    }),
    [],
  );
  const { threadId } = p;
  useEffect(() => () => clearFrameSelection(threadId), [threadId]);
  const unread = useUnreadOnOpen(threadId, p.messages);
  const last = p.messages.length - 1;
  const isOpen = (m: MailMessage, i: number) =>
    allOpen || (open[m.id] ?? (i === last || unread.has(m.id)));
  const toggle = (id: string, to: boolean) => {
    setAllOpen(false);
    setOpen((o) => ({ ...o, [id]: to }));
  };
  const people = peopleLine(p.messages);
  return (
    <div className="flex flex-col gap-3" data-reader-conversation>
      {people && !unfolded ? (
        <p className="text-xs text-subtle-foreground" data-reader-people>
          {people}
        </p>
      ) : null}
      {v4StackItems(p.messages, unfolded, unread).map((item) => {
        if (item.kind === "fold")
          return (
            <button
              key={item.key}
              type="button"
              aria-keyshortcuts={keyAria("o")}
              onClick={() => setUnfolded(true)}
              className="flex h-8 items-center justify-center gap-2.5 rounded-lg border border-dashed border-hairline text-sm text-muted-foreground outline-none hover:bg-state-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown aria-hidden className="size-icon-sm" />
              {item.count} earlier
            </button>
          );
        const { message: m, index } = item;
        if (!isOpen(m, index))
          return (
            <Collapsed
              key={m.id}
              m={m}
              nowMs={p.nowMs}
              self={p.self}
              automated={!!p.automated}
              onOpen={() => toggle(m.id, true)}
            />
          );
        const opened = (
          <Opened
            key={m.id}
            {...p}
            m={m}
            newest={index === last}
            original={original === m.id}
            onShowOriginal={p.loadOriginal ? () => setOriginal(m.id) : undefined}
            onCollapse={() => toggle(m.id, false)}
          />
        );
        // A sender the engine doubts: one quiet line above the message (call 164).
        if (!m.senderWarning) return opened;
        return (
          <div key={m.id} className="flex flex-col gap-1.5">
            <SenderWarningLine warning={m.senderWarning} />
            {opened}
          </div>
        );
      })}
    </div>
  );
}
