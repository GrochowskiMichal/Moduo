// A message's first outside link (CF-7, call 13): the one link that gets a
// preview card. Moduo's own links are RF-1's references (chips and cards), so
// they never count (nor does a link to the origin a caller names), and
// neither does anything inside code. A bare `www.` link gets https://, as
// the body draws it; the server matches either form.

import { type Block, type Inline, messageTree, urlHref } from "../markup-v2";
import type { ChatMessage } from "../model";

export type OutsideLink = { url: string };

/** Moduo's own hosts and this app's origin: their links are references, never previews. */
export function isModuoUrl(href: string, appOrigin?: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return true;
  }
  const host = url.hostname.toLowerCase();
  if (host === "moduo.app" || host.endsWith(".moduo.app")) return true;
  return !!appOrigin && url.origin === appOrigin;
}

function fromInline(leaf: Inline, appOrigin: string | undefined): OutsideLink | null {
  let raw: string | null = null;
  if (leaf.t === "url") raw = leaf.v;
  else if (leaf.t === "link") raw = leaf.href;
  if (!raw) return null;
  const href = urlHref(raw);
  if (!/^https?:\/\//i.test(href) || isModuoUrl(href, appOrigin)) return null;
  return { url: href };
}

function inlinesOf(block: Block): Inline[][] {
  switch (block.t) {
    case "p":
    case "quote":
      return [block.c];
    case "list":
      return block.items;
    default:
      return []; // a code block holds no links
  }
}

export function firstOutsideLink(blocks: readonly Block[], appOrigin?: string): OutsideLink | null {
  for (const block of blocks) {
    for (const line of inlinesOf(block)) {
      for (const leaf of line) {
        const link = fromInline(leaf, appOrigin);
        if (link) return link;
      }
    }
  }
  return null;
}

/** The message's first outside link, from its cached tree. */
export function messageOutsideLink(
  message: Pick<ChatMessage, "id" | "updatedAt" | "body">,
): OutsideLink | null {
  return firstOutsideLink(messageTree(message.id, message.updatedAt, message.body));
}
