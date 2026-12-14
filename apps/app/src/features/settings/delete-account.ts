// Pure logic for the delete-account flow (DF-19h). The destructive work — Stripe,
// Storage, booking links, integration tokens, then auth user deletion + the FK
// cascade that removes owned solo workspaces + memberships — happens in the
// service-role `supabase/functions/delete-account` edge function (a client can't
// delete its own auth user or cascade safely); the server side lives in
// `supabase/functions/_shared/account-erasure.ts`. These helpers are the two
// decisions the UI + the edge function make, kept here so they're unit-testable.

/** The Danger zone sentence (PRIV-2 AC10; approved wording, specs/privacy-account-erasure.md). */
export const DANGER_ZONE_COPY =
  "Permanently delete your account and your personal data. This also cancels your Moduo plan. Things you shared with others stay with them, without your name. This can't be undone.";

/** What the sign-in page says after a self-service deletion (PRIV-2 AC11; round-4 wording, AO-2). */
export const ACCOUNT_DELETED_NOTICE = "Your account has been deleted.";

/** `/auth?deleted=1`: the Danger zone lands there after a successful delete. */
export function validateAuthSearch(search: Record<string, unknown>): { deleted?: 1 } {
  return search.deleted === 1 || search.deleted === "1" ? { deleted: 1 } : {};
}

/** This tab just deleted its account. The flag in the URL alone doesn't show the
 *  notice: a reload, or a link someone shares, would claim a deletion that didn't
 *  happen there. */
const DELETED_MARKER = "moduo:account-deleted";

export function markAccountDeleted(): void {
  try {
    window.sessionStorage.setItem(DELETED_MARKER, "1");
  } catch {
    // Storage blocked: the notice just doesn't show.
  }
}

export function isAccountDeletedMarked(): boolean {
  try {
    return window.sessionStorage.getItem(DELETED_MARKER) === "1";
  } catch {
    return false;
  }
}

export function clearAccountDeletedMarker(): void {
  try {
    window.sessionStorage.removeItem(DELETED_MARKER);
  } catch {
    // Nothing to clear.
  }
}

/**
 * What the Danger zone does once the server has deleted the account. What this device
 * keeps for the account goes first, analytics included (signing out would track an
 * event that brings back the PostHog person the server just erased, PRIV-3). Then the
 * sign-in page with the notice, and only then the local sign-out: signed out while
 * still inside the app, the app gate redirects to a plain /auth on its own, and that
 * redirect can win and drop the notice.
 */
export async function finishAccountDeletion(steps: {
  /** Async work here finishes before sign-out: the desktop mail store is erased
   *  for the session's person, so it needs the session (MOD-555). A failure is
   *  logged and never keeps the person on a deleted account. */
  forgetOnDevice: () => unknown;
  goToSignInWithNotice: () => Promise<unknown>;
  signOut: () => Promise<unknown>;
}): Promise<void> {
  const erasing = steps.forgetOnDevice();
  if (erasing instanceof Promise) {
    try {
      await erasing;
    } catch (err) {
      console.warn("[delete-account] erasing this device failed:", err);
    }
  }
  markAccountDeleted();
  try {
    await steps.goToSignInWithNotice();
  } catch (err) {
    // Never left standing for a later /auth?deleted=1 in this tab.
    clearAccountDeletedMarker();
    throw err;
  }
  await steps.signOut();
}

/** A workspace the caller owns, with how many OTHER members it has. */
export type OwnedWorkspace = {
  id: string;
  name: string;
  otherMemberCount: number;
};

/**
 * Which owned workspaces BLOCK account deletion: the ones the caller solely owns
 * (owner_id = them) that still have other members. Deleting the account would
 * orphan those teammates, so the flow refuses until the user hands off ownership
 * or deletes the workspace. An owned *solo* workspace (no other members) is safe —
 * it's cascade-deleted with the account.
 *
 * The edge function recomputes this exact filter server-side over the live rows
 * (`blockingWorkspaces` in supabase/functions/_shared/account-erasure.ts); keep
 * the two in lockstep (mirrors the member-permissions client/SQL pattern).
 */
export function blockingWorkspaces(owned: OwnedWorkspace[]): OwnedWorkspace[] {
  return owned.filter((w) => w.otherMemberCount > 0);
}

/**
 * The type-to-confirm gate for the Danger zone (mirrors the DF-5 confirm-first
 * grammar for non-restorable actions): the user must type their account email
 * (case-insensitive) or the literal word DELETE. Empty never matches.
 */
export function matchesDeleteConfirm(typed: string, email: string | null): boolean {
  const t = typed.trim();
  if (!t) return false;
  if (t === "DELETE") return true;
  return !!email && t.toLowerCase() === email.trim().toLowerCase();
}
