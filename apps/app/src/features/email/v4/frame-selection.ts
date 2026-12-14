// The text you selected inside an HTML email (MV4 review): HTML bodies draw in a
// sandboxed frame, where the page's own selection never reaches, so the frame posts it
// (reader/message-card.tsx `useFrameSelection`) and the page keeps the last one for the
// open conversation. Assign's and Discuss's excerpt and `n`'s quote read it when nothing
// in the page is selected. It goes when the frame clears it, the frame goes, or the
// conversation changes, and a few seconds after focus leaves the frame (E14): long
// enough to click Assign, or the page and then press `n`; an old selection still lit in
// a frame you left never becomes an excerpt later. Back in the frame, it counts again.

import { selectionIn } from "./panel-model";

/** How long a frame's selection still counts after focus left the frame (agent's choice). */
export const FRAME_SELECTION_HANDOFF_MS = 8_000;

let last: { threadId: string; messageId: string; text: string; leftAt: number | null } | null =
  null;

/** A frame's selection; "" clears it only when that frame set it. */
export function setFrameSelection(threadId: string, messageId: string, text: string): void {
  if (text) last = { threadId, messageId, text, leftAt: null };
  else if (last?.threadId === threadId && last.messageId === messageId) last = null;
}

/** Focus left the frame with `text` still selected there: it counts for the hand-off only. */
export function leaveFrameSelection(
  threadId: string,
  messageId: string,
  text: string,
  nowMs = Date.now(),
): void {
  if (!text) return setFrameSelection(threadId, messageId, "");
  last = { threadId, messageId, text, leftAt: nowMs };
}

/** The conversation changed: its frames' selection goes. */
export function clearFrameSelection(threadId: string): void {
  if (last?.threadId === threadId) last = null;
}

export function frameSelection(threadId: string, nowMs = Date.now()): string {
  if (last?.threadId !== threadId) return "";
  if (last.leftAt !== null && nowMs - last.leftAt > FRAME_SELECTION_HANDOFF_MS) return "";
  return last.text;
}

/** The open email's excerpt: the page's selection in the reader, else the frame's. */
export function readerExcerpt(threadId: string): string {
  return selectionIn(document.querySelector("[data-reader-v4]")) || frameSelection(threadId);
}
