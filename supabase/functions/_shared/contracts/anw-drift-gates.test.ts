// ANW's closed vocabularies against their Postgres CHECKs (AGENTS.md rule 4),
// beside drift-gates.test.ts (kept under its size ratchet).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import {
  ANW_LEASE_ENTITY_TYPES,
  ANW_MESSAGE_TYPES,
  ANW_PROPOSABLE_OPS,
  ANW_PROPOSAL_ENTITY_TYPES,
  ANW_PROPOSAL_STATES,
  ANW_QUESTION_STATES,
  ANW_REF_TYPES,
  ANW_TOPIC_TYPES,
  ANW_WAKE_LIMITS,
  ANW_WAKE_POLICIES,
  ANW_RUN_SOURCES,
  ANW_RUN_STATES,
  ANW_WAKE_REASONS,
  CREW_MAX,
  DI_COLORS,
  DI_EFFORTS,
  DI_FACES,
  DI_MANDATE_LEVELS,
  DI_MANDATE_PRESETS,
  DI_MODELS,
  DI_NAME_MAX,
  DI_NAME_MIN,
  DI_REQUEST_POLICIES,
  DI_ROLE_MAX,
  PERMISSION_MODULES,
} from "./vocabularies.ts";

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../migrations");

describe("ANW drift guards", () => {
  it("D.I. channel vocabularies match their CHECKs (ANW-7)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201020000_anw_channel.sql"), "utf8");
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect(sql).toContain(`di_act IN (${q(ANW_MESSAGE_TYPES)})`);
    expect(sql).toContain(`topic_type IN (${q(ANW_TOPIC_TYPES)})`);
    // chat_op_agent_post's friendly refusal repeats the topic list.
    expect(sql).toContain(`p_topic_type NOT IN (${q(ANW_TOPIC_TYPES)})`);
  });

  it("proposal vocabularies match their CHECKs (ANW-8)", () => {
    const sql = ["20261201050000_anw_proposals.sql", "20261201146000_anw_calendar_proposals.sql"]
      .map((f) => readFileSync(resolve(MIGRATIONS_DIR, f), "utf8"))
      .join("\n");
    // ANW-10 re-cuts the op CHECK; the states stay in ANW-8's file.
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect([...ANW_PROPOSABLE_OPS]).toEqual([
      "tasks_op_create_with",
      "tasks_op_update_with",
      "tasks_op_set_status",
      "tasks_op_reschedule",
      "tasks_op_assign",
      "calendar_op_event_create",
      "calendar_op_event_update",
      "calendar_op_event_delete",
      "calendar_op_event_occurrence_update",
      "calendar_op_event_occurrence_delete",
    ]);
    expect(sql).toContain(`op_name IN (${q(ANW_PROPOSABLE_OPS)})`);
    expect(sql).toContain(`entity_type IN (${q(ANW_PROPOSAL_ENTITY_TYPES)})`);
    expect(sql).toContain(`state IN (${q(ANW_PROPOSAL_STATES)})`);
    expect(sql).toContain(`anw_state IN (${q(ANW_PROPOSAL_STATES)})`);
  });

  it("ANW_LEASE_ENTITY_TYPES matches its CHECK (ANW-5)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201045000_anw_leases.sql"), "utf8");
    const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
    expect(sql).toContain(`entity_type IN (${inList(ANW_LEASE_ENTITY_TYPES)})`);
  });

  it("question vocabularies match their CHECKs (ANW-11)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201060000_anw_questions.sql"), "utf8");
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect(sql).toContain(`anw_ref_type IN (${q(ANW_REF_TYPES)})`);
    expect(sql).toContain(`state IN (${q(ANW_QUESTION_STATES)})`);
    expect(sql).toContain(`entity_type IN (${q(ANW_TOPIC_TYPES)})`);
  });

  it("wake reasons match their CHECK (ANW-15)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201140000_anw_wakes.sql"), "utf8");
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect(sql).toContain(`reason IN (${q(ANW_WAKE_REASONS)})`);
    // ANW-19 widened the limits' CHECK (day, thread).
    const handsOff = readFileSync(resolve(MIGRATIONS_DIR, "20261201220000_anw_handsoff.sql"), "utf8");
    expect(handsOff).toContain(`limited IN (${q(ANW_WAKE_LIMITS)})`);
    // A message's rule: its person's instruction, or a request under the setting (Off wakes nothing).
    const requests = ANW_WAKE_POLICIES.filter((p) => p !== "instruction");
    expect([...requests]).toEqual(DI_REQUEST_POLICIES.filter((p) => p !== "off"));
    expect(sql).toContain("v_policy := 'instruction'");
    expect(sql).toContain(`e ->> 'policy' IN (${q(requests)})`);
  });

  it("crew vocabularies match their CHECKs (CREW-1)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261213180000_anw_crew.sql"), "utf8");
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect([...DI_FACES]).toEqual(Array.from({ length: 12 }, (_, i) => `f${i + 1}`));
    // The avatar hues (components/ui/avatar.tsx); red and gray stay for errors and "no one".
    expect([...DI_COLORS]).toEqual(["blue", "green", "amber", "violet", "teal", "pink"]);
    expect([...DI_MODELS]).toEqual(["auto", "opus", "sonnet", "haiku"]);
    expect([...DI_EFFORTS]).toEqual(["auto", "low", "medium", "high"]);
    expect(CREW_MAX).toBe(5);
    expect(sql).toContain(`color IS NULL OR color IN (${q(DI_COLORS)})`);
    expect(sql).toContain(`face IN (${q(DI_FACES)})`);
    expect(sql).toContain(`model IN (${q(DI_MODELS)})`);
    expect(sql).toContain(`effort IN (${q(DI_EFFORTS)})`);
    expect(sql).toContain(`char_length(name) BETWEEN ${DI_NAME_MIN} AND ${DI_NAME_MAX}`);
    expect(sql).toContain(`char_length(role) <= ${DI_ROLE_MAX}`);
    expect(sql).toContain(`crew_max CONSTANT integer := ${CREW_MAX}`);
  });

  it("mandate presets are whole, valid mandates (CREW-1, AC13)", () => {
    expect(Object.keys(DI_MANDATE_PRESETS)).toEqual(["builder", "assistant", "observer"]);
    for (const mandate of Object.values(DI_MANDATE_PRESETS)) {
      expect(Object.keys(mandate).sort()).toEqual([...PERMISSION_MODULES].sort());
      for (const level of Object.values(mandate)) expect(DI_MANDATE_LEVELS).toContain(level);
    }
    expect(DI_MANDATE_PRESETS.builder).toEqual({
      tasks: "act",
      notes: "act",
      calendar: "watch",
      contacts: "watch",
      chat: "watch",
    });
    expect(DI_MANDATE_PRESETS.assistant).toEqual({
      tasks: "pencil",
      calendar: "pencil",
      notes: "watch",
      contacts: "watch",
      chat: "watch",
    });
    expect(Object.values(DI_MANDATE_PRESETS.observer).every((l) => l === "watch")).toBe(true);
  });

  it("run vocabularies match their CHECKs (ANW-16)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201200000_anw_runner.sql"), "utf8");
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect(sql).toContain(`state IN (${q(ANW_RUN_STATES)})`);
    expect(sql).toContain(`source IN (${q(ANW_RUN_SOURCES)})`);
  });
});
