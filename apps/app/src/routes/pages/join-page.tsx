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
import { INVITE_PREVIEW_UNAVAILABLE, type InvitePreview } from "@/features/workspaces/invite-join";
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
  const key = token && side ? `${side}:${token}` : null;
  const [read, setRead] = useState<{ key: string; preview: InvitePreview } | null>(null);
  // Read once per key: a new runtime object after sign-in must not re-read an
  // invite the code has just used (it would answer `used`).
  const answered = useRef<string | null>(null);
  useEffect(() => {
    if (!key || !token || answered.current === key) return;
    let live = true;
    // No runtime (a broken setup) or a read that throws: I1 or I3 without the card, never the mark for good.
    const asked = runtime
      ? runtime.workspace.previewInvite(token).catch(() => INVITE_PREVIEW_UNAVAILABLE)
      : Promise.resolve(INVITE_PREVIEW_UNAVAILABLE);
    void asked.then((preview) => {
      if (!live) return;
      answered.current = key;
      setRead({ key, preview });
    });
    return () => {
      live = false;
    };
  }, [key, runtime, token]);
  return read && read.key === key ? read.preview : null;
}

type Names = { workspaceName: string; inviterName: string | null };

/** The names an invite carries, or none for a read that failed or found nothing. */
function namesOf(preview: InvitePreview): Names | null {
  return "workspaceName" in preview
    ? { workspaceName: preview.workspaceName, inviterName: preview.inviterName }
    : null;
}

/** The signed-in card (I3–I6). What Join found wins over what the read said. */
export type SignedInStep =
  | { kind: "join" }
  | { kind: "other_address"; maskedEmail: string | null }
  | { kind: "expired" }
  | { kind: "used" };

export function signedInStep(preview: InvitePreview, refused: AcceptOutcome | null): SignedInStep {
  if (refused?.kind === "other_address") return refused;
  if (refused?.kind === "gone") return { kind: "expired" };
  switch (preview.state) {
    case "other_address":
      return { kind: "other_address", maskedEmail: preview.maskedEmail };
    case "expired":
    case "used":
      return { kind: preview.state };
    default:
      return { kind: "join" };
  }
}

type Ways = { onSignIn: () => void; onToWorkspaces: () => void };

/** I5 or I6, under the invite's context card when its names are known. */
function EndedInvite({
  kind,
  names,
  signedIn,
  ...ways
}: Ways & { kind: "expired" | "used"; names: Names | null; signedIn: boolean }) {
  const Ended = kind === "expired" ? ExpiredStep : UsedStep;
  return (
    <AuthScreen>
      <Ended
        context={names ? <InviteContextCard {...names} /> : null}
        workspaceName={names?.workspaceName ?? null}
        inviterName={names?.inviterName ?? null}
        signedIn={signedIn}
        {...ways}
      />
    </AuthScreen>
  );
}

/**
 * Signed out: I1 then I2 on one page (AC8), or I5 and I6. An invite that can't
 * be read is I1 without the context card, with an empty field.
 */
function SignedOutInvite({
  token,
  preview,
  ...ways
}: Ways & { token: string; preview: InvitePreview }) {
  const afterSignIn = useMemo(() => inviteAfterSignIn(token), [token]);
  if (preview.state === "expired" || preview.state === "used") {
    return <EndedInvite kind={preview.state} names={namesOf(preview)} signedIn={false} {...ways} />;
  }
  const valid = preview.state === "valid" ? preview : null;
  return (
    <AuthScreen>
      <EmailAuthPanel
        invite={{
          context: valid ? (
            <InviteContextCard
              workspaceName={valid.workspaceName}
              inviterName={valid.inviterName}
            />
          ) : null,
          title: JOIN_COPY.signInTitle(valid?.workspaceName ?? JOIN_COPY.unknownWorkspace),
          description: JOIN_COPY.signInDescription,
          note: valid ? JOIN_COPY.sentToNote : null,
          otherNote: valid?.email ? JOIN_COPY.otherAddressNote(valid.email) : null,
          email: valid?.email ?? "",
          afterSignIn,
        }}
      />
    </AuthScreen>
  );
}

type Refusal = "gone" | "other_address";

/** A refusal the code's accept brought back, used only when the read can't say. */
function seededRefusal(preview: InvitePreview, refused: Refusal | undefined): AcceptOutcome | null {
  if (!refused || !["unavailable", "not_found", "rate_limited"].includes(preview.state))
    return null;
  return refused === "gone" ? { kind: "gone" } : { kind: "other_address", maskedEmail: null };
}

/** Signed in: I3 Join, I4 another address, I5, I6 (AC9). */
function SignedInInvite({
  token,
  preview,
  refusedBefore,
  ...ways
}: Ways & { token: string; preview: InvitePreview; refusedBefore?: Refusal }) {
  const { runtime, userId, userEmail, signOut } = useAuth();
  const [joining, setJoining] = useState(false);
  const joiningRef = useRef(false);
  const [joinFailed, setJoinFailed] = useState(false);
  // What Join found when the read hadn't (another address, an invite gone since).
  const [refused, setRefused] = useState<AcceptOutcome | null>(() =>
    seededRefusal(preview, refusedBefore),
  );
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const join = async () => {
    if (!runtime || joiningRef.current) return;
    joiningRef.current = true;
    setJoining(true);
    setJoinFailed(false);
    const outcome = await acceptInvite(runtime, token, userId);
    if (outcome.kind === "joined" || outcome.kind === "already") {
      ways.onToWorkspaces();
      return;
    }
    joiningRef.current = false;
    setJoining(false);
    if (outcome.kind === "failed") setJoinFailed(true);
    else setRefused(outcome);
  };

  // I4: sign out and stay; the page then reads the invite signed out, which fills I1.
  const signInAs = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      await signOut();
    } catch {
      setSignOutFailed(true);
    }
    setSigningOut(false);
  };

  const names = namesOf(preview);
  const context = names ? <InviteContextCard {...names} /> : null;
  const address = userEmail ?? "";
  const step = signedInStep(preview, refused);
  if (step.kind === "expired" || step.kind === "used") {
    return <EndedInvite kind={step.kind} names={names} signedIn {...ways} />;
  }
  if (step.kind === "other_address") {
    return (
      <AuthScreen>
        <OtherAddressStep
          context={context}
          inviterName={names?.inviterName ?? null}
          invitedAddress={step.maskedEmail}
          address={address}
          signingOut={signingOut}
          signOutFailed={signOutFailed}
          onSignInAs={() => void signInAs()}
          onToWorkspaces={ways.onToWorkspaces}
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
        roleName={valid ? (valid.roleKey ?? valid.roleName) : null}
        address={address}
        joining={joining}
        failed={joinFailed}
        onJoin={() => void join()}
        onNotNow={ways.onToWorkspaces}
      />
    </AuthScreen>
  );
}

export function JoinPage() {
  const { runtime, isSignedIn, loading } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { invite?: string; refused?: Refusal };
  // Read once, then dropped from the address, so a reload or Back never repeats it.
  const [refusedBefore] = useState(search.refused);
  useEffect(() => {
    if (search.refused && search.invite) {
      void navigate({ to: "/join", search: { invite: search.invite }, replace: true });
    }
  }, [search.refused, search.invite, navigate]);
  const inviteParsed = parseOrError(nonEmptyString, search.invite ?? "");
  const token = inviteParsed.success ? inviteParsed.data : null;

  // Signed out on arrival, or after I4's "Sign in as": the sign-in card stays up
  // until its code leads on, though the session shows up a moment before the
  // page moves (I2 holds "Checking" meanwhile).
  const [signInHere, setSignInHere] = useState(false);
  if (!loading && !isSignedIn && !signInHere) setSignInHere(true);
  // The sign-in card wins over a session check that starts again mid-code.
  const side = signInHere ? "out" : loading ? null : "in";
  const preview = useInvitePreview(runtime, token, side);

  const ways: Ways = {
    onSignIn: () => void navigate({ to: "/auth", replace: true }),
    onToWorkspaces: () => void navigate({ to: "/", replace: true }),
  };

  if (!token) {
    return (
      <AuthScreen>
        <IncompleteStep signedIn={isSignedIn} {...ways} />
      </AuthScreen>
    );
  }
  if (!preview) return <CheckingMark />;
  return signInHere ? (
    <SignedOutInvite token={token} preview={preview} {...ways} />
  ) : (
    <SignedInInvite token={token} preview={preview} refusedBefore={refusedBefore} {...ways} />
  );
}
