// Watch on a run's progress line (ANW-17, AC25): only on the computer running
// the D.I. session (the run store holds only this device's runs). Opens the
// Watch / Take over panel, a Sheet in its own lazy chunk with xterm.js; never a
// route. In the first-load chunk through the chat stream: keep it small.

import { SquareTerminal } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { getRuntime } from "../../../lib/runtime";
import type { DiTerminalPort, RunTakeOver } from "../../../lib/runtime.types.anw";
import { useLiveRunFor } from "./run-store";
import type { CreateTerminal } from "./terminal-view";

const WatchPanel = lazy(() => import("./watch-panel"));

/** What the panel calls; the runtime's by default. */
export type WatchPorts = {
  takeOver(runId: string, device: string): Promise<RunTakeOver>;
  /** Stops the headless run on this computer. */
  stopRun(runId: string): Promise<unknown>;
  terminal: DiTerminalPort;
};

function runtimePorts(): WatchPorts | null {
  const rt = getRuntime();
  const server = rt?.anw?.runner;
  const desktop = rt?.diRunner;
  const terminal = rt?.diTerminal;
  if (!server || !desktop || !terminal) return null;
  return {
    takeOver: (runId, device) => server.takeOver(runId, device),
    stopRun: (runId) => desktop.stop(runId),
    terminal,
  };
}

export function RunWatchLine({
  messageId,
  ports,
  createTerminal,
}: {
  messageId: string;
  ports?: WatchPorts;
  createTerminal?: CreateTerminal;
}) {
  const live = useLiveRunFor(messageId);
  // The open panel outlives the run (a take-over ends it).
  const [open, setOpen] = useState<{ runId: string; ports: WatchPorts } | null>(null);
  if (!live && !open) return null;
  return (
    <>
      {live ? (
        <div
          data-slot="message-run-watch"
          className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={(e) => {
              e.stopPropagation();
              const p = ports ?? runtimePorts();
              if (p) setOpen({ runId: live, ports: p });
            }}
          >
            <SquareTerminal className="size-icon-xs shrink-0" aria-hidden />
            Watch
          </button>
        </div>
      ) : null}
      {open ? (
        <Suspense fallback={null}>
          <WatchPanel
            runId={open.runId}
            ports={open.ports}
            createTerminal={createTerminal}
            onClose={() => setOpen(null)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
