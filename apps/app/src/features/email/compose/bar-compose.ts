// The bar's New → Email hands Mail a new email to write (search-and-new SN-10, AC29): who
// it's to, the subject, and a template to start from. Mail may not be mounted yet (the bar
// navigates first), so the request waits here until Mail's page takes it, as "See all in
// Email" does (search/open.ts). A template rides separately: the composer applies it when
// it opens, through its own template path, so its blanks stay blanks.

import type { V4Template } from "../v4/templates";
import type { MailtoPrefill } from "./mailto";

const BAR_COMPOSE_EVENT = "moduo:mail:bar-compose";

/** How long a request waits for Mail, and a template for its composer; past it, it's
 *  dropped, so a new email never opens long after ↵ (Mail had no account to write from,
 *  or the composer opened without Mail v4's template path). */
const WAIT_MS = 15_000;

let pending: { prefill: MailtoPrefill; template: V4Template | null; at: number } | null = null;
let waitingTemplate: { template: V4Template; at: number } | null = null;

/** A new email's prefill: recipients and subject, nothing hidden (no Bcc). */
export function barPrefill(a: {
  to: readonly string[];
  cc: readonly string[];
  subject: string;
}): MailtoPrefill {
  return { to: [...a.to], cc: [...a.cc], bcc: [], subject: a.subject, body: "", inReplyTo: null };
}

/** Ask Mail for a new email (it opens Mail's composer once Mail's page is there). */
export function requestBarCompose(prefill: MailtoPrefill, template: V4Template | null): void {
  pending = { prefill, template, at: Date.now() };
  if (typeof window !== "undefined") window.dispatchEvent(new Event(BAR_COMPOSE_EVENT));
}

/** Mail takes a waiting request, now and whenever one comes. */
export function onBarCompose(open: (prefill: MailtoPrefill) => void): () => void {
  const drain = () => {
    if (!pending) return;
    const { prefill, template, at } = pending;
    pending = null;
    if (Date.now() - at > WAIT_MS) return;
    waitingTemplate = template ? { template, at: Date.now() } : null;
    open(prefill);
  };
  drain();
  if (typeof window === "undefined") return () => {};
  window.addEventListener(BAR_COMPOSE_EVENT, drain);
  return () => window.removeEventListener(BAR_COMPOSE_EVENT, drain);
}

/** The template a just-opened new email starts from, once (null: none, or too late). */
export function takeBarTemplate(now = Date.now()): V4Template | null {
  const t = waitingTemplate;
  waitingTemplate = null;
  return t && now - t.at <= WAIT_MS ? t.template : null;
}
