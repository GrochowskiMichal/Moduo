// The web runtime's search with module filters (SN-15): `p_filters` goes only when a chip is
// on, so an older database without it keeps answering; with a chip on, a database without the
// filtering search_all is an error, never the registry's unfiltered titles; a database without
// the menus' RPC answers null (the chips stay hidden).

import { beforeEach, describe, expect, it, rs } from "@rstest/core";

import { webSpine } from "./runtime.web.spine";

type Reply = { data: unknown; error: { code?: string; message: string } | null };

const h = rs.hoisted(() => ({
  rpc: { data: [], error: null } as Reply,
  rpcs: [] as { fn: string; args: Record<string, unknown> }[],
  tables: [] as string[],
}));

rs.mock("./runtime.web.client", () => ({
  supabaseClient: {
    rpc: (fn: string, args: Record<string, unknown>) => {
      h.rpcs.push({ fn, args });
      return Promise.resolve(h.rpc);
    },
    from: (table: string) => {
      h.tables.push(table);
      throw new Error(`no table reads in this test (${table})`);
    },
  },
}));

const WS = "00000000-0000-4000-8000-0000000000aa";
const MISSING = (fn: string) => ({
  code: "PGRST202",
  message: `Could not find the function public.${fn}`,
});

beforeEach(() => {
  h.rpc = { data: [], error: null };
  h.rpcs = [];
  h.tables = [];
});

describe("search with module filters (SN-15)", () => {
  it("sends p_filters only when a chip is on", async () => {
    await webSpine.searchAll({ workspaceId: WS, query: "budget", types: ["note"] });
    await webSpine.searchAll({ workspaceId: WS, query: "budget", filters: { notes: {} } });
    await webSpine.searchAll({
      workspaceId: WS,
      query: "budget",
      filters: { notes: { folder: "inbox" } },
    });
    expect(h.rpcs.map((c) => c.fn)).toEqual(["search_all", "search_all", "search_all"]);
    expect("p_filters" in (h.rpcs[0]?.args ?? {})).toBe(false);
    expect("p_filters" in (h.rpcs[1]?.args ?? {})).toBe(false);
    expect(h.rpcs[2]?.args.p_filters).toEqual({ notes: { folder: "inbox" } });
  });

  it("with a chip on, an older database is an error, never the registry's unfiltered titles", async () => {
    h.rpc = { data: null, error: MISSING("search_all") };
    await expect(
      webSpine.searchAll({
        workspaceId: WS,
        query: "budget",
        filters: { calendar: { date: { from: "2026-12-15T00:00:00Z" } } },
      }),
    ).rejects.toThrow();
    expect(h.tables).toEqual([]);
  });

  it("the menus answer null on a database without them, and their rows otherwise", async () => {
    h.rpc = { data: null, error: MISSING("search_filter_choices") };
    expect(await webSpine.searchFilterChoices({ workspaceId: WS, module: "notes" })).toBeNull();
    h.rpc = {
      data: [
        { filter: "folder", value: "f1", label: "Clients", detail: null },
        { filter: "status", value: "", label: "", detail: null },
        { value: "no filter" },
      ],
      error: null,
    };
    expect(await webSpine.searchFilterChoices({ workspaceId: WS, module: "contacts" })).toEqual([
      { filter: "folder", value: "f1", label: "Clients", detail: null },
      { filter: "status", value: "", label: "", detail: null },
    ]);
    expect(h.rpcs.at(-1)?.args).toEqual({ p_workspace_id: WS, p_module: "contacts" });
  });
});
