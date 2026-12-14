// The fixture engine's lab states (specs/mail-v3.md MV-0, MV-12; mail-improve.md MI-0;
// mail-v4.md MV4-2a): what each `moduo:mail:fixture-scenario` name does to the mailbox
// once it is loaded. Split out of fake-engine.ts, which builds the engine itself.

import type { MailOpKind, MailSyncState } from "@contracts/mail";

import type { MailThread } from "@/lib/runtime.types.mail-engine";

import type { FakeMailEngine, MailFixtureScenario, PendingOp, ThreadState } from "./fake-engine";
import {
  V4_LONG_SUBJECT_ROW,
  v4AsideLongStates,
  v4LongSenders,
  v4Outbox,
  v4ScenarioMessages,
} from "./v4-fixture";

export type ScenarioDeps = {
  engine: FakeMailEngine;
  threads: () => ThreadState[];
  now: () => number;
  accounts: string[];
  bodyStates: Map<string, MailThread["messages"][number]["bodyState"]>;
  addFailed: (op: PendingOp) => void;
  /** An op saved on this computer, not yet on the server (the offline line's "waiting"). */
  addPending: (op: PendingOp) => void;
  nextOpId: () => string;
  /** Drops every thread, or all but those `keep` returns true for. */
  dropThreads: (keep?: (t: ThreadState) => boolean) => void;
};

const DAY_MS = 86_400_000;

/** Each lab state in the order it applies; each is independent. */
const STEPS: [MailFixtureScenario, (d: ScenarioDeps, v4: boolean) => void][] = [
  ["failed", (d) => scenarioFailed(d)],
  [
    "away",
    (d) => {
      for (const t of personalThreads(d).slice(0, 3)) t.row.snoozedUntilMs = d.now() - 3_600_000;
    },
  ],
  [
    "followups",
    (d) => {
      const t = personalThreads(d)[0];
      if (t) t.row.followUpAtMs = d.now() - 7 * DAY_MS;
    },
  ],
  ["bodyFetch", (d) => scenarioBody(d, "text_only")],
  ["bodyOffline", (d) => scenarioBody(d, "none")],
  ["intro", (d) => scenarioIntro(d)],
  [
    "newSenders",
    (d, v4) => {
      // v4: Jonas already waits; Inês joins him, as `#new-senders` draws them.
      if (v4) markNewSender(d, "v4:t7");
      else for (const t of personalThreads(d).slice(3, 6)) t.newSender = true;
    },
  ],
  ["long", (d, v4) => (v4 ? scenarioLongV4(d) : scenarioLong(d))],
  // MV4-2: `#empty`, Personal and Newsletters cleared; the Fjordline tab keeps a notice.
  ["clear", (d, v4) => (v4 ? scenarioClearV4(d) : undefined)],
  ["salutation", (d) => scenarioSalutation(d)],
  // MV4-6: Set aside empty (its three leave the mailbox) or 25 long.
  ["asideEmpty", (d, v4) => (v4 ? d.dropThreads((t) => t.row.setAsideAtMs == null) : undefined)],
  ["asideLong", (d, v4) => (v4 ? scenarioAsideLong(d) : undefined)],
  // MV4-7: `#sent-late`, the invoice reply to Marco went out at 9:40, due at 9:00.
  ["sentLate", (d, v4) => (v4 ? scenarioSentLate(d) : undefined)],
];

/** `#sent-late`: the computer slept through 9:00, so the reply went when it woke. */
function scenarioSentLate(d: ScenarioDeps) {
  const t = d.threads().find((x) => x.row.threadId === "v4:se1");
  const sent = t?.messages.reduce((a, b) => (b.dateMs > a.dateMs ? b : a));
  if (!t || !sent) return;
  const day = new Date(sent.dateMs);
  const due = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0).getTime();
  t.row.sentLate = { scheduledForMs: due, sentAtMs: sent.dateMs, why: "asleep" };
}

/** 2a:aside-long: the delivered conversations join the frame's three in Set aside. */
function scenarioAsideLong(d: ScenarioDeps) {
  const at = new Map(v4AsideLongStates(d.now()).map((s) => [s.threadId, s.setAsideAtMs]));
  for (const t of d.threads()) {
    const when = at.get(t.row.threadId);
    if (when !== undefined) t.row.setAsideAtMs = when;
  }
}

/** Puts the fixture in the lab states MV-12 needs; each is independent. */
export function applyScenario(scenario: Set<MailFixtureScenario>, d: ScenarioDeps) {
  const v4 = scenario.has("v4");
  // MV4-2: the conversations a v4 lab state adds (`grouped`, `clear`, `long`).
  if (v4) for (const m of v4ScenarioMessages(d.now(), scenario)) d.engine.deliver(m);
  scenarioAccounts(scenario, d);
  for (const [name, run] of STEPS) if (scenario.has(name)) run(d, v4);
}

function markNewSender(d: ScenarioDeps, threadId: string) {
  const t = d.threads().find((x) => x.row.threadId === threadId);
  if (t) t.newSender = true;
}

/** v4 `#long`: the 30-message conversation comes back to the top of Personal, unread,
 *  under its 120-character subject. */
function scenarioLongV4(d: ScenarioDeps) {
  const t = d.threads().find((x) => x.row.threadId === "v4:x1");
  if (!t) return;
  t.role = "inbox";
  t.row.unread = true;
  t.row.subject = V4_LONG_SUBJECT_ROW;
  t.row.senders = v4LongSenders();
}

/** v4 `#empty`: Personal and Newsletters are clear (Done); Notifications stay. */
function scenarioClearV4(d: ScenarioDeps) {
  for (const t of d.threads())
    if (t.role === "inbox" && (t.row.tab === "personal" || t.row.tab === "newsletters"))
      t.role = "archive";
}

/** A 200-character subject heads Personal (the failed-line and title wrap states). */
function scenarioLong(d: ScenarioDeps) {
  const t = personalThreads(d)[0];
  if (!t) return;
  headTheList(t);
  const subject =
    "Hale & Co renewal: the revised pilot agreement, the security questionnaire answers, the updated pricing for the second year and the onboarding plan for the regional teams, final v3";
  t.row.subject = subject.padEnd(200, ".");
}

/**
 * The head thread's messages open with "Hi Robin," as people write them; the snippet is
 * what the engine reads at read time (specs/mail-improve.md §4: salutations skipped, a
 * salutation-only message falls back to the subject).
 */
function scenarioSalutation(d: ScenarioDeps) {
  const t = personalThreads(d).find((x) => x.messages.length >= 2);
  if (!t) return;
  headTheList(t);
  const sorted = [...t.messages].sort((a, b) => a.dateMs - b.dateMs);
  sorted.forEach((m, i) => {
    if (i === 1) {
      m.bodyText = "Hi Robin,";
      m.snippet = m.subject;
      return;
    }
    const line = "Following up on today's call: can we lock the pilot dates this week?";
    m.bodyText = `Hi Robin,\n\n${line}\n\nBest,\nJonas`;
    m.snippet = line;
  });
  t.row.snippet = sorted.at(-1)!.snippet;
}

const personalThreads = (d: ScenarioDeps) =>
  d
    .threads()
    .filter((t) => t.role === "inbox" && t.row.tab === "personal" && !t.row.snoozedUntilMs);

function scenarioAccounts(scenario: Set<MailFixtureScenario>, d: ScenarioDeps) {
  const v4 = scenario.has("v4");
  if (scenario.has("outbox")) scenarioOutbox(d, v4);
  // First run offline (2a:first-offline) has no account to queue anything from.
  if (scenario.has("offline")) scenarioOffline(d, v4 && !scenario.has("noAccount"));
  if (scenario.has("firstSync")) scenarioFirstSync(d, v4);
  if (scenario.has("zeroOffer")) scenarioZeroOffer(d);
  scenarioBroken(scenario, d, v4);
}

function setAll(d: ScenarioDeps, syncState: MailSyncState) {
  for (const id of d.accounts) d.engine.setAccountState(id, { syncState });
}

function scenarioOutbox(d: ScenarioDeps, v4: boolean) {
  // v4 `#outbox`: the two scheduled replies (their times are in v4Extras).
  if (v4) for (const o of v4Outbox(d.now())) d.engine.queueOutbox(o);
  else
    d.engine.queueOutbox({
      accountId: d.accounts[0] ?? "acc-gmail",
      subject: "Pilot terms, signed",
      to: ["ana@acme.test"],
    });
}

function scenarioOffline(d: ScenarioDeps, v4: boolean) {
  setAll(d, "offline");
  if (v4) offlineWaitingV4(d);
}

/** 2a:aside-offline: Sam's reply on Set aside waits in the Outbox. */
function asideReplyWaiting(d: ScenarioDeps) {
  const t = d.threads().find((x) => x.row.threadId === "v4:a1");
  if (t) t.row.outboxState = "pending";
}

/** v4 `#offline`: a reply waits in the Outbox and a Done waits on this computer. */
function offlineWaitingV4(d: ScenarioDeps) {
  const [reply] = v4Outbox(d.now());
  if (reply) {
    const { sendAtMs: _at, ...queued } = reply;
    d.engine.queueOutbox(queued);
  }
  asideReplyWaiting(d);
  const t = d.threads().find((x) => x.row.threadId === "v4:se2") ?? d.threads()[0];
  if (!t) return;
  d.addPending({
    record: {
      opId: d.nextOpId(),
      kind: "done",
      threadIds: [t.row.threadId],
      state: "pending",
      attempts: 0,
      lastError: null,
      createdAtMs: d.now() - 60_000,
      subject: t.row.subject,
    },
    before: new Map([[t.row.threadId, { row: { ...t.row }, role: t.role }]]),
    notBeforeMs: Number.MAX_SAFE_INTEGER,
  });
}

/** The first sync before its newest mail lands: no threads yet, skeleton rows. v4
 *  `#first-sync`: the three newest Personal rows have arrived, the rest still come. */
function scenarioFirstSync(d: ScenarioDeps, v4: boolean) {
  setAll(d, "first_sync");
  if (v4) d.dropThreads((t) => ["v4:t1", "v4:t2", "v4:t3"].includes(t.row.threadId));
  else d.dropThreads();
}

/** Call 162: Northwind is in its first sync on load and done 1.5 s later, so Mail sees a
 *  newly connected account's first sync end (the offer needs both). */
function scenarioZeroOffer(d: ScenarioDeps) {
  const [first] = d.accounts;
  if (!first) return;
  d.engine.setAccountState(first, { syncState: "first_sync" });
  setTimeout(() => d.engine.setAccountState(first, { syncState: "idle" }), 1500);
}

/** `reconnect` and `error`: v4 has two accounts; its frames break Northwind Studio, the first. */
function scenarioBroken(scenario: Set<MailFixtureScenario>, d: ScenarioDeps, v4: boolean) {
  const [first, second, third] = d.accounts;
  const reconnectAt = v4 ? first : second;
  const errorAt = v4 ? first : third;
  if (scenario.has("reconnect") && reconnectAt)
    d.engine.setAccountState(reconnectAt, { syncState: "reconnect", lastError: "invalid_grant" });
  if (scenario.has("error") && errorAt)
    d.engine.setAccountState(errorAt, {
      syncState: "error",
      lastError: "The server didn't answer in 30 seconds",
    });
}

function scenarioFailed(d: ScenarioDeps) {
  const [a, b] = personalThreads(d);
  const kinds: [ThreadState | undefined, MailOpKind, string][] = [
    [a, "done", "The folder is read-only on the server"],
    [b, "move", "The server didn't answer in 30 seconds"],
  ];
  for (const [t, kind, cause] of kinds) {
    if (!t) continue;
    d.addFailed({
      record: {
        opId: d.nextOpId(),
        kind,
        threadIds: [t.row.threadId],
        state: "failed",
        attempts: 3,
        lastError: cause,
        createdAtMs: d.now() - 60_000,
        subject: t.row.subject,
      },
      before: new Map([[t.row.threadId, { row: { ...t.row }, role: t.role }]]),
      notBeforeMs: d.now(),
    });
  }
}

/** The newest Personal thread becomes an introduction: Priya wrote last and put Dana in Cc. */
function scenarioIntro(d: ScenarioDeps) {
  const t = personalThreads(d)[0];
  const newest = t?.messages.reduce((a, b) => (b.dateMs > a.dateMs ? b : a));
  if (!t || !newest) return;
  headTheList(t);
  newest.fromName = "Priya Shah";
  newest.fromEmail = "priya@northzone.test";
  newest.cc = ["dana@acme.test"];
}

/** Pinned, the newest Personal thread heads the list above the other pins: the row a lab
 *  state opens first. */
function headTheList(t: ThreadState) {
  t.row.pinned = true;
}

function scenarioBody(d: ScenarioDeps, state: "text_only" | "none") {
  const t = personalThreads(d)[0];
  if (!t) return;
  headTheList(t);
  d.bodyStates.set(t.row.threadId, state);
  if (state === "none") d.engine.setAccountState(t.row.accountId, { syncState: "offline" });
}
