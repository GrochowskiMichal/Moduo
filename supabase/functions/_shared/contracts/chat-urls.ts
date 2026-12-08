// Where links sit in a chat message's stored text: the one tokenizer the app's
// markup (apps/app/src/features/chat/markup-v2/tokens.ts and parse.ts, which
// a message's first outside link is read from) and the chat-link-preview
// function both use, so the function reads only a link the message really
// holds, as the app found it (CF-7 review). Pure, no imports: Deno and the
// app's bundler load it as is.

const URL_START = /https?:\/\/|www\./gi;
/** A bare `www.` address needs a host with a dot-ended name after it ("www.moduo.app"). */
const WWW_HOST = /^www\.[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![A-Za-z0-9-])/i;
/** What may sit before a bare `www.`: nothing, a space, or an opening bracket or quote. */
const WWW_BEFORE = /[\s([{"'<*_~]/;
/** Characters a bare URL can't hold: whitespace, angle brackets, a backslash. */
const URL_STOP = /[\s<>\\]/;
/** Punctuation trimmed off a bare URL's end ("see https://x.com/a." → no dot). */
const URL_TRAILING = /[.,:;!?"'*_~]/;
/** Markdown's escapable punctuation. */
export const ASCII_PUNCT = /[!-/:-@[-`{-~]/;
const WS = /\s/;

const isAsciiAlnum = (ch: string | undefined) => ch !== undefined && /[A-Za-z0-9]/.test(ch);

/** Where the bare URL starting at `start` ends (exclusive), or -1 when there's none. */
function urlEnd(text: string, start: number): number {
  let end = start;
  while (end < text.length && !URL_STOP.test(text[end] as string)) end += 1;
  // Trim trailing punctuation, and closing brackets the URL doesn't open (GFM).
  for (;;) {
    const last = text[end - 1] as string;
    if (URL_TRAILING.test(last)) {
      end -= 1;
      continue;
    }
    const pair = last === ")" ? "(" : last === "]" ? "[" : last === "}" ? "{" : null;
    if (pair) {
      const body = text.slice(start, end);
      const opens = body.split(pair).length - 1;
      const closes = body.split(last).length - 1;
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    break;
  }
  const url = text.slice(start, end);
  if (/^www\./i.test(text.slice(start, start + 4))) return WWW_HOST.test(url) ? end : -1;
  const scheme = url.indexOf("//") + 2;
  return end - start > scheme ? end : -1;
}

/** A bare URL's link target: a `www.` address is read over https (its text stays as typed). */
export function urlHref(v: string): string {
  return /^www\./i.test(v) ? `https://${v}` : v;
}

/** The bare URLs in `text`: at its start or after a non-alphanumeric. */
export function findUrlSpans(text: string): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  const re = new RegExp(URL_START.source, URL_START.flags);
  for (let hit = re.exec(text); hit; hit = re.exec(text)) {
    const before = text[hit.index - 1];
    if (isAsciiAlnum(before)) continue;
    // `www.` only where a word starts: not inside an address ("a.www.b", "x/www.y").
    if (hit[0].length === 4 && before !== undefined && !WWW_BEFORE.test(before)) continue;
    const end = urlEnd(text, hit.index);
    if (end < 0) continue;
    out.push({ start: hit.index, end });
    re.lastIndex = end;
  }
  return out;
}

/** A link destination right after `](`: `<…>` or a run without spaces, balanced parens. */
export function parseLinkDestination(src: string, from: number): { href: string; end: number } | null {
  let i = from;
  let href = "";
  if (src[i] === "<") {
    i += 1;
    while (i < src.length && src[i] !== ">") {
      const ch = src[i] as string;
      if (ch === "\n" || ch === "<") return null;
      if (ch === "\\" && ASCII_PUNCT.test(src[i + 1] ?? "")) {
        href += src[i + 1];
        i += 2;
        continue;
      }
      href += ch;
      i += 1;
    }
    if (src[i] !== ">") return null;
    i += 1;
  } else {
    let depth = 0;
    while (i < src.length) {
      const ch = src[i] as string;
      if (WS.test(ch) || ch.charCodeAt(0) < 0x20) break;
      if (ch === "\\" && ASCII_PUNCT.test(src[i + 1] ?? "")) {
        href += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === "(") depth += 1;
      if (ch === ")") {
        if (depth === 0) break;
        depth -= 1;
      }
      href += ch;
      i += 1;
    }
    if (depth !== 0) return null;
  }
  if (src[i] !== ")") return null;
  return { href, end: i + 1 };
}

/** Markdown's backslash escapes, removed: the stored text writes `snake\_case`. */
function unescaped(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

/** Code (fenced blocks and inline spans) holds no links. */
function withoutCode(body: string): string {
  let fenced = false;
  const lines: string[] = [];
  for (const line of body.split("\n")) {
    if (/^ {0,3}```/.test(line)) {
      fenced = !fenced;
      lines.push("");
      continue;
    }
    lines.push(fenced ? "" : line.replace(/`[^`]*`/g, " "));
  }
  return lines.join("\n");
}

/**
 * Every link target the stored text holds: `[label](href)` destinations and
 * bare URLs (a `www.` one read over https), each as the app's markup reads it.
 */
export function linksInStoredBody(body: string): Set<string> {
  const text = withoutCode(body);
  const out = new Set<string>();
  for (let at = text.indexOf("]("); at >= 0; at = text.indexOf("](", at + 2)) {
    const dest = parseLinkDestination(text, at + 2);
    if (dest) out.add(dest.href);
  }
  for (const source of [text, unescaped(text)]) {
    for (const { start, end } of findUrlSpans(source)) out.add(urlHref(source.slice(start, end)));
  }
  return out;
}
