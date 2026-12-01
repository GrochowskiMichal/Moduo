/** Feature flags (SF-7): the `feature-flags` Edge Function, called with the person's session. */

import type { FlagsAnswer, FlagsRuntime } from "./runtime.types.flags";
import { supabaseClient } from "./runtime.web.client";

function isAnswer(value: unknown): value is FlagsAnswer {
  if (typeof value !== "object" || value === null) return false;
  const { flags, at } = value as { flags?: unknown; at?: unknown };
  return (
    typeof at === "string" &&
    typeof flags === "object" &&
    flags !== null &&
    !Array.isArray(flags) &&
    Object.values(flags).every((v) => typeof v === "boolean")
  );
}

export const webFlags: { flags: FlagsRuntime } = {
  flags: {
    async fetch(request) {
      const { data: auth } = await supabaseClient.auth.getSession();
      if (!auth.session) throw new Error("signed out");
      const { data, error } = await supabaseClient.functions.invoke("feature-flags", {
        body: {
          workspace_id: request.workspaceId,
          platform: request.platform,
          environment: request.environment,
          build: request.build,
        },
      });
      if (error) throw error;
      if (!isAnswer(data)) throw new Error("feature-flags answered an unexpected shape");
      return data;
    },
  },
};
