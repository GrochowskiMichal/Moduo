/**
 * ANW's workspace switch in the app (specs/anw-v1.md decision 3): every ANW
 * surface renders nothing unless `useAnw().enabled`.
 */

import { useContext, useEffect, useState } from "react";

import type { AnwRuntime } from "../../lib/runtime.types.anw";
import { WorkspaceContext } from "../workspaces/workspace-context";

/** How often the switch is re-read on its own, so a flip shows within a minute (AC2). */
export const ANW_REFRESH_MS = 60_000;

/**
 * Whether ANW is on for this workspace. Re-reads when `refreshKey` changes and
 * every ANW_REFRESH_MS. Off while the first read is out, when a read fails,
 * when signed out and for another workspace's answer.
 */
export function useAnwSwitch(
  runtime: { anw: AnwRuntime } | null,
  workspaceId: string | null,
  refreshKey: unknown,
): boolean {
  const [answer, setAnswer] = useState<{ workspaceId: string; on: boolean } | null>(null);

  // A runtime without the port (an older fake) reads as off.
  const anw = runtime?.anw;

  useEffect(() => {
    if (!anw || !workspaceId) return;
    let active = true;
    const read = () => {
      anw.isEnabled(workspaceId).then(
        (on) => {
          if (active) setAnswer({ workspaceId, on });
        },
        () => {
          if (active) setAnswer({ workspaceId, on: false });
        },
      );
    };
    read();
    const timer = setInterval(read, ANW_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [anw, workspaceId, refreshKey]);

  return Boolean(anw && workspaceId && answer?.workspaceId === workspaceId && answer.on);
}

/** ANW for the selected workspace. `myDi` arrives with the D.I. (ANW-2). */
export function useAnw(): { enabled: boolean; myDi: null } {
  return { enabled: useContext(WorkspaceContext)?.anwEnabled ?? false, myDi: null };
}
