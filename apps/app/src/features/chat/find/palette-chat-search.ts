// The search half of ⌘K's Chat filters (CF-9): resolve the typed names, then
// ask Chat's own search. Loaded on demand by `usePaletteChatFilters`, so ⌘K's
// first load carries none of it.

import type { SearchAllRow } from "@contracts/search";

import type { ChatConversationFound, ChatPerson, ChatRuntime, ChatSearchHit } from "../model";
import { authorOf } from "./author";
import { hasSearchableWords } from "./model";
import { readTypedFilters } from "./typed-filters";

/** At most this many messages (the server's page). */
const LIMIT = 50;

export type PaletteMember = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  removedAt: string | null;
};

/** The workspace's members as Chat's people (as Chat's page reads them). */
export function membersAsPeople(members: readonly PaletteMember[]): ChatPerson[] {
  return members
    .filter((m) => m.isActive && !m.removedAt)
    .map((m) => ({
      userId: m.userId,
      name: m.displayName?.trim() || "Member",
      avatarUrl: m.avatarUrl,
      role: "member",
      readOnly: false,
      former: false,
    }));
}

/** The names typed after `in:` (to look those conversations up by name). */
export function typedConversationNames(query: string): string[] {
  const out: string[] = [];
  for (const m of query.matchAll(/(^|\s)in:(?:"([^"]*)"?|(\S*))/gi)) {
    const name = (m[2] ?? m[3] ?? "").replace(/^[#@]/, "").trim();
    if (name) out.push(name);
  }
  return out;
}

/** A found conversation as the In filter reads it: a channel's name, a DM's people. */
export function foundLabel(c: ChatConversationFound, nameOf: (id: string) => string): string {
  return c.kind === "channel"
    ? (c.name ?? "")
    : c.people.map(nameOf).join(", ") || "Direct message";
}

/** A Chat hit as one of ⌘K's Messages rows (who said it, where, the marked words). */
export function hitAsRow(
  hit: ChatSearchHit,
  personOf: (id: string) => ChatPerson | undefined,
  total: number,
): SearchAllRow {
  return {
    entity_type: "chat_message",
    entity_id: hit.messageId,
    title: authorOf(hit, personOf),
    context: hit.channelName ?? "Direct message",
    snippet: hit.snippet,
    icon: null,
    match: "body",
    rank: 0.4,
    updated_at: hit.createdAt,
    archived: false,
    score: 0.4,
    type_total: total,
    top: false,
  } as SearchAllRow;
}

/**
 * Resolve the typed names, then ask Chat's search. `resolved`: every token
 * named one Chat person or conversation; no rows when a name or the words
 * don't hold.
 */
export async function findChatRows(
  chat: ChatRuntime,
  workspaceId: string,
  query: string,
  people: readonly ChatPerson[],
  selfId: string | null,
): Promise<{ rows: SearchAllRow[]; resolved: boolean }> {
  const byId = new Map(people.map((p) => [p.userId, p]));
  const personOf = (uid: string) => byId.get(uid);
  const found = await Promise.all(
    typedConversationNames(query).map((name) =>
      chat.findConversations({ workspaceId, query: name, limit: 8 }),
    ),
  );
  const nameOf = (uid: string) => personOf(uid)?.name ?? "Former member";
  const seen = new Set<string>();
  const conversations = found
    .flatMap((r) => (r.error ? [] : r.data))
    .filter((c) => !seen.has(c.channelId) && seen.add(c.channelId))
    .map((c) => ({ id: c.channelId, label: foundLabel(c, nameOf) }));
  const read = readTypedFilters(query, { people, conversations, selfId });
  const resolved = read.typed && !read.problem;
  if (!resolved || !hasSearchableWords(read.words)) return { rows: [], resolved };
  const res = await chat.search({
    workspaceId,
    query: read.words,
    fromId: read.filters.from ?? null,
    channelId: read.filters.in ?? null,
    hasFile: read.filters.file === "1",
    limit: LIMIT,
  });
  if (res.error) return { rows: [], resolved };
  return { rows: res.data.map((hit) => hitAsRow(hit, personOf, res.data.length)), resolved };
}
