// S6: the provider's codes in plain words. Cancelling Google's consent isn't an admin
// block, a sign-in left unfinished says so, and no snake_case code is ever quoted.

import { describe, expect, it } from "@rstest/core";

import { connectErrorCopy } from "./connect-error";

describe("connect error copy (S6)", () => {
  it("Cancel on the consent screen reads as cancelled, not an admin block", () => {
    const copy = connectErrorCopy("admin_consent_required:access_denied");
    expect(copy.message).toBe("You cancelled the sign-in.");
    expect(copy.detail).toBeNull();
    // An org's own refusal keeps the admin copy.
    expect(connectErrorCopy("admin_consent_required:org_internal").message).toContain(
      "Your organization's admin",
    );
  });

  it("a sign-in left unfinished says so", () => {
    expect(connectErrorCopy("oauth_callback_timeout").message).toBe(
      "The sign-in didn't finish. Try again.",
    );
  });

  it("never quotes a wire code", () => {
    for (const code of [
      "oauth_callback_read_failed:Connection reset",
      "auth_transient:500",
      "google_userinfo_missing_email",
      "Error: oauth_browser_open_failed:no browser",
    ])
      expect(connectErrorCopy(code).message).toBe("Couldn't connect. Try again.");
    // The password connect's own codes say what went wrong.
    expect(connectErrorCopy("auth_rejected").message).toBe(
      "The server didn't accept that address and password.",
    );
    expect(connectErrorCopy("invalid_host").message).toBe("That server name doesn't look right.");
    // Words stay as they are.
    expect(connectErrorCopy("IMAP login failed").message).toBe("IMAP login failed");
  });
});
