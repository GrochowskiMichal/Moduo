/**
 * Every word on the sign-in screens S0–S9 (AO-2) and Tobi's S6b–S6d (AO-8), from round-4's copy table
 * (.design/auth-onboarding/prototypes/round-4.html, "All the copy"). One place, so
 * sign-in-copy.test.ts can hold the banned words out (AC23): no "please",
 * "just", "simply", "successfully" or a middle dot.
 */

import { ACCOUNT_DELETED_NOTICE } from "@/features/settings/delete-account";

export const SIGN_IN_COPY = {
  title: "Sign in to Moduo",
  description: "We'll email you a 6-digit code.",
  emailLabel: "Email",
  emailPlaceholder: "you@example.com",
  continue: "Continue",
  sending: "Sending your code",
  emailMissing: "Enter your email address.",
  emailInvalid: "That doesn't look like an email address.",
  /** S7 */
  tooMany: "Too many codes asked for.",
  tryAgainIn: (countdown: string) => `Try again in ${countdown}`,
  /** S7, said once when the wait starts (screen readers only). */
  tooManySpoken: (duration: string) => `Too many codes asked for. Try again in ${duration}.`,
  /** S8 */
  sendFailed: "We couldn't send your code. Try again in a minute.",
  tryAgain: "Try again",
  /** S5 */
  notListedTitle: "Not on the list yet",
  notListedLead: "Moduo is invite-only for now. Join the waitlist and we'll email ",
  notListedTail: " when there's a spot.",
  joinWaitlist: "Join the waitlist",
  useAnotherEmail: "Use another email",
  invitedNote: "Invited? Use the address the invite was sent to.",
  joinFailed: "We couldn't add you. Try again in a minute.",
  /** S6 */
  onListTitle: "You're on the list",
  onListLead: "We'll email ",
  onListTail: " when there's a spot for you.",
  dogLink: "Look at Mike's dog",
  /** S6b–S6d (AO-8, call 35a) */
  tobiTitle: "This is Tobi",
  tobiDescription: "Mike's dog. He has a say in who gets in next.",
  tobiAlt: "Tobi, a golden cocker spaniel, on a forest path",
  goodBoy: "Good boy",
  tobiMoved: "Tobi moved you up 10 places on the waitlist.",
  tobiAlready: "Tobi already moved you up. He's still a good boy.",
  /** S0, for screen readers: the mark alone is on screen. */
  checking: "Checking your session",
  /** C1–C6, the code (AO-3) */
  codeTitle: "Check your email",
  codeSentLead: "We sent a code to ",
  codeSentTail: ".",
  /** C6 */
  newCodeSentLead: "We sent a new code to ",
  newCodeSentTail: ". The earlier one no longer works.",
  change: "Change",
  codeLabel: "Sign-in code",
  codeHelp: "It works once, for 10 minutes.",
  resendIn: (countdown: string) => `Send a new code in ${countdown}`,
  resend: "Send a new code",
  /** C3 */
  codeChecking: "Checking",
  /** C4 */
  codeWrong: "That code isn't right. Check the newest email from Moduo.",
  /** C5 */
  codeExpired: "This code has expired.",
  /**
   * The check itself failed (network, Auth down): not drawn. Agent's choice
   * (AO-3), worded like S8; the code stays and Enter tries again.
   */
  codeCheckFailed: "We couldn't check your code. Try again in a minute.",
} as const;

/** The notices that sit in a context card above the sign-in card (call 10a). */
export type AuthNotice = "confirmed" | "connecting" | "link_expired" | "signed_out" | "deleted";

export type NoticeCopy = { title: string; description?: string };

/**
 * The app's name isn't known before sign-in (pending-consent keeps only the
 * authorization id), so the connecting notice names it generically until it is.
 */
export const UNKNOWN_APP_NAME = "An app";

export function noticeCopy(notice: AuthNotice, appName: string = UNKNOWN_APP_NAME): NoticeCopy {
  switch (notice) {
    case "confirmed":
      return {
        title: "Your address is confirmed",
        description: "Enter it below to get your code.",
      };
    case "connecting":
      return {
        title: `${appName} wants to connect to your Moduo`,
        description: "Sign in to continue.",
      };
    case "link_expired":
      // One line in the copy table, split at its sentence so the card never truncates it.
      return { title: "That link has expired.", description: "Enter your email for a new code." };
    case "signed_out":
      return { title: "You were signed out on this device." };
    case "deleted":
      return { title: ACCOUNT_DELETED_NOTICE };
  }
}
