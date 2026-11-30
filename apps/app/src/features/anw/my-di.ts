/**
 * "Acts as: me / D.I. Mike" (ANW-3, specs/anw-v1.md §Product behavior 2): a
 * new connection or key can bind to my D.I. when I have a live one, active, in
 * a workspace with ANW on. Read through the runtime's ANW port for the given
 * workspace, so it also works outside the workspace provider (the OAuth
 * consent screen). Anything else reads as "no D.I.s", so ANW-off workspaces
 * see no choice at all.
 */

import { useEffect, useState } from "react";

import type { AnwRuntime, DelegatedIdentity } from "../../lib/runtime.types.anw";

type AnwReads = Pick<AnwRuntime, "isEnabled" | "listDis">;

/**
 * The workspace's live D.I.s, or none while ANW is off. `enabled` skips the
 * switch's read when the caller already knows it (true) or says it's off (false).
 */
export async function readWorkspaceDis(
  anw: AnwReads | null | undefined,
  workspaceId: string,
  enabled?: boolean,
): Promise<DelegatedIdentity[]> {
  if (!anw || enabled === false) return [];
  if (enabled !== true && !(await anw.isEnabled(workspaceId))) return [];
  return anw.listDis(workspaceId);
}

/** My D.I. when it's active (a paused one can't take a binding), else null. */
export function myActiveDi(
  dis: readonly DelegatedIdentity[],
  userId: string | null,
): DelegatedIdentity | null {
  if (!userId) return null;
  return dis.find((d) => d.principalId === userId && d.state === "active") ?? null;
}

const NONE: DelegatedIdentity[] = [];

/**
 * The hook over `readWorkspaceDis`: none while it reads, when a read fails,
 * and for another workspace's answer.
 */
export function useWorkspaceDis(
  anw: AnwReads | null | undefined,
  workspaceId: string | null,
  enabled?: boolean,
): DelegatedIdentity[] {
  const [answer, setAnswer] = useState<{ key: string; dis: DelegatedIdentity[] } | null>(null);
  const key = `${workspaceId ?? ""}:${String(enabled)}`;
  const off = !anw || !workspaceId || enabled === false;

  useEffect(() => {
    if (!anw || !workspaceId || enabled === false) return;
    let live = true;
    readWorkspaceDis(anw, workspaceId, enabled).then(
      (dis) => {
        if (live) setAnswer({ key, dis });
      },
      () => {
        if (live) setAnswer({ key, dis: NONE });
      },
    );
    return () => {
      live = false;
    };
  }, [anw, workspaceId, enabled, key]);

  if (off) return NONE;
  return answer?.key === key ? answer.dis : NONE;
}

/** Who a new connection or key acts as. */
export type ActsAs = "me" | "di";

/** A create's `diId` argument: present only when bound, so an unbound create sends none. */
export function diIdArg(diId: string | null): { diId?: string } {
  return diId ? { diId } : {};
}

/** The `p_di_id` a create sends: my D.I.'s id when it acts as the D.I., else none. */
export function boundDiId(
  actsAs: ActsAs,
  myDi: Pick<DelegatedIdentity, "id"> | null,
): string | null {
  return actsAs === "di" && myDi ? myDi.id : null;
}
