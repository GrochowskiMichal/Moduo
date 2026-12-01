/**
 * ANW's workspace switch in the app (specs/anw-v1.md decision 3): every ANW
 * surface renders nothing unless `useAnw().enabled`.
 */

import { useContext, useEffect, useState } from "react";

import type { AnwRuntime } from "../../lib/runtime.types.anw";
import { WorkspaceContext } from "../workspaces/workspace-context";

/** How often the switch is re-read on its own, so a flip shows within a minute (AC2), read time included. */
export const ANW_REFRESH_MS = 45_000;

/**
 * Whether ANW is on for this workspace. Re-reads when `refreshKey` changes and
 * every ANW_REFRESH_MS while the window is visible (and at once when it comes
 * back). Off while the first read is out, when that read fails, when signed
 * out and for another workspace's answer; a later failed read keeps the last
 * answer, so a network blip doesn't hide ANW for a minute.
 */
export function useAnwSwitch(
  runtime: { anw: Pick<AnwRuntime, "isEnabled"> } | null,
  workspaceId: string | null,
  refreshKey: unknown,
): boolean {
  const [answer, setAnswer] = useState<{ workspaceId: string; on: boolean } | null>(null);

  // A runtime without the port (an older fake) reads as off.
  const anw = runtime?.anw;

  useEffect(() => {
    if (!anw || !workspaceId) return;
    let active = true;
    // Same answer, same object: the provider doesn't redraw on every read.
    const settle = (on: boolean) =>
      setAnswer((prev) =>
        prev?.workspaceId === workspaceId && prev.on === on ? prev : { workspaceId, on },
      );
    const read = () => {
      anw.isEnabled(workspaceId).then(
        (on) => {
          if (active) settle(on);
        },
        () => {
          // A failed read: off only when there is no answer for this workspace yet.
          if (active)
            setAnswer((prev) =>
              prev?.workspaceId === workspaceId ? prev : { workspaceId, on: false },
            );
        },
      );
    };
    // Hidden windows don't poll; coming back reads at once.
    const readIfVisible = () => {
      if (!document.hidden) read();
    };
    read();
    const timer = setInterval(readIfVisible, ANW_REFRESH_MS);
    document.addEventListener("visibilitychange", readIfVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", readIfVisible);
    };
  }, [anw, workspaceId, refreshKey]);

  return Boolean(anw && workspaceId && answer?.workspaceId === workspaceId && answer.on);
}

/** ANW for the selected workspace. `myDi` arrives with the D.I. (ANW-2). */
export function useAnw(): { enabled: boolean; myDi: null } {
  return { enabled: useContext(WorkspaceContext)?.anwEnabled ?? false, myDi: null };
}
