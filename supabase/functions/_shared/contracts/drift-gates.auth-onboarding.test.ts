import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import { INVITE_PREVIEW_STATES, PLAN_STATES, TEAM_TRIAL_SEATS } from "./vocabularies.ts";

// Sign-in and onboarding's server reads (specs/auth-onboarding.md AO-S1, AO-S2),
// split from drift-gates.test.ts to keep it under the 32 KB ratchet.

const MIGRATIONS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../migrations",
);

describe("cross-runtime drift guards (auth and onboarding)", () => {
  it("billing_plan_state answers exactly PLAN_STATES, and the Team trial seats match (AO-S1)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201120000_ao_s1_trial_per_answer.sql"), "utf8");
    const body = sql.slice(sql.indexOf("FUNCTION public.billing_plan_state"));
    const states = body.slice(body.indexOf("v_state := CASE"), body.indexOf("END;", body.indexOf("v_state := CASE")));
    const answered = [...states.matchAll(/THEN '([a-z_]+)'|ELSE '([a-z_]+)'/g)].map((m) => m[1] ?? m[2]);
    expect([...answered].sort()).toEqual([...PLAN_STATES].sort());
    expect(sql).toContain(`GREATEST((s.items->'data'->0->>'quantity')::int, ${TEAM_TRIAL_SEATS.max})`);
    expect(body).toContain(`GREATEST(${TEAM_TRIAL_SEATS.start}, LEAST(${TEAM_TRIAL_SEATS.max}, v_used))`);
  });

  it("INVITE_PREVIEW_STATES are exactly the states workspace_invite_preview answers (AO-S2)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201120000_workspace_invite_preview.sql"), "utf8");
    const body = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.workspace_invite_preview"));
    const written = [...body.matchAll(/'state', '([a-z_]+)'/g)].map((m) => m[1]);
    expect(new Set(written)).toEqual(new Set(INVITE_PREVIEW_STATES));
  });
});
