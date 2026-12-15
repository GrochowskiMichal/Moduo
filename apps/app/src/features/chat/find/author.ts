// Who a search hit reads as, shared by Chat's Search and ⌘K's Messages. A leaf
// module: ⌘K is in the first load, Chat's Search view is not.

import { type Crew, crewLabel } from "../../anw/crew-label";
import type { ChatPerson, ChatSearchHit } from "../model";

export function authorOf(
  hit: ChatSearchHit,
  personOf: (id: string) => ChatPerson | undefined,
  crew?: Crew,
) {
  // A D.I.'s post (ANW-3) is its agent's, "Kestrel · Mike" (CREW-3), as in the stream.
  if (hit.diId) return crewLabel(crew, hit.diId, hit.authorLabel, { fallback: "A D.I." });
  const person = (hit.authorId ? personOf(hit.authorId)?.name : null) ?? "Former member";
  // A post through a key is its creator's (CV-21); v1's app posts name the app alone.
  if (hit.authorLabel) return hit.authorId ? `${person} via ${hit.authorLabel}` : hit.authorLabel;
  return person;
}
