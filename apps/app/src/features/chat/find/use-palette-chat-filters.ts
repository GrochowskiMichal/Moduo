// ⌘K's Messages with Chat's typed filters (CF-9, chat-final call 15). The
// app-wide `search_all` takes no Chat filters, so when the query holds
// `from:`, `in:` or `has:file` that name Chat's people or conversations, ⌘K
// asks Chat's own search (`chat_search`, the same rules as Chat's Search) for
// its Messages and shows those alone: the filters are a message's. Mail reads
// the same operators, so the Email chip never switches, and All switches only
// once the tokens resolve in Chat (`paletteChatMode`). "See all in Chat"
// carries the query. Days you pick have no typed form, so they stay in Chat's
// Search.

import type { SearchAllRow } from "@contracts/search";
import { useEffect, useRef, useState } from "react";

import type { ChatConversationFound, ChatPerson, ChatRuntime, ChatSearchHit } from "../model";
import { authorOf } from "./author";
import { hasSearchableWords } from "./model";
import { readTypedFilters } from "./typed-filters";

const DEBOUNCE_MS = 150;
/** At most this many messages (the server's page). */
const LIMIT = 50;

/** Whether a query holds a Chat filter token with a value (`from:x`, `in:x`, `has:x`). */
export function hasChatFilterToken(query: string): boolean {
  return /(^|\s)(from|in|has):("[^"]+|[^\s"]+)/i.test(query);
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

export type PaletteChatFilters = {
  /** Chat's filters hold for this query: ⌘K shows these Messages alone. */
  active: boolean;
  rows: SearchAllRow[];
  searching: boolean;
};

/**
 * When the typed tokens are Chat's. Mail's ⌘K reads `from:`, `in:` and `has:`
 * too (MR-13), and prose can hold "in:", so: on the Chat chip always; with All
 * only once every token names a Chat person or conversation; on any other
 * chip (Email) never.
 */
export type PaletteChatMode = "always" | "resolved" | "off";

export function paletteChatMode(chip: string): PaletteChatMode {
  if (chip === "chat") return "always";
  return chip === "all" ? "resolved" : "off";
}

type Found = { query: string; rows: SearchAllRow[]; resolved: boolean };

const IDLE: PaletteChatFilters = { active: false, rows: [], searching: false };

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

export function usePaletteChatFilters(args: {
  chat: ChatRuntime | null;
  workspaceId: string | null;
  query: string;
  open: boolean;
  /** Chat is reachable for this person. */
  enabled: boolean;
  /** The palette's chip now (see `paletteChatMode`). */
  chip: string;
  /** The workspace's members (the From names). */
  members: readonly PaletteMember[];
  selfId: string | null;
}): PaletteChatFilters {
  const { chat, workspaceId, query, open, enabled, members, selfId } = args;
  const mode = paletteChatMode(args.chip);
  const asked = open && enabled && mode !== "off" && hasChatFilterToken(query);
  const [found, setFound] = useState<Found | null>(null);
  const req = useRef(0);
  // A host without members (a test double) reads as nobody. The list may be a
  // new array each render: the search keys on the names, not the array.
  const people = membersAsPeople(members ?? []);
  const peopleKey = JSON.stringify(people.map((p) => [p.userId, p.name]));
  const peopleRef = useRef(people);
  peopleRef.current = people;

  useEffect(() => {
    const id = ++req.current;
    if (!asked || !chat || !workspaceId) {
      setFound((f) => (f === null ? f : null));
      return;
    }
    const timer = setTimeout(() => {
      void (async () => {
        const list = peopleRef.current;
        const byId = new Map(list.map((p) => [p.userId, p]));
        const answer = await findRows(chat, workspaceId, query, list, selfId, (uid) =>
          byId.get(uid),
        );
        if (id === req.current) setFound({ query, ...answer });
      })();
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [asked, chat, workspaceId, query, peopleKey, selfId]);

  if (!asked) return IDLE;
  const current = found?.query === query ? found : null;
  // With All, ⌘K stays itself until the tokens are known to be Chat's.
  if (mode === "resolved" && !current?.resolved) return IDLE;
  return { active: true, rows: current?.rows ?? [], searching: current === null };
}

/** Resolve the typed names, then ask Chat's search; [] when a name or the words don't hold. */
async function findRows(
  chat: ChatRuntime,
  workspaceId: string,
  query: string,
  people: readonly ChatPerson[],
  selfId: string | null,
  personOf: (id: string) => ChatPerson | undefined,
): Promise<Omit<Found, "query">> {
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
