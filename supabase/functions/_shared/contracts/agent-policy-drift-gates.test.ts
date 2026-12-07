// The workspace agent policy (AO-S5) against its Postgres CHECK and setter
// (AGENTS.md rule 4), beside drift-gates.test.ts (kept under its size ratchet).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import { AGENT_POLICIES, agentPolicyCap, normalizeAgentPolicy } from "./vocabularies.ts";

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../migrations");

describe("agent policy drift gates (AO-S5)", () => {
  it("AGENT_POLICIES matches workspaces.agent_policy's CHECK, its default and the setter", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201160000_ao_s5_agent_policy.sql"), "utf8");
    const inList = AGENT_POLICIES.map((v) => `'${v}'`).join(",");
    expect([...AGENT_POLICIES]).toEqual(["allowed", "view_only", "off"]);
    expect(sql).toContain(`CHECK (agent_policy IN (${inList}))`);
    expect(sql).toContain(`p_policy NOT IN (${inList})`);
    expect(sql).toContain("agent_policy text NOT NULL DEFAULT 'allowed'");
  });

  it("caps as workspace_agent_policy__cap does, and reads an unknown policy as Off", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201160000_ao_s5_agent_policy.sql"), "utf8");
    expect(sql).toContain("CASE p_policy WHEN 'allowed' THEN 'edit' WHEN 'view_only' THEN 'view' ELSE 'none' END");
    expect(AGENT_POLICIES.map(agentPolicyCap)).toEqual(["edit", "view", "none"]);
    expect(normalizeAgentPolicy("sometimes")).toBe("off");
    expect(normalizeAgentPolicy("view_only")).toBe("view_only");
  });
});
