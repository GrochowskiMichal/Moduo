// A reply's one-line muted quote (CH30d): the message it answers, a click
// jumps there. When that message isn't loaded yet (an older original), the
// stream draws a stub of the same height, "Replying to an earlier message",
// until the original comes in (chat fixes D, U17; ./quoted.ts fetches it).

import { CornerDownRight } from "lucide-react";

import { excerptOf } from "../chains";
import type { ChatMessage } from "../model";

function QuoteLine({
  quoted,
  name,
  onClick,
}: {
  quoted: ChatMessage;
  name: string;
  onClick?: () => void;
}) {
  const text = excerptOf(quoted);
  return (
    <button
      type="button"
      data-slot="reply-quote"
      onClick={onClick}
      className="-ml-0.5 flex h-5 max-w-full items-center gap-1.5 overflow-hidden rounded-sm px-1 text-sm text-muted-foreground hover:bg-state-hover"
    >
      <CornerDownRight aria-hidden className="size-icon-xs shrink-0 text-subtle-foreground" />
      <span className="shrink-0 font-medium text-foreground">{name}</span>
      <span className="min-w-0 truncate">{text}</span>
    </button>
  );
}

/**
 * A later reply in a run of replies to one message (call 6, round 6 frame 3a):
 * a small "↳ Maya" after the time instead of the quote again; a click jumps
 * to the message it answers, the tooltip says which.
 */
export function ReplyRunLink({
  quoted,
  name,
  onJumpTo,
}: {
  quoted: ChatMessage | undefined;
  name: string | undefined;
  onJumpTo?: (m: ChatMessage) => void;
}) {
  const who = name ? firstWordOf(name) : "an earlier message";
  return (
    <button
      type="button"
      data-slot="reply-run-link"
      title={quoted ? `Reply to ${name ?? "Someone"}: ${excerptOf(quoted)}` : undefined}
      onClick={quoted ? () => onJumpTo?.(quoted) : undefined}
      className="-ml-0.5 shrink-0 rounded-sm px-1 text-xs whitespace-nowrap text-subtle-foreground hover:bg-state-hover hover:text-foreground"
    >
      ↳ {who}
    </button>
  );
}

function firstWordOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** The quote's place while its message isn't here: the same box, quiet words. */
function QuoteStub() {
  return (
    <p
      data-slot="reply-quote-stub"
      className="-ml-0.5 flex h-5 max-w-full items-center gap-1.5 overflow-hidden px-1 text-sm text-muted-foreground"
    >
      <CornerDownRight aria-hidden className="size-icon-xs shrink-0 text-subtle-foreground" />
      <span className="truncate">Replying to an earlier message</span>
    </p>
  );
}

/**
 * A reply's quote: the line when its message is here, else (with `stub`, the
 * stream) a stub that keeps its height; nothing for a message that isn't a reply.
 */
export function ReplyQuote({
  message,
  quoted,
  name,
  stub = false,
  onJumpTo,
}: {
  message: Pick<ChatMessage, "replyToId">;
  quoted: ChatMessage | undefined;
  name: string | undefined;
  stub?: boolean;
  onJumpTo?: (m: ChatMessage) => void;
}) {
  if (!message.replyToId) return null;
  if (quoted) {
    return (
      <QuoteLine quoted={quoted} name={name ?? "Someone"} onClick={() => onJumpTo?.(quoted)} />
    );
  }
  return stub ? <QuoteStub /> : null;
}
