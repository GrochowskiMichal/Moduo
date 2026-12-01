/**
 * What the sign-in screen does when a code request fails (TX-2; rebuilt for
 * AO-2, specs/auth-onboarding.md S5, S7, S8). Supabase Auth's own text ("For
 * security purposes, you can only request this after 42 seconds.", "email rate
 * limit exceeded", "Error sending magic link email") never reaches the screen.
 */

import type { OtpSendError } from "@/lib/runtime";

import { SIGN_IN_COPY } from "./sign-in-copy";

/** S8: our side couldn't send it. */
export const OTP_SEND_FAILED_MESSAGE = SIGN_IN_COPY.sendFailed;
/** S7: too many codes asked for, from this address or this network. */
export const OTP_TOO_MANY_MESSAGE = SIGN_IN_COPY.tooMany;

/**
 * How long S7 holds the button when Auth names no wait (its project-wide email
 * limit answers a bare 429). Agent's choice (AO-2): five minutes, the old "try
 * again in a few minutes" made concrete; the button says Continue again after it.
 */
export const OTP_TOO_MANY_FALLBACK_SECONDS = 5 * 60;

/**
 * How long a code works (Auth's OTP expiry, 600 s since TX-2). Matches the email's
 * AUTH_CODE_VALID_MINUTES; otp-send-error.test.ts keeps the two equal.
 */
export const OTP_VALID_MINUTES = 10;

/** Seconds between code requests for one address (Auth's `max_frequency`); the resend countdown. */
export const OTP_RESEND_SECONDS = 60;

export type OtpSendFailure =
  /** Asked again too soon for this address: a code went out, wait this many seconds. */
  | { kind: "wait"; seconds: number; message: string }
  /** S5: nobody invited this address (or sign-ups are still off). */
  | { kind: "not_invited" }
  /** S7: too many codes; the button counts this many seconds down. */
  | { kind: "too_many"; seconds: number; message: string }
  /** Auth refused the address's shape: the field says so. */
  | { kind: "invalid_email"; message: string }
  /** S8: anything else. */
  | { kind: "failed"; message: string };

export function otpWaitMessage(seconds: number): string {
  return `You can ask for another code in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
}

export function describeOtpSendError(error: OtpSendError): OtpSendFailure {
  const message = error.message ?? "";
  const code = error.code ?? "";

  // An address nobody invited: the before-user-created hook refuses it with the
  // message `invite_only` (TX-4, 20261010155652). Sign-ups still off on the
  // project refuse it as `signup_disabled`. Both are S5, never an error.
  if (
    /\binvite_only\b/.test(message) ||
    code === "signup_disabled" ||
    /signups? not allowed/i.test(message)
  ) {
    return { kind: "not_invited" };
  }

  // One address asked again inside `max_frequency`: Auth names the wait.
  const wait = /after (\d+) seconds?/i.exec(message);
  if (wait) {
    const seconds = Math.max(1, Math.min(Number(wait[1]), OTP_RESEND_SECONDS * 10));
    return { kind: "wait", seconds, message: otpWaitMessage(seconds) };
  }

  if (error.status === 429 || /rate.?limit/i.test(code) || /rate limit/i.test(message)) {
    return {
      kind: "too_many",
      seconds: OTP_TOO_MANY_FALLBACK_SECONDS,
      message: OTP_TOO_MANY_MESSAGE,
    };
  }

  if (code === "email_address_invalid" || /invalid format|email address .*invalid/i.test(message)) {
    return { kind: "invalid_email", message: SIGN_IN_COPY.emailInvalid };
  }

  // The Send Email Hook, Auth's mailer, the network, or anything we don't know.
  return { kind: "failed", message: OTP_SEND_FAILED_MESSAGE };
}

/** "0:59" for a countdown. */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "4 minutes 12 seconds", said once to a screen reader when a wait starts. */
export function spokenDuration(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (m && s) return `${part(m, "minute")} ${part(s, "second")}`;
  return m ? part(m, "minute") : part(s, "second");
}

/** Why a code was refused (AO-3): C4, C5, or the check itself failed. */
export type OtpVerifyFailure = "wrong" | "expired" | "failed";

/**
 * What the code step shows when Auth refuses a code. Auth answers a wrong code
 * and an expired one alike (403 `otp_expired`, "Token has expired or is
 * invalid"), so the code's age decides: past OTP_VALID_MINUTES it's C5, before
 * it C4. Auth's attempt limit (429) is C5 too: the one action is a new code.
 * Anything else (the network, Auth down) keeps the code for another try.
 * Auth's own words never reach the screen.
 */
export function describeOtpVerifyError(
  error: OtpSendError,
  sentAt: number | null,
  now: number = Date.now(),
): OtpVerifyFailure {
  const message = error.message ?? "";
  const code = error.code ?? "";
  if (error.status === 429 || /rate.?limit/i.test(code) || /rate limit/i.test(message)) {
    return "expired";
  }
  const refused =
    code === "otp_expired" ||
    error.status === 401 ||
    error.status === 403 ||
    /expired or is invalid|invalid (otp|token)/i.test(message);
  if (!refused) return "failed";
  const aged = sentAt !== null && now - sentAt >= OTP_VALID_MINUTES * 60_000;
  return aged ? "expired" : "wrong";
}
