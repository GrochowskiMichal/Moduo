import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { PENDING_JOIN_KEY, setPendingJoin } from "@/features/workspaces/invite-join";
import { resetPublicConfigForTests } from "@/lib/public-config";
import type { ModuoRuntime } from "@/lib/runtime";
import { AuthContext, type AuthContextValue } from "@/providers/auth-provider";

import { EmailAuthPanel } from "./email-auth-panel";
import type { AuthNotice } from "./sign-in-copy";

/** The line under a field, through its aria-describedby. */
function lineFor(field: HTMLElement): string | null {
  const id = field.getAttribute("aria-describedby");
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
}

const cloudRuntime = {
  capabilities: { hasLocalMnemonic: false },
  auth: { sendOtp: async () => ({ data: {}, error: null }) },
} as unknown as ModuoRuntime;

const auth: AuthContextValue = {
  userId: null,
  userEmail: null,
  accessToken: null,
  isSignedIn: false,
  loading: false,
  configError: null,
  runtime: cloudRuntime,
  planTier: "free",
  signOut: async () => {},
  refreshPlanTier: async () => {},
};

afterEach(cleanup);

function renderPanel(notice?: AuthNotice | null, value: AuthContextValue = auth) {
  return render(
    <AuthContext.Provider value={value}>
      <EmailAuthPanel notice={notice} />
    </AuthContext.Provider>,
  );
}

const email = () => screen.getByRole("textbox", { name: "Email" }) as HTMLInputElement;
const submit = () =>
  screen.getByRole("button", { name: /Continue|Try again|Sending/ }) as HTMLButtonElement;

describe("EmailAuthPanel S1 (AO-2)", () => {
  it("shows S1's words, focuses the field and keeps Continue on", async () => {
    renderPanel();
    expect(await screen.findByRole("heading", { name: "Sign in to Moduo" })).toBeTruthy();
    expect(screen.getByText("We'll email you a 6-digit code.")).toBeTruthy();
    expect(document.activeElement).toBe(email());
    expect(submit().textContent).toBe("Continue");
    expect(submit().disabled).toBe(false);
  });

  it("says why under the field for an empty or malformed address, without asking Auth", async () => {
    let calls = 0;
    renderPanel(
      null,
      withSendOtp(async () => {
        calls += 1;
        return { data: {}, error: null };
      }),
    );
    await screen.findByRole("textbox", { name: "Email" });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(lineFor(email())).toBe("Enter your email address.");
    expect(screen.getByRole("alert").textContent).toBe("Enter your email address.");
    expect(email().getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(email(), { target: { value: "tom@becker" } });
    expect(lineFor(email())).toBeNull();
    await act(async () => {
      fireEvent.submit(email().form as HTMLFormElement);
    });
    expect(lineFor(email())).toBe("That doesn't look like an email address.");
    expect(calls).toBe(0);
  });

  it("holds the wait in the button while the code is sent (S2)", async () => {
    let release: () => void = () => {};
    renderPanel(
      null,
      withSendOtp(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ data: {}, error: null });
          }),
      ),
    );
    await screen.findByRole("textbox", { name: "Email" });
    fireEvent.change(email(), { target: { value: "tom@becker.studio" } });
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(submit().textContent).toBe("Sending your code");
    expect(submit().disabled).toBe(true);
    await act(async () => release());
    expect(screen.getByText("Check your email")).toBeTruthy();
  });
});

describe("EmailAuthPanel notices sit above the card (AO-2 AC2)", () => {
  const cases: [AuthNotice, string, string | null][] = [
    ["confirmed", "Your address is confirmed", "Enter it below to get your code."],
    ["connecting", "An app wants to connect to your Moduo", "Sign in to continue."],
    ["link_expired", "That link has expired.", "Enter your email for a new code."],
    ["signed_out", "You were signed out on this device.", null],
    ["deleted", "Your account has been deleted.", null],
  ];

  it.each(cases)(
    "%s renders in a context card that hangs above the sign-in card",
    async (notice, title, description) => {
      const { container } = renderPanel(notice);
      await screen.findByRole("heading", { name: "Sign in to Moduo" });
      const card = screen.getByRole("status");
      expect(card.getAttribute("data-slot")).toBe("context-card");
      expect(card.textContent).toBe(title + (description ?? ""));

      // The context card sits out of flow above the card: the card is the stack's
      // only in-flow child, so it starts where it does without a notice.
      const stack = container.querySelector('[data-slot="auth-stack"]') as HTMLElement;
      const hanging = card.parentElement as HTMLElement;
      expect(hanging.parentElement).toBe(stack);
      expect(hanging.className).toContain("absolute");
      expect(hanging.className).toContain("bottom-full");
      expect(stack.querySelector(':scope > [data-slot="auth-card"]')).toBeTruthy();
    },
  );

  it("shows no context card without a notice", async () => {
    renderPanel(null);
    await screen.findByRole("heading", { name: "Sign in to Moduo" });
    expect(document.querySelector('[data-slot="context-card"]')).toBeNull();
  });
});

type SendOtp = ModuoRuntime["auth"]["sendOtp"];

function withSendOtp(sendOtp: SendOtp): AuthContextValue {
  return {
    ...auth,
    runtime: { ...cloudRuntime, auth: { sendOtp } } as unknown as ModuoRuntime,
  };
}

async function requestCode(address = "tom@becker.studio") {
  fireEvent.change(screen.getByPlaceholderText("you@example.com"), { target: { value: address } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  });
}

const codeField = () => screen.getByLabelText("Sign-in code") as HTMLInputElement;

async function typeCode(code: string) {
  await act(async () => {
    fireEvent.change(codeField(), { target: { value: code } });
  });
}

type VerifyOtp = ModuoRuntime["auth"]["verifyOtp"];

function withCode(verifyOtp: VerifyOtp, sendOtp?: SendOtp): AuthContextValue {
  return {
    ...auth,
    runtime: {
      ...cloudRuntime,
      auth: { sendOtp: sendOtp ?? (async () => ({ data: {}, error: null })), verifyOtp },
      workspace: { list: async () => [{ id: "w" }] },
    } as unknown as ModuoRuntime,
  };
}

const refused = {
  data: { user: null, session: null },
  error: { message: "Token has expired or is invalid", code: "otp_expired", status: 403 },
};

/** The text of the paragraph holding `start`, whole (the address sits in its own <b>). */
function paragraphStarting(start: string): string | null {
  const p = [...document.querySelectorAll("p")].find((el) => el.textContent?.startsWith(start));
  return p?.textContent ?? null;
}

describe("EmailAuthPanel code states (AO-3 AC5, AC6)", () => {
  afterEach(() => {
    rs.useRealTimers();
    window.sessionStorage.clear();
  });

  it("C1: names the address with Change, says how long the code works, and has no Continue", async () => {
    renderPanel(
      null,
      withCode(async () => refused),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode();
    expect(screen.getByRole("heading", { name: "Check your email" })).toBeTruthy();
    expect(paragraphStarting("We sent a code to")).toBe(
      "We sent a code to tom@becker.studio. Change",
    );
    expect(screen.getByText("It works once, for 10 minutes.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    // One real field marked as a one-time code, with the caret in it.
    expect(codeField().getAttribute("autocomplete")).toBe("one-time-code");
    expect(document.activeElement).toBe(codeField());
    expect(codeField().getAttribute("aria-describedby")).toBeTruthy();
  });

  it("C3: the sixth digit checks the code once, with Checking inline and the field off", async () => {
    const tokens: string[] = [];
    let answer: (value: Awaited<ReturnType<VerifyOtp>>) => void = () => {};
    renderPanel(
      null,
      withCode(({ token }) => {
        tokens.push(token);
        return new Promise((resolve) => {
          answer = resolve;
        });
      }),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode();
    await typeCode("48291");
    expect(tokens).toEqual([]);
    await typeCode("482913");
    expect(tokens).toEqual(["482913"]);
    expect(lineFor(codeField())).toBe("Checking");
    expect(codeField().disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Change" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    // Enter while checking never sends it twice.
    fireEvent.keyDown(codeField(), { key: "Enter" });
    expect(tokens).toEqual(["482913"]);
    await act(async () => answer(refused));
  });

  it("C4: a wrong code clears the slots, puts the caret back and says so in our words", async () => {
    renderPanel(
      null,
      withCode(async () => refused),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode();
    await typeCode("111111");
    expect(codeField().value).toBe("");
    expect(codeField().disabled).toBe(false);
    expect(document.activeElement).toBe(codeField());
    expect(lineFor(codeField())).toBe("That code isn't right. Check the newest email from Moduo.");
    expect(screen.getByRole("alert").textContent).toBe(
      "That code isn't right. Check the newest email from Moduo.",
    );
    expect(screen.queryByText(/Token has expired/)).toBeNull();
    // Typing again drops the line.
    await typeCode("4");
    expect(lineFor(codeField())).toBe("It works once, for 10 minutes.");
  });

  it("the countdown running out never pulls focus back to the code", async () => {
    renderPanel(
      null,
      withCode(async () => refused),
    );
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode("tom@gmail.com");
    await typeCode("111111");
    expect(document.activeElement).toBe(codeField());
    const mail = screen.getByRole("button", { name: "Open Gmail" });
    mail.focus();
    await act(async () => {
      await rs.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByRole("button", { name: "Send a new code" })).toBeTruthy();
    expect(document.activeElement).toBe(mail);
  });

  it("C5: an expired code stays, dimmed, with Send a new code as the one action", async () => {
    let sends = 0;
    renderPanel(
      null,
      withCode(
        async () => refused,
        async () => {
          sends += 1;
          return { data: {}, error: null };
        },
      ),
    );
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode();
    await act(async () => {
      await rs.advanceTimersByTimeAsync(10 * 60_000);
    });
    await typeCode("482913");
    expect(codeField().value).toBe("482913");
    expect(codeField().disabled).toBe(true);
    expect(lineFor(codeField())).toBe("This code has expired.");
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
    const again = screen.getByRole("button", { name: "Send a new code" });
    expect(document.activeElement).toBe(again);

    await act(async () => {
      fireEvent.click(again);
    });
    // C6: a fresh, empty field with the caret in it, and the new address line.
    expect(sends).toBe(2);
    expect(codeField().value).toBe("");
    expect(codeField().disabled).toBe(false);
    expect(document.activeElement).toBe(codeField());
    expect(paragraphStarting("We sent a new code to")).toBe(
      "We sent a new code to tom@becker.studio. The earlier one no longer works. Change",
    );
    expect(screen.getByText("Send a new code in 1:00")).toBeTruthy();
  });

  it("keeps the code when the check fails on our side, and Enter tries again", async () => {
    let calls = 0;
    renderPanel(
      null,
      // The answer comes back a tick later, as it does over the network.
      withCode(async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 0));
        return { data: { user: null, session: null }, error: { message: "Failed to fetch" } };
      }),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode();
    await typeCode("482913");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(calls).toBe(1);
    expect(codeField().value).toBe("482913");
    expect(lineFor(codeField())).toBe("We couldn't check your code. Try again in a minute.");
    await act(async () => {
      fireEvent.keyDown(codeField(), { key: "Enter" });
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(calls).toBe(2);
    expect(screen.queryByText("Failed to fetch")).toBeNull();
  });

  it("a new code that can't be sent says so under the code, never Auth's words", async () => {
    let sends = 0;
    renderPanel(
      null,
      withCode(
        async () => refused,
        async () => {
          sends += 1;
          return sends === 1
            ? { data: {}, error: null }
            : { data: {}, error: { message: "Error sending magic link email", status: 500 } };
        },
      ),
    );
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode();
    await act(async () => {
      await rs.advanceTimersByTimeAsync(60_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    });
    expect(lineFor(codeField())).toBe("We couldn't send your code. Try again in a minute.");
    expect(screen.queryByText(/magic link/)).toBeNull();
  });
});

describe("EmailAuthPanel code step, new code refused (AO-3 validator)", () => {
  afterEach(() => {
    rs.useRealTimers();
  });

  it("an expired code whose new code can't go out says so, and keeps Send a new code", async () => {
    let sends = 0;
    const tooMany = { message: "email rate limit exceeded", status: 429 };
    renderPanel(
      null,
      withCode(
        async () => refused,
        async () => {
          sends += 1;
          return sends === 1 ? { data: {}, error: null } : { data: {}, error: tooMany };
        },
      ),
    );
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode();
    await act(async () => {
      await rs.advanceTimersByTimeAsync(10 * 60_000);
    });
    await typeCode("482913");
    // C5's code stays dimmed.
    const slots = [...document.querySelectorAll('[data-slot="input-otp-slot"]')];
    expect(slots.every((slot) => slot.className.includes("text-muted-foreground"))).toBe(true);
    const again = screen.getByRole("button", { name: "Send a new code" });
    await act(async () => {
      fireEvent.click(again);
    });
    expect(sends).toBe(2);
    expect(lineFor(codeField())).toBe("Too many codes asked for.");
    // Auth's wait counts down in the button, as on S7, then it can go again.
    const wait = screen.getByRole("button", { name: /Send a new code in/ }) as HTMLButtonElement;
    expect(wait.textContent).toBe("Send a new code in 5:00");
    expect(wait.disabled).toBe(true);
    await act(async () => {
      await rs.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(screen.getByRole("button", { name: "Send a new code" })).toBe(document.activeElement);
  });

  it("keeps the field off while a new code is on its way, so no code is swallowed", async () => {
    let release: () => void = () => {};
    let sends = 0;
    renderPanel(
      null,
      withCode(
        async () => refused,
        () => {
          sends += 1;
          if (sends === 1) return Promise.resolve({ data: {}, error: null });
          return new Promise((resolve) => {
            release = () => resolve({ data: {}, error: null });
          });
        },
      ),
    );
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode();
    await act(async () => {
      await rs.advanceTimersByTimeAsync(60_000);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    });
    expect(codeField().disabled).toBe(true);
    await act(async () => release());
    expect(codeField().disabled).toBe(false);
    expect(document.activeElement).toBe(codeField());
  });
});

describe("EmailAuthPanel mail button (AO-3 AC7)", () => {
  it("offers Open Gmail for a Gmail address on the web", async () => {
    renderPanel(
      null,
      withCode(async () => refused),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode("tom@gmail.com");
    expect(screen.getByRole("button", { name: "Open Gmail" })).toBeTruthy();
  });

  it("offers nothing for a custom domain on the web", async () => {
    renderPanel(
      null,
      withCode(async () => refused),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode("tom@becker.studio");
    expect(screen.queryByRole("button", { name: /^Open / })).toBeNull();
  });
});

describe("EmailAuthPanel resend countdown", () => {
  afterEach(() => {
    rs.useRealTimers();
  });

  it("counts 60 seconds down after each send, then offers Send a new code, and says how long the code works", async () => {
    let calls = 0;
    renderPanel(
      null,
      withSendOtp(async () => {
        calls += 1;
        return { data: {}, error: null };
      }),
    );
    // Wait for the email step with real timers (findBy* polls), then freeze time.
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode();

    expect(screen.getByText("It works once, for 10 minutes.")).toBeTruthy();
    expect(screen.getByText("Send a new code in 1:00")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send a new code/ })).toBeNull();

    await act(async () => {
      await rs.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("Send a new code in 0:59")).toBeTruthy();

    await act(async () => {
      await rs.advanceTimersByTimeAsync(59_000);
    });
    const resend = screen.getByRole("button", { name: "Send a new code" });

    await act(async () => {
      fireEvent.click(resend);
    });
    expect(calls).toBe(2);
    expect(screen.getByText("Send a new code in 1:00")).toBeTruthy();
    // C6: the new code names the address, and the earlier one is dead.
    expect(
      screen.getByText((_, el) =>
        el?.tagName === "P"
          ? el.textContent ===
            "We sent a new code to tom@becker.studio. The earlier one no longer works. Change"
          : false,
      ),
    ).toBeTruthy();
  });

  it("going back and continuing with the same address inside the minute reuses the sent code", async () => {
    let calls = 0;
    renderPanel(
      null,
      withSendOtp(async () => {
        calls += 1;
        return { data: {}, error: null };
      }),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    // Change keeps the address to fix a typo.
    expect(email().value).toBe("tom@becker.studio");
    await act(async () => {
      fireEvent.click(submit());
    });
    expect(calls).toBe(1);
    expect(screen.getByText("Check your email")).toBeTruthy();
  });

  it("after a reload, asking again inside the minute opens the code step for the code already sent", async () => {
    let calls = 0;
    renderPanel(
      null,
      withSendOtp(async () => {
        calls += 1;
        return {
          data: {},
          error: {
            message: "For security purposes, you can only request this after 42 seconds.",
            status: 429,
          },
        };
      }),
    );
    await screen.findByPlaceholderText("you@example.com");
    rs.useFakeTimers();
    await requestCode();

    expect(calls).toBe(1);
    expect(screen.getByText("Check your email")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Send a new code in 0:42")).toBeTruthy();
  });

  it("a countdown for one address never holds back another", async () => {
    const sentTo: string[] = [];
    renderPanel(
      null,
      withSendOtp(async ({ email }) => {
        sentTo.push(email);
        return email === "a@becker.studio"
          ? {
              data: {},
              error: {
                message: "For security purposes, you can only request this after 30 seconds.",
                status: 429,
              },
            }
          : { data: {}, error: null };
      }),
    );
    await screen.findByPlaceholderText("you@example.com");
    await requestCode("a@becker.studio");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    await requestCode("b@becker.studio");

    expect(sentTo).toEqual(["a@becker.studio", "b@becker.studio"]);
    expect(screen.getByText("Send a new code in 1:00")).toBeTruthy();
  });
});

describe("EmailAuthPanel rate limit counts down in the button (AO-2 AC4, S7)", () => {
  afterEach(() => {
    rs.useRealTimers();
  });

  it("turns the button off with the wait, says why under the field once, and reads Continue at zero", async () => {
    let calls = 0;
    renderPanel(
      null,
      withSendOtp(async () => {
        calls += 1;
        return calls === 1
          ? {
              data: {},
              error: {
                message: "email rate limit exceeded",
                code: "over_email_send_rate_limit",
                status: 429,
              },
            }
          : { data: {}, error: null };
      }),
    );
    await screen.findByRole("textbox", { name: "Email" });
    rs.useFakeTimers();
    await requestCode();

    expect(lineFor(email())).toBe("Too many codes asked for.");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(submit().textContent).toBe("Try again in 5:00");
    expect(submit().disabled).toBe(true);
    expect(document.activeElement).toBe(email());
    const spoken = document.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(spoken.textContent).toBe("Too many codes asked for. Try again in 5 minutes.");

    await act(async () => {
      await rs.advanceTimersByTimeAsync(1000);
    });
    expect(submit().textContent).toBe("Try again in 4:59");
    // Said once, when the wait started: the live text doesn't tick.
    expect(spoken.textContent).toBe("Too many codes asked for. Try again in 5 minutes.");

    // Pressing Enter in the field does nothing while the wait runs.
    await act(async () => {
      fireEvent.submit(email().form as HTMLFormElement);
    });
    expect(calls).toBe(1);

    await act(async () => {
      await rs.advanceTimersByTimeAsync(299_000);
    });
    expect(submit().textContent).toBe("Continue");
    expect(submit().disabled).toBe(false);
    expect(lineFor(email())).toBe("Too many codes asked for.");

    await act(async () => {
      fireEvent.click(submit());
    });
    expect(calls).toBe(2);
    expect(screen.getByText("Check your email")).toBeTruthy();

    // Once a code went out, the reason is gone: back on S1 nothing is wrong.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(lineFor(email())).toBeNull();
    expect(spoken.isConnected ? spoken.textContent : "").toBe("");
  });

  it("says we couldn't send it and offers Try again (S8), never Auth's own words", async () => {
    let calls = 0;
    renderPanel(
      null,
      withSendOtp(async () => {
        calls += 1;
        return {
          data: {},
          error: {
            message: "Error sending magic link email",
            code: "unexpected_failure",
            status: 500,
          },
        };
      }),
    );
    await screen.findByRole("textbox", { name: "Email" });
    await requestCode();
    expect(lineFor(email())).toBe("We couldn't send your code. Try again in a minute.");
    expect(screen.getByRole("alert").textContent).toBe(
      "We couldn't send your code. Try again in a minute.",
    );
    expect(screen.queryByText(/magic link/)).toBeNull();
    expect(submit().textContent).toBe("Try again");

    await act(async () => {
      fireEvent.click(submit());
    });
    expect(calls).toBe(2);

    // Typing another address starts over.
    fireEvent.change(email(), { target: { value: "anna@becker.studio" } });
    expect(submit().textContent).toBe("Continue");
    expect(lineFor(email())).toBeNull();
  });
});

describe("EmailAuthPanel uninvited address joins the waitlist (AO-2 AC3, S5, S6; AO-8 AC15)", () => {
  const notInvited = withSendOtp(async () => ({
    data: {},
    error: { message: "invite_only", status: 403 },
  }));
  let fetchSpy: ReturnType<typeof rs.spyOn> | null = null;

  beforeEach(() => {
    rs.stubEnv("PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    resetPublicConfigForTests();
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
    fetchSpy = null;
    rs.unstubAllEnvs();
    resetPublicConfigForTests();
  });

  function stubFetch(response: () => Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    fetchSpy = rs.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return response();
    });
    return calls;
  }

  it("shows S5, joins with the typed address in one click, then shows S6", async () => {
    const calls = stubFetch(() => Response.json({ success: true }));
    renderPanel(null, notInvited);
    await screen.findByRole("textbox", { name: "Email" });
    await requestCode("Tom@Becker.studio ");

    expect(screen.getByRole("heading", { name: "Not on the list yet" })).toBeTruthy();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "P" &&
          el.textContent ===
            "Moduo is invite-only for now. Join the waitlist and we'll email tom@becker.studio when there's a spot.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Invited? Use the address the invite was sent to.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    const join = screen.getByRole("button", { name: "Join the waitlist" });
    expect(document.activeElement).toBe(join);

    await act(async () => {
      fireEvent.click(join);
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toMatch(/\/functions\/v1\/waitlist-join$/);
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).toEqual({ "content-type": "application/json" });
    const body = JSON.parse(String(calls[0]?.init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ email: "tom@becker.studio", source: "app", website: "" });
    expect(typeof body.elapsedMs).toBe("number");

    expect(screen.getByRole("heading", { name: "You're on the list" })).toBeTruthy();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "P" &&
          el.textContent === "We'll email tom@becker.studio when there's a spot for you.",
      ),
    ).toBeTruthy();
    // AO-8: S6's link opens Tobi (S6b) inside /auth; his steps are in tobi.test.tsx.
    expect(window.location.pathname).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: "Look at Mike's dog" }));
    expect(screen.getByRole("heading", { name: "This is Tobi" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Good boy" })).toHaveLength(2);
    expect(window.location.pathname).toBe("/");
    expect(calls).toHaveLength(1);
  });

  it("keeps S5 with our line when the join fails, and Use another email goes back to an empty S1", async () => {
    stubFetch(() => Response.json({ error: "server_error" }, { status: 500 }));
    renderPanel(null, notInvited);
    await screen.findByRole("textbox", { name: "Email" });
    await requestCode();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "We couldn't add you. Try again in a minute.",
    );
    expect(screen.getByRole("heading", { name: "Not on the list yet" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Use another email" }));
    expect(screen.getByRole("heading", { name: "Sign in to Moduo" })).toBeTruthy();
    expect(email().value).toBe("");
    expect(document.activeElement).toBe(email());
  });

  it("treats sign-ups still off the same way", async () => {
    renderPanel(
      null,
      withSendOtp(async () => ({
        data: {},
        error: {
          message: "Signups not allowed for this instance",
          code: "signup_disabled",
          status: 422,
        },
      })),
    );
    await screen.findByRole("textbox", { name: "Email" });
    await requestCode();
    expect(screen.getByRole("heading", { name: "Not on the list yet" })).toBeTruthy();
  });
});

describe("EmailAuthPanel pending workspace invite (TX-7 AC36)", () => {
  afterEach(() => window.localStorage.clear());

  it("after the code, a pending invite goes to /join before onboarding", async () => {
    let listed = 0;
    const value: AuthContextValue = {
      ...auth,
      runtime: {
        ...cloudRuntime,
        auth: {
          sendOtp: async () => ({ data: {}, error: null }),
          verifyOtp: async () => ({ data: { isNewUser: true }, error: null }),
        },
        workspace: {
          list: async () => {
            listed += 1;
            return [];
          },
        },
      } as unknown as ModuoRuntime,
    };
    setPendingJoin("ab+cd/ef==");
    renderPanel(null, value);
    await screen.findByPlaceholderText("you@example.com");
    await requestCode();
    await typeCode("123456");

    // The invite is taken (so /join doesn't loop) and onboarding is never asked about.
    expect(window.localStorage.getItem(PENDING_JOIN_KEY)).toBeNull();
    expect(listed).toBe(0);
    expect(window.sessionStorage.getItem("moduo:auth_resolving")).toBeNull();
  });
});
