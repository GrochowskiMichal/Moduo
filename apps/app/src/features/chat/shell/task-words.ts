// The words a task starts from when it's made from messages (CV-16): one
// message's words on one line, or several messages' words in order, joined
// with commas (a task's title is one line; never "·", the UI copy rule).

import { formatFullDate } from "@/lib/time-format";

import { messageTree, toBodyText } from "../markup-v2";
import type { ChatMessage } from "../model";

type Words = Pick<ChatMessage, "id" | "updatedAt" | "body">;

/** A message's words on one line (a task's title from it). */
export function wordsOf(m: Words): string {
  return toBodyText(messageTree(m.id, m.updatedAt, m.body))
    .replace(/\s+/g, " ")
    .trim();
}

/** Several messages' words in order, for one task's title. */
export function wordsOfMany(ms: readonly Words[]): string {
  return ms.map(wordsOf).filter(Boolean).join(", ");
}

/** A note made from messages (CF-11, N19): the conversation and the first message's date. */
export function noteTitle(conversation: string, firstAt: string): string {
  return `${conversation}, ${formatFullDate(firstAt)}`;
}
