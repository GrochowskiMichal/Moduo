// ⌘K's Messages with Chat's typed filters (CF-9, chat-final call 15). The
// app-wide `search_all` takes no Chat filters, so when the query holds
// `from:`, `in:` or `has:file`, ⌘K asks Chat's own search (`chat_search`,
// the same rules as Chat's Search) for its Messages and shows those alone:
// the filters are a message's, so other modules have nothing to match. A
// name that matches nobody (or several) shows no messages; "See all in Chat"
// carries the query and says why. Days you pick have no typed form, so they
// stay in Chat's Search.

import type { SearchAllRow } from "@contracts/search";
import { useEffect, useRef, useState } from "react";

import type { ChatConversationFound, ChatPerson, ChatRuntime, ChatSearchHit } from "../model";
import { authorOf } from "./chat-search-view";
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
  /** The query holds Chat filters: ⌘K shows these Messages alone. */
  active: boolean;
  rows: SearchAllRow[];
  searching: boolean;
};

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
  /** The workspace's members (the From names). */
  members: readonly PaletteMember[];
  selfId: string | null;
}): PaletteChatFilters {
  const { chat, workspaceId, query, open, enabled, members, selfId } = args;
  const active = open && enabled && hasChatFilterToken(query);
  const [state, setState] = useState<{ rows: SearchAllRow[]; searching: boolean }>({
    rows: [],
    searching: false,
  });
  const req = useRef(0);
  // A host without members (a test double) reads as nobody. The list may be a
  // new array each render: the search keys on the names, not the array.
  const people = membersAsPeople(members ?? []);
  const peopleKey = JSON.stringify(people.map((p) => [p.userId, p.name]));
  const peopleRef = useRef(people);
  peopleRef.current = people;

  useEffect(() => {
    const id = ++req.current;
    if (!active || !chat || !workspaceId) {
      setState((s) => (s.rows.length === 0 && !s.searching ? s : { rows: [], searching: false }));
      return;
    }
    setState((s) => (s.searching ? s : { ...s, searching: true }));
    const timer = setTimeout(() => {
      void (async () => {
        const list = peopleRef.current;
        const byId = new Map(list.map((p) => [p.userId, p]));
        const rows = await findRows(chat, workspaceId, query, list, selfId, (uid) => byId.get(uid));
        if (id === req.current) setState({ rows, searching: false });
      })();
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [active, chat, workspaceId, query, peopleKey, selfId]);

  return active ? { active, ...state } : IDLE;
}

/** Resolve the typed names, then ask Chat's search; [] when a name or the words don't hold. */
async function findRows(
  chat: ChatRuntime,
  workspaceId: string,
  query: string,
  people: readonly ChatPerson[],
  selfId: string | null,
  personOf: (id: string) => ChatPerson | undefined,
): Promise<SearchAllRow[]> {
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
  if (read.problem || !hasSearchableWords(read.words)) return [];
  const res = await chat.search({
    workspaceId,
    query: read.words,
    fromId: read.filters.from ?? null,
    channelId: read.filters.in ?? null,
    hasFile: read.filters.file === "1",
    limit: LIMIT,
  });
  if (res.error) return [];
  return res.data.map((hit) => hitAsRow(hit, personOf, res.data.length));
}
