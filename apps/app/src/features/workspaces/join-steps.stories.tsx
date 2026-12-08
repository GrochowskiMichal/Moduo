import type { Meta, StoryObj } from "@storybook/react";
import { useContext } from "react";
import { expect, fireEvent, userEvent, within } from "storybook/test";

import { AuthScreen } from "@/components/auth/auth-card";
import { EmailAuthPanel } from "@/components/auth/email-auth-panel";
import type { ModuoRuntime } from "@/lib/runtime";
import { AuthContext } from "@/providers/auth-provider";

import { JOIN_COPY } from "./join-copy";
import { ExpiredStep, InviteContextCard, JoinStep, OtherAddressStep, UsedStep } from "./join-steps";

// I1–I6 of .design/auth-onboarding/prototypes/round-4.html (AO-7). I1 and I2
// are the real sign-in panel with the invite's card, on a fake runtime that
// sends the code and never checks it; I3–I6 are the views with fixed facts.
// Nothing reaches Auth or the invite read.

const NAMES = { workspaceName: "Northwind Studio", inviterName: "Jamie Ross" };
const context = <InviteContextCard {...NAMES} />;
const noop = () => {};

const runtime = {
  capabilities: { hasLocalMnemonic: false },
  auth: {
    sendOtp: async () => ({ data: {}, error: null }),
    verifyOtp: () => new Promise(() => {}),
  },
} as unknown as ModuoRuntime;

function SignedOut({ children }: { children: React.ReactNode }) {
  const auth = useContext(AuthContext);
  return (
    <AuthContext.Provider value={{ ...auth, isSignedIn: false, loading: false, runtime }}>
      <AuthScreen>{children}</AuthScreen>
    </AuthContext.Provider>
  );
}

function InviteSignIn({ readable = true }: { readable?: boolean }) {
  return (
    <SignedOut>
      <EmailAuthPanel
        invite={{
          context: readable ? context : null,
          title: JOIN_COPY.signInTitle(readable ? NAMES.workspaceName : JOIN_COPY.unknownWorkspace),
          description: JOIN_COPY.signInDescription,
          note: readable ? JOIN_COPY.sentToNote : null,
          otherNote: readable ? JOIN_COPY.otherAddressNote("tom@becker.studio") : null,
          email: readable ? "tom@becker.studio" : "",
          afterSignIn: async () => "/",
        }}
      />
    </SignedOut>
  );
}

const meta: Meta = {
  title: "Features/workspaces/join-steps",
  parameters: { layout: "fullscreen" },
};

export default meta;
type Story = StoryObj;

/** I1: signed out. The workspace and inviter above, the invited address filled in. */
export const I1SignedOut: Story = {
  name: "I1 Signed out",
  render: () => <InviteSignIn />,
};

/** I1 when the invite can't be read: no context card, never a blank card. */
export const I1Unread: Story = {
  name: "I1 Invite not read",
  render: () => <InviteSignIn readable={false} />,
};

/** I2: the code on the same card, under the same context card. */
export const I2Code: Story = {
  name: "I2 The code",
  render: () => <InviteSignIn />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole("textbox", { name: "Email" });
    fireEvent.change(field, { target: { value: "tom@becker.studio" } });
    await userEvent.click(canvas.getByRole("button", { name: "Continue" }));
    await expect(await canvas.findByRole("heading", { name: "Check your email" })).toBeVisible();
  },
};

/** I3: signed in with the invited address. */
export const I3Join: Story = {
  name: "I3 Join",
  render: () => (
    <AuthScreen>
      <JoinStep
        context={context}
        workspaceName={NAMES.workspaceName}
        roleName="member"
        address="tom@becker.studio"
        joining={false}
        failed={false}
        onJoin={noop}
        onNotNow={noop}
      />
    </AuthScreen>
  ),
};

/** I4: signed in with another address. The read gives the invited address masked. */
export const I4OtherAddress: Story = {
  name: "I4 Another address",
  render: () => (
    <AuthScreen>
      <OtherAddressStep
        context={context}
        inviterName={NAMES.inviterName}
        invitedAddress="t•••@becker.studio"
        address="tom@gmail.com"
        signingOut={false}
        signOutFailed={false}
        onSignInAs={noop}
        onToWorkspaces={noop}
      />
    </AuthScreen>
  ),
};

/** I5: expired or withdrawn, signed out. */
export const I5Expired: Story = {
  name: "I5 Expired",
  render: () => (
    <AuthScreen>
      <ExpiredStep
        context={context}
        {...NAMES}
        signedIn={false}
        onSignIn={noop}
        onToWorkspaces={noop}
      />
    </AuthScreen>
  ),
};

/** I6: already used, signed out. */
export const I6Used: Story = {
  name: "I6 Used",
  render: () => (
    <AuthScreen>
      <UsedStep
        context={context}
        {...NAMES}
        signedIn={false}
        onSignIn={noop}
        onToWorkspaces={noop}
      />
    </AuthScreen>
  ),
};
