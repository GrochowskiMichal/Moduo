// The fake engine's reader abilities in the `v4` world (specs/mail-v4.md MV4-3): the
// Lumen kickoff invite (`getInvite`, `rsvp`) in each lab variant, read-ahead
// (`readAhead`), bodies that download only once opened (`pendingBodies`), a failed
// download (`bodyError`) and images that load through Moduo (`imagesProxied`). The
// real engine has `getInvite` and `rsvp` already; the rest are the Mike-lane
// additions logged in the spec's "Engine and server lane".

import type { MailBodyState } from "@contracts/mail";

import type {
  MailInviteInfo,
  MailRsvp,
  MailRsvpScope,
  MailUnsubscribeOutcome,
} from "@/lib/runtime.types.mail-engine";

import type { MailFixtureScenario, ThreadState } from "./fake-engine";
import { V4_PEOPLE, v4Extras } from "./v4-fixture";

/** The invite's conversation in the v4 world. */
export const V4_INVITE_THREAD = "v4:t3";

/** "Google said: try again later." (`rsvpFails`): Calendar's answer couldn't go out. */
export const V4_RSVP_ERROR = "Google said: try again later.";

/** "Couldn't download this email. Google's server timed out." (`bodyError`). */
export const V4_BODY_ERROR = "Google's server timed out.";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** How long an opened body takes to arrive (`pendingBodies`): long enough that a test
 *  sees the far jump's skeleton even while a loaded suite draws the right panel too. */
export const OPEN_FETCH_MS = 150;

export type V4ReaderDeps = {
  scenario: ReadonlySet<MailFixtureScenario>;
  now: () => number;
  threads: () => ThreadState[];
  bodyStates: Map<string, MailBodyState>;
  touched: (threadIds: string[]) => void;
};

const STATUS: Record<MailRsvp, NonNullable<MailInviteInfo["myStatus"]>> = {
  accept: "ACCEPTED",
  maybe: "TENTATIVE",
  decline: "DECLINED",
};

/** The Lumen kickoff as the variant draws it (`#invite`, 2a:invite-*). */
function inviteFor(scenario: ReadonlySet<MailFixtureScenario>, nowMs: number): MailInviteInfo {
  const x = v4Extras(nowMs)[V4_INVITE_THREAD]!.invite!;
  const priya = V4_PEOPLE.priya;
  const info: MailInviteInfo = {
    uid: "lumen-kickoff@lumen.example",
    method: "REQUEST",
    summary: x.title,
    startMs: x.startMs,
    endMs: x.endMs,
    location: x.place,
    organizer: { name: priya.name, email: priya.email },
    myStatus: null,
    canRsvp: true,
    attendees: x.others,
  };
  if (scenario.has("inviteRecurring")) info.recurrence = "Every Thursday from 27 Nov";
  if (scenario.has("inviteAnswered")) {
    info.myStatus = "ACCEPTED";
    info.answeredAtMs = x.startMs - 3 * DAY + 2 * HOUR;
  }
  if (scenario.has("inviteUpdated")) {
    info.previousStartMs = x.startMs;
    info.startMs = x.startMs + HOUR;
    info.endMs = x.endMs + HOUR;
    info.myStatus = "ACCEPTED";
  }
  if (scenario.has("inviteCancelled")) info.method = "CANCEL";
  if (scenario.has("invitePast")) {
    info.startMs = x.startMs - 7 * DAY;
    info.endMs = x.endMs - 7 * DAY;
  }
  return info;
}

/** An update or a cancellation arrives under its own subject, as Google sends them. */
function retitle(t: ThreadState | undefined, scenario: ReadonlySet<MailFixtureScenario>) {
  if (!t) return;
  const prefix = scenario.has("inviteCancelled")
    ? "Cancelled"
    : scenario.has("inviteUpdated")
      ? "Updated"
      : null;
  if (!prefix) return;
  const subject = `${prefix}: Lumen kickoff`;
  t.row.subject = subject;
  for (const m of t.messages) m.subject = subject;
}

/** The reader abilities the fake engine adds in the v4 world. */
export function v4ReaderParts(d: V4ReaderDeps) {
  const byId = (id: string) => d.threads().find((t) => t.row.threadId === id);
  const bodyErrors = new Map<string, string>();
  const answers = new Map<string, { status: MailInviteInfo["myStatus"]; atMs: number }>();
  const fetching = new Set<string>();

  retitle(byId(V4_INVITE_THREAD), d.scenario);
  if (d.scenario.has("bodyError")) {
    bodyErrors.set("v4:t1", V4_BODY_ERROR);
    d.bodyStates.set("v4:t1", "text_only");
    const t1 = byId("v4:t1");
    if (t1) t1.row.pinned = true;
  }
  // Bodies that wait for an open or a read-ahead (AC24's lab): every inbox conversation.
  const onOpen = d.scenario.has("pendingBodies");
  if (onOpen)
    for (const t of d.threads())
      if (t.role === "inbox" && !d.bodyStates.has(t.row.threadId))
        d.bodyStates.set(t.row.threadId, "text_only");

  const land = (ids: string[]) => {
    const got = ids.filter((id) => {
      const pending = d.bodyStates.delete(id);
      const failed = bodyErrors.delete(id);
      return pending || failed;
    });
    if (got.length > 0) d.touched(got);
  };

  return {
    /** MV4-5: the private notes the v4 world starts with ("Your note on this email"). */
    privateNotes() {
      const notes = new Map<string, string>();
      for (const [id, x] of Object.entries(v4Extras(d.now())))
        if (x.privateNote) notes.set(id, x.privateNote);
      return notes;
    },
    /** The message's failed download, if any (the newest message only). */
    bodyError: (threadId: string) => bodyErrors.get(threadId) ?? null,
    /** `pendingBodies`: opening a conversation starts its download, like the real engine. */
    opened(threadId: string) {
      if (!onOpen || !d.bodyStates.has(threadId) || fetching.has(threadId)) return;
      fetching.add(threadId);
      setTimeout(() => {
        fetching.delete(threadId);
        land([threadId]);
      }, OPEN_FETCH_MS);
    },
    async getInvite(threadId: string, _messageId: string): Promise<MailInviteInfo | null> {
      if (threadId !== V4_INVITE_THREAD) return null;
      const info = inviteFor(d.scenario, d.now());
      const answered = answers.get(threadId);
      // An answer after an update answers the new time: it isn't "updated" any more.
      if (!answered) return info;
      return {
        ...info,
        myStatus: answered.status,
        answeredAtMs: answered.atMs,
        previousStartMs: null,
      };
    },
    async rsvp(
      threadId: string,
      _messageId: string,
      answer: MailRsvp,
      _opts?: { scope?: MailRsvpScope },
    ): Promise<void> {
      if (d.scenario.has("rsvpFails")) throw new Error(V4_RSVP_ERROR);
      answers.set(threadId, { status: STATUS[answer], atMs: d.now() });
      d.touched([threadId]);
    },
    async readAhead(threadIds: string[]): Promise<void> {
      land(threadIds);
    },
    /** A newsletter's one-click unsubscribe (the real engine's is MV-8's). */
    async unsubscribe(): Promise<MailUnsubscribeOutcome> {
      return { method: "one_click", done: true, url: null, fellBack: false, error: null };
    },
  };
}
