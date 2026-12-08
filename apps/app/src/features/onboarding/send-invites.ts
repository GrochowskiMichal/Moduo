// Sends Invite's addresses (AO-6): one invite per address, as a member, one
// after another so the seat check counts each one before the next. The
// invites table's own trigger queues the email (TX-7). Onboarding sits
// outside the app gate, so this calls the runtime, not the workspace provider.

import type { WorkspaceRuntime } from "@/lib/runtime.types.workspace";

import { INVITE_COPY } from "./copy";
import type { InviteRow } from "./invite-rows";
import type { SendResults } from "./invite-step";

/** The server's own sentences that read right on a row; anything else is `notSent`. */
const SERVER_LINES = [/^You've sent \d+ invites today\./];

/** A refused insert's line: the seats (RLS is the seat cap here), a bad address, or try again. */
export function refusalLine(err: unknown, seatsFull: string | null): string {
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (/row-level security/i.test(message)) return seatsFull ?? INVITE_COPY.noSeats;
  if (/^Enter an email address/.test(message)) return INVITE_COPY.invalid;
  if (SERVER_LINES.some((line) => line.test(message))) return message;
  return INVITE_COPY.notSent;
}

export async function sendInvites(
  runtime: { workspace: Pick<WorkspaceRuntime, "issueInvite"> },
  workspaceId: string,
  rows: InviteRow[],
  seatsFull: string | null,
): Promise<SendResults> {
  const results: SendResults = {};
  for (const row of rows) {
    try {
      // "editor" is the member tier; the server picks the workspace's Member role.
      await runtime.workspace.issueInvite(
        workspaceId,
        row.value.trim(),
        "editor",
        undefined,
        null,
        {
          existing: "none",
          resources: [],
        },
      );
      results[row.id] = null;
    } catch (err) {
      results[row.id] = refusalLine(err, seatsFull);
    }
  }
  return results;
}
