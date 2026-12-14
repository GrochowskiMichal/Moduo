import type * as React from "react";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
  AuthCardLink,
  AuthStack,
  ContextCard,
} from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { WaitOrb } from "@/components/ui/wait-orb";

import { JOIN_COPY } from "./join-copy";

/**
 * The invite path's own cards, I3–I6 (AO-7, specs/auth-onboarding.md; frames in
 * .design/auth-onboarding/prototypes/round-4.html). I1 and I2 are the sign-in
 * card and the code step with this context card above them. Views only: the
 * state and the calls live in routes/pages/join-page.tsx.
 */

/** "Northwind Studio / Invited by Jamie Ross", above every invite step. */
export function InviteContextCard({
  workspaceName,
  inviterName,
}: {
  workspaceName: string;
  inviterName: string | null;
}) {
  return (
    <ContextCard
      data-slot="invite-context"
      tile={([...workspaceName.trim()][0] ?? "").toUpperCase()}
      title={workspaceName}
      description={inviterName ? JOIN_COPY.invitedBy(inviterName) : undefined}
    />
  );
}

function Address({ children }: { children: string }) {
  return <b className="font-medium text-foreground">{children}</b>;
}

/** A line under the buttons that says what went wrong; read out when it appears. */
function FailLine({ children }: { children: string | null }) {
  return children ? (
    <p role="alert" data-slot="join-line" className="text-xs text-foreground">
      {children}
    </p>
  ) : null;
}

export type JoinStepProps = {
  context: React.ReactNode;
  /** Null when the invite couldn't be read: "Join this workspace?". */
  workspaceName: string | null;
  /** The role it gives ("member", or a custom role's name); null when unknown. */
  roleName: string | null;
  address: string;
  joining: boolean;
  /** Join was refused for a reason the screens don't name. */
  failed: boolean;
  onJoin: () => void;
  onNotNow: () => void;
};

/** I3: signed in with the invited address. Not now, then Join. */
export function JoinStep({
  context,
  workspaceName,
  roleName,
  address,
  joining,
  failed,
  onJoin,
  onNotNow,
}: JoinStepProps) {
  return (
    <AuthStack context={context}>
      <AuthCard data-slot="join-step">
        <AuthCardHeader
          title={workspaceName ? JOIN_COPY.joinTitle(workspaceName) : JOIN_COPY.joinUnknownTitle}
          description={
            <>
              {roleName ? JOIN_COPY.joinAsLead(roleName) : JOIN_COPY.signedInAsLead}
              <Address>{address}</Address>
              {JOIN_COPY.joinAsTail}
            </>
          }
        />
        <AuthCardBody>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onNotNow} disabled={joining}>
              {JOIN_COPY.notNow}
            </Button>
            <Button onClick={onJoin} disabled={joining} aria-busy={joining || undefined}>
              {joining ? (
                <>
                  <WaitOrb on="primary" />
                  {JOIN_COPY.joining}
                </>
              ) : (
                JOIN_COPY.join
              )}
            </Button>
          </div>
          <FailLine>{failed ? JOIN_COPY.joinFailed : null}</FailLine>
        </AuthCardBody>
      </AuthCard>
    </AuthStack>
  );
}

export type OtherAddressStepProps = {
  context: React.ReactNode;
  inviterName: string | null;
  /** The invited address as the server hints it ("t•••@becker.studio"); null when it gave none. */
  invitedAddress: string | null;
  address: string;
  signingOut: boolean;
  /** Signing out failed: the person is still signed in as `address`. */
  signOutFailed: boolean;
  onSignInAs: () => void;
  onToWorkspaces: () => void;
};

/** I4: signed in with another address. One way forward, one way out. */
export function OtherAddressStep({
  context,
  inviterName,
  invitedAddress,
  address,
  signingOut,
  signOutFailed,
  onSignInAs,
  onToWorkspaces,
}: OtherAddressStepProps) {
  return (
    <AuthStack context={context}>
      <AuthCard data-slot="other-address-step">
        <AuthCardHeader
          title={JOIN_COPY.otherAddressTitle}
          description={
            invitedAddress ? (
              <>
                {JOIN_COPY.otherAddressLead(inviterName)}
                <Address>{invitedAddress}</Address>
                {JOIN_COPY.otherAddressMiddle}
                <Address>{address}</Address>
                {JOIN_COPY.otherAddressTail}
              </>
            ) : (
              <>
                {JOIN_COPY.signedInAsLead}
                <Address>{address}</Address>
                {JOIN_COPY.otherAddressTail}
              </>
            )
          }
        />
        <AuthCardBody>
          <Button onClick={onSignInAs} disabled={signingOut} aria-busy={signingOut || undefined}>
            {signingOut ? <WaitOrb on="primary" /> : null}
            {invitedAddress ? JOIN_COPY.signInAs(invitedAddress) : JOIN_COPY.signIn}
          </Button>
          <FailLine>{signOutFailed ? JOIN_COPY.signOutFailed : null}</FailLine>
        </AuthCardBody>
        <AuthCardFooter>
          <AuthCardLink onClick={onToWorkspaces}>{JOIN_COPY.toMyWorkspaces}</AuthCardLink>
        </AuthCardFooter>
      </AuthCard>
    </AuthStack>
  );
}

export type EndedStepProps = {
  context: React.ReactNode;
  workspaceName: string | null;
  inviterName: string | null;
  /** Signed in already: the way on is the person's workspaces, not a sign-in. */
  signedIn: boolean;
  onSignIn: () => void;
  onToWorkspaces: () => void;
};

/** I5: expired or withdrawn, one screen for both. Sign in is secondary: it isn't the fix. */
export function ExpiredStep({
  context,
  inviterName,
  signedIn,
  onSignIn,
  onToWorkspaces,
}: EndedStepProps) {
  return (
    <AuthStack context={context}>
      <AuthCard data-slot="expired-step">
        <AuthCardHeader
          title={JOIN_COPY.expiredTitle}
          description={JOIN_COPY.expiredDescription(inviterName)}
        />
        <AuthCardBody>
          <Button variant="outline" onClick={signedIn ? onToWorkspaces : onSignIn}>
            {signedIn ? JOIN_COPY.toMyWorkspaces : JOIN_COPY.signIn}
          </Button>
        </AuthCardBody>
      </AuthCard>
    </AuthStack>
  );
}

/** I6: already used, usually by the person coming back through the same link. */
export function UsedStep({
  context,
  workspaceName,
  signedIn,
  onSignIn,
  onToWorkspaces,
}: EndedStepProps) {
  return (
    <AuthStack context={context}>
      <AuthCard data-slot="used-step">
        <AuthCardHeader
          title={JOIN_COPY.usedTitle}
          description={JOIN_COPY.usedDescription(workspaceName)}
        />
        <AuthCardBody>
          <Button onClick={signedIn ? onToWorkspaces : onSignIn}>
            {signedIn ? JOIN_COPY.toMyWorkspaces : JOIN_COPY.signIn}
          </Button>
        </AuthCardBody>
      </AuthCard>
    </AuthStack>
  );
}

/** A /join link with no invite in it. */
export function IncompleteStep({
  signedIn,
  onSignIn,
  onToWorkspaces,
}: Pick<EndedStepProps, "signedIn" | "onSignIn" | "onToWorkspaces">) {
  return (
    <AuthStack>
      <AuthCard data-slot="incomplete-step">
        <AuthCardHeader
          title={JOIN_COPY.incompleteTitle}
          description={JOIN_COPY.incompleteDescription}
        />
        <AuthCardBody>
          <Button variant="outline" onClick={signedIn ? onToWorkspaces : onSignIn}>
            {signedIn ? JOIN_COPY.toMyWorkspaces : JOIN_COPY.signIn}
          </Button>
        </AuthCardBody>
      </AuthCard>
    </AuthStack>
  );
}
