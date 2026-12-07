/**
 * Every word on the invite path I1–I6 (AO-7), from round-4's copy table
 * (.design/auth-onboarding/prototypes/round-4.html, "All the copy"). One place,
 * so join-copy.test.ts can hold the banned words out (AC23) and match the table.
 *
 * Lines not in the table are the agent's (AO-7), marked below: an inviter with no
 * name, an invite the app couldn't read, and a signed-in person on I5 and I6.
 */

export const JOIN_COPY = {
  /** The context card's second line. */
  invitedBy: (inviter: string) => `Invited by ${inviter}`,
  /** I1 */
  signInTitle: (workspace: string) => `Join ${workspace}`,
  signInDescription: "We'll email you a 6-digit code to join.",
  sentToNote: "The invite was sent to this address.",
  /** I1 once the field holds another address (call 8b, 2026-12-08). */
  otherAddressNote: (address: string) =>
    `This invite is for ${address}. Another address won't join the workspace.`,
  /** I1 when the invite couldn't be read (spec edge case: never a blank card). */
  unknownWorkspace: "Moduo",
  /** I3 */
  joinTitle: (workspace: string) => `Join ${workspace}?`,
  joinAsLead: (role: string) => `You'll join as ${article(role)} ${role}, signed in as `,
  joinAsTail: ".",
  join: "Join",
  joining: "Joining",
  notNow: "Not now",
  /** I3 when the invite couldn't be read, signed in. Agent's choice (AO-7). */
  joinUnknownTitle: "Join this workspace?",
  signedInAsLead: "You're signed in as ",
  /** I4 */
  otherAddressTitle: "This invite is for another address",
  otherAddressLead: (inviter: string | null) =>
    inviter ? `${inviter} invited ` : "This invite went to ",
  otherAddressMiddle: ", and you're signed in as ",
  otherAddressTail: ".",
  signInAs: (address: string) => `Sign in as ${address}`,
  toMyWorkspaces: "Go to my workspaces",
  /** Signing out for "Sign in as" failed (kept from TX-7). */
  signOutFailed: "We couldn't sign you out. Try again.",
  /** I5: expired or withdrawn, one screen for both. */
  expiredTitle: "This invite has expired",
  expiredDescription: (inviter: string | null) =>
    `Ask ${inviter ?? "the person who invited you"} to send a new one.`,
  /** I6 */
  usedTitle: "This invite has been used",
  usedDescription: (workspace: string | null) =>
    `It already brought someone into ${workspace ?? "the workspace"}. If that was you, sign in.`,
  signIn: "Sign in to Moduo",
  /** Accept refused for a reason the screens don't name (offline, server). Agent's choice. */
  joinFailed: "We couldn't join you. Try again in a minute.",
  /** A /join link with no invite in it (kept from DF-24, on the card). */
  incompleteTitle: "This invite link is incomplete",
  incompleteDescription: "Ask the person who invited you to send it again.",
} as const;

/** "a member", "an admin": the article for a role's name. */
export function article(word: string): "a" | "an" {
  return /^[aeiou]/i.test(word) ? "an" : "a";
}
