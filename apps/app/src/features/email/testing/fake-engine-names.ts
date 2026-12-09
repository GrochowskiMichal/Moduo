// The fixture engine's lab state names (specs/mail-v3.md MV-0, MV-12; mail-improve.md
// MI-0; mail-v4.md): what `moduo:mail:fixture-scenario` may name for the mail engine.
// Kept apart from fake-engine.ts, which builds the engine and re-exports these.

/** Lab states the fixture can start in (specs/mail-v3.md MV-0, MV-12). */
export const MAIL_FIXTURE_SCENARIOS = [
  "outbox",
  "offline",
  "reconnect",
  "error",
  "firstSync",
  "noAccount",
  "failed",
  "away",
  "followups",
  "bodyFetch",
  "bodyOffline",
  "intro",
  // specs/mail-improve.md MI-0: the Screener with senders waiting, a 200-character subject
  // at the head, and messages that open with a salutation.
  "newSenders",
  "long",
  "salutation",
  // specs/mail-v4.md MV4-2a: the final prototype's world in place of the random mailbox
  // (testing/v4-fixture.ts); the other names still apply on top of it.
  "v4",
  // MV4-2, with `v4`: three more GitHub notifications (`#grouped`) and a clear Personal
  // tab (`#empty`).
  "grouped",
  "clear",
  // MV4-3, with `v4`: the reader's lab states (testing/fake-engine-reader-v4.ts): bodies
  // that download once opened, a failed download, and the invite's variants.
  "pendingBodies",
  "bodyError",
  "inviteNoCal",
  "inviteRecurring",
  "inviteAnswered",
  "inviteUpdated",
  "inviteCancelled",
  "invitePast",
  "rsvpFails",
  // MV4-5, with `v4`: the right panel's lab states (2a:panel-*): Contact loading or
  // failing, a sender with forty open tasks, `t` failing and a task made offline.
  "panelLoading",
  "panelError",
  "panelLong",
  "taskFails",
  "taskOffline",
  // MV4-6 (v4): Set aside's lab states (2a:aside-*).
  "asideEmpty",
  "asideLong",
  "asideLoading",
  // MV4-7 (v4): a reply you scheduled went out late (`#sent-late`).
  "sentLate",
  // MV4-8 (v4): search's lab states: 2,000 results ("invoice"), results that stop at two
  // while it searches, and the files the Files filter lists (86 of them).
  "searchLong",
  "searchLoading",
  "searchFiles",
  // MV4-9 (v4): Recently seen with Dana's and Stripe's conversations Done (`#recent`),
  // Northwind's older history coming in (2a:places-backfill), and more newsletter
  // senders for Subscriptions (`#subscriptions`).
  "recent",
  "backfill",
  "subscriptions",
  // MV4-10 (v4): Discuss in chat's first post fails (2a:sheets-postfail); Assign's Undo
  // can't take the task back.
  "postFails",
  "undoFails",
  // MV4-11 (v4): Claude's twelve since 9:00 (`#agents`), the same with one conversation you
  // moved after it asked, and four requests made while the computer was off.
  "agents",
  "agentsMoved",
  "agentsOff",
  // Call 164 (v4): Marco's invoice from a lookalike address, which the reader warns about.
  "senderWarning",
  // Call 162 (v4): Northwind's first sync ends with 620 older emails in its Inbox, so the
  // "Mark everything older than a week Done?" offer shows.
  "zeroOffer",
] as const;
export type MailFixtureScenario = (typeof MAIL_FIXTURE_SCENARIOS)[number];

export function isMailFixtureScenario(v: string): v is MailFixtureScenario {
  return (MAIL_FIXTURE_SCENARIOS as readonly string[]).includes(v);
}
