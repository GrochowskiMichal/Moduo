// Copy text and "Forward to…" (chat final, call 10).
//
// - Copy text: the message's words as you see them (names, links and
//   emoji as drawn), never the stored form with its `moduo://` URIs.
// - Forward: a quoted card of the message in another conversation: who wrote
//   it and when, its words, and "from <the message>", a reference that opens
//   only for people who can read the source (everyone else sees "Private
//   item"). The words are a copy: people there who couldn't read the source
//   read them, so Move's audience warning shows first (the dialog asks).

import { formatStamp } from "@/lib/time-format";

import { BOLD, type Inline, messageTree, serializeBlocks, toBodyText } from "../markup-v2";
import type { ChatMessage } from "../model";

/** The words of `m` as drawn on screen; its plain text when it isn't drawn. */
export function visibleText(m: ChatMessage, root: ParentNode | null = globalThis.document): string {
  const body = root?.querySelector<HTMLElement>(
    `[data-message-id="${m.id}"] [data-slot="message-body"]`,
  );
  // jsdom has no innerText: textContent there.
  const drawn = body ? (body.innerText ?? body.textContent ?? "") : "";
  const text = drawn.trim() || toBodyText(messageTree(m.id, m.updatedAt, m.body));
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/** The stored body of a forward: a quote with its author and time, the words, and the link back. */
export function forwardBody(args: {
  messageId: string;
  author: string;
  at: string;
  text: string;
}): string {
  // Built as a tree and written by the serializer, so the words stay words
  // (a `*` or a `moduo://` in them is escaped, never formatting or a mention).
  const c: Inline[] = [
    { t: "text", v: args.author, m: BOLD },
    { t: "text", v: `, ${formatStamp(args.at)}`, m: 0 },
  ];
  for (const line of args.text.split("\n")) {
    c.push({ t: "br" });
    // A quoted "@channel" is words, not a ping to everyone in the target.
    if (line) c.push({ t: "text", v: line.replace(/@(channel|everyone|here)\b/gi, "@⁠$1"), m: 0 });
  }
  c.push({ t: "br" }, { t: "text", v: "from ", m: 0 });
  c.push({ t: "ref", type: "chat_message", id: args.messageId });
  return serializeBlocks([{ t: "quote", c }]);
}

/** Copy text: the words on the clipboard; false when the clipboard refused. */
export async function copyMessageText(m: ChatMessage): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(visibleText(m));
    return true;
  } catch {
    return false;
  }
}
