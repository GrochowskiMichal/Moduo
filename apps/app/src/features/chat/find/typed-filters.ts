// Chat's Search, CF-9 (chat-final call 15): filters typed in the box
// (`from:`, `in:`, `has:file`). Pure, so Chat's Search and ⌘K's Messages read
// the box the same way.
//
// A typed filter is a token: `from:sofia`, `from:"Sofia Ortiz"`, `from:me`,
// `in:acme`, `in:"Kestrel launch"`, `has:file`. A name matches without case or
// diacritics; a whole name wins, else exactly one name whose words start with
// the typed ones. A token that names nobody (or several) says so and the
// search waits, rather than quietly searching without it. The tokens stay in
// the box and the link, so "See all in Chat" carries them.

import { foldText, matchPeople } from "./model";

export type TypedFilters = { from?: string; in?: string; file?: "1" };

export type TypedRead = {
  /** The words to search for: the box without its filter tokens. */
  words: string;
  /** The box without the tokens that resolved (what stays once they move to the bar). */
  rest: string;
  /** What the resolved tokens filter by. */
  filters: TypedFilters;
  /** Whether the box holds any filter token with a value (resolved or not). */
  typed: boolean;
  /** Why the search waits: a token that names nobody, or several. */
  problem: string | null;
};

export type TypedContext = {
  people: readonly { userId: string; name: string }[];
  conversations: readonly { id: string; label: string }[];
  selfId: string | null;
};

/** `key:value` or `key:"several words"`, at a word's start. */
const TOKEN = /(^|\s)(from|in|has):(?:"([^"]*)"?|(\S*))/gi;

type Named = { id: string; name: string };
type Resolution = { filter: TypedFilters } | { problem: string };

/** The entries a typed name picks: a whole name, else every word-start match. */
function pickNamed(list: readonly Named[], value: string): Named[] {
  const folded = foldText(value).trim();
  // Two with the same whole name are "more than one", never the first of them.
  const whole = list.filter((n) => foldText(n.name).trim() === folded);
  return whole.length > 0 ? whole : matchPeople(list, value);
}

function resolveName(
  kind: "from" | "in",
  raw: string,
  value: string,
  ctx: TypedContext,
): Resolution {
  if (kind === "from" && /^@?me$/i.test(value) && ctx.selfId)
    return { filter: { from: ctx.selfId } };
  const list =
    kind === "from"
      ? ctx.people.map((p) => ({ id: p.userId, name: p.name }))
      : ctx.conversations.map((c) => ({ id: c.id, name: c.label }));
  const found = pickNamed(list, value.replace(/^[#@]/, ""));
  const only = found.length === 1 ? found[0] : undefined;
  if (only) return { filter: kind === "from" ? { from: only.id } : { in: only.id } };
  if (found.length > 1) {
    return {
      problem: `More than one ${kind === "from" ? "person" : "conversation"} matches ${raw}`,
    };
  }
  return { problem: kind === "from" ? `No one matches ${raw}` : `No conversation matches ${raw}` };
}

function resolveToken(key: string, raw: string, value: string, ctx: TypedContext): Resolution {
  const k = key.toLowerCase();
  if (k === "has") {
    return /^files?$/i.test(value)
      ? { filter: { file: "1" } }
      : { problem: `${raw} isn't a filter; try has:file` };
  }
  return resolveName(k === "from" ? "from" : "in", raw, value, ctx);
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Reads the box: its words, and the filters its tokens name. `people` and
 * `conversations` are what the reader may pick from (the From and In lists);
 * `from:me` is `selfId`. An empty value (`from:` while typing) is left as words.
 */
export function readTypedFilters(text: string, ctx: TypedContext): TypedRead {
  const filters: TypedFilters = {};
  const problems: string[] = [];
  // The box without the resolved tokens, cut at their own offsets.
  const cuts: Array<[number, number, string]> = [];
  const words = text.replace(
    TOKEN,
    (
      whole: string,
      lead: string,
      key: string,
      quoted: string | undefined,
      bare: string | undefined,
      at: number,
    ) => {
      const value = (quoted ?? bare ?? "").trim();
      if (!value) return whole;
      const resolution = resolveToken(key, whole.trim(), value, ctx);
      if ("problem" in resolution) problems.push(resolution.problem);
      else {
        Object.assign(filters, resolution.filter);
        cuts.push([at, at + whole.length, lead]);
      }
      return lead;
    },
  );
  let rest = text;
  for (const [from, to, lead] of cuts.reverse()) rest = rest.slice(0, from) + lead + rest.slice(to);
  return {
    words: squash(words),
    rest: squash(rest),
    filters,
    typed: problems.length > 0 || Object.keys(filters).length > 0,
    problem: problems[0] ?? null,
  };
}
