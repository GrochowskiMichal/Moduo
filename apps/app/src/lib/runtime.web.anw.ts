/**
 * ANW for web and desktop (specs/anw-v1.md decision 3): the workspace switch,
 * read through anw_workspace_enabled. Supabase-direct on both surfaces.
 */

import { runRpc, untypedDb } from "./runtime.db";
import type { AnwRuntime } from "./runtime.types.anw";
import { supabaseClient } from "./runtime.web.client";

export const webAnw: AnwRuntime = {
  async isEnabled(workspaceId) {
    // Not in the generated prod types until the migration ships.
    const data = await runRpc(
      untypedDb(supabaseClient).rpc("anw_workspace_enabled", { p_workspace_id: workspaceId }),
    );
    return data === true;
  },
};
