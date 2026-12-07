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

type VerifyAnswer = () => Promise<{
  data: { user: null; session: null };
  error: OtpSendError | null;
}>;

function runtimeFor(answer: SendOtpAnswer, verify: VerifyAnswer): ModuoRuntime {
  return {
    capabilities: { hasLocalMnemonic: false },
    auth: { sendOtp: answer, verifyOtp: verify },
  } as unknown as ModuoRuntime;
}

const sent: SendOtpAnswer = async () => ({ data: {}, error: null });
const never: SendOtpAnswer = () => new Promise(() => {});
const refused =
  (error: OtpSendError): SendOtpAnswer =>
  async () => ({ data: {}, error });

// The code step's answers (C3–C5). Auth says a wrong code and an old one the
// same way; the screen tells them apart by the code's age (C5 here uses
// Auth's attempt limit, which a story can reach without waiting 10 minutes).
const checking: VerifyAnswer = () => new Promise(() => {});
const verifyRefused =
  (error: OtpSendError): VerifyAnswer =>
  async () => ({ data: { user: null, session: null }, error });
const wrongCode = verifyRefused({
  message: "Token has expired or is invalid",
  code: "otp_expired",
  status: 403,
});

function WithRuntime({
  answer,
  verify,
  children,
}: {
  answer: SendOtpAnswer;
  verify: VerifyAnswer;
  children: React.ReactNode;
}) {
  const auth = useContext(AuthContext);
  return (
    <AuthContext.Provider
      value={{ ...auth, isSignedIn: false, loading: false, runtime: runtimeFor(answer, verify) }}
    >
      {children}
    </AuthContext.Provider>
  );
}

type Args = React.ComponentProps<typeof EmailAuthPanel> & {
  answer: SendOtpAnswer;
  verify: VerifyAnswer;
};

const meta: Meta<Args> = {
  title: "Components/auth/email-auth-panel",
  component: EmailAuthPanel,
  parameters: { layout: "fullscreen" },
  args: { answer: sent, verify: wrongCode, notice: null },
  argTypes: { answer: { table: { disable: true } }, verify: { table: { disable: true } } },
  render: ({ answer, verify, ...args }) => (
    <WithRuntime answer={answer} verify={verify}>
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

// ---- The code, C1–C6 (AO-3) ------------------------------------------------
// C1b (Safari's "From Mail" bubble) is Safari's own UI and C2's "Open Spark"
// needs the Mac app's shell, so neither is drawn here; both are checked live.

async function enterCode(canvasElement: HTMLElement, code: string) {
  const canvas = within(canvasElement);
  const field = await canvas.findByLabelText("Sign-in code");
  fireEvent.change(field, { target: { value: code } });
  return canvas;
}

/** Auth's per-address wait, one second long: the countdown runs out at once. */
const sentASecondAgo = refused({
  message: "For security purposes, you can only request this after 1 seconds.",
  status: 429,
});

/** C1: waiting for the code, web, with Open Gmail for a Gmail address. */
export const C1WaitingWeb: Story = {
  name: "C1 Waiting for the code",
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement, "tom@gmail.com");
    await expect(await canvas.findByRole("button", { name: "Open Gmail" })).toBeEnabled();
  },
};

/** C2: after the countdown, "Send a new code" is a link (a custom domain: no web button). */
export const C2NewCodeLink: Story = {
  name: "C2 Send a new code",
  args: { answer: sentASecondAgo },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement);
    await expect(
      await canvas.findByRole("button", { name: "Send a new code" }, { timeout: 3000 }),
    ).toBeEnabled();
  },
};

/** C3: checking, inline; the rest of the card dims in place. */
export const C3Checking: Story = {
  name: "C3 Checking",
  args: { verify: checking },
  play: async ({ canvasElement }) => {
    await askForCode(canvasElement, "tom@gmail.com");
    const canvas = await enterCode(canvasElement, "482913");
    await expect(await canvas.findByText("Checking")).toBeVisible();
  },
};

/** C4: a wrong code clears the slots. */
export const C4WrongCode: Story = {
  name: "C4 Wrong code",
  play: async ({ canvasElement }) => {
    await askForCode(canvasElement, "tom@gmail.com");
    const canvas = await enterCode(canvasElement, "111111");
    await expect(await canvas.findByText(/That code isn't right/)).toBeVisible();
  },
};

/** C5: expired; the code stays dimmed and the one action is a new code. */
export const C5Expired: Story = {
  name: "C5 Expired",
  args: {
    answer: sentASecondAgo,
    verify: verifyRefused({
      message: "Request rate limit reached",
      code: "over_request_rate_limit",
      status: 429,
    }),
  },
  play: async ({ canvasElement }) => {
    await askForCode(canvasElement);
    const canvas = await enterCode(canvasElement, "482913");
    await expect(await canvas.findByText("This code has expired.")).toBeVisible();
    await expect(
      await canvas.findByRole("button", { name: "Send a new code" }, { timeout: 3000 }),
    ).toBeEnabled();
  },
};

/** C6: a new code went out; the line names the address and kills the old code. */
export const C6NewCodeSent: Story = {
  name: "C6 New code sent",
  args: {
    // The first ask meets a one-second wait; "Send a new code" seconds later goes out.
    answer: (() => {
      let last = 0;
      return async () => {
        const fresh = Date.now() - last > 5000;
        last = Date.now();
        return fresh ? sentASecondAgo() : { data: {}, error: null };
      };
    })(),
  },
  play: async ({ canvasElement }) => {
    const canvas = await askForCode(canvasElement, "tom@gmail.com");
    await userEvent.click(
      await canvas.findByRole("button", { name: "Send a new code" }, { timeout: 3000 }),
    );
    await expect(await canvas.findByText(/We sent a new code to/)).toBeVisible();
  },
};
