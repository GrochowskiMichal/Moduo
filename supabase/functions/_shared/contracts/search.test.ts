import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import {
  SEARCH_FILTER_KEYS,
  SEARCH_NOTE_SECTIONS,
  SEARCH_PREFIX_MIN_LETTERS,
  SEARCH_QUERY_MAX_CHARS,
  SEARCH_QUERY_MAX_WORDS,
  SEARCH_SNIPPET_END,
  SEARCH_SNIPPET_START,
  isSearchHit,
  normalizeSearchAllRow,
  normalizeSearchFilterChoice,
  normalizeSearchHit,
  normalizeSearchRecent,
  parseSearchAllRow,
  parseSearchHit,
  parseSearchRecent,
  searchFiltersActive,
} from "./search.ts";
import {
  SEARCH_MATCHES,
  isSearchMatch,
  normalizeSearchMatch,
  parseSearchMatch,
} from "./vocabularies.ts";

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../migrations");

const hit = {
  entity_type: "note",
  entity_id: "6f1c2a4e-1b8f-4c55-9d1e-2f0e8f3a7b10",
  title: "Q4 planning",
  context: "… / Strategy",
  snippet: `the ${SEARCH_SNIPPET_START}planning${SEARCH_SNIPPET_END} doc`,
  icon: null,
  match: "body",
  rank: 0.42,
  updated_at: "2026-10-28T09:00:00.123456+00:00",
  archived: false,
};

// GS-1 (specs/global-search.md, Assumption 2): one row shape every
// <module>__search returns and search_all merges.
describe("search hit row and match vocabulary", () => {
  it("the match vocabulary is closed: handle, title, title_fuzzy, body", () => {
    expect([...SEARCH_MATCHES]).toEqual(["handle", "title", "title_fuzzy", "body"]);
    for (const m of SEARCH_MATCHES) {
      expect(isSearchMatch(m)).toBe(true);
      expect(parseSearchMatch(m).success).toBe(true);
      expect(normalizeSearchMatch(m)).toBe(m);
    }
  });

  it("parseSearchMatch is strict, normalizeSearchMatch is lax", () => {
    for (const bad of ["fuzzy", "Title", " body", "", null, undefined, 3]) {
      expect(isSearchMatch(bad)).toBe(false);
      expect(parseSearchMatch(bad).success).toBe(false);
    }
    expect(normalizeSearchMatch(" Title ")).toBe("title");
    expect(normalizeSearchMatch("TITLE_FUZZY")).toBe("title_fuzzy");
    // An unknown match claims the least: a body hit.
    expect(normalizeSearchMatch("semantic")).toBe("body");
    expect(normalizeSearchMatch(null)).toBe("body");
    expect(normalizeSearchMatch(7)).toBe("body");
  });

  it("parses a well-formed hit strictly, nullable fields as null", () => {
    const parsed = parseSearchHit(hit);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(hit);
    expect(isSearchHit(hit)).toBe(true);
    const bare = { ...hit, context: null, snippet: null, icon: null, match: "title" };
    expect(parseSearchHit(bare).success).toBe(true);
  });

  it("strict parse refuses an unknown match, a rank outside 0..1, or a missing field", () => {
    expect(parseSearchHit({ ...hit, match: "semantic" }).success).toBe(false);
    expect(parseSearchHit({ ...hit, rank: 1.5 }).success).toBe(false);
    expect(parseSearchHit({ ...hit, rank: -0.1 }).success).toBe(false);
    expect(parseSearchHit({ ...hit, rank: Number.NaN }).success).toBe(false);
    expect(parseSearchHit({ ...hit, entity_type: "" }).success).toBe(false);
    expect(parseSearchHit({ ...hit, entity_id: "" }).success).toBe(false);
    const { snippet: _omit, ...noSnippet } = hit;
    expect(parseSearchHit(noSnippet).success).toBe(false);
    expect(parseSearchHit(null).success).toBe(false);
    expect(isSearchHit({ ...hit, match: "semantic" })).toBe(false);
  });

  it("entity_type stays an open string", () => {
    expect(parseSearchHit({ ...hit, entity_type: "some_future_type" }).success).toBe(true);
  });

  it("normalize reads loosely: unknown match to body, rank clamped, missing nullables to null", () => {
    const { context: _c, snippet: _s, icon: _i, ...core } = hit;
    expect(normalizeSearchHit({ ...core, match: "semantic", rank: 3 })).toEqual({
      ...core,
      context: null,
      snippet: null,
      icon: null,
      match: "body",
      rank: 1,
      archived: false,
    });
    expect(normalizeSearchHit({ ...hit, rank: -2 })?.rank).toBe(0);
    expect(normalizeSearchHit({ ...hit, rank: "0.5" })?.rank).toBe(0.5);
    expect(normalizeSearchHit({ ...hit, rank: "nope" })?.rank).toBe(0);
    expect(normalizeSearchHit({ ...hit, title: null })?.title).toBe("");
  });

  it("normalize drops a row it can't open (no type or id), and never throws", () => {
    expect(normalizeSearchHit({ ...hit, entity_id: null })).toBeNull();
    expect(normalizeSearchHit({ ...hit, entity_type: "" })).toBeNull();
    expect(normalizeSearchHit(null)).toBeNull();
    expect(normalizeSearchHit("hit")).toBeNull();
    expect(normalizeSearchHit([])).toBeNull();
  });

  it("the snippet markers are U+E000 and U+E001", () => {
    expect(SEARCH_SNIPPET_START).toBe("");
    expect(SEARCH_SNIPPET_END).toBe("");
  });

  it("the query bounds match the search primitives migration", () => {
    const file = readdirSync(MIGRATIONS_DIR).find((f) => f.endsWith("_search_primitives.sql"));
    expect(file).toBeDefined();
    const sql = readFileSync(resolve(MIGRATIONS_DIR, file ?? ""), "utf8");
    expect(SEARCH_QUERY_MAX_CHARS).toBe(256);
    expect(SEARCH_QUERY_MAX_WORDS).toBe(32);
    expect(SEARCH_PREFIX_MIN_LETTERS).toBe(3);
    expect(sql).toContain(`pg_catalog.left(p_query, ${SEARCH_QUERY_MAX_CHARS})`);
    expect(sql).toContain(`[1:${SEARCH_QUERY_MAX_WORDS}]`);
    expect(sql).toContain(`{${SEARCH_PREFIX_MIN_LETTERS},}`);
    expect(sql).toContain("pg_catalog.chr(57344)");
    expect(sql).toContain("pg_catalog.chr(57345)");
  });
});

// GS-3 (specs/global-search.md, Assumption 2 / Q8): a hit says whether its
// item is archived, so the palette and the MCP can tag it.
describe("the archived flag", () => {
  it("is a required boolean on a strict parse", () => {
    expect(parseSearchHit({ ...hit, archived: true }).success).toBe(true);
    const { archived: _a, ...noFlag } = hit;
    expect(parseSearchHit(noFlag).success).toBe(false);
    expect(parseSearchHit({ ...hit, archived: "true" }).success).toBe(false);
    expect(parseSearchHit({ ...hit, archived: null }).success).toBe(false);
  });

  it("reads loosely: only true (or Postgres' 't') is archived", () => {
    expect(normalizeSearchHit({ ...hit, archived: true })?.archived).toBe(true);
    expect(normalizeSearchHit({ ...hit, archived: "t" })?.archived).toBe(true);
    expect(normalizeSearchHit({ ...hit, archived: "yes" })?.archived).toBe(false);
    const { archived: _a, ...noFlag } = hit;
    expect(normalizeSearchHit(noFlag)?.archived).toBe(false);
  });
});

// GS-3: search_all's row is a hit plus its merged score, how many of its type
// matched (the "Show all N" count) and whether it is the one Top result.
describe("search_all row", () => {
  const row = { ...hit, score: 0.61, type_total: 12, top: true };

  it("parses strictly", () => {
    const parsed = parseSearchAllRow(row);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(row);
    expect(parseSearchAllRow({ ...row, score: 1.2 }).success).toBe(false);
    expect(parseSearchAllRow({ ...row, type_total: -1 }).success).toBe(false);
    expect(parseSearchAllRow({ ...row, type_total: 1.5 }).success).toBe(false);
    expect(parseSearchAllRow({ ...row, top: "yes" }).success).toBe(false);
    expect(parseSearchAllRow(hit).success).toBe(false);
  });

  it("reads loosely: score clamped, a missing total counts the row itself, top only when true", () => {
    expect(normalizeSearchAllRow({ ...row, score: 4 })?.score).toBe(1);
    expect(normalizeSearchAllRow({ ...row, score: "0.25" })?.score).toBe(0.25);
    expect(normalizeSearchAllRow({ ...row, type_total: null })?.type_total).toBe(1);
    expect(normalizeSearchAllRow({ ...row, type_total: "7" })?.type_total).toBe(7);
    expect(normalizeSearchAllRow({ ...row, top: "t" })?.top).toBe(true);
    expect(normalizeSearchAllRow({ ...row, top: 1 })?.top).toBe(false);
    expect(normalizeSearchAllRow({ ...row, entity_id: "" })).toBeNull();
  });
});

// GS-8: a Recent row (search_recents_list) is a hit plus when you last opened it.
describe("search recent row", () => {
  const recent = { ...hit, match: "title", rank: 0, snippet: null, last_opened_at: "2026-10-28T10:00:00+00:00" };

  it("parses strictly", () => {
    const parsed = parseSearchRecent(recent);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toEqual(recent);
    expect(parseSearchRecent(hit).success).toBe(false);
    expect(parseSearchRecent({ ...recent, last_opened_at: null }).success).toBe(false);
  });

  it("reads loosely: the hit as normalizeSearchHit reads it, a missing open time as empty", () => {
    expect(normalizeSearchRecent({ ...recent, rank: 9 })?.rank).toBe(1);
    expect(normalizeSearchRecent({ ...recent, last_opened_at: null })?.last_opened_at).toBe("");
    expect(normalizeSearchRecent({ ...recent, entity_id: null })).toBeNull();
    expect(normalizeSearchRecent("nope")).toBeNull();
  });
});

describe("search filters (SN-15)", () => {
  const file = readdirSync(MIGRATIONS_DIR).find((f) => f.endsWith("_search_filters.sql"));
  const sql = readFileSync(resolve(MIGRATIONS_DIR, file ?? ""), "utf8");

  it("the SQL reads exactly the keys the contract names, each module's under its name", () => {
    for (const [module, keys] of Object.entries(SEARCH_FILTER_KEYS)) {
      expect(sql).toContain(`v_filters -> '${module}'`);
      for (const key of keys) expect(sql).toContain(`p_filters -> '${key}'`);
    }
    const read = [...sql.matchAll(/p_filters -> '([a-z_]+)'/g)].map((m) => m[1]);
    const named = new Set<string>(Object.values(SEARCH_FILTER_KEYS).flat());
    expect(read.filter((k) => !named.has(k))).toEqual([]);
    for (const word of SEARCH_NOTE_SECTIONS) expect(sql).toContain(`'${word}'`);
  });

  it("an empty filter sends nothing", () => {
    expect(searchFiltersActive(null)).toBe(false);
    expect(searchFiltersActive({})).toBe(false);
    expect(searchFiltersActive({ notes: {} })).toBe(false);
    expect(searchFiltersActive({ notes: { folder: undefined } })).toBe(false);
    expect(searchFiltersActive({ contacts: { status: "" } })).toBe(true);
    expect(searchFiltersActive({ calendar: { date: { from: "2026-12-15T00:00:00Z" } } })).toBe(true);
  });

  it("a menu row needs a filter and a value", () => {
    expect(normalizeSearchFilterChoice({ filter: "folder", value: "x", label: "Clients", detail: null })).toEqual({
      filter: "folder",
      value: "x",
      label: "Clients",
      detail: null,
    });
    expect(normalizeSearchFilterChoice({ filter: "status", value: "lead" })).toEqual({
      filter: "status",
      value: "lead",
      label: "lead",
      detail: null,
    });
    expect(normalizeSearchFilterChoice({ value: "x" })).toBeNull();
    expect(normalizeSearchFilterChoice([])).toBeNull();
  });
});
