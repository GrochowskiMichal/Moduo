// The plan state onboarding reads (AO-S1's `billing_plan_state`): where the
// person is with the trial, and the workspace's seats. The function isn't in
// the generated types until its migration reaches the cloud project, so the
// runtime hands it over unparsed and it's checked here.

import { planStateSchema } from "@contracts/vocabularies";
import { z } from "zod";

import type { WorkspaceRuntime } from "../../lib/runtime.types.workspace";

const seatsSchema = z.object({
  owner_plan: z.string(),
  seats_used: z.number().int(),
  /** Null for founders: no limit. */
  seat_limit: z.number().int().nullable(),
  /** Set only during a Team trial: 3, then one per invite, up to 10. */
  trial_seats: z.number().int().nullable(),
  read_only: z.boolean(),
});

const planStateAnswerSchema = z.object({
  state: planStateSchema,
  plan: z.string(),
  trial_ends_at: z.string().nullable(),
  workspace: seatsSchema.nullable(),
});

export type PlanStateAnswer = z.infer<typeof planStateAnswerSchema>;

/** Parses `billing_plan_state`'s answer; null for anything else. */
export function parsePlanState(raw: unknown): PlanStateAnswer | null {
  const parsed = planStateAnswerSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The signed-in person's plan state, with the workspace's seats. Null when the read fails. */
export async function readPlanState(
  runtime: { workspace: Pick<WorkspaceRuntime, "planState"> },
  workspaceId: string,
): Promise<PlanStateAnswer | null> {
  try {
    return parsePlanState(await runtime.workspace.planState(workspaceId));
  } catch {
    return null;
  }
}
