// ANW's closed vocabularies against their Postgres CHECKs (AGENTS.md rule 4),
// beside drift-gates.test.ts (kept under its size ratchet).

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import { ANW_MESSAGE_TYPES, ANW_QUESTION_STATES, ANW_REF_TYPES, ANW_TOPIC_TYPES } from "./vocabularies.ts";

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

  it("question vocabularies match their CHECKs (ANW-11)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261201060000_anw_questions.sql"), "utf8");
    const q = (v: readonly string[]) => v.map((x) => `'${x}'`).join(", ");
    expect(sql).toContain(`anw_ref_type IN (${q(ANW_REF_TYPES)})`);
    expect(sql).toContain(`state IN (${q(ANW_QUESTION_STATES)})`);
    expect(sql).toContain(`entity_type IN (${q(ANW_TOPIC_TYPES)})`);
  });
});
