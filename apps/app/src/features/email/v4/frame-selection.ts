// The text you selected inside an HTML email (MV4 review): HTML bodies draw in a
// sandboxed frame, where the page's own selection never reaches, so the frame posts it
// (reader/message-card.tsx `useFrameSelection`) and the page keeps the last one for the
// open conversation. Assign's and Discuss's excerpt and `n`'s quote read it when nothing
// in the page is selected. It goes when the frame clears it, the frame goes, or the
// conversation changes.

import { selectionIn } from "./panel-model";

let last: { threadId: string; messageId: string; text: string } | null = null;

/** A frame's selection; "" clears it only when that frame set it. */
export function setFrameSelection(threadId: string, messageId: string, text: string): void {
  if (text) last = { threadId, messageId, text };
  else if (last?.threadId === threadId && last.messageId === messageId) last = null;
}

/** The conversation changed: its frames' selection goes. */
export function clearFrameSelection(threadId: string): void {
  if (last?.threadId === threadId) last = null;
}

export function frameSelection(threadId: string): string {
  return last?.threadId === threadId ? last.text : "";
}

/** The open email's excerpt: the page's selection in the reader, else the frame's. */
export function readerExcerpt(threadId: string): string {
  return selectionIn(document.querySelector("[data-reader-v4]")) || frameSelection(threadId);
}
