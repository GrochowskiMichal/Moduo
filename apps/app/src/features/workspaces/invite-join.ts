/**
 * Accepting a workspace invite across sign-in (DF-24, TX-7).
 *
 * - The pending join: builds before AO-7 stored the invite token before
 *   sending a signed-out person to /auth; the code sign-in (signedInPath) and
 *   /auth itself still resume at /join with one. Since AO-7 /join signs the
 *   person in on the page itself and stores nothing (accept-invite.ts).
 * - The address check: an invite works only for the address it was sent to
 *   (specs/transactional-email.md S1). `workspace_op_accept_invite` refuses
 *   any other signed-in address with `invite_email_mismatch`, and its hint is
 *   the invited address masked (t•••@becker.studio).
 * - The preview (AO-S2): before accepting, signed in or not, the join page
 *   reads the invite's workspace, inviter, role and state through the
 *   `workspace-invite-preview` Edge Function (`runtime.workspace.previewInvite`).
 */

import {
  INVITE_PREVIEW_STATES,
  type InvitePreviewState,
  isSystemRoleKey,
} from "@contracts/vocabularies";

import type { InviteNames, InvitePreview } from "../../lib/runtime.types.workspace";

export type { InvitePreview } from "../../lib/runtime.types.workspace";

export const PENDING_JOIN_KEY = "moduo:pending_join";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** A pending join older than this is someone's abandoned sign-in, not this one's. */
export const PENDING_JOIN_TTL_MS = 24 * 60 * 60 * 1000;

export function setPendingJoin(token: string, now: number = Date.now()): void {
  storage()?.setItem(PENDING_JOIN_KEY, JSON.stringify({ token, at: now }));
}

/**
 * The pending invite token, removed as it is read; null when there is none or
 * it is older than a day (agent's choice: a sign-in finished the next day
 * still lands in the workspace; an abandoned one stops steering sign-ins). A bare token (written by builds before TX-7)
 * counts as fresh.
 */
export function takePendingJoin(now: number = Date.now()): string | null {
  const store = storage();
  const raw = store?.getItem(PENDING_JOIN_KEY)?.trim();
  if (!raw) return null;
  store?.removeItem(PENDING_JOIN_KEY);
  if (!raw.startsWith("{")) return raw;
  try {
    const value = JSON.parse(raw) as { token?: unknown; at?: unknown };
    const token = typeof value.token === "string" ? value.token.trim() : "";
    const at = typeof value.at === "number" ? value.at : 0;
    return token && now - at <= PENDING_JOIN_TTL_MS ? token : null;
  } catch {
    return null;
  }
}

/** The /join URL that accepts `token`. */
export function joinPath(token: string): string {
  return `/join?invite=${encodeURIComponent(token)}`;
}

/** A masked address as the server writes it: "t•••@becker.studio". */
const MASKED_EMAIL = /^[^\s@]{0,1}•••@[^\s@]{1,253}$/u;

export function inviteMismatchMessage(maskedEmail: string | null): string {
  return maskedEmail
    ? `This invite is for ${maskedEmail}. Sign in with that address to join.`
    : "This invite is for a different email address. Sign in with that address to join.";
}

/** The signed-in address isn't the one the invite was sent to. */
export class InviteEmailMismatchError extends Error {
  readonly maskedEmail: string | null;

  constructor(hint: unknown) {
    const masked = typeof hint === "string" && MASKED_EMAIL.test(hint.trim()) ? hint.trim() : null;
    super(inviteMismatchMessage(masked));
    this.name = "InviteEmailMismatchError";
    this.maskedEmail = masked;
  }
}

/** True for the accept function's refusal of another address. */
export function isInviteEmailMismatch(message: string): boolean {
  return /\binvite_email_mismatch\b/.test(message);
}

export const INVITE_PREVIEW_UNAVAILABLE: InvitePreview = { state: "unavailable" };

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The parts only a valid invite carries; null when one is missing. */
function validInvite(r: Record<string, unknown>, names: InviteNames): InvitePreview | null {
  const email = text(r.email);
  const roleName = text(r.role_name);
  if (!email || !roleName) return null;
  const roleKey = isSystemRoleKey(r.role_key) ? r.role_key : null;
  return { state: "valid", ...names, email, roleName, roleKey };
}

/** The hint only another address carries; null when it isn't a masked address. */
function otherAddress(r: Record<string, unknown>, names: InviteNames): InvitePreview | null {
  const hint = text(r.email_hint);
  return hint && MASKED_EMAIL.test(hint)
    ? { state: "other_address", ...names, maskedEmail: hint }
    : null;
}

function isPreviewState(value: unknown): value is InvitePreviewState {
  return typeof value === "string" && (INVITE_PREVIEW_STATES as readonly string[]).includes(value);
}

/** The Edge Function's answer as an InvitePreview; anything malformed is `unavailable`. */
export function parseInvitePreview(raw: unknown): InvitePreview {
  if (!raw || typeof raw !== "object") return INVITE_PREVIEW_UNAVAILABLE;
  const r = raw as Record<string, unknown>;
  const state = r.state;
  if (!isPreviewState(state)) return INVITE_PREVIEW_UNAVAILABLE;
  if (state === "not_found" || state === "rate_limited") return { state };
  const workspaceName = text(r.workspace_name);
  if (!workspaceName) return INVITE_PREVIEW_UNAVAILABLE;
  const names: InviteNames = { workspaceName, inviterName: text(r.inviter_name) };
  if (state === "used" || state === "expired") return { state, ...names };
  if (state === "other_address") return otherAddress(r, names) ?? INVITE_PREVIEW_UNAVAILABLE;
  if (state === "valid") return validInvite(r, names) ?? INVITE_PREVIEW_UNAVAILABLE;
  return INVITE_PREVIEW_UNAVAILABLE;
}
