/**
 * ANW's workspace switch in the app (specs/anw-v1.md decision 3): every ANW
 * surface renders nothing unless `useAnw().enabled`.
 */

import { useContext, useEffect, useRef, useState } from "react";

import { subscribeTick, TICK_MS } from "../../lib/notices/tick";
import type { AnwRuntime } from "../../lib/runtime.types.anw";
import { WorkspaceContext } from "../workspaces/workspace-context";

/** How often the switch is re-read on its own (the leader's client_tick, DP-5), so a flip shows about a minute later at most, plus the read (AC2). */
export const ANW_REFRESH_MS = TICK_MS;

/**
 * Whether ANW is on for this workspace. Re-reads when `refreshKey` changes and
 * on the leader's minute tick while the window is visible (and at once when it
 * comes back), from the leading tab (DP-2). Off while the first read is out, when that read fails, when signed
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
  // Same answer, same object: the provider doesn't redraw on every read.
  const settle = (workspaceId: string, on: boolean) =>
    setAnswer((prev) =>
      prev?.workspaceId === workspaceId && prev.on === on ? prev : { workspaceId, on },
    );
  // A failed read: off only when there is no answer for this workspace yet.
  const failed = (workspaceId: string) =>
    setAnswer((prev) => (prev?.workspaceId === workspaceId ? prev : { workspaceId, on: false }));

  // The leader's client_tick carries the switch (while shown, and at once on
  // a return) and shares it (DP-5); a failed tick keeps the last answer.
  useEffect(() => {
    if (!anw || !workspaceId) return;
    let active = true;
    const stop = subscribeTick(workspaceId, "anw", (on) => {
      if (active) settle(workspaceId, on);
    });
    return () => {
      active = false;
      stop();
    };
  }, [anw, workspaceId]);

  // A workspace refresh reads at once, here, past the clock.
  const seenRefresh = useRef(refreshKey);
  useEffect(() => {
    if (!anw || !workspaceId || seenRefresh.current === refreshKey) return;
    seenRefresh.current = refreshKey;
    let active = true;
    anw.isEnabled(workspaceId).then(
      (on) => {
        if (active) settle(workspaceId, on);
      },
      () => {
        if (active) failed(workspaceId);
      },
    );
    return () => {
      active = false;
    };
  }, [anw, workspaceId, refreshKey]);

  return Boolean(anw && workspaceId && answer?.workspaceId === workspaceId && answer.on);
}

/** ANW for the selected workspace. `myDi` arrives with the D.I. (ANW-2). */
export function useAnw(): { enabled: boolean; myDi: null } {
  return { enabled: useContext(WorkspaceContext)?.anwEnabled ?? false, myDi: null };
}
