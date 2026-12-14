/**
 * Wherever an agent acted (CREW-3, specs/anw-crew.md AC7): its face in its
 * colour, and "Kestrel · Mike" with the person muted (C5). Without a `diId`
 * (or `di`, for a D.I.'s row that stores no id) the avatar is the person's
 * own, so a caller swaps `PersonAvatar` for this and passes the row's D.I.
 * id. A removed or unknown agent falls back to the person-colour "D.I."
 * avatar and the label stored with the row.
 */

import { DiAvatar, PersonAvatar, type PersonAvatarProps } from "@/components/ui/avatar";

import { type Crew, crewLabelParts } from "./crew-label";
import { useCrew } from "./di-names";

export function AgentAvatar({
  diId,
  di = false,
  name,
  id,
  src,
  ...props
}: PersonAvatarProps & {
  /** The D.I. that acted; null or undefined for a person's own row. */
  diId?: string | null;
}) {
  const crew = useCrew();
  if (!diId && !di) return <PersonAvatar name={name} id={id} src={src} {...props} />;
  const agent = crew.agent(diId);
  return (
    <DiAvatar
      name={name ?? agent?.name ?? "D.I."}
      personId={agent?.personId ?? id}
      agent={agent ?? null}
      {...props}
    />
  );
}

/** "Kestrel" then " · Mike" in the muted colour; a removed agent's stored label alone. */
export function AgentName({
  crew,
  diId,
  stored,
  short,
}: {
  crew: Crew;
  diId: string | null | undefined;
  stored: string | null | undefined;
  short?: boolean;
}) {
  const { name, person } = crewLabelParts(crew, diId, stored, { short, fallback: "A D.I." });
  return (
    <>
      {name}
      {/* The space sits outside the span, so the accessible name keeps it ("Kestrel · Mike"). */}
      {person ? (
        <>
          {" "}
          <span className="font-normal text-muted-foreground">· {person}</span>
        </>
      ) : null}
    </>
  );
}
