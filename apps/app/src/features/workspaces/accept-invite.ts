/**
 * Accepting an invite on /join (AO-7, specs/auth-onboarding.md AC8, AC9): from
 * I3's Join, and right after I2's code, where the invite is accepted before
 * anything else so a new person lands in that workspace.
 */

import type { AfterSignIn } from "@/components/auth/signed-in-path";
import type { ModuoRuntime } from "@/lib/runtime";

import { InviteEmailMismatchError, joinPath, takePendingJoin } from "./invite-join";
import { storageKey } from "./workspace-mappers";

/** The joiner's onboarding: You, then What you'll run, then the workspace (AC8). */
export const JOINER_ONBOARDING_PATH = "/onboarding?joined=1";

export type AcceptOutcome =
  | { kind: "joined" }
  /** Already in the workspace: the accept refuses, the person goes in all the same. */
  | { kind: "already" }
  /** Signed in with another address than the invite's (I4). */
  | { kind: "other_address"; maskedEmail: string | null }
  /** Expired, withdrawn, used or unknown by the time Join was pressed (I5). */
  | { kind: "gone" }
  /** Offline or the server failed: Join stays, to try again. */
  | { kind: "failed" };

const ALREADY_MEMBER = /already a member/i;
const GONE = /invalid or expired/i;

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "";
}

/**
 * Accept `token` for the signed-in person. On success the workspace is the one
 * the app opens next (its id under the person's selection key).
 */
export async function acceptInvite(
  runtime: ModuoRuntime,
  token: string,
  userId: string | null | undefined,
): Promise<AcceptOutcome> {
  // A pending join from an earlier signed-out visit is this invite or a dead one.
  takePendingJoin();
  try {
    const invite = (await runtime.workspace.joinInvite(token)) as
      { workspace_id?: string; workspaceId?: string } | null | undefined;
    const workspaceId = invite?.workspace_id ?? invite?.workspaceId ?? null;
    if (workspaceId && userId) {
      try {
        window.localStorage.setItem(storageKey(userId), workspaceId);
      } catch {
        // Storage off: the app opens its default workspace instead.
      }
    }
    return { kind: "joined" };
  } catch (err) {
    if (err instanceof InviteEmailMismatchError) {
      return { kind: "other_address", maskedEmail: err.maskedEmail };
    }
    const message = errorText(err);
    if (ALREADY_MEMBER.test(message)) return { kind: "already" };
    if (GONE.test(message)) return { kind: "gone" };
    return { kind: "failed" };
  }
}

/**
 * Where I2's code leads (AC8): accept the invite first, then the joiner's
 * onboarding for someone new to Moduo, or straight into the workspace for an
 * account that already had one. If the accept is refused, back to /join with
 * the reason (`refused=gone|other_address`), which shows I5 or I4 even while
 * the invite can't be read; a failed accept goes back to I3 to try again. No trial is asked for on
 * this path (call 26a; the server starts none for a joiner either).
 */
export function inviteAfterSignIn(token: string): AfterSignIn {
  return async (runtime, isNewUser, userId) => {
    let hadWorkspace = false;
    try {
      hadWorkspace = (await runtime.workspace.list()).length > 0;
    } catch {
      hadWorkspace = false;
    }
    const outcome = await acceptInvite(runtime, token, userId);
    window.sessionStorage.removeItem("moduo:auth_resolving");
    if (outcome.kind === "gone" || outcome.kind === "other_address") {
      return `${joinPath(token)}&refused=${outcome.kind}`;
    }
    if (outcome.kind === "failed") return joinPath(token);
    return isNewUser || !hadWorkspace ? JOINER_ONBOARDING_PATH : "/";
  };
}
