/**
 * ANW for web and desktop (specs/anw-v1.md decision 3): the workspace switch,
 * read through anw_workspace_enabled, and the D.I. record (ANW-2).
 * Supabase-direct on both surfaces.
 */

import { runRpc, untypedDb } from "./runtime.db";
import type { AnwRuntime, DelegatedIdentity, DiMandate } from "./runtime.types.anw";
import { supabaseClient } from "./runtime.web.client";

type DiRow = {
  id: string;
  workspace_id: string;
  principal_id: string;
  name: string;
  mandate: DiMandate;
  state: DelegatedIdentity["state"];
  requests_from_others: DelegatedIdentity["requestsFromOthers"];
  hands_off: boolean;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
};

/** One D.I. from the server's JSON. */
export function diFromRow(row: DiRow): DelegatedIdentity {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    principalId: row.principal_id,
    name: row.name,
    mandate: row.mandate,
    state: row.state,
    requestsFromOthers: row.requests_from_others,
    handsOff: row.hands_off,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revokedAt: row.revoked_at,
  };
}

// Not in the generated prod types until the migrations ship. Each call names
// its RPC literally: min-build.test.ts reads the names from the source.
const db = () => untypedDb(supabaseClient);

async function one(call: ReturnType<ReturnType<typeof db>["rpc"]>): Promise<DelegatedIdentity> {
  return diFromRow((await runRpc(call)) as DiRow);
}

export const webAnw: AnwRuntime = {
  async isEnabled(workspaceId) {
    const data = await runRpc(db().rpc("anw_workspace_enabled", { p_workspace_id: workspaceId }));
    return data === true;
  },
  async listDis(workspaceId) {
    const data = (await runRpc(db().rpc("anw_dis", { p_workspace_id: workspaceId }))) as
      DiRow[] | null;
    return (data ?? []).map(diFromRow);
  },
  createDi(workspaceId, mandate) {
    // The mandate is sent only when given: the server's defaults fill the rest.
    return one(
      db().rpc("anw_op_di_create", {
        p_workspace_id: workspaceId,
        ...(mandate ? { p_mandate: mandate } : {}),
      }),
    );
  },
  setDiMandate(diId, mandate) {
    return one(db().rpc("anw_op_di_set_mandate", { p_di_id: diId, p_mandate: mandate }));
  },
  pauseDi(diId) {
    return one(db().rpc("anw_op_di_pause", { p_di_id: diId }));
  },
  resumeDi(diId) {
    return one(db().rpc("anw_op_di_resume", { p_di_id: diId }));
  },
  revokeDi(diId) {
    return one(db().rpc("anw_op_di_revoke", { p_di_id: diId }));
  },
};
