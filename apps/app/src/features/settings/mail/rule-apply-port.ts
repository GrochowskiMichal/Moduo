// The engine's apply-to-existing for a new rule (AC7), shared by today's Settings →
// Mail and Mail v4's (MV4-12a).

import type { MailEngine } from "@/lib/runtime.types.mail-engine";

import type { RuleApplyPort } from "./rule-apply";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The engine's apply-to-existing (AC7). The dry run waits for the new rule's
 * save, then retries briefly while the rule reaches the engine.
 */
export function ruleApplyPort(
  engine: MailEngine | null,
  pending: Map<string, Promise<unknown>>,
): RuleApplyPort | null {
  if (!engine?.applyRuleExisting) return null;
  const run = engine.applyRuleExisting.bind(engine);
  return {
    async count(ruleId) {
      await pending.get(ruleId);
      for (let attempt = 0; ; attempt++) {
        try {
          return (await run({ ruleId, dryRun: true })).count;
        } catch (e) {
          if (attempt >= 3) throw e;
          await wait(400);
        }
      }
    },
    apply: (ruleId) => run({ ruleId, dryRun: false }),
    async undo(opIds) {
      for (const id of opIds) await engine.undoOp(id);
    },
  };
}
