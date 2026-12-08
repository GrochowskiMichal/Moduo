// ⌘K's Messages with Chat's typed filters (CF-9, chat-final call 15). The
// app-wide `search_all` takes no Chat filters, so when the query holds
// `from:`, `in:` or `has:file` that name Chat's people or conversations, ⌘K
// asks Chat's own search (`chat_search`, the same rules as Chat's Search) for
// its Messages and shows those alone: the filters are a message's. Mail reads
// the same operators, so the Email chip never switches, and All switches only
// once the tokens resolve in Chat (`paletteChatMode`). "See all in Chat"
// carries the query. Days you pick have no typed form, so they stay in Chat's
// Search. The search half loads on demand (palette-chat-search.ts): ⌘K is in
// the first load.

import type { SearchAllRow } from "@contracts/search";
import { useEffect, useRef, useState } from "react";

import type { ChatRuntime } from "../model";
import type { PaletteMember } from "./palette-chat-search";

const DEBOUNCE_MS = 150;

/** Whether a query holds a Chat filter token with a value (`from:x`, `in:x`, `has:x`). */
export function hasChatFilterToken(query: string): boolean {
  return /(^|\s)(from|in|has):\S/i.test(query);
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
  // Plain values and one effect: no memo cache needed (⌘K is in the first load).
  "use no memo";
  const { chat, workspaceId, query, open, enabled, members, selfId } = args;
  const mode = paletteChatMode(args.chip);
  const asked = open && enabled && mode !== "off" && hasChatFilterToken(query);
  const [found, setFound] = useState<Found | null>(null);
  const req = useRef(0);
  // A host without members (a test double) reads as nobody. The list may be a
  // new array each render: the search keys on the names, not the array.
  const list = members ?? [];
  const peopleKey = JSON.stringify(list);
  const peopleRef = useRef(list);
  peopleRef.current = list;

  useEffect(() => {
    const id = ++req.current;
    if (!asked || !chat || !workspaceId) {
      setFound((f) => (f === null ? f : null));
      return;
    }
    const timer = setTimeout(() => {
      void (async () => {
        const { findChatRows, membersAsPeople } = await import("./palette-chat-search");
        const people = membersAsPeople(peopleRef.current);
        const answer = await findChatRows(chat, workspaceId, query, people, selfId);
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
