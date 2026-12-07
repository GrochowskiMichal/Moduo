/**
 * D.I. names for drawing a D.I. mention ("@D.I. Nora", ANW-15) where only an
 * id is stored: the selected workspace's live D.I.s, read through the
 * runtime's ANW port while ANW is on, none otherwise.
 */

import { useContext, useMemo } from "react";

import { getRuntime } from "../../lib/runtime";
import { WorkspaceContext } from "../workspaces/workspace-context";
import { useWorkspaceDis } from "./my-di";

/** A D.I.'s name by id, or undefined (ANW off, revoked, still reading). */
export function useDiNames(): (id: string) => string | undefined {
  const workspace = useContext(WorkspaceContext);
  const enabled = workspace?.anwEnabled ?? false;
  const dis = useWorkspaceDis(getRuntime()?.anw, workspace?.selectedWorkspaceId ?? null, enabled);
  return useMemo(() => {
    const names = new Map(dis.map((d) => [d.id, d.name]));
    return (id: string) => names.get(id);
  }, [dis]);
}
