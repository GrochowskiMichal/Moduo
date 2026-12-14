// A conversation's "Mentioned in" (chat-final call 34): the notes and tasks
// whose text picks this conversation with @. Saving that text writes a plain
// reference link (spine__sync_refs, 20261208202000); the list reads those
// links and shows each item through the reference resolver, so an item the
// reader can't open, or one that was deleted, never shows (the link row alone
// says nothing about the item). Shown in Details under "Linked to".

import { useEffect, useMemo, useState } from "react";

import { GroupHeader } from "@/components/ui/group-header";
import type { EntityLink } from "@/lib/entity-links";
import type { ModuoRuntime } from "@/lib/runtime.types";

import { useReferences } from "../spine/references/context";
import { Reference } from "../spine/references/ui/reference";

/** The item types whose text may pick a conversation with @. */
const MENTIONING_TYPES = new Set(["note", "task"]);

/** The items that mention this conversation, newest first, once each. */
export function conversationMentions(
  links: readonly EntityLink[],
  channelId: string,
): { type: string; id: string }[] {
  const seen = new Set<string>();
  const out: { type: string; id: string }[] = [];
  for (const l of links) {
    if (l.deletedAt || l.relationKind !== "references" || l.origin !== "mention") continue;
    if (l.targetType !== "chat_channel" || l.targetId !== channelId) continue;
    if (!MENTIONING_TYPES.has(l.sourceType)) continue;
    const key = `${l.sourceType}:${l.sourceId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: l.sourceType, id: l.sourceId });
  }
  return out;
}

/** The links into the conversation, read on open and when the window comes back. */
function useConversationLinks(
  runtime: Pick<ModuoRuntime, "spine"> | null,
  workspaceId: string | null,
  channelId: string,
): EntityLink[] {
  const [links, setLinks] = useState<EntityLink[]>([]);
  useEffect(() => {
    setLinks([]);
    if (!runtime || !workspaceId) return;
    let live = true;
    const read = () =>
      runtime.spine
        .listLinks({ workspaceId, entityType: "chat_channel", entityId: channelId })
        .then((rows) => {
          if (live) setLinks(rows);
        })
        .catch(() => {});
    void read();
    window.addEventListener("focus", read);
    return () => {
      live = false;
      window.removeEventListener("focus", read);
    };
  }, [runtime, workspaceId, channelId]);
  return links;
}

export function ConversationMentionedIn({
  runtime,
  workspaceId,
  channelId,
}: {
  runtime: Pick<ModuoRuntime, "spine"> | null;
  workspaceId: string | null;
  channelId: string;
}) {
  const links = useConversationLinks(runtime, workspaceId, channelId);
  const items = useMemo(() => conversationMentions(links, channelId), [links, channelId]);
  const stateOf = useReferences(items);
  // Only what the reader can open: never "Private item" or a tombstone here.
  const shown = items.filter((item) => stateOf(item)?.status === "ready");
  if (shown.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-0.5"
      aria-label="Mentioned in"
      data-slot="details-mentioned-in"
    >
      <GroupHeader as="h3" label="Mentioned in" />
      <ul className="flex flex-col gap-1 px-2">
        {shown.map((item) => (
          <li key={`${item.type}:${item.id}`} className="min-w-0">
            <Reference type={item.type} id={item.id} display="chip" className="max-w-full" />
          </li>
        ))}
      </ul>
    </section>
  );
}
