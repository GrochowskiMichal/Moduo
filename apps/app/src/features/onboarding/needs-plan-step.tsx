import { useId } from "react";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
} from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";

import { NEEDS_PLAN_COPY } from "./copy";
import { StepBar } from "./step-bar";

type Props = {
  step: number;
  count: number;
  busy?: boolean;
  /** Opens the plans; onboarding is finished either way. */
  onSeePlans: () => void;
  onContinue: () => void;
};

/**
 * O6, "Inviting needs Duo or Team" (AO-6, AC14; call 40a; frame O6 in
 * .design/auth-onboarding/prototypes/round-4.html). In place of Invite for
 * a person whose trial is used and who picked two or a team. Onboarding
 * finishes either way: See plans opens the plans page, and "Continue on my
 * own" opens the app on Free. No trial line, as the frame draws it.
 */
export function NeedsPlanStep({ step, count, busy = false, onSeePlans, onContinue }: Props) {
  const titleId = useId();
  return (
    <AuthCard width="md" data-slot="needs-plan-step" aria-labelledby={titleId}>
      <AuthCardHeader
        mark={false}
        lead={<StepBar step={step} count={count} />}
        title={<span id={titleId}>{NEEDS_PLAN_COPY.title}</span>}
        description={NEEDS_PLAN_COPY.description}
      />
      <AuthCardBody>
        <Button
          type="button"
          // The step opens on its one button; the link is never the focused control.
          autoFocus
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onSeePlans}
        >
          {NEEDS_PLAN_COPY.seePlans}
        </Button>
      </AuthCardBody>
      <AuthCardFooter>
        <button
          type="button"
          disabled={busy}
          onClick={onContinue}
          className="rounded-sm text-xs text-muted-foreground underline decoration-muted-foreground/60 underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          {NEEDS_PLAN_COPY.alone}
        </button>
      </AuthCardFooter>
    </AuthCard>
  );
}
