// CHAT_CATCHUP_REASONS against `chat_catchup.reason`'s CHECK, last re-stated
// by CF-8's scheduled send (`send_failed`). Split out of drift-gates.test.ts.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import { CHAT_CATCHUP_REASONS } from "./vocabularies.ts";

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../migrations");
const RESTATED = "20261208150000_chat_scheduled_send.sql";

describe("chat_catchup.reason", () => {
  it("matches CHAT_CATCHUP_REASONS, as the newest migration that re-states it has it", () => {
    const inList = CHAT_CATCHUP_REASONS.map((v) => `'${v}'`).join(",");
    const sql = readFileSync(resolve(MIGRATIONS_DIR, RESTATED), "utf8");
    expect(sql).toContain(`CHECK (reason IN (${inList}))`);
    // A later migration that re-cuts it moves this test with it.
    const later = readdirSync(MIGRATIONS_DIR).filter(
      (f) =>
        f > RESTATED &&
        f.endsWith(".sql") &&
        readFileSync(resolve(MIGRATIONS_DIR, f), "utf8").includes("chat_catchup_reason_check"),
    );
    expect(later).toEqual([]);
  });
});
