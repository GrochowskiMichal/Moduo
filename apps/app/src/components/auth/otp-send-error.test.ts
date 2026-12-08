import { AUTH_CODE_VALID_MINUTES } from "@email/templates/auth-code";
import { describe, expect, it } from "@rstest/core";

import {
  describeOtpSendError,
  describeOtpVerifyError,
  formatCountdown,
  OTP_SEND_FAILED_MESSAGE,
  OTP_TOO_MANY_FALLBACK_SECONDS,
  OTP_TOO_MANY_MESSAGE,
  OTP_VALID_MINUTES,
  spokenDuration,
} from "./otp-send-error";

describe("describeOtpSendError", () => {
  it("turns Auth's per-address wait into our countdown copy", () => {
    expect(
      describeOtpSendError({
        message: "For security purposes, you can only request this after 42 seconds.",
        code: "over_email_send_rate_limit",
        status: 429,
      }),
    ).toEqual({
      kind: "wait",
      seconds: 42,
      message: "You can ask for another code in 42 seconds.",
    });
    expect(describeOtpSendError({ message: "… only request this after 1 second." })).toMatchObject({
      seconds: 1,
      message: "You can ask for another code in 1 second.",
    });
  });

  it("is S7 for Supabase's rate limits, with our words and a wait", () => {
    for (const error of [
      { message: "email rate limit exceeded", code: "over_email_send_rate_limit", status: 429 },
      { message: "Request rate limit reached", code: "over_request_rate_limit", status: 429 },
      { message: "Too Many Requests", status: 429 },
    ]) {
      expect(describeOtpSendError(error)).toEqual({
        kind: "too_many",
        seconds: OTP_TOO_MANY_FALLBACK_SECONDS,
        message: OTP_TOO_MANY_MESSAGE,
      });
    }
    expect(OTP_TOO_MANY_MESSAGE).toBe("Too many codes asked for.");
  });

  it("is S8 when the hook or the mailer fails, and for anything it doesn't know", () => {
    for (const error of [
      { message: "Error sending magic link email", code: "unexpected_failure", status: 500 },
      { message: "email_send_failed", status: 500 },
      {
        message: "Failed to reach hook within maximum time of 5.000000 seconds",
        code: "hook_timeout",
        status: 500,
      },
      { message: "Failed to fetch" },
      { message: "Something Auth has never said before", status: 400 },
      { message: "" },
    ]) {
      expect(describeOtpSendError(error)).toEqual({
        kind: "failed",
        message: OTP_SEND_FAILED_MESSAGE,
      });
    }
    expect(OTP_SEND_FAILED_MESSAGE).toBe("We couldn't send your code. Try again in a minute.");
  });

  it("is S5 for an address nobody invited, and while sign-ups are off", () => {
    // The before-user-created hook's refusal (TX-4).
    expect(describeOtpSendError({ message: "invite_only", status: 403 })).toEqual({
      kind: "not_invited",
    });
    expect(
      describeOtpSendError({
        message: "Signups not allowed for this instance",
        code: "signup_disabled",
        status: 422,
      }),
    ).toEqual({ kind: "not_invited" });
  });

  it("puts Auth's bad-address refusal under the field, in our words", () => {
    for (const error of [
      { message: "Unable to validate email address: invalid format", status: 400 },
      { message: 'Email address "a@b" is invalid', code: "email_address_invalid", status: 400 },
    ]) {
      expect(describeOtpSendError(error)).toEqual({
        kind: "invalid_email",
        message: "That doesn't look like an email address.",
      });
    }
  });
});

describe("spokenDuration", () => {
  it("says a wait the way a screen reader should read it", () => {
    expect(spokenDuration(300)).toBe("5 minutes");
    expect(spokenDuration(252)).toBe("4 minutes 12 seconds");
    expect(spokenDuration(61)).toBe("1 minute 1 second");
    expect(spokenDuration(42)).toBe("42 seconds");
  });
});

describe("formatCountdown", () => {
  it("shows minutes and two-digit seconds", () => {
    expect(formatCountdown(60)).toBe("1:00");
    expect(formatCountdown(59)).toBe("0:59");
    expect(formatCountdown(5.2)).toBe("0:06");
    expect(formatCountdown(-3)).toBe("0:00");
  });
});

it("the screen and the email name the same code lifetime", () => {
  expect(OTP_VALID_MINUTES).toBe(AUTH_CODE_VALID_MINUTES);
});

describe("describeOtpVerifyError (AO-3)", () => {
  const refused = { message: "Token has expired or is invalid", code: "otp_expired", status: 403 };
  const sentAt = 1_000_000;
  const minutes = (n: number) => sentAt + n * 60_000;

  it("is a wrong code while the code is young, expired once it's ten minutes old", () => {
    expect(describeOtpVerifyError(refused, sentAt, minutes(2))).toBe("wrong");
    expect(describeOtpVerifyError(refused, sentAt, minutes(OTP_VALID_MINUTES))).toBe("expired");
    expect(describeOtpVerifyError({ message: "Token has expired or is invalid" }, null)).toBe(
      "wrong",
    );
  });

  it("is expired at Auth's attempt limit: the one action is a new code", () => {
    expect(
      describeOtpVerifyError(
        { message: "Request rate limit reached", code: "over_request_rate_limit", status: 429 },
        sentAt,
        minutes(1),
      ),
    ).toBe("expired");
  });

  it("keeps the code to try again when the check itself fails", () => {
    expect(describeOtpVerifyError({ message: "Failed to fetch" }, sentAt, minutes(1))).toBe(
      "failed",
    );
    expect(describeOtpVerifyError({ message: "Internal", status: 500 }, sentAt)).toBe("failed");
  });
});
