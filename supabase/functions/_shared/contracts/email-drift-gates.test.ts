// Email's closed vocabularies against their Postgres CHECKs (AGENTS.md rule 4),
// beside drift-gates.test.ts (kept under its size ratchet).

import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@rstest/core";

import {
  EMAIL_KINDS,
  EMAIL_OUTBOX_STATUSES,
  EMAIL_SETTINGS_KINDS,
  EMAIL_STREAMS,
  EMAIL_SUBSCRIPTION_SOURCES,
  EMAIL_SUBSCRIPTION_STATUSES,
  EMAIL_SUBSCRIPTION_TOPICS,
  EMAIL_SUPPRESSION_REASONS,
} from "./vocabularies.ts";

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../migrations");

describe("email drift guards", () => {
  it("email_subscriptions CHECKs list the canonical subscription vocabularies (TX-4)", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261010155652_tx4_invite_only_gate.sql"), "utf8");
    const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
    expect(sql).toContain(`topic IN (${inList(EMAIL_SUBSCRIPTION_TOPICS)})`);
    expect(sql).toContain(`status IN (${inList(EMAIL_SUBSCRIPTION_STATUSES)})`);
    expect(sql).toContain(`source IN (${inList(EMAIL_SUBSCRIPTION_SOURCES)})`);
  });

  it("email_outbox CHECKs list the canonical email vocabularies", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261008160000_email_outbox.sql"), "utf8");
    const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
    // The kind list was last re-stated by CV-6a (chat_waiting).
    const notices = readdirSync(MIGRATIONS_DIR).find((f) => f.endsWith("_chat_v2_device_notices.sql"));
    expect(notices).toBeDefined();
    const kinds = readFileSync(resolve(MIGRATIONS_DIR, notices ?? ""), "utf8");
    expect(kinds).toContain(`CHECK (kind IN (${inList(EMAIL_KINDS)}))`);
    expect(sql).toContain(`stream IN (${inList(EMAIL_STREAMS)})`);
    expect(sql).toContain(`status IN (${inList(EMAIL_OUTBOX_STATUSES)})`);
  });

  it("email_settings_items.kind CHECK lists the canonical settings kinds (MR-7, MV4-4)", () => {
    // The newest migration that restates the CHECK (Mail v4 added template and grouped_sender).
    const sql = readFileSync(
      resolve(MIGRATIONS_DIR, "20261201090000_email_settings_template_grouped_sender.sql"),
      "utf8",
    );
    const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
    expect(sql).toContain(`CHECK (kind IN (${inList(EMAIL_SETTINGS_KINDS)}))`);
  });

  it("email_suppressions CHECK lists the canonical suppression reasons", () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, "20261008233000_email_outbox_worker.sql"), "utf8");
    const inList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(",");
    expect(sql).toContain(`reason IN (${inList(EMAIL_SUPPRESSION_REASONS)})`);
  });
});
