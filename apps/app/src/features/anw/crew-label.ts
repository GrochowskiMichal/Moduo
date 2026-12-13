/**
 * How an agent reads in the app (CREW-3, specs/anw-crew.md AC7, C5): a live
 * agent is "Kestrel · Mike" (its name, then its person's first name, muted
 * where it's drawn), or "Kestrel" alone where the person is already named or
 * space is tight. A removed or unknown agent keeps the label stored with the
 * row, with no person. Pure: `useCrew()` (di-names.ts) builds the crew.
 */

import type { DiColor, DiFace } from "@contracts/vocabularies";

import type { DelegatedIdentity } from "../../lib/runtime.types.anw";

/** One live agent as the app draws it. */
export type CrewAgent = {
  id: string;
  name: string;
  face: DiFace | null;
  /** Null takes its person's colour. */
  color: DiColor | null;
  personId: string;
  /** Its person's first name; null when the app can't name them. */
  person: string | null;
};

/** The workspace's live agents by id. */
export type Crew = { agent(id: string | null | undefined): CrewAgent | undefined };

/** No agents (ANW off, still reading): every label is the stored one. */
export const NO_CREW: Crew = { agent: () => undefined };

const firstName = (full: string | null | undefined): string | null =>
  full?.trim().split(/\s+/)[0] || null;

/** The crew from the workspace's D.I.s; a revoked one isn't live. */
export function makeCrew(
  dis: readonly DelegatedIdentity[],
  personName: (userId: string) => string | null | undefined,
): Crew {
  const byId = new Map<string, CrewAgent>();
  for (const d of dis) {
    if (d.state === "revoked") continue;
    byId.set(d.id, {
      id: d.id,
      name: d.name,
      face: d.face ?? null,
      color: d.color ?? null,
      personId: d.principalId,
      person: firstName(personName(d.principalId)),
    });
  }
  return { agent: (id) => (id ? byId.get(id) : undefined) };
}

type LabelOptions = {
  /** "Kestrel" alone: the person is already named, or space is tight. */
  short?: boolean;
  /** When the row stores no label either. */
  fallback?: string;
};

/** The label's name and its (muted) person, null for the short form or a removed agent. */
export function crewLabelParts(
  crew: Crew | null | undefined,
  diId: string | null | undefined,
  stored: string | null | undefined,
  options: LabelOptions = {},
): { name: string; person: string | null } {
  const agent = crew?.agent(diId);
  if (!agent) return { name: stored?.trim() || options.fallback || "An agent", person: null };
  return { name: agent.name, person: options.short ? null : agent.person };
}

/** "Kestrel · Mike", "Kestrel" (short), or the stored label of a removed agent. */
export function crewLabel(
  crew: Crew | null | undefined,
  diId: string | null | undefined,
  stored: string | null | undefined,
  options: LabelOptions = {},
): string {
  const { name, person } = crewLabelParts(crew, diId, stored, options);
  return person ? `${name} · ${person}` : name;
}
