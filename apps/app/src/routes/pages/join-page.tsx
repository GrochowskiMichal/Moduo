/**
 * The invite path, I1–I6 (AO-7, specs/auth-onboarding.md AC8, AC9; frames in
 * .design/auth-onboarding/prototypes/round-4.html).
 *
 * A direct child of the root route, OUTSIDE the app gate (sibling of /auth): a
 * brand-new invitee has no workspace yet and would otherwise be bounced to
 * /onboarding. The token rides in `?invite=<encodeURIComponent(token)>`, not a
 * path segment: invite tokens are base64 (`+` `/` `=`), which break a path.
 *
 * The page reads the invite first (AO-S2's preview) and names its workspace and
 * inviter in a context card above every step:
 *   - signed out: I1, the sign-in card with the invited address filled in, then
 *     I2, the code step on the same page. The code leads through
 *     `inviteAfterSignIn`: accept, then the joiner's onboarding or the workspace;
 *   - signed in: I3 (Join), I4 (another address), I5 (expired or withdrawn),
 *     I6 (used).
 * A read that fails shows I1 or I3 without the context card, never a blank.
 */

import { parseOrError } from "@contracts/errors";
import { nonEmptyString } from "@contracts/primitives";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { AuthScreen } from "@/components/auth/auth-card";
import { EmailAuthPanel } from "@/components/auth/email-auth-panel";
import { CheckingMark } from "@/components/auth/sign-in-steps";
import {
  acceptInvite,
  type AcceptOutcome,
  inviteAfterSignIn,
} from "@/features/workspaces/accept-invite";
import type { InvitePreview } from "@/features/workspaces/invite-join";
import { JOIN_COPY } from "@/features/workspaces/join-copy";
import {
  ExpiredStep,
  IncompleteStep,
  InviteContextCard,
  JoinStep,
  OtherAddressStep,
  UsedStep,
} from "@/features/workspaces/join-steps";
import type { ModuoRuntime } from "@/lib/runtime";
import { useAuth } from "@/providers/auth-provider";

/**
 * The invite as the page may show it, read once per token and per side of the
 * sign-in ("out" before a session, "in" with one, which can answer
 * other_address). Null while the read is on its way.
 */
function useInvitePreview(
  runtime: ModuoRuntime | null,
  token: string | null,
  side: "in" | "out" | null,
): InvitePreview | null {
  const key = runtime && token && side ? `${side}:${token}` : null;
  const [read, setRead] = useState<{ key: string; preview: InvitePreview } | null>(null);
  useEffect(() => {
    if (!key || !runtime || !token) return;
    let live = true;
    void runtime.workspace.previewInvite(token).then((preview) => {
      if (live) setRead({ key, preview });
    });
    return () => {
      live = false;
    };
  }, [key, runtime, token]);
  return read && read.key === key ? read.preview : null;
}

/** The names an invite carries, or none for a read that failed or found nothing. */
function namesOf(preview: InvitePreview | null) {
  return preview && "workspaceName" in preview
    ? { workspaceName: preview.workspaceName, inviterName: preview.inviterName }
    : null;
}

export function JoinPage() {
  const { runtime, userId, userEmail, isSignedIn, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { invite?: string };
  const inviteParsed = parseOrError(nonEmptyString, search.invite ?? "");
  const token = inviteParsed.success ? inviteParsed.data : null;

  // Signed out on arrival, or after I4's "Sign in as": the sign-in card stays up
  // until its code leads on, though the session shows up a moment before the
  // page moves (I2 holds "Checking" meanwhile).
  const [signInHere, setSignInHere] = useState(false);
  if (!loading && !isSignedIn && !signInHere) setSignInHere(true);
  const side = loading ? null : signInHere ? "out" : "in";
  const preview = useInvitePreview(runtime, token, side);

  const [joining, setJoining] = useState(false);
  const joiningRef = useRef(false);
  const [joinFailed, setJoinFailed] = useState(false);
  // What Join found when the read hadn't (another address, an invite gone since).
  const [refused, setRefused] = useState<AcceptOutcome | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const afterSignIn = useMemo(() => (token ? inviteAfterSignIn(token) : null), [token]);
  const toWorkspaces = () => void navigate({ to: "/", replace: true });
  const toSignIn = () => void navigate({ to: "/auth", replace: true });

  const join = async () => {
    if (!runtime || !token || joiningRef.current) return;
    joiningRef.current = true;
    setJoining(true);
    setJoinFailed(false);
    const outcome = await acceptInvite(runtime, token, userId);
    if (outcome.kind === "joined" || outcome.kind === "already") {
      toWorkspaces();
      return;
    }
    joiningRef.current = false;
    setJoining(false);
    if (outcome.kind === "failed") setJoinFailed(true);
    else setRefused(outcome);
  };

  // I4: sign out and stay here; the signed-out read then fills I1 with the invited address.
  const signInAs = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      await signOut();
      setRefused(null);
    } catch {
      setSignOutFailed(true);
    }
    setSigningOut(false);
  };

  if (!token) {
    return (
      <AuthScreen>
        <IncompleteStep signedIn={isSignedIn} onSignIn={toSignIn} onToWorkspaces={toWorkspaces} />
      </AuthScreen>
    );
  }

  if (!side || !preview || !afterSignIn) return <CheckingMark />;

  const names = namesOf(preview);
  const context = names ? <InviteContextCard {...names} /> : null;

  if (signInHere) {
    if (preview.state === "expired" || preview.state === "used") {
      const Ended = preview.state === "expired" ? ExpiredStep : UsedStep;
      return (
        <AuthScreen>
          <Ended
            context={context}
            inviterName={names?.inviterName ?? null}
            workspaceName={names?.workspaceName ?? null}
            signedIn={false}
            onSignIn={toSignIn}
            onToWorkspaces={toWorkspaces}
          />
        </AuthScreen>
      );
    }
    const valid = preview.state === "valid" ? preview : null;
    return (
      <AuthScreen>
        <EmailAuthPanel
          invite={{
            context: valid ? context : null,
            title: JOIN_COPY.signInTitle(valid?.workspaceName ?? JOIN_COPY.unknownWorkspace),
            description: JOIN_COPY.signInDescription,
            note: valid ? JOIN_COPY.sentToNote : null,
            email: valid?.email ?? "",
            afterSignIn,
          }}
        />
      </AuthScreen>
    );
  }

  const address = userEmail ?? "";
  const ended = refused?.kind === "gone" ? "expired" : preview.state;
  if (refused?.kind === "other_address" || (!refused && preview.state === "other_address")) {
    const masked =
      refused?.kind === "other_address"
        ? refused.maskedEmail
        : preview.state === "other_address"
          ? preview.maskedEmail
          : null;
    return (
      <AuthScreen>
        <OtherAddressStep
          context={context}
          inviterName={names?.inviterName ?? null}
          invitedAddress={masked}
          address={address}
          signingOut={signingOut}
          signOutFailed={signOutFailed}
          onSignInAs={() => void signInAs()}
          onToWorkspaces={toWorkspaces}
        />
      </AuthScreen>
    );
  }
  if (ended === "expired" || ended === "used") {
    const Ended = ended === "expired" ? ExpiredStep : UsedStep;
    return (
      <AuthScreen>
        <Ended
          context={context}
          inviterName={names?.inviterName ?? null}
          workspaceName={names?.workspaceName ?? null}
          signedIn
          onSignIn={toSignIn}
          onToWorkspaces={toWorkspaces}
        />
      </AuthScreen>
    );
  }
  const valid = preview.state === "valid" ? preview : null;
  return (
    <AuthScreen>
      <JoinStep
        context={context}
        workspaceName={names?.workspaceName ?? null}
        role={valid ? (valid.roleKey ?? valid.roleName) : null}
        address={address}
        joining={joining}
        failed={joinFailed}
        onJoin={() => void join()}
        onNotNow={toWorkspaces}
      />
    </AuthScreen>
  );
}
