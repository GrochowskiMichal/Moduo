// Who a message is by, in words (CV-21, ANW-3): pure, and light, so Home's
// Catch up widget can name people without drawing the stream's rows (which
// would put them in the first-load bundle). `./rows.tsx` re-exports these.

import { type Crew, crewLabel } from "../../anw/crew-label";
import type { ChatMessage, ChatPerson } from "../model";

/**
 * A post through a key (CV-21) is its creator's: "Alex via CI key". Not one
 * through a key bound to a D.I. (`viaDi`): that one is the D.I.'s.
 */
export function viaKey(m: Pick<ChatMessage, "authorKind" | "authorId" | "diId">): boolean {
  return m.authorKind === "api_key" && !!m.authorId && !m.diId;
}

/**
 * A post through a key bound to a D.I. (ANW-3): it reads as the D.I.
 * ("D.I. Mike", its `authorLabel`) with the round "D.I." avatar, never as the
 * person.
 */
export function viaDi(m: Pick<ChatMessage, "diId">): boolean {
  return !!m.diId;
}

/**
 * The name a message reads under. A D.I.'s post is its agent's: "Kestrel ·
 * Mike" when the crew knows it (CREW-3), else the label stored with the post.
 */
export function authorName(m: ChatMessage, person: ChatPerson | undefined, crew?: Crew): string {
  if (viaDi(m)) return crewLabel(crew, m.diId, m.authorLabel, { fallback: "A D.I." });
  if (viaKey(m)) return `${person?.name ?? "Former member"} via ${m.authorLabel ?? "an app"}`;
  // v1's app posts have no person: the app's name alone.
  if (m.authorKind === "api_key") return m.authorLabel ?? "An app";
  return person?.name ?? "Former member";
}

/** A person's first name ("You" for yourself), for the chain lines. */
export function firstName(
  id: string | null,
  selfId: string | null,
  personOf: (id: string) => ChatPerson | undefined,
): string {
  if (!id) return "Someone";
  if (id === selfId) return "You";
  const name = personOf(id)?.name ?? "Former member";
  return name.split(/\s+/)[0] || name;
}
