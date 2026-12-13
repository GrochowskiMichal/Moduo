// DP-3: sync_pull's lanes are the store's tables. The server's lane map
// (the migration's VALUES list) is a hand copy of SYNC_SOURCES: a table the
// store reads that the server doesn't know fails every Tasks sync with
// "unknown lane", so the two lists must stay one.

import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@rstest/core";

import { SYNC_TABLES } from "./store";

const MIGRATION = path.resolve(
  __dirname,
  "../../../../../supabase/migrations/20261213150000_dp3_sync_pull.sql",
);

describe("sync_pull lanes (DP-3)", () => {
  it("the server knows every table the store reads, and no other", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    const values = sql.slice(sql.indexOf("FROM (VALUES"), sql.indexOf(") AS m(lane"));
    const lanes = [...values.matchAll(/^\s*\('([A-Za-z]+)', '[a-z_]+'/gm)].map((m) => m[1]);
    expect(lanes.sort()).toEqual(SYNC_TABLES.map((t) => t.name).sort());
  });
});
