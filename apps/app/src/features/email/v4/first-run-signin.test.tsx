// S6: first run's Google sign-in tells the truth on the real engine: Cancel on the
// consent screen, a browser tab closed (the sign-in never finishes) and bare codes
// each read plainly, and the wait for the browser can be cancelled.

import { afterEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { createMailStore } from "../store/mail-store";
import { SignedIn } from "../testing/signed-in";
import { failureLine, V4FirstRunPage } from "./first-run";

const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};

afterEach(cleanup);

describe("first run's sign-in copy (S6)", () => {
  it("cancelled, unfinished and bare codes say only what happened", () => {
    const line = (reason: string) => failureLine({ provider: "gmail", reason });
    expect(line("admin_consent_required:access_denied")).toBe("You cancelled the sign-in.");
    expect(line("oauth_callback_timeout")).toBe("The sign-in didn't finish. Try again.");
    expect(line("oauth_token_exchange_failed:bad")).toBe("Couldn't connect. Try again.");
    expect(line("admin_consent_required:admin_policy_enforced")).toContain(
      "Google didn't let Moduo sign in. Your organization's admin",
    );
  });
});

describe("first run's sign-in wait (S6)", () => {
  it("Cancel stops waiting for the browser; its late answer changes nothing", async () => {
    let fail: (e: Error) => void = () => {};
    const store = createMailStore({ engine: null, accounts: [], counts: null });
    render(
      <SignedIn>
        <V4FirstRunPage
          store={store}
          start={() =>
            new Promise((_, reject) => {
              fail = reject;
            })
          }
        />
      </SignedIn>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Gmail" }));
    await settle();
    expect(screen.getByRole("button", { name: "Gmail" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await settle();
    expect(screen.getByRole("button", { name: "Gmail" })).toHaveProperty("disabled", false);
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    fail(new Error("oauth_callback_timeout"));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
