import type { Meta, StoryObj } from "@storybook/react";
import { useContext } from "react";
import { expect, fireEvent, userEvent, within } from "storybook/test";

import { resetPublicConfigForTests } from "@/lib/public-config";
import type { ModuoRuntime, OtpSendError } from "@/lib/runtime";
import { AuthContext } from "@/providers/auth-provider";

import { AuthScreen } from "./auth-card";
import { EmailAuthPanel } from "./email-auth-panel";

// S0–S9 of .design/auth-onboarding/prototypes/round-4.html, on a fake runtime:
// each story's `sendOtp` answers the way Auth would for that frame, and the
// play function types the address and presses Continue. Nothing reaches Auth
// or the waitlist.

type SendOtpAnswer = () => Promise<{ data: Record<string, never>; error: OtpSendError | null }>;

function runtimeFor(answer: SendOtpAnswer): ModuoRuntime {
  return {
    capabilities: { hasLocalMnemonic: false },
    auth: { sendOtp: answer },
  } as unknown as ModuoRuntime;
}

const sent: SendOtpAnswer = async () => ({ data: {}, error: null });
const never: SendOtpAnswer = () => new Promise(() => {});
const refused =
  (error: OtpSendError): SendOtpAnswer =>
  async () => ({ data: {}, error });

function WithRuntime({ answer, children }: { answer: SendOtpAnswer; children: React.ReactNode }) {
  const auth = useContext(AuthContext);
  return (
    <AuthContext.Provider
      value={{ ...auth, isSignedIn: false, loading: false, runtime: runtimeFor(answer) }}
    >
      {children}
    </AuthContext.Provider>
  );
}

type Args = React.ComponentProps<typeof EmailAuthPanel> & { answer: SendOtpAnswer };

const meta: Meta<Args> = {
  title: "Components/auth/email-auth-panel",
  component: EmailAuthPanel,
  parameters: { layout: "fullscreen" },
  args: { answer: sent, notice: null },
  argTypes: { answer: { table: { disable: true } } },
  render: ({ answer, ...args }) => (
    <WithRuntime answer={answer}>
      <AuthScreen>
        <EmailAuthPanel {...args} />
      </AuthScreen>
    </WithRuntime>
  ),
};

export default meta;
type Story = StoryObj<Args>;

async function askForCode(canvasElement: HTMLElement, address = "tom@becker.studio") {
  const canvas = within(canvasElement);
  const field = await canvas.findByRole("textbox", { name: "Email" });
  // A change event, as React reads it: typing into an email field can't move
  // the caret in every browser, so userEvent.type is unreliable here.
  fireEvent.change(field, { target: { value: address } });
  await userEvent.click(canvas.getByRole("button", { name: "Continue" }));
  return canvas;
}

/**
 * S0: the session check is the mark alone, centred. Drawn here by a runtime
 * whose session check never answers; /auth shows the same while Auth loads.
 */
export const S0Checking: Story = {
  name: "S0 Checking",
  render: () => {
    const checking = {
      capabilities: { hasLocalMnemonic: true },
      auth: { getLocalAuthState: () => new Promise(() => {}) },
    } as unknown as ModuoRuntime;
    return (
      <CheckingRuntime runtime={checking}>
        <AuthScreen>
          <EmailAuthPanel />
        </AuthScreen>
      </CheckingRuntime>
    );
  },
};

function CheckingRuntime({
  runtime,
  children,
}: {
  runtime: ModuoRuntime;
  children: React.ReactNode;
}) {
  const auth = useContext(AuthContext);
  return (
    <AuthContext.Provider value={{ ...auth, isSignedIn: false, loading: false, runtime }}>
      {children}
    </AuthContext.Provider>
  );
}

/** S1: sign in. The field has focus. */
export const S1SignIn: Story = { name: "S1 Sign in" };

/** S2: the button holds the wait while the code is sent. */
export const S2Sending: Story = {
  name: "S2 Sending",
  args: { answer: never },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement);
    await expect(await canvas.findByRole("button", { name: /Sending your code/ })).toBeDisabled();
  },
};

/** S3: a notice in a context card; the card doesn't move. */
export const S3AddressConfirmed: Story = {
  name: "S3 Address confirmed",
  args: { notice: "confirmed" },
};

/** S4: an app is connecting. */
export const S4AppConnecting: Story = { name: "S4 App connecting", args: { notice: "connecting" } };

/** The other notices, same style (round-4's copy table). */
export const NoticeLinkExpired: Story = {
  name: "Notice: link expired",
  args: { notice: "link_expired" },
};
export const NoticeSignedOut: Story = {
  name: "Notice: signed out",
  args: { notice: "signed_out" },
};
export const NoticeDeleted: Story = {
  name: "Notice: account deleted",
  args: { notice: "deleted" },
};

/** S5: not on the list yet. */
export const S5NotOnTheList: Story = {
  name: "S5 Not on the list",
  args: { answer: refused({ message: "invite_only", status: 403 }) },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Join the waitlist" })).toBeEnabled();
  },
};

/** S6: on the list. The waitlist answers from a stub; Tobi's steps are in tobi.stories.tsx. */
export const S6OnTheList: Story = {
  name: "S6 On the list",
  args: { answer: refused({ message: "invite_only", status: 403 }) },
  beforeEach: () => {
    const real = window.fetch;
    const config = window.__MODUO_CONFIG__;
    // A project to post to (Storybook has none), answered by the stub below.
    window.__MODUO_CONFIG__ = {
      supabaseUrl: "https://example.supabase.co",
      supabasePublishableKey: "story",
    };
    resetPublicConfigForTests();
    window.fetch = (async () => Response.json({ success: true })) as typeof fetch;
    return () => {
      window.fetch = real;
      window.__MODUO_CONFIG__ = config;
      resetPublicConfigForTests();
    };
  },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Join the waitlist" }));
    await expect(await canvas.findByRole("heading", { name: "You're on the list" })).toBeVisible();
  },
};

/** S7: too many codes; the wait counts down in the off button. */
export const S7TooManyCodes: Story = {
  name: "S7 Too many codes",
  args: {
    answer: refused({
      message: "email rate limit exceeded",
      code: "over_email_send_rate_limit",
      status: 429,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement);
    await expect(await canvas.findByRole("button", { name: /Try again in/ })).toBeDisabled();
  },
};

/** S8: we couldn't send the code. */
export const S8SendFailed: Story = {
  name: "S8 Send failed",
  args: {
    answer: refused({
      message: "Error sending magic link email",
      code: "unexpected_failure",
      status: 500,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Try again" })).toBeEnabled();
  },
};

/** S9: S1 on Light, for a device that last used Light. */
export const S9Light: Story = { name: "S9 Light", globals: { theme: "light" } };
