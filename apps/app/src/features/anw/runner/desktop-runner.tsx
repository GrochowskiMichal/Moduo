// The desktop runner (ANW-16, decision 22): one loop per active D.I. of mine,
// in every workspace, with "Run on this computer" on. Switching workspaces
// leaves the loops alone; the list is read again when a runner setting
// changes (turning one on right after creating the D.I.) and every 5 minutes.
// The webview stays alive in the menu bar, so runs go on with the window
// closed. Loaded lazily, and only on desktop.

import { useEffect, useState } from "react";

import { getRuntime } from "../../../lib/runtime";
import type {
  AnwRunnerRuntime,
  DelegatedIdentity,
  DiRunnerPort,
} from "../../../lib/runtime.types.anw";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { readWorkspaceDis } from "../my-di";
import { feedRunStore } from "./run-feed";
import { startRunnerLoop } from "./runner";
import { runnerOn, useClaudePath, useRunnerSettingsVersion } from "./runner-setting";
import { localSessionSeats } from "./session-seats";

const REREAD_MS = 5 * 60_000;

export default function DesktopRunner() {
  const runtime = getRuntime();
  const { userId } = useAuth();
  const { workspaces } = useWorkspace();
  const settings = useRunnerSettingsVersion();
  const path = useClaudePath();
  const anw = runtime?.anw ?? null;
  const desktop = runtime?.diRunner ?? null;
  const server = anw?.runner ?? null;
  const [mine, setMine] = useState<DelegatedIdentity[]>([]);
  const [tick, setTick] = useState(0);

  // Take over's terminals that a reload of this window left open end now
  // (anw_op_runner_reset releases their threads when the loops start).
  const terminal = runtime?.diTerminal ?? null;
  useEffect(() => {
    terminal?.closeAll().catch(() => {});
  }, [terminal]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), REREAD_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!anw || !desktop || !userId) return;
    let live = true;
    Promise.all(workspaces.map((w) => readWorkspaceDis(anw, w.id).catch(() => []))).then(
      (lists) => {
        if (!live) return;
        setMine(lists.flat().filter((d) => d.principalId === userId && d.state === "active"));
      },
    );
    return () => {
      live = false;
    };
  }, [anw, desktop, userId, workspaces, settings, tick]);

  if (!desktop || !server) return null;
  // `settings` re-renders this when a toggle changes.
  const running = settings >= 0 ? mine.filter((d) => runnerOn(d.id)) : [];
  return (
    <>
      {running.map((d) => (
        <DiLoop key={d.id} diId={d.id} desktop={desktop} server={server} claudePath={path} />
      ))}
    </>
  );
}

function DiLoop({
  diId,
  desktop,
  server,
  claudePath,
}: {
  diId: string;
  desktop: DiRunnerPort;
  server: AnwRunnerRuntime;
  claudePath: string | null;
}) {
  useEffect(() => {
    let stop: (() => void) | null = null;
    let live = true;
    desktop.device().then(
      (device) => {
        if (!live) return;
        // Each run's claim and lines go to the run store too, for Watch (ANW-17).
        const fed = feedRunStore({ server, desktop, device, claudePath });
        stop = startRunnerLoop({
          server: fed.server,
          desktop: fed.desktop,
          diId,
          device,
          claudePath,
          now: () => Date.now(),
          every: (ms, fn) => {
            const id = window.setInterval(fn, ms);
            return () => window.clearInterval(id);
          },
          onError: (e) => console.warn("[anw-runner]", e),
          seat: (id) => desktop.seat(id),
          sessionSeats: localSessionSeats,
        });
      },
      (e: unknown) => console.warn("[anw-runner] no device name:", e),
    );
    return () => {
      live = false;
      stop?.();
    };
  }, [desktop, server, diId, claudePath]);
  return null;
}
