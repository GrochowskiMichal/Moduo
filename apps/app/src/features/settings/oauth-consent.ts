// Pure rules for the consent screen (/oauth/consent, MCPO-4; specs/mcp-oauth.md
// AC5, AC7, AC9, Assumptions #6 and #7): the app, where it returns, the
// draft's expiry and private channels, deny and duplicate connections. The
// workspaces and their levels (AO-11) are in consent-workspaces.ts. An app
// that signed in with OAuth gets an ordinary scoped connection, with the same
// levels, caps and expiry as a new API key (api-keys.ts). No React here.

import { oauthClientName } from "@contracts/oauth-client-name";

import { formatDate, formatStamp, formatWhen } from "../../lib/time-format";
import {
  DEFAULT_KEY_EXPIRY,
  DEFAULT_KEY_SCOPES,
  type KeyActor,
  type KeyExpiryChoice,
  type McpKeyScopes,
  toKeyScopes,
} from "./api-keys";

/**
 * Apps whose sign-in returns over https to these domains (or their
 * subdomains) are the ones Moduo expects; every other app gets the quiet
 * "hasn't checked" line. Matched on where the sign-in returns, which the app
 * can't fake the way it can its name; the scheme counts too, since
 * `someapp://claude.ai/cb` hands the code to a local program, not claude.ai.
 */
export const CHECKED_APP_DOMAINS = ["claude.ai", "anthropic.com", "openai.com", "chatgpt.com"];

export function isCheckedApp(
  scheme: string | null | undefined,
  domain: string | null | undefined,
): boolean {
  if ((scheme ?? "").trim().toLowerCase() !== "https") return false;
  const host = (domain ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  return CHECKED_APP_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * The domain the consent screen goes by: the server's reading of where the
 * sign-in returns, only when the browser's own reading of that redirect
 * (`new URL`) agrees and it carries no userinfo; else none (MOD-576: a
 * redirect like `https://x@claude.ai:@evil.com/cb` must never read claude.ai).
 */
export function agreedDomain(request: {
  clientScheme: string | null;
  clientDomain: string | null;
  redirectUri: string | null;
}): string | null {
  const domain = (request.clientDomain ?? "").trim().toLowerCase();
  if (!domain || !request.redirectUri) return null;
  let url: URL;
  try {
    url = new URL(request.redirectUri.trim());
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const scheme = url.protocol.replace(/:$/, "").toLowerCase();
  if (scheme !== (request.clientScheme ?? "").trim().toLowerCase()) return null;
  return url.hostname.toLowerCase() === domain ? domain : null;
}

/** Where the screen says the sign-in returns: the host for the web, the whole address start otherwise. */
export function returnsTo(
  scheme: string | null | undefined,
  domain: string | null | undefined,
): string | null {
  const s = (scheme ?? "").trim().toLowerCase();
  const host = (domain ?? "").trim();
  if (s === "https" || s === "http") return host || null;
  if (!s) return host || null;
  return `${s}://${host}`;
}

/**
 * A connected app's line in Settings → API keys: where it returns, when it
 * was connected and when it was last used, to the minute, so two "Claude"
 * connections made the same day can be told apart (MCPO-5 follow-up).
 */
export function connectedAppLine(
  key: {
    oauthClientScheme: string | null;
    oauthClientDomain: string | null;
    createdAt: string;
    lastUsedAt: string | null;
  },
  now: Date = new Date(),
): string {
  return [
    returnsTo(key.oauthClientScheme, key.oauthClientDomain),
    key.createdAt ? `Connected ${formatStamp(key.createdAt, now)}` : null,
    key.lastUsedAt ? `Last used ${formatStamp(key.lastUsedAt, now)}` : "Never used",
  ]
    .filter(Boolean)
    .join(" · ");
}

export const UNCHECKED_APP_NOTE = "Moduo hasn't checked this app.";

/** What the screen calls the app: its own name, cleaned, else where it returns
 * to. The server already sends the cleaned name (with teammates' names
 * refused too); this holds against an older database. */
export function appDisplayName(request: {
  appName: string | null;
  clientDomain: string | null;
}): string {
  return oauthClientName(request.appName) || request.clientDomain?.trim() || "An app";
}

/** K1's context card: who is asking (AO-11). */
export function consentTitle(appName: string): string {
  return `${appName} wants to connect to your Moduo`;
}

/** The card's title over the workspaces (AO-11, K1). */
export function chooseTitle(appName: string): string {
  return `Choose what ${appName} can use`;
}

/** The note over Cancel and Allow; a connection bound to a D.I. shows as the D.I. (ANW-3). */
export function neverMoreNote(appName: string, actsAsName: string | null): string {
  return `${appName} never gets more than you can do in a workspace. What it changes shows as ${actsAsName ?? appName}.`;
}

/**
 * Under "Signed in as …" (call 17b): no Change link, because a sign-in belongs
 * to the person who first opened it; another account connects again from the app.
 */
export function otherAccountLine(appName: string): string {
  return `To use another account, connect again from ${appName}.`;
}

/** Where the context card says the sign-in came from. */
export function askedFrom(returnAddress: string | null): string {
  return returnAddress ? `Asked from ${returnAddress}` : "Its website isn't known.";
}

/** The screen for a sign-in that's unknown, used up or expired. */
export function expiredMessage(appName: string | null): string {
  return `This sign-in link has expired. Go back to ${appName?.trim() || "your app"} and connect again.`;
}

/** One workspace the person belongs to, as the screen needs it. */
export type ConsentWorkspace = {
  id: string;
  name: string;
  actor: KeyActor;
};

export function canManageKeys(actor: KeyActor): boolean {
  return actor.role === "owner" || actor.perms.includes("ws.api_keys");
}

export type ConsentConnection = {
  workspaceId: string;
  scopes: Record<string, string>;
  expiresAt: string | null;
  includePrivateChat: boolean;
};

export type ConsentDraft = {
  scopes: McpKeyScopes;
  expiry: KeyExpiryChoice;
  includePrivateChat: boolean;
};

/**
 * Where the card starts: the key card's defaults (Tasks: View, 90 days, no
 * private channels), or on a reconnect what the connection holds now, so
 * access is always seen before it changes. A connection that never expires
 * starts at Never; one with an end date starts the default term again
 * (approving renews it from today).
 */
export function initialDraft(connection: ConsentConnection | null): ConsentDraft {
  if (!connection) {
    return {
      scopes: { ...DEFAULT_KEY_SCOPES },
      expiry: DEFAULT_KEY_EXPIRY,
      includePrivateChat: false,
    };
  }
  return {
    scopes: toKeyScopes(connection.scopes),
    expiry: connection.expiresAt ? DEFAULT_KEY_EXPIRY : "never",
    includePrivateChat: connection.includePrivateChat,
  };
}

/**
 * Deny for a sign-in Supabase Auth already approved by itself (a returning
 * app): it can't be denied there any more, so the app is told no the OAuth
 * way, on the same return address and state, without the code it was given.
 */
export function deniedRedirect(heldRedirect: string): string | null {
  try {
    const url = new URL(heldRedirect);
    url.searchParams.delete("code");
    url.searchParams.set("error", "access_denied");
    url.searchParams.set("error_description", "The person denied the request.");
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Claude registers anew on every Connect, so a person can end up with several
 * identical "Claude" connections (MCPO-5 follow-up; docs/decisions/mcp.md).
 * The screen offers to replace the person's other connections to the same
 * app: ticked by default unless one was used in the last two minutes (it may
 * be the one in use now, say Claude in another window), which stays an
 * opt-in tick.
 */
export type OtherConnection = {
  id: string;
  workspaceId: string;
  /** AO-S4: every workspace it reaches. */
  workspaceIds?: readonly string[];
  /** Its levels per workspace, as read (AO-11); empty when they couldn't be. */
  workspaces?: readonly unknown[];
  createdAt: string;
  lastUsedAt: string | null;
  recentlyUsed: boolean;
};

/**
 * The others ticked when the screen opens. One whose levels couldn't be read
 * (`workspaces` empty) stays unticked: replacing it would end it everywhere
 * without the screen showing where (AO-11).
 */
export function initialReplaceIds(others: readonly OtherConnection[]): string[] {
  return others
    .filter((o) => !o.recentlyUsed && (o.workspaces === undefined || o.workspaces.length > 0))
    .map((o) => o.id);
}

/**
 * Where expiry and private channels start: the app's own connection, else the
 * connection a replacement ticked at open ends (Claude's usual reconnect), when
 * its settings were read; else the defaults.
 */
export function draftSource(
  connection: ConsentConnection | null,
  others: ReadonlyArray<
    OtherConnection & { expiresAt?: string | null; includePrivateChat?: boolean }
  >,
): ConsentConnection | null {
  if (connection) return connection;
  const ticked = initialReplaceIds(others);
  const from = others.find((o) => ticked.includes(o.id) && o.expiresAt !== undefined);
  if (!from) return null;
  return {
    workspaceId: from.workspaceId,
    scopes: {},
    expiresAt: from.expiresAt ?? null,
    includePrivateChat: from.includePrivateChat === true,
  };
}

export function replaceLabel(appName: string): string {
  return `Replace your other ${appName} connection`;
}

/**
 * "Connected Oct 21. Last used Yesterday, 3:00 PM. In Studio and Elsewhere.":
 * enough to tell one from another.
 */
export function otherConnectionLine(
  other: OtherConnection,
  nameOf: (workspaceId: string) => string | null,
  now: Date = new Date(),
): string {
  const used = other.recentlyUsed
    ? "Last used a moment ago."
    : other.lastUsedAt
      ? `Last used ${formatWhen(other.lastUsedAt, now)}.`
      : "Never used.";
  const ids =
    other.workspaceIds && other.workspaceIds.length > 0 ? other.workspaceIds : [other.workspaceId];
  const names = ids.map((id) => nameOf(id) ?? "another workspace");
  const where = [...new Set(names)];
  const list =
    where.length <= 1
      ? where[0]
      : `${where.slice(0, -1).join(", ")} and ${where[where.length - 1]}`;
  return `Connected ${formatDate(other.createdAt, now)}. ${used} In ${list}.`;
}

/** The ids to send: the ticked ones still on offer. */
export function replaceIdsToSend(
  others: readonly OtherConnection[],
  ticked: readonly string[],
): string[] {
  return others.filter((o) => ticked.includes(o.id)).map((o) => o.id);
}
