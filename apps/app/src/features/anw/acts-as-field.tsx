// Acts as (ANW-3; CREW-5, specs/anw-crew.md AC9, C15, prototype frame 3): the
// one choice the OAuth consent screen and the New API key dialog share. A
// list, Me first, then each of my live agents with its face, name and a line
// of role and preset; a paused agent is drawn but can't be picked. Drawn only
// when at least one of my agents can take the binding.

import { useId } from "react";

import { DiAvatar, PersonAvatar } from "../../components/ui/avatar";
import { RadioGroup, RadioGroupTile } from "../../components/ui/radio-group";
import type { DelegatedIdentity } from "../../lib/runtime.types.anw";
import { type ActsAs, agentLine, canBind } from "./my-di";

export function ActsAsField({
  agents,
  me,
  meLine,
  value,
  onChange,
  label = "Acts as",
  hint,
  disabled = false,
}: {
  /** My live agents here (`myAgents`), oldest first. */
  agents: readonly DelegatedIdentity[];
  /** Me, for my avatar on the Me row; null draws the initials-less fallback. */
  me: { id: string; name: string; avatarUrl?: string | null } | null;
  /** The Me row's line ("Changes show as you"). */
  meLine?: string;
  value: ActsAs;
  onChange: (next: ActsAs) => void;
  /** The group's label: "Acts as", or "Acts as in Studio" beside another workspace's. */
  label?: string;
  /** What the choice means here, under it. */
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  if (!agents.some(canBind)) return null;
  return (
    <div className="flex flex-col gap-2">
      <span id={`${id}-label`} className="text-sm font-medium text-foreground">
        {label}
      </span>
      <RadioGroup
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        value={value}
        onValueChange={(next) => onChange(next)}
        disabled={disabled}
        className="gap-2"
      >
        <RadioGroupTile
          value="me"
          aria-label="Me"
          aria-describedby={meLine ? `${id}-me` : undefined}
          selected={value === "me"}
          leading={
            <PersonAvatar
              name={me?.name ?? "Me"}
              id={me?.id}
              src={me?.avatarUrl ?? undefined}
              size="default"
            />
          }
          title="Me"
          line={meLine ? <span id={`${id}-me`}>{meLine}</span> : undefined}
        />
        {agents.map((agent) => (
          <RadioGroupTile
            key={agent.id}
            value={agent.id}
            aria-label={agent.name}
            aria-describedby={`${id}-${agent.id}`}
            disabled={!canBind(agent)}
            selected={value === agent.id}
            leading={
              <DiAvatar
                name={agent.name}
                personId={agent.principalId}
                agent={{ face: agent.face ?? null, color: agent.color ?? null }}
                size="default"
              />
            }
            title={agent.name}
            line={<span id={`${id}-${agent.id}`}>{agentLine(agent)}</span>}
          />
        ))}
      </RadioGroup>
      {hint ? (
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
