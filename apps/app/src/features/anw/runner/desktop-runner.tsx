// Mounts the desktop runner (ANW-16, decision 22) while "Run on this computer"
// is on for my active D.I. in the selected workspace. The webview stays alive
// in the menu bar, so runs go on with the window closed. Nothing on web.

import { useEffect } from "react";

import { getRuntime } from "../../../lib/runtime";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { myActiveDi, useWorkspaceDis } from "../my-di";
import { useAnw } from "../use-anw";
import { startRunnerLoop } from "./runner";
import { useClaudePath, useRunnerOn } from "./runner-setting";

export function DesktopRunner() {
  const runtime = getRuntime();
  const { userId } = useAuth();
  const { selectedWorkspaceId } = useWorkspace();
  const { enabled } = useAnw();
  const desktop = runtime?.diRunner ?? null;
  const server = runtime?.anw.runner ?? null;
  const dis = useWorkspaceDis(desktop ? runtime?.anw : null, selectedWorkspaceId ?? null, enabled);
  const diId = myActiveDi(dis, userId ?? null)?.id ?? null;
  const on = useRunnerOn(diId);
  const path = useClaudePath();

  useEffect(() => {
    if (!desktop || !server || !diId || !on) return;
    let stop: (() => void) | null = null;
    let live = true;
    desktop.device().then(
      (device) => {
        if (!live) return;
        stop = startRunnerLoop({
          server,
          desktop,
          diId,
          device,
          claudePath: path,
          now: () => Date.now(),
          every: (ms, fn) => {
            const id = window.setInterval(fn, ms);
            return () => window.clearInterval(id);
          },
          onError: (e) => console.warn("[anw-runner]", e),
        });
      },
      (e: unknown) => console.warn("[anw-runner] no device name:", e),
    );
    return () => {
      live = false;
      stop?.();
    };
  }, [desktop, server, diId, on, path]);

  return null;
}
