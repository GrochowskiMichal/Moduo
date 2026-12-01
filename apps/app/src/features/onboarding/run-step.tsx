import { type MadeFor, TASKS_ROLES, type TasksRole } from "@contracts/vocabularies";
import { useId, useState } from "react";

import {
  AuthCard,
  AuthCardBody,
  AuthCardFooter,
  AuthCardHeader,
} from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupTile } from "@/components/ui/radio-group";

import { ROLE_TILES, RUN_COPY } from "./copy";
import { StepBar } from "./step-bar";

type Props = {
  /** Who it's for (O2): the tiles' words follow it (call 34a). */
  madeFor: MadeFor;
  step: number;
  count: number;
  /** The last step (O5): the button reads "Start using Moduo" and the trial line shows. */
  last: boolean;
  /** The trial line (call 15a), on the last step only; null for none. */
  trialLine?: string | null;
  busy?: boolean;
  /** The role picked, or null for "Something else" (neutral defaults). */
  onFinish: (role: TasksRole | null) => void;
};

/**
 * O3, What you'll run, and O5, its last-step form for just me (AO-5; calls
 * 28a, 34a; frames O3 and O5 in .design/auth-onboarding/prototypes/round-4.html).
 * Six tiles of one height in every column, worded by who it's for, then
 * "Something else" as a link under the button, never the focused control.
 */
export function RunStep({ madeFor, step, count, last, trialLine, busy = false, onFinish }: Props) {
  const [role, setRole] = useState<TasksRole | null>(null);
  const titleId = useId();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!role || busy) return;
    onFinish(role);
  };

  return (
    <AuthCard width="md" data-slot="run-step">
      <AuthCardHeader
        mark={false}
        lead={<StepBar step={step} count={count} />}
        title={<span id={titleId}>{RUN_COPY.title}</span>}
        description={RUN_COPY.description}
      />
      <form onSubmit={submit} noValidate>
        <AuthCardBody>
          <RadioGroup
            aria-labelledby={titleId}
            value={role ?? ""}
            onValueChange={(value) => setRole(value as TasksRole)}
            disabled={busy}
            className="grid-cols-2 auto-rows-fr gap-2"
          >
            {TASKS_ROLES.map((r, i) => (
              <RadioGroupTile
                key={r}
                // The step opens on its question: focus alone picks nothing.
                autoFocus={i === 0}
                value={r}
                data-role={r}
                selected={role === r}
                title={ROLE_TILES[r][madeFor].title}
                line={ROLE_TILES[r][madeFor].line}
              />
            ))}
          </RadioGroup>
          <Button type="submit" disabled={!role || busy} aria-busy={busy || undefined}>
            {last ? RUN_COPY.start : RUN_COPY.continue}
          </Button>
        </AuthCardBody>
      </form>
      <AuthCardFooter>
        <button
          type="button"
          disabled={busy}
          onClick={() => onFinish(null)}
          className="rounded-sm text-xs text-muted-foreground underline decoration-muted-foreground/60 underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
        >
          {RUN_COPY.somethingElse}
        </button>
        {last && trialLine ? (
          <p data-slot="trial-line" className="text-xs text-subtle-foreground">
            {trialLine}
          </p>
        ) : null}
      </AuthCardFooter>
    </AuthCard>
  );
}
