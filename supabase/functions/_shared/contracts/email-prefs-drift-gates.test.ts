// TX-8's per-switch kinds against the worker's claim filter (AGENTS.md rule 4),
// beside drift-gates.test.ts (kept under its size ratchet).

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import { EMAIL_KINDS_BY_SWITCH } from "./vocabularies.ts";

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../migrations");

describe("email preference drift guards", () => {
  it("the worker's preference filter lists the canonical kinds per switch (TX-8)", () => {
    const file = readdirSync(MIGRATIONS_DIR).find((f) => f.endsWith("_tx8_email_preferences.sql"));
    expect(file).toBeDefined();
    const sql = readFileSync(resolve(MIGRATIONS_DIR, file ?? ""), "utf8");
    const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
    expect(sql).toContain(`NOT p.bookings AND o.kind IN (${inList(EMAIL_KINDS_BY_SWITCH.bookings)})`);
    expect(sql).toContain(`NOT p.trial_billing AND o.kind IN (${inList(EMAIL_KINDS_BY_SWITCH.trial_billing)})`);
    expect(Object.keys(EMAIL_KINDS_BY_SWITCH).sort()).toEqual(["bookings", "trial_billing"]);
  });
});
