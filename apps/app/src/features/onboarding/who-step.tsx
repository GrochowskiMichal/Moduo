import { MADE_FOR_ANSWERS, type MadeFor } from "@contracts/vocabularies";
import { useEffect, useId, useRef, useState } from "react";

import { AuthCard, AuthCardBody, AuthCardHeader } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupTile } from "@/components/ui/radio-group";

import { MADE_FOR_TILES, WHO_COPY, workspaceNameFor } from "./copy";
import { stepCount } from "./flow";
import { StepBar } from "./step-bar";

export type WhoAnswer = { madeFor: MadeFor; workspaceName: string };

type Props = {
  /** The name from O1: the workspace is "[First name]'s workspace" until typed over. */
  personName: string;
  busy?: boolean;
  /** A failed save, shown under the button. */
  error?: string | null;
  onContinue: (answer: WhoAnswer) => void;
  /** The answer changed: a failed save's line no longer applies. */
  onChange?: () => void;
};

/**
 * O2, Who's it for (AO-5; call 24a, frame O2 in
 * .design/auth-onboarding/prototypes/round-4.html): Just me, Two of us or A
 * team, then the workspace's name. Nothing is picked until the person picks:
 * the answer chooses the trial's plan (call 25a). The bar counts three as soon
 * as the answer makes What you'll run the last step.
 */
export function WhoStep({ personName, busy = false, error, onContinue, onChange }: Props) {
  const [madeFor, setMadeFor] = useState<MadeFor | null>(null);
  const [name, setName] = useState(() => workspaceNameFor(personName));
  const typed = useRef(false);
  const nameId = useId();
  const errorId = useId();
  const titleId = useId();

  // O1's name can arrive after this step mounts (a slow profile read).
  useEffect(() => {
    if (!typed.current) setName(workspaceNameFor(personName));
  }, [personName]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!madeFor || busy) return;
    onContinue({ madeFor, workspaceName: name.trim() || workspaceNameFor(personName) });
  };

  return (
    <AuthCard width="md" data-slot="who-step">
      <AuthCardHeader
        mark={false}
        lead={<StepBar step={2} count={stepCount(madeFor)} />}
        title={<span id={titleId}>{WHO_COPY.title}</span>}
        description={WHO_COPY.description}
      />
      <form onSubmit={submit} noValidate>
        <AuthCardBody>
          <RadioGroup
            aria-labelledby={titleId}
            value={madeFor ?? ""}
            onValueChange={(value) => {
              setMadeFor(value as MadeFor);
              onChange?.();
            }}
            disabled={busy}
            className="grid-cols-3 auto-rows-fr gap-2"
          >
            {MADE_FOR_ANSWERS.map((answer, i) => (
              <RadioGroupTile
                key={answer}
                // The step opens on its question: focus alone picks nothing.
                autoFocus={i === 0}
                value={answer}
                data-made-for={answer}
                selected={madeFor === answer}
                title={MADE_FOR_TILES[answer].title}
                line={MADE_FOR_TILES[answer].line}
              />
            ))}
          </RadioGroup>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={nameId} className="text-xs text-muted-foreground">
              {WHO_COPY.workspaceName}
            </Label>
            <Input
              id={nameId}
              autoComplete="off"
              value={name}
              disabled={busy}
              // The filled-in name is typed over, not added to.
              onFocus={(event) => {
                if (!typed.current) event.currentTarget.select();
              }}
              onChange={(event) => {
                typed.current = true;
                setName(event.target.value);
                onChange?.();
              }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Button
              type="submit"
              disabled={!madeFor || busy}
              aria-busy={busy || undefined}
              aria-describedby={error ? errorId : undefined}
            >
              {WHO_COPY.continue}
            </Button>
            {error ? (
              <p id={errorId} role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        </AuthCardBody>
      </form>
    </AuthCard>
  );
}
