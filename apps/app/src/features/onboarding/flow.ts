// Onboarding's rules (AO-5, AO-6; specs/auth-onboarding.md): how many steps
// the bar counts, which step is the last, the trial line on it, and whether
// the last step is Invite (O4) or "Inviting needs Duo or Team" (O6). Pure.

import type { MadeFor } from "@contracts/vocabularies";

import type { TrialAnswer } from "../billing/checkout";
import type { PlanStateAnswer } from "../billing/plan-state";
import { TRIAL_DAYS_NO_CARD } from "../billing/plans";
import { TRIAL_COPY, trialPlanLine } from "./copy";

const DAY_MS = 86_400_000;

/**
 * Steps the bar counts for an answer to "Who's it for?". Before the answer
 * it's four, as frames O1 and O2 draw it. Just me is three: You, Who it's
 * for, What you'll run (O5). Two of us and a team end on Invite (O4), or on
 * O6 when the trial is used: four.
 */
export function stepCount(madeFor: MadeFor | null): number {
  return madeFor === "solo" ? 3 : 4;
}

/** What you'll run is the last step (O5's "Start using Moduo") when the bar counts three. */
export function runIsLast(madeFor: MadeFor | null): boolean {
  return stepCount(madeFor) === 3;
}

/**
 * The last step's trial line (call 15a) from `start-trial`'s answer
 * (AO-S1): a trial started now runs 14 days; one already running counts the
 * days it has left; a used trial is Free; founders, people already paying, a
 * trial not started and a call that failed get no line.
 */
export function trialLine(answer: TrialAnswer | null, now: number = Date.now()): string | null {
  if (!answer) return null;
  if (answer.state === "trial_used") return TRIAL_COPY.free;
  if (answer.started) return trialPlanLine(answer.plan, TRIAL_DAYS_NO_CARD);
  if (answer.state !== "trialing" || !answer.trial_ends_at) return null;
  const ends = Date.parse(answer.trial_ends_at);
  if (!Number.isFinite(ends)) return null;
  return trialPlanLine(answer.plan, Math.ceil((ends - now) / DAY_MS));
}

/**
 * The fourth step for two or a team (AC14): O6, "Inviting needs Duo or
 * Team", when the trial was used before; otherwise Invite (O4). Either
 * answer saying the trial is used counts: start-trial's or the plan read's.
 * Just me has no fourth step.
 */
export function inviteStep(
  madeFor: MadeFor,
  trial: TrialAnswer | null,
  plan: PlanStateAnswer | null,
): "invite" | "needs-plan" | null {
  if (madeFor === "solo") return null;
  if (trial?.state === "trial_used" || plan?.state === "trial_used") return "needs-plan";
  return "invite";
}

/** What Invite may send, from the server's seats (never a client constant). */
export type InviteRoom = {
  /** Addresses that fit; null when there's no limit (founders) or the read failed. */
  free: number | null;
  /** The plan's limit, for the line once the seats are full. */
  limit: number | null;
  teamTrial: boolean;
};

const UNKNOWN_ROOM: InviteRoom = { free: null, limit: null, teamTrial: false };

/**
 * The room the plan read gives. When start-trial says a trial is running on
 * another plan than the read's owner plan, the read is behind (the trial
 * reaches the profile through the Stripe sync a moment later): the room is
 * unknown, and the server's seat check decides. So it is when start-trial
 * didn't answer and the read shows no trial yet.
 */
export function inviteRoom(
  plan: PlanStateAnswer | null,
  trial: TrialAnswer | null = null,
): InviteRoom {
  const seats = plan?.workspace;
  if (!seats || seats.seat_limit === null) return UNKNOWN_ROOM;
  const trialRunning = trial !== null && (trial.started || trial.state === "trialing");
  if (trialRunning && trial.plan !== seats.owner_plan) return UNKNOWN_ROOM;
  // No answer from start-trial and the read hasn't seen a trial yet: it may
  // still be starting, so the read's one seat isn't trusted either.
  if (trial === null && plan?.state === "trial_available") return UNKNOWN_ROOM;
  return {
    free: Math.max(0, seats.seat_limit - seats.seats_used),
    limit: seats.seat_limit,
    teamTrial: seats.trial_seats !== null,
  };
}
