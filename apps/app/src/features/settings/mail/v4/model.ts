// Settings → Mail in Mail v4 (specs/mail-v4.md §14, #settings-mail): the words each
// row says. Pure, so the lines are tested without a page.

import type { EmailSettingsItem } from "@/lib/runtime.types.email";
import type { MailAccount } from "@/lib/runtime.types.mail-engine";

import { formatGb } from "../model";

/** Who signed Moduo out ("Google signed Moduo out on 24 Nov."). */
const SIGNER: Record<string, string> = {
  gmail: "Google",
  google_workspace: "Google",
  outlook: "Microsoft",
  icloud: "Apple",
};

/** The provider after the address ("maciej@northwind.studio and hello@, Google"). */
const PROVIDER: Record<string, string> = {
  gmail: "Google",
  google_workspace: "Google",
  outlook: "Microsoft",
  icloud: "iCloud",
  imap: "IMAP",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function needsReconnect(a: Pick<MailAccount, "syncState">): boolean {
  return a.syncState === "reconnect";
}

/** "Needs reconnecting. Google signed Moduo out on 24 Nov." (2a:settings-reconnect). */
export function reconnectLine(a: Pick<MailAccount, "provider" | "signedOutAtMs">): string {
  const who = SIGNER[a.provider] ?? "The server";
  if (a.signedOutAtMs == null) return `Needs reconnecting. ${who} signed Moduo out.`;
  const d = new Date(a.signedOutAtMs);
  return `Needs reconnecting. ${who} signed Moduo out on ${d.getDate()} ${MONTHS[d.getMonth()]}.`;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The account's aliases from the settings items (send-as addresses). */
export function aliasesOf(items: readonly EmailSettingsItem[], accountId: string) {
  return items.filter((i) => i.kind === "alias" && str(i.value.accountId) === accountId);
}

/** "maciej@northwind.studio and hello@, Google". */
export function accountLine(
  a: Pick<MailAccount, "id" | "address" | "provider">,
  items: readonly EmailSettingsItem[],
): string {
  const own = a.address.toLowerCase();
  const others = aliasesOf(items, a.id)
    .map((i) => str(i.value.address).toLowerCase())
    .filter((x) => x && x !== own)
    .map((x) => `${x.split("@")[0]}@`);
  const who = [a.address, ...others];
  const names = who.length > 1 ? `${who.slice(0, -1).join(", ")} and ${who.at(-1)}` : who[0];
  const provider = PROVIDER[a.provider];
  return provider ? `${names}, ${provider}` : (names ?? "");
}

/** Display's three rows, worded as #settings-mail draws them. */
export const LAYOUT_ITEMS = [
  { value: "full", label: "Full" },
  { value: "split", label: "Split" },
];
export const INBOX_ITEMS = [
  { value: "tabs", label: "Tabs" },
  { value: "sections", label: "Sections" },
  { value: "cards", label: "Cards" },
  { value: "simple", label: "Simple list" },
];
export const DENSITY_ITEMS = [
  { value: "comfortable", label: "Comfortable" },
  { value: "compact", label: "Compact" },
  { value: "dense", label: "Dense" },
];

/** History kept: 90 days, 1 year, 2 years, All (the engine's depth names). */
export const HISTORY_ITEMS = [
  { value: "threeMonths", label: "90 days" },
  { value: "twelveMonths", label: "1 year" },
  { value: "twoYears", label: "2 years" },
  { value: "everything", label: "All" },
];

/** The depths today's engine keeps, when it doesn't say ("2 years" is new). */
export const TODAY_DEPTHS = ["threeMonths", "sixMonths", "twelveMonths", "everything"];

const KEPT: Record<string, string> = {
  threeMonths: "Last 90 days",
  sixMonths: "Last 6 months",
  twelveMonths: "Last year",
  twoYears: "Last 2 years",
  everything: "All your mail",
};

/** The depth every account keeps; accounts that differ are `mixed` (no one depth). */
export function sharedDepth(accounts: readonly Pick<MailAccount, "historyDepth">[]): {
  depth: string | null;
  mixed: boolean;
} {
  const depths = new Set(accounts.map((a) => a.historyDepth ?? null));
  if (depths.size > 1) return { depth: null, mixed: true };
  return { depth: accounts[0]?.historyDepth ?? null, mixed: false };
}

/** "Last 2 years, 3.2 GB"; accounts that differ: "Differs by account, a choice here sets all". */
export function historyLine(depth: string | null, bytes: number | null, mixed = false): string {
  const kept = mixed
    ? "Differs by account, a choice here sets all"
    : (depth && KEPT[depth]) || null;
  const size = bytes === null ? null : formatGb(bytes);
  return [kept, size].filter(Boolean).join(", ");
}

/** "Ana Ruiz, Dana Whitfield and 3 more", or "None". */
export function namesLine(names: readonly string[], shown = 2): string {
  if (names.length === 0) return "None";
  if (names.length <= shown) return names.join(" and ");
  const rest = names.length - shown;
  return `${names.slice(0, shown).join(", ")} and ${rest} more`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Signatures: "One per address, 3 addresses". */
export function signaturesLine(addresses: number): string {
  return addresses === 0
    ? "No addresses yet"
    : `One per address, ${plural(addresses, "address", "addresses")}`;
}

/** Auto Cc / Bcc: "Northwind Studio: Bcc log@crm.example". */
export function autoBccLine(
  items: readonly EmailSettingsItem[],
  accounts: readonly Pick<MailAccount, "id" | "displayName" | "address">[],
): string {
  const parts: string[] = [];
  for (const a of accounts) {
    const bcc = aliasesOf(items, a.id).flatMap((i) =>
      Array.isArray(i.value.autoBcc) ? i.value.autoBcc.map(str).filter(Boolean) : [],
    );
    if (bcc.length)
      parts.push(`${a.displayName || a.address}: Bcc ${[...new Set(bcc)].join(", ")}`);
  }
  return parts.length ? parts.join(". ") : "None";
}

/** Out of office: one link per provider the accounts use, in the accounts' order. */
export function outOfOfficeLinks(
  accounts: readonly Pick<MailAccount, "provider">[],
): { label: string; url: string }[] {
  const out = new Map<string, { label: string; url: string }>();
  for (const a of accounts) {
    const link = outOfOfficeLink(a.provider);
    if (link && !out.has(link.url)) out.set(link.url, link);
  }
  return [...out.values()];
}

/** Out of office: where the provider keeps automatic replies. */
export function outOfOfficeLink(
  provider: string | undefined,
): { label: string; url: string } | null {
  if (provider === "gmail" || provider === "google_workspace")
    return {
      label: "Open Gmail settings",
      url: "https://mail.google.com/mail/u/0/#settings/general",
    };
  if (provider === "outlook")
    return {
      label: "Open Outlook settings",
      url: "https://outlook.live.com/mail/0/options/mail/automaticReplies",
    };
  if (provider === "icloud")
    return { label: "Open iCloud Mail", url: "https://www.icloud.com/mail/" };
  return null;
}

/** "Northwind Studio is off: agents see senders, subjects and the short preview Moduo keeps
 *  for emails you linked" (the MCP email tools return that stored preview). */
export function agentsLine(a: Pick<MailAccount, "displayName" | "address">, on: boolean): string {
  const name = a.displayName || a.address;
  return on
    ? `${name} is on: agents can read the text of its emails`
    : `${name} is off: agents see senders, subjects and the short preview Moduo keeps for emails you linked`;
}

/** An account's state on its page, in its own words (never "Up to date" when it isn't). */
export function accountState(
  a: Pick<MailAccount, "syncState" | "lastError" | "provider" | "signedOutAtMs">,
): { title: string; line?: string } {
  switch (a.syncState) {
    case "reconnect":
      return { title: "Needs reconnecting", line: reconnectLine(a) };
    case "error":
      return { title: "Couldn't sync", line: a.lastError?.trim() || "The server didn't answer." };
    case "offline":
      return { title: "Offline", line: "It syncs when you're back online." };
    case "first_sync":
      return { title: "Bringing in your mail" };
    case "backfilling":
      return { title: "Bringing in older mail" };
    case "syncing":
      return { title: "Syncing" };
    default:
      return { title: "Up to date" };
  }
}

const text = (v: unknown) => (typeof v === "string" && v ? v : null);

/** An account row from the engine, or the web runtime's older shape (`email`, `username`,
 *  `status`, `needsReauth`), as Settings → Mail reads it. */
export function toV4Account(raw: Record<string, unknown>): MailAccount {
  const reconnect = raw.syncState === "reconnect" || raw.needsReauth === true;
  return {
    ...(raw as Partial<MailAccount>),
    id: String(raw.id ?? raw.accountId ?? ""),
    address: text(raw.address) ?? text(raw.email) ?? text(raw.username) ?? "",
    displayName: text(raw.displayName) ?? "",
    provider: (text(raw.provider) ?? "imap") as MailAccount["provider"],
    hue: typeof raw.hue === "number" ? raw.hue : 0,
    syncState: (reconnect
      ? "reconnect"
      : (text(raw.syncState) ?? "idle")) as MailAccount["syncState"],
    backfillProgress: typeof raw.backfillProgress === "number" ? raw.backfillProgress : null,
    lastError: text(raw.lastError),
  };
}
