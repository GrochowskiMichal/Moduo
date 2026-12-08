// Watch on a run's progress line (ANW-17, AC25), the lazy part: the button and
// the Watch / Take over panel (a Sheet in its own chunk with xterm.js; never a
// route). `watch-line.tsx` mounts it only for a run live on this computer.

import { SquareTerminal } from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { getRuntime } from "../../../lib/runtime";
import type { DiTerminalPort, RunTakeOver } from "../../../lib/runtime.types.anw";
import type { CreateTerminal } from "./terminal-view";

const WatchPanel = lazy(() => import("./watch-panel"));

/** What the panel calls; the runtime's by default. */
export type WatchPorts = {
  /** Throws when this computer can't open the session (no key, no Claude Code). */
  preflight(diId: string, claudePath: string | null): Promise<void>;
  takeOver(runId: string, device: string): Promise<RunTakeOver>;
  /** Stops the headless run on this computer. */
  stopRun(runId: string): Promise<unknown>;
  /** The terminal closed: the thread takes wakes again. */
  terminalClosed(runId: string, device: string): Promise<void>;
  terminal: DiTerminalPort;
};

function runtimePorts(): WatchPorts | null {
  const rt = getRuntime();
  const server = rt?.anw?.runner;
  const desktop = rt?.diRunner;
  const terminal = rt?.diTerminal;
  if (!server || !desktop || !terminal) return null;
  return {
    preflight: async (diId, claudePath) => {
      if (!(await desktop.hasKey(diId))) {
        throw new Error("This computer has no runner key for the D.I.");
      }
      await desktop.check(claudePath);
    },
    takeOver: (runId, device) => server.takeOver(runId, device),
    stopRun: (runId) => desktop.stop(runId),
    terminalClosed: (runId, device) => server.terminalClosed(runId, device),
    terminal,
  };
}

export function RunWatch({
  live,
  ports,
  createTerminal,
}: {
  /** The run while it's live here; null once it ended. */
  live: string | null;
  ports?: WatchPorts;
  createTerminal?: CreateTerminal;
}) {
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

export default RunWatch;
