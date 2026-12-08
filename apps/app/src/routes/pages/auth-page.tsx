import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { AuthScreen } from "@/components/auth/auth-card";
import { EmailAuthPanel } from "@/components/auth/email-auth-panel";
import type { AuthNotice } from "@/components/auth/sign-in-copy";
import { CheckingMark } from "@/components/auth/sign-in-steps";
import { IS_STAGING_PORTAL } from "@/features/settings/about";
import {
  clearAccountDeletedMarker,
  isAccountDeletedMarked,
} from "@/features/settings/delete-account";
import { takePendingJoin } from "@/features/workspaces/invite-join";
import { hasPendingConsent, takePendingConsent } from "@/features/workspaces/pending-consent";
import { ignoredAuthLink } from "@/lib/auth-url";
import { useAuth } from "@/providers/auth-provider";

export function AuthPage() {
  const { isSignedIn, loading } = useAuth();
  const navigate = useNavigate();
  const { deleted } = useSearch({ from: "/auth" });
  // Only for the deletion this tab just made (finishAccountDeletion marks it): the
  // flag alone, from a reload or a shared link, shows nothing.
  const [justDeleted] = useState(() => deleted === 1 && isAccountDeletedMarked());
  // An emailed auth link landed here and was dropped at boot (auth-url.ts). An
  // invite link still confirms the address server-side; the code does the rest.
  const ignoredLink = ignoredAuthLink();
  // An app's sign-in sent them here (MCPO-4): say why, and that they come back.
  const [connecting] = useState(() => hasPendingConsent());
  // One context card above the sign-in card (call 10a), the most recent cause first.
  const notice: AuthNotice | null = justDeleted
    ? "deleted"
    : ignoredLink === "session"
      ? "confirmed"
      : ignoredLink === "error"
        ? "link_expired"
        : connecting
          ? "connecting"
          : null;

  useEffect(() => {
    if (justDeleted && !loading && !isSignedIn) clearAccountDeletedMarker();
  }, [justDeleted, loading, isSignedIn]);

  useEffect(() => {
    // The Danger zone lands here a moment before it signs out.
    if (loading || !isSignedIn || justDeleted) return;
    if (window.sessionStorage.getItem("moduo:auth_resolving") === "1") return;

    // Resume an app's sign-in the user opened while signed out (MCPO-4).
    const pendingConsent = takePendingConsent();
    if (pendingConsent) {
      void navigate({
        to: "/oauth/consent",
        search: { authorization_id: pendingConsent },
        replace: true,
      });
      return;
    }

    // Resume a workspace invite the user opened while signed out (DF-24; since
    // AO-7 /join signs in on the page, so only an older build leaves one).
    const pendingJoin = takePendingJoin();
    if (pendingJoin) {
      void navigate({ to: "/join", search: { invite: pendingJoin }, replace: true });
      return;
    }

    void navigate({ to: "/", replace: true });
  }, [isSignedIn, loading, navigate, justDeleted]);

  if (loading) {
    // S0: the session check is the mark alone, centred.
    return <CheckingMark />;
  }

  return (
    <AuthScreen className="relative">
      {IS_STAGING_PORTAL ? (
        <p className="absolute top-4 left-4 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="rounded-sm bg-primary/10 px-2 py-0.5 font-semibold text-primary">
            STAGING
          </span>
          app.staging.moduo.app, invite-only
        </p>
      ) : null}
      <EmailAuthPanel notice={notice} />
    </AuthScreen>
  );
}
