// The original under a reply or a forward (Mail v4, audit W2): "On {date}, {name}
// wrote:" over a blockquote, or the "Forwarded message" block with From, Date,
// Subject and To. It never sits in the editor: the compose keeps it beside the body
// and the draft gets it at the end, after the signature, in a marked block, so a
// reopened draft splits it off again (the signature block's pattern, aliases.ts).

import type { MailMessage } from "@/lib/runtime.types.mail-engine";
import { formatTime, formatWeekdayDate } from "@/lib/time-format";

import { escapeHtml } from "./mailto";

export type ComposeQuoteKind = "reply" | "forward";

/** The quoted original: its HTML (with the marker) and its plain-text part. */
export type ComposeQuote = { kind: ComposeQuoteKind; html: string; text: string };

const OPEN = (kind: ComposeQuoteKind) => `<div data-moduo-quote="${kind}">`;
const CLOSE = "</div><!--/quote-->";
const OPEN_RE = /<div data-moduo-quote="(reply|forward)">/;

export const FORWARD_LINE = "---------- Forwarded message ----------";

/** "Mon, 1 Dec 2026 at 09:00" on the person's clock. */
function quoteDate(ms: number): string {
  return `${formatWeekdayDate(ms, new Date(ms), { year: true })} at ${formatTime(ms)}`;
}

const who = (p: { name: string; email: string }) => (p.name ? `${p.name} <${p.email}>` : p.email);

/** The plain text of an HTML body: no head, styles or scripts. */
export function quotePlain(html: string): string {
  return html
    .replace(/<(head|style|script|title)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The original's body as a fragment to embed: its <body>'s content, without the parts
 *  that act on the page (scripts, styles, frames). */
export function bodyFragment(html: string): string {
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc
      .querySelectorAll("script, style, title, meta, link, base, iframe, object, embed, form")
      .forEach((el) => el.remove());
    return doc.body.innerHTML;
  }
  return html
    .replace(/<(head|style|script|title)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?(html|body)[^>]*>/gi, "");
}

const plainLines = (text: string) => text.replace(/\r\n/g, "\n").trim();
const asHtml = (text: string) => escapeHtml(text).replace(/\n/g, "<br>");

/** What the original said: its HTML and text, or its preview while the body isn't here. */
function original(m: MailMessage): { html: string; text: string } {
  const text = m.text?.trim() ? plainLines(m.text) : m.html ? quotePlain(m.html) : m.snippet;
  const html = m.html ? bodyFragment(m.html) : asHtml(text);
  return { html, text };
}

/** "On Mon, 1 Dec 2026 at 09:00, Ana Ruiz <ana@x> wrote:" over the original. */
export function replyQuote(m: MailMessage): ComposeQuote {
  const line = `On ${quoteDate(m.dateMs)}, ${who(m.from)} wrote:`;
  const body = original(m);
  return {
    kind: "reply",
    html: `${OPEN("reply")}<div>${escapeHtml(line)}</div><blockquote>${body.html}</blockquote>${CLOSE}`,
    text: `${line}\n${body.text
      .split("\n")
      .map((l) => (l ? `> ${l}` : ">"))
      .join("\n")}`,
  };
}

/** The standard "Forwarded message" block: From, Date, Subject, To (and Cc), then the original. */
export function forwardQuote(m: MailMessage, subject: string): ComposeQuote {
  const lines = [
    FORWARD_LINE,
    `From: ${who(m.from)}`,
    `Date: ${quoteDate(m.dateMs)}`,
    `Subject: ${m.subject || subject}`,
    `To: ${m.to.map(who).join(", ")}`,
    ...(m.cc.length ? [`Cc: ${m.cc.map(who).join(", ")}`] : []),
  ];
  const body = original(m);
  return {
    kind: "forward",
    html: `${OPEN("forward")}<div>${lines.map(escapeHtml).join("<br>")}</div><br>${body.html}${CLOSE}`,
    text: `${lines.join("\n")}\n\n${body.text}`,
  };
}

/** A saved draft's HTML with its quoted original split off (a reopened reply or forward). */
export function splitQuote(html: string): { body: string; quote: ComposeQuote | null } {
  const m = OPEN_RE.exec(html);
  if (!m) return { body: html, quote: null };
  const block = html.slice(m.index);
  const kind = m[1] as ComposeQuoteKind;
  const inner = block.slice(m[0].length).replace(/<\/div><!--\/quote-->\s*$/, "");
  const text = quotePlain(
    inner.replace(/<blockquote[^>]*>/gi, "\n").replace(/<\/blockquote>/gi, ""),
  );
  return { body: html.slice(0, m.index), quote: { kind, html: block, text } };
}

/** The original's own files (not its inline images), which a forward can't carry yet. */
export function originalFiles(m: MailMessage): number {
  return m.attachments.filter((a) => !a.isInline).length;
}

export const FILES_LEFT_OUT = "Attachments from the original aren't included.";
