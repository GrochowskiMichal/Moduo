/**
 * The mail button on the code step (AO-3, call 23a; specs/auth-onboarding.md
 * "The mail button"). On the web it shows only for addresses on the five big
 * providers and opens that provider in a new tab; in the Mac app it names the
 * Mac's default mail app ("Open Spark") for every address and opens it through
 * the native `default_mail_app` / `open_default_mail_app` commands.
 * Rejected: `mailto:` on the web, which opens a blank message, not the inbox.
 */

import { useEffect, useRef, useState } from "react";

import { isTauriRuntime } from "@/lib/runtime";

/**
 * The address the sign-in code comes from (`ACCOUNT_SENDER_ADDRESS` in
 * supabase/functions/_shared/email/send.ts; mail-app.test.ts keeps the two equal).
 */
export const CODE_SENDER_ADDRESS = "hello@moduo.app";

export type MailButton = { label: string; open: () => void };

type WebProvider = { label: string; matches: (domain: string) => boolean; href: string };

/**
 * Agent's choice (AO-3): Gmail opens a search for mail from Moduo in the
 * address's own account. The other four have no documented search link, so
 * they open the inbox, where the newest email from Moduo sits on top.
 */
const WEB_PROVIDERS: Record<string, WebProvider> = {
  gmail: {
    label: "Open Gmail",
    matches: (d) => d === "gmail.com" || d === "googlemail.com",
    href: "https://mail.google.com/mail/",
  },
  outlook: {
    label: "Open Outlook",
    matches: (d) => d === "msn.com" || /^(outlook|hotmail|live)\.[a-z]{2,3}(\.[a-z]{2})?$/.test(d),
    href: "https://outlook.live.com/mail/0/",
  },
  icloud: {
    label: "Open iCloud Mail",
    matches: (d) => d === "icloud.com" || d === "me.com" || d === "mac.com",
    href: "https://www.icloud.com/mail/",
  },
  proton: {
    label: "Open Proton Mail",
    matches: (d) => ["proton.me", "protonmail.com", "protonmail.ch", "pm.me"].includes(d),
    href: "https://mail.proton.me/u/0/inbox",
  },
  yahoo: {
    label: "Open Yahoo Mail",
    matches: (d) =>
      d === "ymail.com" || d === "rocketmail.com" || /^yahoo\.[a-z]{2,3}(\.[a-z]{2})?$/.test(d),
    href: "https://mail.yahoo.com/",
  },
};

function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at < 0
    ? ""
    : address
        .slice(at + 1)
        .trim()
        .toLowerCase();
}

/** The web button for an address: a label and the page it opens, or null off the five providers. */
export function webMailLink(address: string): { label: string; href: string } | null {
  const domain = domainOf(address);
  if (!domain) return null;
  for (const [id, provider] of Object.entries(WEB_PROVIDERS)) {
    if (!provider.matches(domain)) continue;
    if (id === "gmail") {
      const account = encodeURIComponent(address.trim().toLowerCase());
      const search = encodeURIComponent(`from:${CODE_SENDER_ADDRESS}`);
      return {
        label: provider.label,
        href: `${provider.href}?authuser=${account}#search/${search}`,
      };
    }
    return { label: provider.label, href: provider.href };
  }
  return null;
}

type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

async function tauriInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

/**
 * The button for an address. In the Mac app it asks the shell for the default
 * mail app's name; an older shell, another OS or no handler gives no button.
 */
export async function loadMailButton(
  address: string,
  options: { desktop?: boolean; invoke?: Invoke } = {},
): Promise<MailButton | null> {
  const desktop = options.desktop ?? isTauriRuntime();
  if (desktop) {
    const invoke = options.invoke ?? tauriInvoke;
    try {
      const name = await invoke<string | null>("default_mail_app");
      if (!name) return null;
      return {
        label: `Open ${name}`,
        open: () => {
          invoke("open_default_mail_app").catch((err: unknown) => {
            console.error("[mail-app] couldn't open the mail app:", err);
          });
        },
      };
    } catch {
      return null;
    }
  }
  return webMailButton(address);
}

function webMailButton(address: string): MailButton | null {
  const link = webMailLink(address);
  if (!link) return null;
  return {
    label: link.label,
    open: () => {
      window.open(link.href, "_blank", "noopener,noreferrer");
    },
  };
}

/**
 * The code step's mail button. The web's is known at once (no button popping
 * in); the Mac app's is asked of the shell once, when the code step opens
 * (`enabled`), never per keystroke on the email step.
 */
export function useMailButton(address: string, enabled = true): MailButton | null {
  const desktop = isTauriRuntime();
  const [native, setNative] = useState<MailButton | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!desktop || !enabled || asked.current) return;
    asked.current = true;
    void loadMailButton("", { desktop: true }).then(setNative);
  }, [desktop, enabled]);
  return desktop ? native : webMailButton(address);
}
