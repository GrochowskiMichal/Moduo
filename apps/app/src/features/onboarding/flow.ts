// Onboarding's rules (AO-5, specs/auth-onboarding.md): how many steps the bar
// counts, which step is the last, and the trial line on it. Pure, so the
// interim states while AO-6 is pending live in one place.

import type { MadeFor } from "@contracts/vocabularies";

import type { TrialAnswer } from "../billing/checkout";
import { TRIAL_DAYS_NO_CARD } from "../billing/plans";
import { TRIAL_COPY, trialPlanLine } from "./copy";

const DAY_MS = 86_400_000;

/**
 * Steps the bar counts for an answer to "Who's it for?". Before the answer
 * it's four, as frames O1 and O2 draw it. Just me is three: You, Who it's
 * for, What you'll run (O5). Two of us and a team gain Invite (O4) with
 * AO-6; until then they end on What you'll run like just me (the spec's
 * interim states), so AO-6 changes this one line.
 */
export function stepCount(madeFor: MadeFor | null): number {
  if (!madeFor) return 4;
  return 3;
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
