// Links clicked inside an HTML email (E1). The sandboxed frame never follows a link
// itself: its nonce script posts the raw href (utils/email-html.ts). The parent takes it
// only from that frame's window and under that document's nonce, keeps only web and
// mail addresses, and opens a web link in the browser and a mail link as a new email
// (or the system's mail app when there's no composer in reach).

import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { getRuntime } from "@/lib/runtime";

import { type MailtoPrefill, parseMailto } from "../compose/mailto";
import { EMAIL_IFRAME_LINK_MESSAGE } from "../utils/email-html";

export type EmailLink =
  { kind: "web"; url: string } | { kind: "mail"; url: string; prefill: MailtoPrefill };

/** What a clicked href may open: an absolute http(s) or mailto URL, else nothing. */
export function emailLinkOf(href: unknown): EmailLink | null {
  if (typeof href !== "string" || href.length > 8192) return null;
  let url: URL;
  try {
    // No base: a relative link (which would resolve against the app) opens nothing.
    url = new URL(href.trim());
  } catch {
    return null;
  }
  if (url.protocol === "http:" || url.protocol === "https:") return { kind: "web", url: url.href };
  if (url.protocol === "mailto:") {
    const prefill = parseMailto(url.href);
    return prefill ? { kind: "mail", url: url.href, prefill } : null;
  }
  return null;
}

/** Opens a link from an email: the browser for the web; a new email via `onMailto`, else
 *  the system's mail app. */
export function openEmailLink(link: EmailLink, onMailto?: (prefill: MailtoPrefill) => void) {
  if (link.kind === "mail" && onMailto) return onMailto(link.prefill);
  const win = getRuntime()?.window;
  if (!win) return void window.open(link.url, "_blank", "noopener,noreferrer");
  // The desktop opens only web addresses outside the app; with no composer in reach a
  // mail link copies its address instead.
  if (link.kind === "mail") return void copyAddress(link.prefill);
  void win.openExternalUrl(link.url).catch(() => toast.error("Couldn't open this link."));
}

/** Takes the frame's link posts (this frame, this nonce) and hands each usable one on. */
export function useFrameLinks(
  ref: React.RefObject<HTMLIFrameElement | null>,
  nonce: string,
  onLink: (link: EmailLink) => void,
) {
  const report = useRef(onLink);
  report.current = onLink;
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!ref.current || event.source !== ref.current.contentWindow) return;
      const data = event.data as { type?: unknown; nonce?: unknown; href?: unknown } | null;
      if (!data || data.type !== EMAIL_IFRAME_LINK_MESSAGE || data.nonce !== nonce) return;
      const link = emailLinkOf(data.href);
      if (link) report.current(link);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [ref, nonce]);
}

function copyAddress(prefill: MailtoPrefill) {
  const address = prefill.to.join(", ");
  if (!address) return;
  void navigator.clipboard
    ?.writeText(address)
    .then(() => toast(`Copied ${address}`))
    .catch(() => toast.error("Couldn't open this link."));
}
