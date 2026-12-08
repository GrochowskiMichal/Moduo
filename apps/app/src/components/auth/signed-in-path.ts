import { joinPath, takePendingJoin } from "@/features/workspaces/invite-join";
import { consentPath, takePendingConsent } from "@/features/workspaces/pending-consent";
import type { ModuoRuntime } from "@/lib/runtime";

/** Where a checked code leads: signedInPath, or an invite's own step (AO-7). */
export type AfterSignIn = (
  runtime: ModuoRuntime,
  isNewUser: boolean,
  userId: string | undefined,
) => Promise<string>;

/**
 * Where a person goes once their code checks out (moved out of
 * email-auth-panel.tsx for AO-3, unchanged). Clears the `moduo:auth_resolving`
 * flag the panel set before the check.
 */
export async function signedInPath(runtime: ModuoRuntime, isNewUser: boolean): Promise<string> {
  // An app's sign-in opened while signed out (MCPO-4): back to its consent
  // screen. Supabase Auth keeps it only minutes, so it goes before anything else.
  const pendingConsent = takePendingConsent();
  if (pendingConsent) {
    window.sessionStorage.removeItem("moduo:auth_resolving");
    return consentPath(pendingConsent);
  }

  // A workspace invite opened while signed out comes first (TX-7): straight
  // to /join, before onboarding. Since AO-7 /join signs in on the page
  // (accept-invite.ts), so only a token an older build left reaches here.
  const pendingJoin = takePendingJoin();
  if (pendingJoin) {
    window.sessionStorage.removeItem("moduo:auth_resolving");
    return joinPath(pendingJoin);
  }

  let hasWorkspace = false;
  try {
    const workspaces = await runtime.workspace.list();
    hasWorkspace = workspaces.length > 0;
  } catch {
    hasWorkspace = false;
  }
  window.sessionStorage.removeItem("moduo:auth_resolving");
  return isNewUser || !hasWorkspace ? "/onboarding" : "/";
}
